use std::convert::Infallible;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_trait::async_trait;
use axum::Router;
use axum::extract::ws::{Message as AxumWsMsg, WebSocketUpgrade};
use axum::response::IntoResponse;
use axum::response::sse::{Event, Sse};
use axum::routing::{get, post};
use bytes::Bytes;
use futures_util::{Sink, SinkExt, Stream, StreamExt};
use http::header::{CONNECTION, HOST, HeaderValue, UPGRADE};
use http::{Request, Response, StatusCode};
use http_body_util::BodyExt;
use http_body_util::combinators::BoxBody;
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::rt::TokioIo;
use telpora_edge::{
    AuthSessionRequest, ControlPlaneClient, EdgeConfig, EdgeError, RejectPayload, SessionDisconnectReport,
    SessionGrant, SessionUsageDelta,
};
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, RejectCode, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::frame::{StreamKind, read_stream_header};
use telpora_protocol::mux::{MuxHandle, MuxStream, spawn_mux};
use telpora_protocol::policy::EdgePolicyConfig;
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct MockControlPlane {
    disconnects: Mutex<Vec<SessionDisconnectReport>>,
}

impl MockControlPlane {
    fn new() -> Self {
        Self {
            disconnects: Mutex::new(Vec::new()),
        }
    }
}

#[async_trait]
impl ControlPlaneClient for MockControlPlane {
    fn mode_name(&self) -> &'static str {
        "mock"
    }

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        if req.bearer_token != "tlp_live_e2e_valid" {
            return Err(RejectPayload {
                code: RejectCode::InvalidToken,
                message: "invalid token".to_owned(),
                retry_after_seconds: None,
                upgrade_url: None,
            });
        }

        let mut assigned = Vec::new();
        for spec in req.tunnels {
            if let TunnelSpec::Http {
                tunnel_key,
                subdomain,
                local_target,
                ..
            } = spec
            {
                let sub = subdomain.unwrap_or_else(|| "demo".to_owned());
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
            session_id: "00000000-0000-4000-8000-000000000001".to_owned(),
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
                Poll::Ready(Some(Ok(TungMsg::Binary(bytes)))) => {
                    return Poll::Ready(Some(Ok(bytes)));
                }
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

async fn spawn_local_upstream() -> (SocketAddr, tokio::task::JoinHandle<()>) {
    let app = Router::new()
        .route(
            "/ping/{n}",
            get(|axum::extract::Path(n): axum::extract::Path<u32>| async move { format!("pong-{n}") }),
        )
        .route("/echo", post(|body: Bytes| async move { body }))
        .route(
            "/sse",
            get(|| async move {
                let stream = futures_util::stream::unfold(1_u32, |step| async move {
                    if step > 3 {
                        return None;
                    }
                    if step > 1 {
                        tokio::time::sleep(Duration::from_millis(60)).await;
                    }
                    let event = Event::default().data(format!("chunk-{step}"));
                    Some((Ok::<_, Infallible>(event), step + 1))
                });
                Sse::new(stream)
            }),
        )
        .route(
            "/ws",
            get(|ws: WebSocketUpgrade| async move {
                ws.on_upgrade(|mut socket| async move {
                    while let Some(Ok(msg)) = socket.recv().await {
                        match msg {
                            AxumWsMsg::Text(text) => {
                                let _ = socket.send(AxumWsMsg::Text(format!("echo:{text}").into())).await;
                            }
                            AxumWsMsg::Close(_) => break,
                            _ => {}
                        }
                    }
                })
                .into_response()
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind upstream");
    let addr = listener.local_addr().expect("upstream addr");
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (addr, handle)
}

async fn forward_stream(mut stream: MuxStream, upstream_addr: SocketAddr) {
    let Ok(header) = read_stream_header(&mut stream).await else {
        return;
    };
    if !matches!(header.kind, StreamKind::Http { .. } | StreamKind::WebSocket { .. }) {
        return;
    }

    let service = service_fn(move |mut req: Request<Incoming>| async move {
        let is_ws = req
            .headers()
            .get(UPGRADE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.eq_ignore_ascii_case("websocket"))
            && req
                .headers()
                .get(CONNECTION)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.to_ascii_lowercase().contains("upgrade"));

        let mut inbound_upgrade = if is_ws {
            Some(hyper::upgrade::on(&mut req))
        } else {
            None
        };

        req.headers_mut()
            .insert(HOST, HeaderValue::from_str(&upstream_addr.to_string()).expect("host"));

        let tcp = TcpStream::connect(upstream_addr).await.expect("connect upstream");
        let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
            .await
            .expect("upstream handshake");
        tokio::spawn(async move {
            let _ = conn.with_upgrades().await;
        });

        let mut resp = sender.send_request(req).await.expect("upstream send");
        if resp.status() == StatusCode::SWITCHING_PROTOCOLS
            && let Some(edge_upgrade) = inbound_upgrade.take()
        {
            let local_upgrade = hyper::upgrade::on(&mut resp);
            tokio::spawn(async move {
                if let Ok((a, b)) = tokio::try_join!(edge_upgrade, local_upgrade) {
                    let mut a = TokioIo::new(a);
                    let mut b = TokioIo::new(b);
                    let _ = tokio::io::copy_bidirectional(&mut a, &mut b).await;
                }
            });
        }

        let (parts, body) = resp.into_parts();
        let boxed: BoxBody<Bytes, hyper::Error> = body.boxed();
        Ok::<_, Infallible>(Response::from_parts(parts, boxed))
    });

    let _ = hyper::server::conn::http1::Builder::new()
        .keep_alive(false)
        .serve_connection(TokioIo::new(stream), service)
        .with_upgrades()
        .await;
}

struct ConnectedClient {
    mux: MuxHandle,
    control: MuxStream,
    resume_token: String,
    forward_task: tokio::task::JoinHandle<()>,
}

async fn connect_tunnel_client(
    edge_addr: SocketAddr,
    upstream_addr: SocketAddr,
    subdomain: &str,
    resume_token: Option<String>,
) -> ConnectedClient {
    let url = format!("ws://{edge_addr}{CONTROL_PATH}");
    let mut req = url.into_client_request().expect("ws request");
    req.headers_mut()
        .insert("authorization", HeaderValue::from_static("Bearer tlp_live_e2e_valid"));
    req.headers_mut().insert(
        HEADER_PROTOCOL,
        HeaderValue::from_str(&PROTOCOL_VERSION.to_string()).expect("proto"),
    );
    req.headers_mut()
        .insert(HEADER_CLIENT_VERSION, HeaderValue::from_static("0.1.0"));

    let (ws, _) = connect_async(req).await.expect("connect edge ws");
    let (mux, mut incoming) = spawn_mux(WsByteStream::new(TungsteniteAdapter(ws)), yamux::Mode::Client);
    let mut control = mux.open_stream().await.expect("open control stream");

    write_control_frame(
        &mut control,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0".to_owned(),
            resume_token,
            tunnels: vec![TunnelSpec::Http {
                tunnel_key: "primary".to_owned(),
                subdomain: Some(subdomain.to_owned()),
                custom_domain: None,
                local_target: format!("http://{upstream_addr}"),
                path_routes: Vec::new(),
                policy: EdgePolicyConfig::default(),
                replay_inbox: false,
            }],
        },
    )
    .await
    .expect("send hello");

    let event: ControlEvent = read_control_frame(&mut control).await.expect("read welcome");
    let issued_resume = match event {
        ControlEvent::Welcome { resume_token, .. } => resume_token,
        other => panic!("expected Welcome, got {other:?}"),
    };

    let forward_task = tokio::spawn(async move {
        while let Some(stream) = incoming.accept().await {
            tokio::spawn(forward_stream(stream, upstream_addr));
        }
    });

    ConnectedClient {
        mux,
        control,
        resume_token: issued_resume,
        forward_task,
    }
}

#[tokio::test]
async fn multiplexed_http_streaming_sse_websocket_grace_hold_and_graceful_close() {
    let (upstream_addr, upstream_handle) = spawn_local_upstream().await;
    let control_plane = Arc::new(MockControlPlane::new());
    let config = EdgeConfig {
        listen_addr: SocketAddr::from(([127, 0, 0, 1], 0)),
        grace_hold_duration: Duration::from_secs(5),
        ..EdgeConfig::default()
    };

    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(config, control_plane.clone())
        .await
        .expect("start edge");

    let client = connect_tunnel_client(edge_addr, upstream_addr, "demo", None).await;
    let http = reqwest::Client::new();

    // 1. 50 concurrent HTTP requests over a single WSS + Yamux connection.
    let mut handles = Vec::with_capacity(50);
    for idx in 0..50_u32 {
        let http = http.clone();
        handles.push(tokio::spawn(async move {
            let resp = http
                .get(format!("http://{edge_addr}/ping/{idx}"))
                .header(HOST, "demo.telpora.localhost")
                .send()
                .await
                .expect("http request");
            assert_eq!(resp.status(), StatusCode::OK);
            assert!(resp.headers().get("content-type").is_some());
            assert_eq!(resp.text().await.expect("body"), format!("pong-{idx}"));
        }));
    }
    for h in handles {
        h.await.expect("concurrent request succeeded");
    }

    // 2. Large streaming body upload/download (512 KiB).
    let payload = vec![b'A'; 512 * 1024];
    let echo_resp = http
        .post(format!("http://{edge_addr}/echo"))
        .header(HOST, "demo.telpora.localhost")
        .body(payload.clone())
        .send()
        .await
        .expect("echo request");
    assert_eq!(echo_resp.status(), StatusCode::OK);
    assert_eq!(echo_resp.bytes().await.expect("echo bytes").len(), payload.len());

    // 3. Unbuffered SSE chunks streamed incrementally.
    let mut sse_resp = http
        .get(format!("http://{edge_addr}/sse"))
        .header(HOST, "demo.telpora.localhost")
        .send()
        .await
        .expect("sse request");
    assert_eq!(sse_resp.status(), StatusCode::OK);
    let mut collected = String::new();
    let mut chunk_count = 0_u32;
    while let Some(chunk) = sse_resp.chunk().await.expect("sse chunk") {
        chunk_count += 1;
        collected.push_str(&String::from_utf8_lossy(&chunk));
    }
    assert!(
        chunk_count >= 2,
        "SSE should stream incrementally, got {chunk_count} chunk(s)"
    );
    assert!(collected.contains("chunk-1") && collected.contains("chunk-3"));

    // 4. Full-duplex WebSocket (101 Switching Protocols) bidirectional echo.
    let mut ws_req = format!("ws://{edge_addr}/ws").into_client_request().expect("ws req");
    ws_req
        .headers_mut()
        .insert(HOST, HeaderValue::from_static("demo.telpora.localhost"));
    let (mut visitor_ws, ws_resp) = connect_async(ws_req).await.expect("visitor ws upgrade");
    assert_eq!(ws_resp.status(), StatusCode::SWITCHING_PROTOCOLS);
    visitor_ws
        .send(TungMsg::Text("hello-telpora".into()))
        .await
        .expect("ws send");
    let reply = visitor_ws.next().await.expect("ws reply").expect("ws ok");
    assert_eq!(reply, TungMsg::Text("echo:hello-telpora".into()));
    let _ = visitor_ws.close(None).await;

    // 5. Forced unexpected disconnect -> 503 GraceHold -> resume_token reconnect reclaims URL.
    let saved_resume_token = client.resume_token.clone();
    client.forward_task.abort();
    client.mux.close().await;
    drop(client.control);

    // Give the edge a brief moment to transition the session into GraceHold.
    tokio::time::sleep(Duration::from_millis(80)).await;

    let during_grace = http
        .get(format!("http://{edge_addr}/ping/99"))
        .header(HOST, "demo.telpora.localhost")
        .send()
        .await
        .expect("grace hold request");
    assert_eq!(during_grace.status(), StatusCode::SERVICE_UNAVAILABLE);

    // Reconnect using the saved resume_token and verify identical URL works again.
    let mut resumed = connect_tunnel_client(edge_addr, upstream_addr, "demo", Some(saved_resume_token)).await;
    let after_resume = http
        .get(format!("http://{edge_addr}/ping/100"))
        .header(HOST, "demo.telpora.localhost")
        .send()
        .await
        .expect("resumed request");
    assert_eq!(after_resume.status(), StatusCode::OK);
    assert_eq!(after_resume.text().await.expect("resumed body"), "pong-100");

    // 6. GracefulClose -> immediate 404 release + report_session_closed callback.
    write_control_frame(
        &mut resumed.control,
        &ControlRequest::GracefulClose {
            reason: "client_sigint".to_owned(),
        },
    )
    .await
    .expect("send graceful close");

    tokio::time::sleep(Duration::from_millis(80)).await;

    let after_close = http
        .get(format!("http://{edge_addr}/ping/101"))
        .header(HOST, "demo.telpora.localhost")
        .send()
        .await
        .expect("post-close request");
    assert_eq!(after_close.status(), StatusCode::NOT_FOUND);

    let disconnects = control_plane.disconnects.lock().await;
    assert_eq!(disconnects.len(), 1);
    assert_eq!(disconnects[0].reason, "client_sigint");
    assert!(
        disconnects[0].bytes_in >= 512 * 1024,
        "expected HTTP bytes_in >= 512 KiB, got {}",
        disconnects[0].bytes_in
    );
    assert!(
        disconnects[0].bytes_out >= 512 * 1024,
        "expected HTTP bytes_out >= 512 KiB, got {}",
        disconnects[0].bytes_out
    );

    resumed.forward_task.abort();
    resumed.mux.close().await;
    edge_handle.abort();
    upstream_handle.abort();
}
