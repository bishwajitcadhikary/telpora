use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};

use async_trait::async_trait;
use axum::Router;
use axum::routing::get;
use bytes::Bytes;
use futures_util::{Sink, Stream};
use http::header::{HOST, HeaderValue};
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
    AssignedTunnel, ControlEvent, ControlRequest, PathRouteSpec, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::frame::{StreamKind, read_stream_header};
use telpora_protocol::mux::{MuxStream, spawn_mux};
use telpora_protocol::policy::{EdgePolicyConfig, TcpPolicyConfig};
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct MultiTunnelControlPlane {
    tcp_port: u16,
}

#[async_trait]
impl ControlPlaneClient for MultiTunnelControlPlane {
    fn mode_name(&self) -> &'static str {
        "mock"
    }

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        let mut assigned = Vec::new();
        for spec in req.tunnels {
            match spec {
                TunnelSpec::Http {
                    tunnel_key,
                    subdomain,
                    local_target,
                    ..
                } => {
                    let sub = subdomain.unwrap_or_else(|| "multi-web".to_owned());
                    assigned.push(AssignedTunnel::Http {
                        tunnel_key,
                        subdomain: sub.clone(),
                        domain: "telpora.localhost".to_owned(),
                        public_url: format!("http://{sub}.telpora.localhost"),
                        local_target,
                    });
                }
                TunnelSpec::Tcp {
                    tunnel_key,
                    local_target,
                    ..
                } => {
                    assigned.push(AssignedTunnel::Tcp {
                        tunnel_key,
                        port: self.tcp_port,
                        public_addr: format!("127.0.0.1:{}", self.tcp_port),
                        local_target,
                    });
                }
            }
        }

        Ok(SessionGrant {
            session_id: "00000000-0000-4000-8000-000000000007".to_owned(),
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

    async fn report_session_closed(&self, _report: SessionDisconnectReport) -> Result<(), EdgeError> {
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

async fn start_local_http(label: &'static str) -> SocketAddr {
    let app = Router::new().fallback(get(move || async move { label }));
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind local http");
    let addr = listener.local_addr().expect("local addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    addr
}

async fn start_local_tcp_echo() -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind local tcp");
    let addr = listener.local_addr().expect("local tcp addr");
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut buf = [0_u8; 64];
                if let Ok(n) = socket.read(&mut buf).await
                    && n > 0
                {
                    let _ = socket.write_all(b"pg-ok:").await;
                    let _ = socket.write_all(&buf[..n]).await;
                }
            });
        }
    });
    addr
}

async fn serve_http_stream(stream: MuxStream, local_addr: SocketAddr) {
    let service = service_fn(move |req: Request<Incoming>| async move {
        let tcp = TcpStream::connect(local_addr).await.expect("connect local");
        let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
            .await
            .expect("handshake local");
        tokio::spawn(async move {
            let _ = conn.await;
        });
        let resp = sender.send_request(req).await.expect("send local");
        let (parts, body) = resp.into_parts();
        let boxed: BoxBody<Bytes, std::io::Error> = body.map_err(std::io::Error::other).boxed();
        Ok::<Response<BoxBody<Bytes, std::io::Error>>, Infallible>(Response::from_parts(parts, boxed))
    });
    let _ = hyper::server::conn::http1::Builder::new()
        .serve_connection(TokioIo::new(stream), service)
        .await;
}

async fn send_http(edge_addr: SocketAddr, host: &str, uri: &str) -> (StatusCode, String) {
    let tcp = TcpStream::connect(edge_addr).await.expect("connect edge");
    let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
        .await
        .expect("handshake edge");
    tokio::spawn(async move {
        let _ = conn.await;
    });
    let req = Request::builder()
        .uri(uri)
        .header(HOST, host)
        .body(http_body_util::Full::new(Bytes::new()))
        .unwrap();
    let resp = sender.send_request(req).await.expect("send edge req");
    let status = resp.status();
    let bytes = resp.into_body().collect().await.expect("body").to_bytes();
    (status, String::from_utf8_lossy(&bytes).into_owned())
}

#[tokio::test]
async fn single_session_multiplexes_http_path_routes_and_tcp_simultaneously() {
    let web_addr = start_local_http("web-frontend").await;
    let api_addr = start_local_http("api-backend").await;
    let db_addr = start_local_tcp_echo().await;

    // Pick a free ephemeral port for the edge TCP listener.
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let tcp_port = probe.local_addr().unwrap().port();
    drop(probe);

    let cp = Arc::new(MultiTunnelControlPlane { tcp_port });
    let cfg = EdgeConfig {
        listen_addr: "127.0.0.1:0".parse().unwrap(),
        tcp_bind_host: "127.0.0.1".to_owned(),
        ..EdgeConfig::default()
    };
    let (edge_addr, _hub, edge_handle) = telpora_edge::serve(cfg, cp).await.expect("serve edge");

    let url = format!("ws://{edge_addr}{CONTROL_PATH}");
    let mut req = url.into_client_request().unwrap();
    req.headers_mut()
        .insert("authorization", HeaderValue::from_static("Bearer tlp_multi_test"));
    req.headers_mut().insert(
        HEADER_PROTOCOL,
        HeaderValue::from_str(&PROTOCOL_VERSION.to_string()).unwrap(),
    );
    req.headers_mut()
        .insert(HEADER_CLIENT_VERSION, HeaderValue::from_static("0.1.0-test"));

    let (ws, _) = connect_async(req).await.unwrap();
    let (mux, mut incoming) = spawn_mux(WsByteStream::new(TungsteniteAdapter(ws)), yamux::Mode::Client);
    let mut control = mux.open_stream().await.unwrap();

    write_control_frame(
        &mut control,
        &ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0-test".to_owned(),
            resume_token: None,
            tunnels: vec![
                TunnelSpec::Http {
                    tunnel_key: "web".to_owned(),
                    subdomain: Some("multi-app".to_owned()),
                    custom_domain: None,
                    local_target: web_addr.to_string(),
                    path_routes: vec![PathRouteSpec {
                        id: "r-api".to_owned(),
                        prefix: "/api".to_owned(),
                        target: api_addr.to_string(),
                    }],
                    policy: EdgePolicyConfig::default(),
                    replay_inbox: false,
                },
                TunnelSpec::Tcp {
                    tunnel_key: "db".to_owned(),
                    requested_port: Some(tcp_port),
                    local_target: db_addr.to_string(),
                    policy: TcpPolicyConfig::default(),
                },
            ],
        },
    )
    .await
    .unwrap();

    let welcome: ControlEvent = read_control_frame(&mut control).await.unwrap();
    assert!(matches!(welcome, ControlEvent::Welcome { .. }));

    let route_map = Arc::new(HashMap::from([("r-api".to_owned(), api_addr)]));
    tokio::spawn(async move {
        let _control_keepalive = control;
        while let Some(mut stream) = incoming.accept().await {
            let routes = Arc::clone(&route_map);
            tokio::spawn(async move {
                let Ok(header) = read_stream_header(&mut stream).await else {
                    return;
                };
                match header.kind {
                    StreamKind::Http { matched_route_id, .. } => {
                        let target = matched_route_id
                            .as_deref()
                            .and_then(|id| routes.get(id).copied())
                            .unwrap_or(web_addr);
                        serve_http_stream(stream, target).await;
                    }
                    StreamKind::Tcp { .. } => {
                        if let Ok(mut local) = TcpStream::connect(db_addr).await {
                            let _ = tokio::io::copy_bidirectional(&mut stream, &mut local).await;
                        }
                    }
                    _ => {}
                }
            });
        }
    });

    // 1. Default HTTP route -> web-frontend
    let (status, body) = send_http(edge_addr, "multi-app.telpora.localhost", "/dashboard").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "web-frontend");

    // 2. Longest-prefix `/api` route -> api-backend
    let (status, body) = send_http(edge_addr, "multi-app.telpora.localhost", "/api/users").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, "api-backend");

    // 3. Simultaneous TCP tunnel over the same Yamux session -> local Postgres mock
    let mut tcp = TcpStream::connect(format!("127.0.0.1:{tcp_port}")).await.unwrap();
    tcp.write_all(b"SELECT 1").await.unwrap();
    let mut buf = [0_u8; 14];
    tcp.read_exact(&mut buf).await.unwrap();
    assert_eq!(&buf, b"pg-ok:SELECT 1");

    mux.close().await;
    edge_handle.abort();
}
