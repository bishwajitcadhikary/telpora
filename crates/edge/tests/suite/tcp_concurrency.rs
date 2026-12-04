use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_trait::async_trait;
use bytes::Bytes;
use futures_util::{Sink, Stream};
use http::header::HeaderValue;
use telpora_edge::{
    AuthSessionRequest, ControlPlaneClient, EdgeConfig, EdgeError, RejectPayload, SessionDisconnectReport,
    SessionGrant, SessionUsageDelta,
};
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::frame::{StreamKind, read_stream_header};
use telpora_protocol::mux::{MuxHandle, MuxStream, spawn_mux};
use telpora_protocol::policy::TcpPolicyConfig;
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct TcpMockControlPlane {
    assigned_port: u16,
    disconnects: Mutex<Vec<SessionDisconnectReport>>,
}

#[async_trait]
impl ControlPlaneClient for TcpMockControlPlane {
    fn mode_name(&self) -> &'static str {
        "mock-tcp"
    }

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        let mut assigned = Vec::new();
        for spec in req.tunnels {
            if let TunnelSpec::Tcp {
                tunnel_key,
                local_target,
                ..
            } = spec
            {
                assigned.push(AssignedTunnel::Tcp {
                    tunnel_key,
                    port: self.assigned_port,
                    public_addr: format!("127.0.0.1:{}", self.assigned_port),
                    local_target,
                });
            }
        }

        Ok(SessionGrant {
            session_id: "00000000-0000-4000-8000-000000000004".to_owned(),
            workspace_id: 1,
            user_id: 1,
            tunnels: assigned,
            max_session_seconds: None,
            grace_hold_seconds: 5,
            motd: None,
            skip_interstitial: true,
            requests_per_minute: None,
            max_payload_bytes: None,
            inbox_replays: Vec::new(),
        })
    }

    async fn report_session_closed(&self, report: SessionDisconnectReport) -> Result<(), EdgeError> {
        self.disconnects.lock().await.push(report);
        Ok(())
    }

    async fn report_usage_batch(&self, _deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError> {
        Ok(Vec::new())
    }
}

struct TungsteniteAdapter(WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Stream for TungsteniteAdapter {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        loop {
            match Pin::new(&mut self.0).poll_next(cx) {
                Poll::Ready(Some(Ok(TungMsg::Binary(bytes)))) => return Poll::Ready(Some(Ok(bytes))),
                Poll::Ready(Some(Ok(TungMsg::Close(_)))) => return Poll::Ready(None),
                Poll::Ready(Some(Ok(_))) => continue,
                Poll::Ready(Some(Err(err))) => {
                    return Poll::Ready(Some(Err(std::io::Error::other(err))));
                }
                Poll::Ready(None) => return Poll::Ready(None),
                Poll::Pending => return Poll::Pending,
            }
        }
    }
}

impl Sink<Bytes> for TungsteniteAdapter {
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

async fn pick_free_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    listener.local_addr().expect("addr").port()
}

async fn spawn_tcp_echo_server() -> (SocketAddr, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind echo");
    let addr = listener.local_addr().expect("echo addr");
    let handle = tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut buf = [0_u8; 4096];
                while let Ok(n) = socket.read(&mut buf).await {
                    if n == 0 {
                        break;
                    }
                    if socket.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                }
            });
        }
    });
    (addr, handle)
}

async fn connect_tcp_client(
    edge_addr: SocketAddr,
    echo_addr: SocketAddr,
    policy: TcpPolicyConfig,
    resume_token: Option<String>,
) -> (MuxHandle, MuxStream, String, tokio::task::JoinHandle<()>) {
    let mut req = format!("ws://{edge_addr}{CONTROL_PATH}")
        .into_client_request()
        .expect("ws req");
    req.headers_mut()
        .insert("authorization", HeaderValue::from_static("Bearer tlp_live_tcp"));
    req.headers_mut().insert(
        HEADER_PROTOCOL,
        HeaderValue::from_str(&PROTOCOL_VERSION.to_string()).expect("proto"),
    );
    req.headers_mut()
        .insert(HEADER_CLIENT_VERSION, HeaderValue::from_static("0.1.0"));

    let (ws, _) = connect_async(req).await.expect("connect edge");
    let (mux, mut incoming) = spawn_mux(WsByteStream::new(TungsteniteAdapter(ws)), yamux::Mode::Client);
    let mut control = mux.open_stream().await.expect("control stream");

    write_control_frame(
        &mut control,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0".to_owned(),
            resume_token,
            tunnels: vec![TunnelSpec::Tcp {
                tunnel_key: "primary-tcp".to_owned(),
                requested_port: None,
                local_target: echo_addr.to_string(),
                policy,
            }],
        },
    )
    .await
    .expect("hello");

    let welcome: ControlEvent = read_control_frame(&mut control).await.expect("welcome");
    let issued_resume = match welcome {
        ControlEvent::Welcome { resume_token, .. } => resume_token,
        other => panic!("expected Welcome, got {other:?}"),
    };

    let forward_task = tokio::spawn(async move {
        while let Some(mut stream) = incoming.accept().await {
            tokio::spawn(async move {
                let Ok(header) = read_stream_header(&mut stream).await else {
                    return;
                };
                if matches!(header.kind, StreamKind::Tcp { .. })
                    && let Ok(mut local) = TcpStream::connect(echo_addr).await
                {
                    let _ = tokio::io::copy_bidirectional(&mut stream, &mut local).await;
                }
            });
        }
    });

    (mux, control, issued_resume, forward_task)
}

#[tokio::test]
async fn twenty_five_concurrent_tcp_streams_preserve_payloads_and_meter_bytes() {
    let (echo_addr, echo_handle) = spawn_tcp_echo_server().await;
    let tcp_port = pick_free_port().await;

    let cp = Arc::new(TcpMockControlPlane {
        assigned_port: tcp_port,
        disconnects: Mutex::new(Vec::new()),
    });
    let config = EdgeConfig {
        listen_addr: SocketAddr::from(([127, 0, 0, 1], 0)),
        grace_hold_duration: Duration::from_secs(5),
        tcp_bind_host: "127.0.0.1".to_owned(),
        ..EdgeConfig::default()
    };

    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(config, cp.clone()).await.expect("edge");
    let (mux, control, resume_token, forward_task) =
        connect_tcp_client(edge_addr, echo_addr, TcpPolicyConfig::default(), None).await;

    // Spawn 25 parallel TCP clients sending distinct 16 KiB payloads simultaneously.
    const STREAM_COUNT: usize = 25;
    const PAYLOAD_SIZE: usize = 16 * 1024;

    let mut handles = Vec::with_capacity(STREAM_COUNT);
    for idx in 0..STREAM_COUNT {
        handles.push(tokio::spawn(async move {
            let mut stream = TcpStream::connect(("127.0.0.1", tcp_port))
                .await
                .expect("connect public tcp port");
            let pattern = b'A' + (idx % 26) as u8;
            let payload = vec![pattern; PAYLOAD_SIZE];
            stream.write_all(&payload).await.expect("write payload");
            stream.shutdown().await.expect("shutdown write half");

            let mut received = Vec::with_capacity(PAYLOAD_SIZE);
            stream.read_to_end(&mut received).await.expect("read echo");
            assert_eq!(received.len(), PAYLOAD_SIZE);
            assert!(
                received.iter().all(|&b| b == pattern),
                "cross-talk detected on stream {idx}"
            );
        }));
    }

    for h in handles {
        h.await.expect("tcp client task succeeded");
    }

    // Force drop + resume on the exact same TCP port.
    forward_task.abort();
    mux.close().await;
    drop(control);
    tokio::time::sleep(Duration::from_millis(80)).await;

    let (resumed_mux, mut resumed_control, _, resumed_forward) =
        connect_tcp_client(edge_addr, echo_addr, TcpPolicyConfig::default(), Some(resume_token)).await;

    let mut check_stream = TcpStream::connect(("127.0.0.1", tcp_port))
        .await
        .expect("connect after resume");
    check_stream.write_all(b"after-resume").await.expect("write");
    check_stream.shutdown().await.expect("shutdown");
    let mut reply = Vec::new();
    check_stream.read_to_end(&mut reply).await.expect("read");
    assert_eq!(reply, b"after-resume");

    // Graceful close and verify metered bytes & connection count.
    write_control_frame(
        &mut resumed_control,
        &ControlRequest::GracefulClose {
            reason: "client_sigint".to_owned(),
        },
    )
    .await
    .expect("graceful close");
    tokio::time::sleep(Duration::from_millis(120)).await;

    let disconnects = cp.disconnects.lock().await;
    assert_eq!(disconnects.len(), 1);
    assert!(disconnects[0].request_count > STREAM_COUNT as u64);
    assert!(disconnects[0].bytes_in >= (STREAM_COUNT * PAYLOAD_SIZE) as u64);
    assert!(disconnects[0].bytes_out >= (STREAM_COUNT * PAYLOAD_SIZE) as u64);

    resumed_forward.abort();
    resumed_mux.close().await;
    edge_handle.abort();
    echo_handle.abort();
}

#[tokio::test]
async fn tcp_cidr_policy_rejects_denied_peer_ip() {
    let (echo_addr, echo_handle) = spawn_tcp_echo_server().await;
    let tcp_port = pick_free_port().await;

    let cp = Arc::new(TcpMockControlPlane {
        assigned_port: tcp_port,
        disconnects: Mutex::new(Vec::new()),
    });
    let config = EdgeConfig {
        listen_addr: SocketAddr::from(([127, 0, 0, 1], 0)),
        tcp_bind_host: "127.0.0.1".to_owned(),
        ..EdgeConfig::default()
    };

    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(config, cp).await.expect("edge");
    let policy = TcpPolicyConfig {
        allow_cidrs: Vec::new(),
        deny_cidrs: vec!["127.0.0.1/32".to_owned()],
    };
    let (mux, _control, _, forward_task) = connect_tcp_client(edge_addr, echo_addr, policy, None).await;

    let mut stream = TcpStream::connect(("127.0.0.1", tcp_port)).await.expect("tcp connect");
    let _ = stream.write_all(b"blocked-hello").await;
    let mut buf = Vec::new();
    let _ = stream.read_to_end(&mut buf).await;
    assert!(buf.is_empty(), "denied peer IP must not receive proxied bytes");

    forward_task.abort();
    mux.close().await;
    edge_handle.abort();
    echo_handle.abort();
}
