use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_trait::async_trait;
use bytes::Bytes;
use futures_util::{Sink, Stream};
use telpora_edge::{
    AuthSessionRequest, ControlPlaneClient, EdgeConfig, EdgeError, RejectPayload, SessionDisconnectReport,
    SessionGrant, SessionUsageDelta,
};
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, DisconnectCode, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::mux::spawn_mux;
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct MultiRegionStubControlPlane;

#[async_trait]
impl ControlPlaneClient for MultiRegionStubControlPlane {
    fn mode_name(&self) -> &'static str {
        "stub-multi-region"
    }

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        let sub = req
            .tunnels
            .first()
            .and_then(|t| match t {
                TunnelSpec::Http { subdomain, .. } => subdomain.clone(),
                TunnelSpec::Tcp { .. } => None,
            })
            .unwrap_or_else(|| "multi".to_owned());

        Ok(SessionGrant {
            session_id: format!(
                "00000000-0000-0000-0000-0000000000{}",
                if req.region == "us-east" { "21" } else { "22" }
            ),
            workspace_id: 99,
            user_id: 1,
            tunnels: vec![AssignedTunnel::Http {
                tunnel_key: "web".to_owned(),
                subdomain: sub.clone(),
                domain: "telpora.test".to_owned(),
                public_url: format!("http://{sub}.telpora.test"),
                local_target: "127.0.0.1:3000".to_owned(),
            }],
            max_session_seconds: None,
            grace_hold_seconds: 10,
            motd: None,
            skip_interstitial: true,
            requests_per_minute: None,
            max_payload_bytes: None,
            inbox_replays: Vec::new(),
        })
    }

    async fn report_session_closed(&self, _report: SessionDisconnectReport) -> Result<(), EdgeError> {
        Ok(())
    }

    async fn report_usage_batch(&self, _deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError> {
        Ok(Vec::new())
    }
}

struct ClientWsAdapter {
    inner: WebSocketStream<MaybeTlsStream<TcpStream>>,
}

impl Stream for ClientWsAdapter {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        loop {
            match Pin::new(&mut self.inner).poll_next(cx) {
                Poll::Pending => return Poll::Pending,
                Poll::Ready(None) => return Poll::Ready(None),
                Poll::Ready(Some(Ok(TungMsg::Binary(data)))) => return Poll::Ready(Some(Ok(data))),
                Poll::Ready(Some(Ok(TungMsg::Close(_)))) => return Poll::Ready(None),
                Poll::Ready(Some(Ok(_))) => continue,
                Poll::Ready(Some(Err(err))) => return Poll::Ready(Some(Err(std::io::Error::other(err)))),
            }
        }
    }
}

impl Sink<Bytes> for ClientWsAdapter {
    type Error = std::io::Error;

    fn poll_ready(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.inner).poll_ready(cx).map_err(std::io::Error::other)
    }

    fn start_send(mut self: Pin<&mut Self>, item: Bytes) -> Result<(), Self::Error> {
        Pin::new(&mut self.inner)
            .start_send(TungMsg::Binary(item))
            .map_err(std::io::Error::other)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.inner).poll_flush(cx).map_err(std::io::Error::other)
    }

    fn poll_close(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.inner).poll_close(cx).map_err(std::io::Error::other)
    }
}

#[tokio::test]
async fn two_standalone_edges_respond_to_ping_and_drain_gracefully_with_reconnect_allowed() {
    let cp = Arc::new(MultiRegionStubControlPlane);

    let (addr1, hub1, h1) = telpora_edge::serve(
        EdgeConfig {
            listen_addr: "127.0.0.1:0".parse().unwrap(),
            node_id: "edge-us-east-1".to_owned(),
            region: "us-east".to_owned(),
            tunnel_domain: "telpora.test".to_owned(),
            ..EdgeConfig::default()
        },
        cp.clone(),
    )
    .await
    .expect("node 1 should start");

    let (addr2, _hub2, h2) = telpora_edge::serve(
        EdgeConfig {
            listen_addr: "127.0.0.1:0".parse().unwrap(),
            node_id: "edge-eu-west-1".to_owned(),
            region: "eu-west".to_owned(),
            tunnel_domain: "telpora.test".to_owned(),
            ..EdgeConfig::default()
        },
        cp,
    )
    .await
    .expect("node 2 should start");

    // Verify /_telpora/ping responds 200 "pong" on both regional edges.
    let http = reqwest::Client::new();
    let ping1 = http.get(format!("http://{addr1}/_telpora/ping")).send().await.unwrap();
    assert_eq!(ping1.status(), 200);
    assert_eq!(ping1.text().await.unwrap(), "pong");

    let ping2 = http.get(format!("http://{addr2}/_telpora/ping")).send().await.unwrap();
    assert_eq!(ping2.status(), 200);
    assert_eq!(ping2.text().await.unwrap(), "pong");

    // Connect live tunnel to node 1, then gracefully drain node 1.
    let mut ws_req = format!("ws://{addr1}{CONTROL_PATH}").into_client_request().unwrap();
    ws_req
        .headers_mut()
        .insert("authorization", "Bearer tp_live_test".parse().unwrap());
    ws_req
        .headers_mut()
        .insert(HEADER_PROTOCOL, PROTOCOL_VERSION.to_string().parse().unwrap());
    ws_req
        .headers_mut()
        .insert(HEADER_CLIENT_VERSION, "0.1.0".parse().unwrap());

    let (ws_stream, _) = connect_async(ws_req).await.expect("ws connect");
    let ws_io = WsByteStream::new(ClientWsAdapter { inner: ws_stream });
    let (mux, _inbound) = spawn_mux(ws_io, yamux::Mode::Client);
    let mut control = mux.open_stream().await.unwrap();

    write_control_frame(
        &mut control,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0".to_owned(),
            tunnels: vec![TunnelSpec::Http {
                tunnel_key: "web".to_owned(),
                subdomain: Some("multi-drain".to_owned()),
                custom_domain: None,
                local_target: "127.0.0.1:3000".to_owned(),
                path_routes: Vec::new(),
                policy: Default::default(),
                replay_inbox: false,
            }],
            resume_token: None,
        },
    )
    .await
    .unwrap();

    let welcome: ControlEvent = read_control_frame(&mut control).await.unwrap();
    assert!(matches!(welcome, ControlEvent::Welcome { .. }));

    hub1.drain_all("Edge draining for deploy".to_owned()).await;

    let drain_event: ControlEvent = tokio::time::timeout(Duration::from_secs(2), read_control_frame(&mut control))
        .await
        .expect("should receive EdgeDraining within 2s")
        .unwrap();

    match drain_event {
        ControlEvent::ForceDisconnect {
            code,
            message,
            reconnect_allowed,
        } => {
            assert_eq!(code, DisconnectCode::EdgeDraining);
            assert_eq!(message, "Edge draining for deploy");
            assert!(reconnect_allowed);
        }
        other => panic!("expected EdgeDraining ForceDisconnect, got {other:?}"),
    }

    h1.abort();
    h2.abort();
}
