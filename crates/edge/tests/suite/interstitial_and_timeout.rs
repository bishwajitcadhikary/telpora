use std::convert::Infallible;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_trait::async_trait;
use axum::Router;
use axum::routing::get;
use bytes::Bytes;
use futures_util::{Sink, Stream};
use http::header::{ACCEPT, COOKIE, HOST, HeaderValue, LOCATION, SET_COOKIE};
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
    AssignedTunnel, ControlEvent, ControlRequest, DisconnectCode, TunnelSpec, read_control_frame, write_control_frame,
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

struct PolicyMockControlPlane {
    skip_interstitial: bool,
    max_session_seconds: Option<u64>,
    disconnects: Mutex<Vec<SessionDisconnectReport>>,
}

#[async_trait]
impl ControlPlaneClient for PolicyMockControlPlane {
    fn mode_name(&self) -> &'static str {
        "mock"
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
                let sub = subdomain.unwrap_or_else(|| "free-site".to_owned());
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
            session_id: "00000000-0000-4000-8000-000000000003".to_owned(),
            workspace_id: 1,
            user_id: 1,
            tunnels: assigned,
            max_session_seconds: self.max_session_seconds,
            grace_hold_seconds: 5,
            motd: None,
            skip_interstitial: self.skip_interstitial,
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

    async fn fetch_custom_error_page(&self, host: &str) -> Result<Option<String>, EdgeError> {
        if host == "demo.mybrand.example.com" {
            Ok(Some("<h1>demo on mybrand is offline</h1>".to_owned()))
        } else {
            Ok(None)
        }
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

async fn spawn_upstream() -> (SocketAddr, tokio::task::JoinHandle<()>) {
    let app = Router::new().route("/hello", get(|| async { "upstream-ok" }));
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("addr");
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (addr, handle)
}

async fn forward_stream(mut stream: MuxStream, upstream_addr: SocketAddr) {
    let Ok(header) = read_stream_header(&mut stream).await else {
        return;
    };
    if !matches!(header.kind, StreamKind::Http { .. }) {
        return;
    }

    let service = service_fn(move |mut req: Request<Incoming>| async move {
        req.headers_mut()
            .insert(HOST, HeaderValue::from_str(&upstream_addr.to_string()).expect("host"));
        let tcp = TcpStream::connect(upstream_addr).await.expect("connect");
        let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
            .await
            .expect("handshake");
        tokio::spawn(async move {
            let _ = conn.await;
        });
        let resp = sender.send_request(req).await.expect("send");
        let (parts, body) = resp.into_parts();
        let boxed: BoxBody<Bytes, hyper::Error> = body.boxed();
        Ok::<_, Infallible>(Response::from_parts(parts, boxed))
    });

    let _ = hyper::server::conn::http1::Builder::new()
        .keep_alive(false)
        .serve_connection(TokioIo::new(stream), service)
        .await;
}

async fn connect_client(
    edge_addr: SocketAddr,
    upstream_addr: SocketAddr,
    subdomain: &str,
) -> (MuxHandle, MuxStream, tokio::task::JoinHandle<()>) {
    let mut req = format!("ws://{edge_addr}{CONTROL_PATH}")
        .into_client_request()
        .expect("ws req");
    req.headers_mut()
        .insert("authorization", HeaderValue::from_static("Bearer tlp_live_test"));
    req.headers_mut().insert(
        HEADER_PROTOCOL,
        HeaderValue::from_str(&PROTOCOL_VERSION.to_string()).expect("proto"),
    );
    req.headers_mut()
        .insert(HEADER_CLIENT_VERSION, HeaderValue::from_static("0.1.0"));

    let (ws, _) = connect_async(req).await.expect("connect");
    let (mux, mut incoming) = spawn_mux(WsByteStream::new(TungsteniteAdapter(ws)), yamux::Mode::Client);
    let mut control = mux.open_stream().await.expect("control");

    write_control_frame(
        &mut control,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0".to_owned(),
            resume_token: None,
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
    .expect("hello");

    let welcome: ControlEvent = read_control_frame(&mut control).await.expect("welcome");
    assert!(matches!(welcome, ControlEvent::Welcome { .. }));

    let forward_task = tokio::spawn(async move {
        while let Some(stream) = incoming.accept().await {
            tokio::spawn(forward_stream(stream, upstream_addr));
        }
    });

    (mux, control, forward_task)
}

#[tokio::test]
async fn free_tier_interstitial_cookie_header_bypass_and_branded_404() {
    let (upstream_addr, upstream_handle) = spawn_upstream().await;
    let cp = Arc::new(PolicyMockControlPlane {
        skip_interstitial: false,
        max_session_seconds: None,
        disconnects: Mutex::new(Vec::new()),
    });
    let config = EdgeConfig {
        listen_addr: SocketAddr::from(([127, 0, 0, 1], 0)),
        interstitial_secret: "test-interstitial-hmac-secret".to_owned(),
        ..EdgeConfig::default()
    };

    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(config, cp).await.expect("edge");
    let http = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("client");

    // Branded HTML 404 for browsers when no tunnel is active.
    let missing_html = http
        .get(format!("http://{edge_addr}/"))
        .header(HOST, "missing.telpora.localhost")
        .header(ACCEPT, "text/html")
        .send()
        .await
        .expect("404 req");
    assert_eq!(missing_html.status(), StatusCode::NOT_FOUND);
    assert!(missing_html.text().await.expect("404 body").contains("TUNNEL OFFLINE"));

    // Custom domain offline 404 HTML is rendered for browser HTML requests.
    let custom_404 = http
        .get(format!("http://{edge_addr}/"))
        .header(HOST, "demo.mybrand.example.com")
        .header(ACCEPT, "text/html")
        .send()
        .await
        .expect("custom 404 req");
    assert_eq!(custom_404.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        custom_404.text().await.expect("custom 404 body"),
        "<h1>demo on mybrand is offline</h1>"
    );

    let (mux, _control, forward_task) = connect_client(edge_addr, upstream_addr, "free-demo").await;

    // 1. Browser HTML GET receives interstitial page.
    let browser_resp = http
        .get(format!("http://{edge_addr}/hello"))
        .header(HOST, "free-demo.telpora.localhost")
        .header(ACCEPT, "text/html,application/xhtml+xml")
        .send()
        .await
        .expect("browser req");
    assert_eq!(browser_resp.status(), StatusCode::OK);
    let html = browser_resp.text().await.expect("html");
    assert!(html.contains("Telpora Tunnel Warning"));
    assert!(html.contains("free-demo.telpora.localhost"));

    // 2. Non-HTML API/curl client bypasses interstitial directly.
    let api_resp = http
        .get(format!("http://{edge_addr}/hello"))
        .header(HOST, "free-demo.telpora.localhost")
        .header(ACCEPT, "application/json")
        .send()
        .await
        .expect("api req");
    assert_eq!(api_resp.status(), StatusCode::OK);
    assert_eq!(api_resp.text().await.expect("api body"), "upstream-ok");

    // 3. Browser with X-Telpora-Skip-Warning header bypasses interstitial.
    let header_bypass = http
        .get(format!("http://{edge_addr}/hello"))
        .header(HOST, "free-demo.telpora.localhost")
        .header(ACCEPT, "text/html")
        .header("x-telpora-skip-warning", "1")
        .send()
        .await
        .expect("header bypass");
    assert_eq!(header_bypass.text().await.expect("body"), "upstream-ok");

    // 4. POST continue sets signed cookie and redirects back; subsequent browser GET passes through.
    let continue_resp = http
        .post(format!("http://{edge_addr}/__telpora/interstitial/continue"))
        .header(HOST, "free-demo.telpora.localhost")
        .header("content-type", "application/x-www-form-urlencoded")
        .body("redirect=%2Fhello")
        .send()
        .await
        .expect("continue post");
    assert_eq!(continue_resp.status(), StatusCode::SEE_OTHER);
    assert_eq!(
        continue_resp.headers().get(LOCATION).and_then(|v| v.to_str().ok()),
        Some("/hello")
    );
    let set_cookie = continue_resp
        .headers()
        .get(SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .expect("set-cookie header")
        .to_owned();
    let cookie_pair = set_cookie.split(';').next().expect("cookie pair");

    let after_cookie = http
        .get(format!("http://{edge_addr}/hello"))
        .header(HOST, "free-demo.telpora.localhost")
        .header(ACCEPT, "text/html")
        .header(COOKIE, cookie_pair)
        .send()
        .await
        .expect("cookie req");
    assert_eq!(after_cookie.status(), StatusCode::OK);
    assert_eq!(after_cookie.text().await.expect("body"), "upstream-ok");

    forward_task.abort();
    mux.close().await;
    edge_handle.abort();
    upstream_handle.abort();
}

#[tokio::test]
async fn max_session_seconds_forces_disconnect_and_reports_session_timeout() {
    let (upstream_addr, upstream_handle) = spawn_upstream().await;
    let cp = Arc::new(PolicyMockControlPlane {
        skip_interstitial: true,
        max_session_seconds: Some(1),
        disconnects: Mutex::new(Vec::new()),
    });
    let config = EdgeConfig {
        listen_addr: SocketAddr::from(([127, 0, 0, 1], 0)),
        ..EdgeConfig::default()
    };

    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(config, cp.clone()).await.expect("edge");
    let (mux, mut control, forward_task) = connect_client(edge_addr, upstream_addr, "timed-demo").await;

    let event: ControlEvent = tokio::time::timeout(Duration::from_secs(3), read_control_frame(&mut control))
        .await
        .expect("timeout event should arrive")
        .expect("valid control frame");

    match event {
        ControlEvent::ForceDisconnect {
            code,
            reconnect_allowed,
            ..
        } => {
            assert_eq!(code, DisconnectCode::SessionTimeout);
            assert!(!reconnect_allowed);
        }
        other => panic!("expected ForceDisconnect(SessionTimeout), got {other:?}"),
    }

    tokio::time::sleep(Duration::from_millis(120)).await;
    let disconnects = cp.disconnects.lock().await;
    assert_eq!(disconnects.len(), 1);
    assert_eq!(disconnects[0].reason, "session_timeout");

    forward_task.abort();
    mux.close().await;
    edge_handle.abort();
    upstream_handle.abort();
}
