use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_trait::async_trait;
use bytes::Bytes;
use futures_util::{Sink, Stream};
use telpora_edge::pubsub::{EdgeCommand, apply_edge_command};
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

struct StubControlPlane;

#[async_trait]
impl ControlPlaneClient for StubControlPlane {
    fn mode_name(&self) -> &'static str {
        "stub"
    }

    async fn authenticate_session(&self, _req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        Ok(SessionGrant {
            session_id: "00000000-0000-0000-0000-000000000011".to_owned(),
            workspace_id: 42,
            user_id: 7,
            tunnels: vec![AssignedTunnel::Http {
                tunnel_key: "web".to_owned(),
                subdomain: "pubsub-demo".to_owned(),
                domain: "telpora.test".to_owned(),
                public_url: "http://pubsub-demo.telpora.test".to_owned(),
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
async fn force_disconnect_edge_command_terminates_live_tunnel_session() {
    let config = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().unwrap(),
        tunnel_domain: "telpora.test".to_owned(),
        node_id: "edge-pubsub-test".to_owned(),
        ..EdgeConfig::default()
    };

    let (addr, hub, server_handle) = telpora_edge::serve(config, Arc::new(StubControlPlane))
        .await
        .expect("edge should start");

    let mut ws_req = format!("ws://{addr}{CONTROL_PATH}").into_client_request().unwrap();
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

    let mut control = mux.open_stream().await.expect("open control stream");
    let hello = ControlRequest::Hello {
        protocol_version: PROTOCOL_VERSION,
        client_version: "0.1.0".to_owned(),
        tunnels: vec![TunnelSpec::Http {
            tunnel_key: "web".to_owned(),
            subdomain: Some("pubsub-demo".to_owned()),
            custom_domain: None,
            local_target: "127.0.0.1:3000".to_owned(),
            path_routes: Vec::new(),
            policy: Default::default(),
            replay_inbox: false,
        }],
        resume_token: None,
    };
    write_control_frame(&mut control, &hello).await.unwrap();

    let welcome: ControlEvent = read_control_frame(&mut control).await.unwrap();
    assert!(matches!(welcome, ControlEvent::Welcome { .. }));

    // Trigger ForceDisconnect command (as published over Redis Pub/Sub).
    apply_edge_command(
        &hub,
        EdgeCommand::ForceDisconnect {
            session_id: "00000000-0000-0000-0000-000000000011".to_owned(),
            reason: "Admin killed tunnel".to_owned(),
        },
    )
    .await;

    let event: ControlEvent = tokio::time::timeout(Duration::from_secs(2), read_control_frame(&mut control))
        .await
        .expect("should receive ForceDisconnect within 2s")
        .unwrap();

    match event {
        ControlEvent::ForceDisconnect {
            code,
            message,
            reconnect_allowed,
        } => {
            assert_eq!(code, DisconnectCode::AdminForceDisconnect);
            assert_eq!(message, "Admin killed tunnel");
            assert!(!reconnect_allowed);
        }
        other => panic!("expected ForceDisconnect, got {other:?}"),
    }

    server_handle.abort();
}
