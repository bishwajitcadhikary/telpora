use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_trait::async_trait;
use bytes::Bytes;
use futures_util::{Sink, Stream};
use http::header::{HOST, HeaderValue};
use telpora_edge::{
    AuthSessionRequest, ControlPlaneClient, EdgeConfig, EdgeError, OfflineCaptureResult, OfflineWebhookPayload,
    RejectPayload, SessionDisconnectReport, SessionGrant, SessionUsageDelta,
};
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::frame::{StreamKind, read_stream_header};
use telpora_protocol::mux::spawn_mux;
use telpora_protocol::policy::EdgePolicyConfig;
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct InboxMockControlPlane {
    mode: Mutex<CaptureMode>,
    captured: Mutex<Vec<OfflineWebhookPayload>>,
    inbox_replays: Mutex<Vec<(String, u32)>>,
}

#[derive(Clone)]
enum CaptureMode {
    Queued(String),
    PayloadTooLarge,
    NotEnabled,
}

impl InboxMockControlPlane {
    fn new(mode: CaptureMode) -> Self {
        Self {
            mode: Mutex::new(mode),
            captured: Mutex::new(Vec::new()),
            inbox_replays: Mutex::new(Vec::new()),
        }
    }
}

#[async_trait]
impl ControlPlaneClient for InboxMockControlPlane {
    fn mode_name(&self) -> &'static str {
        "inbox-mock"
    }

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        let mut assigned = Vec::new();
        for spec in req.tunnels {
            if let TunnelSpec::Http {
                tunnel_key,
                subdomain,
                local_target,
                ..
            } = spec
            {
                let sub = subdomain.unwrap_or_else(|| "hooks".to_owned());
                assigned.push(AssignedTunnel::Http {
                    tunnel_key,
                    subdomain: sub.clone(),
                    domain: "telpora.localhost".to_owned(),
                    public_url: format!("http://{sub}.telpora.localhost"),
                    local_target,
                });
            }
        }

        Ok(SessionGrant {
            session_id: uuid::Uuid::new_v4().to_string(),
            workspace_id: 1,
            user_id: 1,
            tunnels: assigned,
            max_session_seconds: None,
            grace_hold_seconds: 10,
            motd: None,
            skip_interstitial: true,
            requests_per_minute: None,
            max_payload_bytes: None,
            inbox_replays: self.inbox_replays.lock().await.clone(),
        })
    }

    async fn report_session_closed(&self, _report: SessionDisconnectReport) -> Result<(), EdgeError> {
        Ok(())
    }

    async fn report_usage_batch(&self, _deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError> {
        Ok(Vec::new())
    }

    async fn capture_offline_webhook(&self, payload: OfflineWebhookPayload) -> Result<OfflineCaptureResult, EdgeError> {
        self.captured.lock().await.push(payload);
        match self.mode.lock().await.clone() {
            CaptureMode::Queued(delivery_id) => Ok(OfflineCaptureResult::Queued { delivery_id }),
            CaptureMode::PayloadTooLarge => Ok(OfflineCaptureResult::PayloadTooLarge),
            CaptureMode::NotEnabled => Ok(OfflineCaptureResult::NotEnabled),
        }
    }
}

struct TungAdapter(WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Stream for TungAdapter {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        loop {
            match Pin::new(&mut self.0).poll_next(cx) {
                Poll::Ready(Some(Ok(TungMsg::Binary(b)))) => return Poll::Ready(Some(Ok(b))),
                Poll::Ready(Some(Ok(TungMsg::Close(_)))) => return Poll::Ready(None),
                Poll::Ready(Some(Ok(_))) => continue,
                Poll::Ready(Some(Err(e))) => return Poll::Ready(Some(Err(std::io::Error::other(e)))),
                Poll::Ready(None) => return Poll::Ready(None),
                Poll::Pending => return Poll::Pending,
            }
        }
    }
}

impl Sink<Bytes> for TungAdapter {
    type Error = std::io::Error;

    fn poll_ready(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.0).poll_ready(cx).map_err(std::io::Error::other)
    }

    fn start_send(mut self: Pin<&mut Self>, item: Bytes) -> Result<(), Self::Error> {
        Pin::new(&mut self.0)
            .start_send(TungMsg::Binary(item))
            .map_err(std::io::Error::other)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.0).poll_flush(cx).map_err(std::io::Error::other)
    }

    fn poll_close(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.0).poll_close(cx).map_err(std::io::Error::other)
    }
}

#[tokio::test]
async fn offline_capture_returns_202_with_headers_enforces_413_and_falls_through_when_disabled() {
    let delivery_id = uuid::Uuid::new_v4().to_string();
    let cp = Arc::new(InboxMockControlPlane::new(CaptureMode::Queued(delivery_id.clone())));

    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().unwrap(),
        ..Default::default()
    };
    let (addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp.clone()).await.unwrap();

    let client = reqwest::Client::new();

    // 1. Offline request when enabled -> 202 Accepted with required headers.
    let resp = client
        .post(format!("http://{addr}/webhooks/stripe?seq=1"))
        .header(HOST, "hooks.telpora.localhost")
        .body(r#"{"seq":1}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 202);
    assert_eq!(
        resp.headers().get("x-telpora-inbox").and_then(|v| v.to_str().ok()),
        Some("queued")
    );
    assert_eq!(
        resp.headers()
            .get("x-telpora-delivery-id")
            .and_then(|v| v.to_str().ok()),
        Some(delivery_id.as_str())
    );

    // 2. PayloadTooLarge -> 413.
    *cp.mode.lock().await = CaptureMode::PayloadTooLarge;
    let resp_413 = client
        .post(format!("http://{addr}/webhooks/stripe"))
        .header(HOST, "hooks.telpora.localhost")
        .body("too-large")
        .send()
        .await
        .unwrap();
    assert_eq!(resp_413.status(), 413);

    // 3. NotEnabled -> falls through to 404.
    *cp.mode.lock().await = CaptureMode::NotEnabled;
    let resp_404 = client
        .post(format!("http://{addr}/webhooks/stripe"))
        .header(HOST, "hooks.telpora.localhost")
        .body("offline")
        .send()
        .await
        .unwrap();
    assert_eq!(resp_404.status(), 404);

    edge_handle.abort();
}

#[tokio::test]
async fn edge_emits_inbox_replay_starting_guards_replay_headers_and_captures_during_grace_hold() {
    let grace_delivery_id = uuid::Uuid::new_v4().to_string();
    let cp = Arc::new(InboxMockControlPlane::new(CaptureMode::Queued(
        grace_delivery_id.clone(),
    )));
    *cp.inbox_replays.lock().await = vec![("primary".to_owned(), 3)];

    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().unwrap(),
        grace_hold_duration: Duration::from_secs(10),
        ..Default::default()
    };
    let (addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp.clone()).await.unwrap();

    // Connect a mock CLI over WSS+Yamux.
    let mut ws_req = format!("ws://{addr}{CONTROL_PATH}").into_client_request().unwrap();
    ws_req
        .headers_mut()
        .insert("authorization", HeaderValue::from_static("Bearer test-tok"));
    ws_req
        .headers_mut()
        .insert(HEADER_PROTOCOL, HeaderValue::from_static("1"));
    ws_req
        .headers_mut()
        .insert(HEADER_CLIENT_VERSION, HeaderValue::from_static("0.1.0"));

    let (ws, _) = connect_async(ws_req).await.unwrap();
    let (mux, mut incoming) = spawn_mux(WsByteStream::new(TungAdapter(ws)), yamux::Mode::Client);
    let mut ctrl = mux.open_stream().await.unwrap();

    write_control_frame(
        &mut ctrl,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0".to_owned(),
            resume_token: None,
            tunnels: vec![TunnelSpec::Http {
                tunnel_key: "primary".to_owned(),
                subdomain: Some("hooks".to_owned()),
                custom_domain: None,
                local_target: "127.0.0.1:3000".to_owned(),
                path_routes: Vec::new(),
                policy: EdgePolicyConfig::default(),
                replay_inbox: true,
            }],
        },
    )
    .await
    .unwrap();

    let welcome: ControlEvent = read_control_frame(&mut ctrl).await.unwrap();
    assert!(matches!(welcome, ControlEvent::Welcome { .. }));

    let replay_event: ControlEvent = read_control_frame(&mut ctrl).await.unwrap();
    assert!(matches!(
        replay_event,
        ControlEvent::InboxReplayStarting {
            ref tunnel_key,
            queued_count: 3
        } if tunnel_key == "primary"
    ));

    // Spawn stream inspector that records StreamOpenHeader and returns 200 OK.
    type ObservedReplay = (bool, Option<String>);
    let observed_kinds: Arc<Mutex<Vec<ObservedReplay>>> = Arc::new(Mutex::new(Vec::new()));
    let observed_clone = Arc::clone(&observed_kinds);
    let stream_task = tokio::spawn(async move {
        while let Some(mut stream) = incoming.accept().await {
            let observed = Arc::clone(&observed_clone);
            tokio::spawn(async move {
                let header = read_stream_header(&mut stream).await.unwrap();
                if let StreamKind::Http {
                    is_inbox_replay,
                    inbox_delivery_id,
                    ..
                } = header.kind
                {
                    observed.lock().await.push((is_inbox_replay, inbox_delivery_id));
                }
                let mut buf = [0_u8; 2048];
                let _ = stream.read(&mut buf).await;
                let _ = stream
                    .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
                    .await;
                let _ = stream.shutdown().await;
            });
        }
    });

    let client = reqwest::Client::new();

    // 1. Spoofed replay header from an external client behind proxy (X-Forwarded-For: 203.0.113.42) MUST NOT be trusted.
    let spoof_resp = client
        .post(format!("http://{addr}/webhooks/stripe"))
        .header(HOST, "hooks.telpora.localhost")
        .header("x-forwarded-for", "203.0.113.42")
        .header("x-telpora-inbox-replay", "1")
        .header("x-telpora-delivery-id", "spoofed-id")
        .body("spoof")
        .send()
        .await
        .unwrap();
    assert_eq!(spoof_resp.status(), 200);

    // 2. Trusted loopback replay (no untrusted XFF) MUST be trusted and preserve delivery ID.
    let real_id = uuid::Uuid::new_v4().to_string();
    let replay_resp = client
        .post(format!("http://{addr}/webhooks/stripe"))
        .header(HOST, "hooks.telpora.localhost")
        .header("x-telpora-inbox-replay", "1")
        .header("x-telpora-delivery-id", &real_id)
        .body("real-replay")
        .send()
        .await
        .unwrap();
    assert_eq!(replay_resp.status(), 200);

    let kinds = observed_kinds.lock().await.clone();
    assert_eq!(kinds, vec![(false, None), (true, Some(real_id))]);

    // 3. Abrupt disconnect enters GraceHold -> incoming webhook is still captured with 202!
    stream_task.abort();
    mux.close().await;
    tokio::time::sleep(Duration::from_millis(80)).await;

    let grace_resp = client
        .post(format!("http://{addr}/webhooks/stripe"))
        .header(HOST, "hooks.telpora.localhost")
        .body("during-grace")
        .send()
        .await
        .unwrap();
    assert_eq!(grace_resp.status(), 202);
    assert_eq!(
        grace_resp
            .headers()
            .get("x-telpora-delivery-id")
            .and_then(|v| v.to_str().ok()),
        Some(grace_delivery_id.as_str())
    );

    // 4. When Inbox is NOT enabled during GraceHold, edge falls through to 503 Service Unavailable.
    *cp.mode.lock().await = CaptureMode::NotEnabled;
    let grace_503 = client
        .post(format!("http://{addr}/webhooks/stripe"))
        .header(HOST, "hooks.telpora.localhost")
        .body("during-grace-disabled")
        .send()
        .await
        .unwrap();
    assert_eq!(grace_503.status(), 503);

    edge_handle.abort();
}
