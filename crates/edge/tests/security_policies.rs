use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::{Context, Poll};
use std::time::{SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use axum::Router;
use axum::routing::{get, post};
use bytes::Bytes;
use futures_util::{Sink, Stream};
use http::header::{AUTHORIZATION, COOKIE, HOST, HeaderValue, LOCATION, SET_COOKIE, WWW_AUTHENTICATE};
use http::{Request, Response, StatusCode};
use http_body_util::BodyExt;
use http_body_util::combinators::BoxBody;
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::rt::TokioIo;
use telpora_edge::policy::hmac::{base64_encode, hmac_sha256 as hmac_sha256_bytes};
use telpora_edge::{
    AuthSessionRequest, ControlPlaneClient, EdgeConfig, EdgeError, RejectPayload, SessionDisconnectReport,
    SessionGrant, SessionUsageDelta,
};
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::frame::{StreamKind, read_stream_header};
use telpora_protocol::mux::{MuxHandle, MuxStream, spawn_mux};
use telpora_protocol::policy::{EdgePolicyConfig, WebhookHmacConfig};
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct SecurityMockControlPlane {
    presets: HashMap<String, Vec<String>>,
    issued_otp_email: Mutex<Option<String>>,
    requests_per_minute: Option<u32>,
    max_payload_bytes: Option<u64>,
}

impl SecurityMockControlPlane {
    fn new() -> Self {
        let mut presets = HashMap::new();
        presets.insert("stripe".to_owned(), vec!["198.51.100.0/24".to_owned()]);
        Self {
            presets,
            issued_otp_email: Mutex::new(None),
            requests_per_minute: None,
            max_payload_bytes: None,
        }
    }
}

#[async_trait]
impl ControlPlaneClient for SecurityMockControlPlane {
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
                let sub = subdomain.unwrap_or_else(|| "sec-app".to_owned());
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
            session_id: "00000000-0000-4000-8000-000000000006".to_owned(),
            workspace_id: 1,
            user_id: 1,
            tunnels: assigned,
            max_session_seconds: None,
            grace_hold_seconds: 5,
            motd: None,
            skip_interstitial: true,
            requests_per_minute: self.requests_per_minute,
            max_payload_bytes: self.max_payload_bytes,
            inbox_replays: Vec::new(),
        })
    }

    async fn report_session_closed(&self, _report: SessionDisconnectReport) -> Result<(), EdgeError> {
        Ok(())
    }

    async fn report_usage_batch(&self, _deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError> {
        Ok(Vec::new())
    }

    async fn create_edge_otp_challenge(
        &self,
        _session_id: &str,
        _host: &str,
        email: &str,
        _scheme: &str,
        _redirect_path: &str,
    ) -> Result<(), String> {
        *self.issued_otp_email.lock().await = Some(email.to_owned());
        Ok(())
    }

    async fn verify_edge_otp_challenge(
        &self,
        _session_id: &str,
        email: Option<&str>,
        code: Option<&str>,
        magic_token: Option<&str>,
    ) -> Result<String, String> {
        let expected_email = self.issued_otp_email.lock().await.clone().unwrap_or_default();
        if (code == Some("123456") && email == Some(expected_email.as_str()))
            || magic_token == Some("valid-magic-token")
        {
            Ok(expected_email)
        } else {
            Err("Invalid or expired code.".to_owned())
        }
    }

    async fn fetch_ip_preset(&self, slug: &str) -> Result<Vec<String>, EdgeError> {
        Ok(self.presets.get(slug).cloned().unwrap_or_default())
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
                Poll::Ready(Some(Err(err))) => return Poll::Ready(Some(Err(std::io::Error::other(err)))),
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

async fn start_local_echo_app() -> SocketAddr {
    let app = Router::new().route("/ping", get(|| async { "pong" })).route(
        "/webhook",
        post(|body: String| async move { format!("received:{body}") }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind local app");
    let addr = listener.local_addr().expect("local addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    addr
}

async fn connect_client(
    edge_addr: SocketAddr,
    local_addr: SocketAddr,
    subdomain: &str,
    policy: EdgePolicyConfig,
) -> (MuxHandle, Arc<AtomicUsize>) {
    let url = format!("ws://{edge_addr}{CONTROL_PATH}");
    let mut req = url.into_client_request().expect("ws req");
    req.headers_mut()
        .insert("authorization", HeaderValue::from_static("Bearer tlp_sec_test"));
    req.headers_mut().insert(
        HEADER_PROTOCOL,
        HeaderValue::from_str(&PROTOCOL_VERSION.to_string()).expect("proto"),
    );
    req.headers_mut()
        .insert(HEADER_CLIENT_VERSION, HeaderValue::from_static("0.1.0-test"));

    let (ws, _) = connect_async(req).await.expect("ws connect");
    let (mux, mut incoming) = spawn_mux(WsByteStream::new(TungsteniteAdapter(ws)), yamux::Mode::Client);
    let mut control = mux.open_stream().await.expect("open control");

    write_control_frame(
        &mut control,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0-test".to_owned(),
            resume_token: None,
            tunnels: vec![TunnelSpec::Http {
                tunnel_key: "primary".to_owned(),
                subdomain: Some(subdomain.to_owned()),
                custom_domain: None,
                local_target: local_addr.to_string(),
                path_routes: Vec::new(),
                policy,
                replay_inbox: false,
            }],
        },
    )
    .await
    .expect("send hello");

    let event: ControlEvent = read_control_frame(&mut control).await.expect("read welcome");
    assert!(matches!(event, ControlEvent::Welcome { .. }));

    let streams_opened = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&streams_opened);
    tokio::spawn(async move {
        let _control_keepalive = control;
        while let Some(mut stream) = incoming.accept().await {
            counter.fetch_add(1, Ordering::SeqCst);
            tokio::spawn(async move {
                let Ok(header) = read_stream_header(&mut stream).await else {
                    return;
                };
                if !matches!(header.kind, StreamKind::Http { .. }) {
                    return;
                }
                let _ = serve_http_stream(stream, local_addr).await;
            });
        }
    });

    (mux, streams_opened)
}

async fn serve_http_stream(stream: MuxStream, local_addr: SocketAddr) -> Result<(), Box<dyn std::error::Error>> {
    let io = TokioIo::new(stream);
    let service = service_fn(move |req: Request<Incoming>| async move {
        let tcp = TcpStream::connect(local_addr).await.expect("connect local");
        let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
            .await
            .expect("local handshake");
        tokio::spawn(async move {
            let _ = conn.await;
        });
        let resp = sender.send_request(req).await.expect("forward local");
        let (parts, body) = resp.into_parts();
        let boxed: BoxBody<Bytes, std::io::Error> = body.map_err(std::io::Error::other).boxed();
        Ok::<Response<BoxBody<Bytes, std::io::Error>>, Infallible>(Response::from_parts(parts, boxed))
    });

    let _ = hyper::server::conn::http1::Builder::new()
        .serve_connection(io, service)
        .await;
    Ok(())
}

async fn send_http(
    edge_addr: SocketAddr,
    req: Request<http_body_util::Full<Bytes>>,
) -> (StatusCode, http::HeaderMap, String) {
    let tcp = TcpStream::connect(edge_addr).await.expect("connect edge");
    let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
        .await
        .expect("handshake edge");
    tokio::spawn(async move {
        let _ = conn.await;
    });
    let resp = sender.send_request(req).await.expect("send edge req");
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = resp.into_body().collect().await.expect("read body").to_bytes();
    (status, headers, String::from_utf8_lossy(&bytes).into_owned())
}

#[tokio::test]
async fn ip_filtering_and_presets_block_before_opening_yamux_stream() {
    let local_addr = start_local_echo_app().await;
    let cp = Arc::new(SecurityMockControlPlane::new());
    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().expect("addr"),
        trusted_proxies: vec!["127.0.0.0/8".to_owned()],
        ..EdgeConfig::default()
    };
    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp).await.expect("serve edge");

    let policy = EdgePolicyConfig {
        allow_presets: vec!["stripe".to_owned()],
        deny_cidrs: vec!["198.51.100.99/32".to_owned()],
        ..EdgePolicyConfig::default()
    };
    let (mux, streams_opened) = connect_client(edge_addr, local_addr, "ip-test", policy).await;

    // 1. Disallowed IP -> 403, 0 Yamux streams opened.
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "ip-test.telpora.localhost")
        .header("x-forwarded-for", "203.0.113.5")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 2. Explicitly denied IP inside allowed preset -> 403, 0 Yamux streams opened.
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "ip-test.telpora.localhost")
        .header("x-forwarded-for", "198.51.100.99")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 3. Spoofed multi-hop X-Forwarded-For (attacker prepends Stripe IP; proxy appends real IP) -> 403, 0 streams.
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "ip-test.telpora.localhost")
        .header("x-forwarded-for", "198.51.100.42, 203.0.113.9")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 4. Allowed preset IP -> 200, 1 Yamux stream opened.
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "ip-test.telpora.localhost")
        .header("x-forwarded-for", "198.51.100.42")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "pong");
    assert_eq!(streams_opened.load(Ordering::SeqCst), 1);

    mux.close().await;
    edge_handle.abort();
}

#[tokio::test]
async fn rate_limit_and_payload_cap_enforce_429_and_413_without_opening_streams() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let local_addr = start_local_echo_app().await;
    let mut cp = SecurityMockControlPlane::new();
    // Plan caps override higher CLI policy requests (min(plan, cli)).
    cp.requests_per_minute = Some(2);
    cp.max_payload_bytes = Some(16);
    let cp = Arc::new(cp);
    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().expect("addr"),
        ..EdgeConfig::default()
    };
    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp).await.expect("serve edge");

    let policy = EdgePolicyConfig {
        rate_limit_rpm: Some(100),
        max_payload_bytes: Some(1024),
        ..EdgePolicyConfig::default()
    };
    let (mux, streams_opened) = connect_client(edge_addr, local_addr, "cap-test", policy).await;

    // 1. Oversized Content-Length body -> 413, 0 streams opened (Stage 3 payload cap before rate limit).
    let req = Request::builder()
        .method("POST")
        .uri("/webhook")
        .header(HOST, "cap-test.telpora.localhost")
        .body(http_body_util::Full::new(Bytes::from(
            "this payload is definitely longer than sixteen bytes",
        )))
        .unwrap();
    let (status, _, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 2. Oversized Transfer-Encoding: chunked body (no Content-Length) -> 413, 0 streams opened.
    let mut raw_tcp = TcpStream::connect(edge_addr).await.expect("connect raw");
    raw_tcp
        .write_all(
            b"POST /webhook HTTP/1.1\r\nHost: cap-test.telpora.localhost\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n20\r\n0123456789abcdef0123456789abcdef\r\n0\r\n\r\n",
        )
        .await
        .expect("write chunked");
    let mut raw_resp = Vec::new();
    raw_tcp.read_to_end(&mut raw_resp).await.expect("read chunked resp");
    let raw_resp_str = String::from_utf8_lossy(&raw_resp);
    assert!(
        raw_resp_str.starts_with("HTTP/1.1 413"),
        "chunked body exceeding max_payload_bytes must return 413, got: {raw_resp_str}"
    );
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 3. Two valid requests succeed (hitting plan cap of 2 RPM).
    let req = Request::builder()
        .method("POST")
        .uri("/webhook")
        .header(HOST, "cap-test.telpora.localhost")
        .body(http_body_util::Full::new(Bytes::from("hello")))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "received:hello");
    assert_eq!(streams_opened.load(Ordering::SeqCst), 1);

    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "cap-test.telpora.localhost")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "pong");
    assert_eq!(streams_opened.load(Ordering::SeqCst), 2);

    // 4. 3rd valid request within minute -> 429 with Retry-After, still only 2 streams opened.
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "cap-test.telpora.localhost")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, headers, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    assert!(headers.get("retry-after").is_some());
    assert_eq!(streams_opened.load(Ordering::SeqCst), 2);

    mux.close().await;
    edge_handle.abort();
}

#[tokio::test]
async fn webhook_hmac_verifies_all_five_providers_and_preserves_body() {
    let local_addr = start_local_echo_app().await;
    let cp = Arc::new(SecurityMockControlPlane::new());
    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().expect("addr"),
        ..EdgeConfig::default()
    };
    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp).await.expect("serve edge");

    let now = SystemTime::now().duration_since(UNIX_EPOCH).expect("unix").as_secs() as i64;
    let payload = br#"{"event":"invoice.paid"}"#;
    let secret = "whsec_telpora_test_secret";

    type ProviderCase<'a> = (&'a str, &'a str, Vec<(&'a str, String)>);
    let providers: Vec<ProviderCase<'_>> = vec![
        (
            "stripe",
            "wh-stripe",
            vec![(
                "stripe-signature",
                format!(
                    "t={now},v1={}",
                    hex::encode(hmac_sha256_bytes(
                        secret.as_bytes(),
                        format!("{now}.{}", std::str::from_utf8(payload).unwrap()).as_bytes()
                    ))
                ),
            )],
        ),
        (
            "github",
            "wh-github",
            vec![(
                "x-hub-signature-256",
                format!("sha256={}", hex::encode(hmac_sha256_bytes(secret.as_bytes(), payload))),
            )],
        ),
        (
            "slack",
            "wh-slack",
            vec![
                ("x-slack-request-timestamp", now.to_string()),
                (
                    "x-slack-signature",
                    format!(
                        "v0={}",
                        hex::encode(hmac_sha256_bytes(
                            secret.as_bytes(),
                            format!("v0:{now}:{}", std::str::from_utf8(payload).unwrap()).as_bytes()
                        ))
                    ),
                ),
            ],
        ),
        (
            "shopify",
            "wh-shopify",
            vec![(
                "x-shopify-hmac-sha256",
                base64_encode(&hmac_sha256_bytes(secret.as_bytes(), payload)),
            )],
        ),
        (
            "paddle",
            "wh-paddle",
            vec![(
                "paddle-signature",
                format!(
                    "ts={now};h1={}",
                    hex::encode(hmac_sha256_bytes(
                        secret.as_bytes(),
                        format!("{now}:{}", std::str::from_utf8(payload).unwrap()).as_bytes()
                    ))
                ),
            )],
        ),
    ];

    for (provider, sub, valid_headers) in providers {
        let policy = EdgePolicyConfig {
            webhook_hmac: Some(WebhookHmacConfig {
                provider: provider.to_owned(),
                secret: secret.to_owned(),
            }),
            ..EdgePolicyConfig::default()
        };
        let (mux, streams_opened) = connect_client(edge_addr, local_addr, sub, policy).await;

        // Invalid/missing signature -> 401, 0 Yamux streams opened.
        let bad_req = Request::builder()
            .method("POST")
            .uri("/webhook")
            .header(HOST, format!("{sub}.telpora.localhost"))
            .body(http_body_util::Full::new(Bytes::from_static(payload)))
            .unwrap();
        let (status, _, _) = send_http(edge_addr, bad_req).await;
        assert_eq!(
            status,
            StatusCode::UNAUTHORIZED,
            "provider {provider} must reject unsigned"
        );
        assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

        // Valid signature -> 200, exact body preserved, 1 stream opened.
        let mut builder = Request::builder()
            .method("POST")
            .uri("/webhook")
            .header(HOST, format!("{sub}.telpora.localhost"));
        for (name, value) in &valid_headers {
            builder = builder.header(*name, value.as_str());
        }
        let ok_req = builder
            .body(http_body_util::Full::new(Bytes::from_static(payload)))
            .unwrap();
        let (status, _, body) = send_http(edge_addr, ok_req).await;
        assert_eq!(status, StatusCode::OK, "provider {provider} must accept valid HMAC");
        assert_eq!(body, format!("received:{}", std::str::from_utf8(payload).unwrap()));
        assert_eq!(streams_opened.load(Ordering::SeqCst), 1);

        mux.close().await;
    }

    edge_handle.abort();
}

#[tokio::test]
async fn basic_and_bearer_auth_gate_requests_before_yamux() {
    let local_addr = start_local_echo_app().await;
    let cp = Arc::new(SecurityMockControlPlane::new());
    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().expect("addr"),
        ..EdgeConfig::default()
    };
    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp).await.expect("serve edge");

    let basic_policy = EdgePolicyConfig {
        basic_auth: Some("admin:s3cr3t".to_owned()),
        ..EdgePolicyConfig::default()
    };
    let (mux_basic, basic_streams) = connect_client(edge_addr, local_addr, "basic-app", basic_policy).await;

    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "basic-app.telpora.localhost")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, headers, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(headers.get(WWW_AUTHENTICATE).is_some());
    assert_eq!(basic_streams.load(Ordering::SeqCst), 0);

    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "basic-app.telpora.localhost")
        .header(AUTHORIZATION, format!("Basic {}", base64_encode(b"admin:s3cr3t")))
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "pong");
    assert_eq!(basic_streams.load(Ordering::SeqCst), 1);
    mux_basic.close().await;

    let bearer_policy = EdgePolicyConfig {
        bearer_token: Some("tok_edge_secret".to_owned()),
        ..EdgePolicyConfig::default()
    };
    let (mux_bearer, bearer_streams) = connect_client(edge_addr, local_addr, "bearer-app", bearer_policy).await;

    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "bearer-app.telpora.localhost")
        .header(AUTHORIZATION, "Bearer wrong")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(bearer_streams.load(Ordering::SeqCst), 0);

    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "bearer-app.telpora.localhost")
        .header(AUTHORIZATION, "Bearer tok_edge_secret")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "pong");
    assert_eq!(bearer_streams.load(Ordering::SeqCst), 1);
    mux_bearer.close().await;

    edge_handle.abort();
}

#[tokio::test]
async fn email_otp_auth_flow_verifies_cookie_and_prevents_open_redirect() {
    let local_addr = start_local_echo_app().await;
    let cp = Arc::new(SecurityMockControlPlane::new());
    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().expect("addr"),
        ..EdgeConfig::default()
    };
    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp).await.expect("serve edge");

    let policy = EdgePolicyConfig {
        email_auth_allowlist: vec!["@acme.dev".to_owned()],
        ..EdgePolicyConfig::default()
    };
    let (mux, streams_opened) = connect_client(edge_addr, local_addr, "otp-app", policy).await;

    // 1. Unauthenticated request returns 401 with the Email OTP login form and 0 streams opened.
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "otp-app.telpora.localhost")
        .header("accept", "text/html")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, login_html) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(login_html.contains("/__telpora_auth/send"));
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 2. Disallowed email domain is rejected with 401 and inline error message.
    let req = Request::builder()
        .method("POST")
        .uri("/__telpora_auth/send")
        .header(HOST, "otp-app.telpora.localhost")
        .header("content-type", "application/x-www-form-urlencoded")
        .body(http_body_util::Full::new(Bytes::from(
            "email=intruder%40evil.com&redirect=%2Fping",
        )))
        .unwrap();
    let (status, _, err_html) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(err_html.contains("not permitted"));

    // 3. Allowed email domain sends OTP challenge.
    let req = Request::builder()
        .method("POST")
        .uri("/__telpora_auth/send")
        .header(HOST, "otp-app.telpora.localhost")
        .header("content-type", "application/x-www-form-urlencoded")
        .body(http_body_util::Full::new(Bytes::from(
            "email=alice%40acme.dev&redirect=%2Fping",
        )))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(body.contains("6-digit") || body.contains("verification code"));

    // 4. Verifying code with malicious redirect=//evil.com sanitizes Location to `/` and issues signed cookie.
    let req = Request::builder()
        .method("POST")
        .uri("/__telpora_auth/verify")
        .header(HOST, "otp-app.telpora.localhost")
        .header("content-type", "application/x-www-form-urlencoded")
        .body(http_body_util::Full::new(Bytes::from(
            "email=alice%40acme.dev&code=123456&redirect=%2F%2Fevil.com%2Fphish",
        )))
        .unwrap();
    let (status, headers, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(headers.get(LOCATION).unwrap().to_str().unwrap(), "/");
    let set_cookie = headers.get(SET_COOKIE).unwrap().to_str().unwrap();
    assert!(set_cookie.contains("__telpora_edge_auth="));
    assert!(set_cookie.contains("HttpOnly"));
    assert!(set_cookie.contains("SameSite=Lax"));
    let cookie_pair = set_cookie.split(';').next().unwrap().to_owned();
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 5. Magic link endpoint also verifies, sanitizes open redirects, and sets signed cookie.
    let req = Request::builder()
        .uri("/__telpora_auth/magic?token=valid-magic-token&redirect=%2F%2Fevil.com%2Fphish")
        .header(HOST, "otp-app.telpora.localhost")
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, headers, _) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(headers.get(LOCATION).unwrap().to_str().unwrap(), "/");
    assert!(
        headers
            .get(SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap()
            .contains("__telpora_edge_auth=")
    );
    assert_eq!(streams_opened.load(Ordering::SeqCst), 0);

    // 6. Subsequent request with signed cookie reaches local app (1 stream opened).
    let req = Request::builder()
        .uri("/ping")
        .header(HOST, "otp-app.telpora.localhost")
        .header(COOKIE, cookie_pair)
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let (status, _, body) = send_http(edge_addr, req).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "pong");
    assert_eq!(streams_opened.load(Ordering::SeqCst), 1);

    mux.close().await;
    edge_handle.abort();
}
