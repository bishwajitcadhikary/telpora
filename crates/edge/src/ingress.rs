use std::io;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Poll};

use axum::Router;
use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Extension, State};
use axum::http::header::{CONNECTION, HOST, UPGRADE};
use axum::http::{HeaderMap, HeaderValue, Request, Response, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{any, get};
use bytes::Bytes;
use futures_util::{Sink, Stream};
use hyper::body::{Body as HttpBody, Frame, SizeHint};
use hyper_util::rt::TokioIo;
use telpora_protocol::control::{
    ControlEvent, ControlRequest, DisconnectCode, RejectCode, read_control_frame, write_control_frame,
};
use telpora_protocol::frame::{StreamKind, StreamOpenHeader, write_stream_header};
use telpora_protocol::mux::spawn_mux;
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_REQUEST_ID, PROTOCOL_VERSION};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::control_client::AuthSessionRequest;
use crate::hub::{RouteLookup, SessionHub, strip_port};
use crate::interstitial;
use crate::policy;

pub fn router(hub: Arc<SessionHub>) -> Router {
    Router::new()
        .route(CONTROL_PATH, get(handle_control_upgrade))
        .route("/_telpora/health", get(handle_health))
        .route("/_telpora/ready", get(handle_ready))
        .route("/_telpora/metrics", get(handle_metrics))
        .route("/_telpora/ping", get(handle_ping))
        .fallback(any(handle_tunnel_request))
        .with_state(hub)
}

async fn handle_health() -> impl IntoResponse {
    (StatusCode::OK, "ok")
}

async fn handle_ready(State(hub): State<Arc<SessionHub>>) -> impl IntoResponse {
    if hub.is_draining() {
        return (StatusCode::SERVICE_UNAVAILABLE, "draining");
    }
    (StatusCode::OK, "ready")
}

async fn handle_metrics(headers: HeaderMap, State(hub): State<Arc<SessionHub>>) -> impl IntoResponse {
    if !hub.config.internal_secret.trim().is_empty() {
        let provided = headers
            .get("x-telpora-internal-secret")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if provided != hub.config.internal_secret.trim() {
            return (StatusCode::UNAUTHORIZED, "unauthorized".to_owned()).into_response();
        }
    }
    let active = hub.active_session_count().await;
    let draining = if hub.is_draining() { 1 } else { 0 };
    let body = format!(
        "# HELP telpora_edge_active_sessions Active multiplexed tunnel sessions on this edge node\n\
         # TYPE telpora_edge_active_sessions gauge\n\
         telpora_edge_active_sessions{{node_id=\"{}\",region=\"{}\"}} {active}\n\
         # HELP telpora_edge_draining Whether this edge node is currently draining (1=draining)\n\
         # TYPE telpora_edge_draining gauge\n\
         telpora_edge_draining{{node_id=\"{}\",region=\"{}\"}} {draining}\n",
        hub.config.node_id, hub.config.region, hub.config.node_id, hub.config.region
    );
    (
        StatusCode::OK,
        [("content-type", "text/plain; version=0.0.4; charset=utf-8")],
        body,
    )
        .into_response()
}

fn extract_trusted_proto(
    headers: &HeaderMap,
    peer_ip: Option<std::net::IpAddr>,
    trusted_proxies: &[String],
    default_scheme: &str,
) -> String {
    let from_trusted = peer_ip.is_none_or(|ip| trusted_proxies.iter().any(|cidr| crate::tcp::cidr_matches(cidr, ip)));
    if from_trusted && let Some(raw) = headers.get("x-forwarded-proto").and_then(|v| v.to_str().ok()) {
        let first = raw.split(',').next().unwrap_or("").trim().to_ascii_lowercase();
        if first == "http" || first == "https" {
            return first;
        }
    }
    default_scheme.to_owned()
}

async fn handle_ping() -> impl IntoResponse {
    (StatusCode::OK, "pong")
}

async fn handle_control_upgrade(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    connect_info: Option<Extension<ConnectInfo<std::net::SocketAddr>>>,
    State(hub): State<Arc<SessionHub>>,
) -> Response<Body> {
    let Some(bearer_token) = extract_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, "Missing Authorization: Bearer token").into_response();
    };

    let client_version = headers
        .get(HEADER_CLIENT_VERSION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("0.0.0")
        .to_owned();

    let client_ip = policy::ip_filter::extract_trusted_client_ip(
        &headers,
        connect_info.map(|Extension(c)| c.0.ip()),
        &hub.config.trusted_proxies,
    )
    .to_string();

    ws.on_upgrade(move |socket| async move {
        serve_control_session(hub, socket, bearer_token, client_version, client_ip).await;
    })
}

async fn serve_control_session(
    hub: Arc<SessionHub>,
    socket: WebSocket,
    bearer_token: String,
    client_version: String,
    client_ip: String,
) {
    let transport = WsByteStream::new(AxumWsAdapter::new(socket));
    let (mux_handle, mut mux_incoming) = spawn_mux(transport, yamux::Mode::Server);

    let Ok(Some(mut control_stream)) =
        tokio::time::timeout(std::time::Duration::from_secs(10), mux_incoming.accept()).await
    else {
        mux_handle.close().await;
        return;
    };

    let hello = match tokio::time::timeout(
        std::time::Duration::from_secs(10),
        read_control_frame::<_, ControlRequest>(&mut control_stream),
    )
    .await
    {
        Ok(Ok(ControlRequest::Hello {
            protocol_version,
            client_version: hello_version,
            resume_token,
            tunnels,
        })) => (protocol_version, hello_version, resume_token, tunnels),
        _ => {
            let _ = write_control_frame(
                &mut control_stream,
                &ControlEvent::Rejected {
                    code: RejectCode::ProtocolMismatch,
                    message: "Expected ControlRequest::Hello as the first control frame.".to_owned(),
                    retry_after_seconds: None,
                    upgrade_url: None,
                },
            )
            .await;
            mux_handle.close().await;
            return;
        }
    };

    let (protocol_version, hello_version, resume_token, tunnels) = hello;
    if protocol_version != PROTOCOL_VERSION {
        let _ = write_control_frame(
            &mut control_stream,
            &ControlEvent::Rejected {
                code: RejectCode::ProtocolMismatch,
                message: format!(
                    "Unsupported protocol version {protocol_version}; server requires v{PROTOCOL_VERSION}."
                ),
                retry_after_seconds: None,
                upgrade_url: None,
            },
        )
        .await;
        mux_handle.close().await;
        return;
    }

    let effective_version = if hello_version.trim().is_empty() {
        client_version
    } else {
        hello_version
    };

    let resume_session_id = match resume_token.as_deref() {
        Some(token) => hub.peek_grace_hold_session_id(token).await,
        None => None,
    };

    let mut http_policies = std::collections::HashMap::new();
    let mut http_path_routes = std::collections::HashMap::new();
    let mut tcp_policies = std::collections::HashMap::new();
    for spec in &tunnels {
        match spec {
            telpora_protocol::control::TunnelSpec::Http {
                tunnel_key,
                policy,
                path_routes,
                ..
            } => {
                http_policies.insert(tunnel_key.clone(), policy.clone());
                http_path_routes.insert(tunnel_key.clone(), path_routes.clone());
            }
            telpora_protocol::control::TunnelSpec::Tcp { tunnel_key, policy, .. } => {
                tcp_policies.insert(tunnel_key.clone(), policy.clone());
            }
        }
    }

    let grant = match hub
        .control_plane
        .authenticate_session(AuthSessionRequest {
            bearer_token,
            client_version: effective_version,
            client_ip,
            edge_node_id: hub.config.node_id.clone(),
            region: hub.config.region.clone(),
            resume_session_id,
            tunnels,
        })
        .await
    {
        Ok(grant) => grant,
        Err(reject) => {
            let _ = write_control_frame(
                &mut control_stream,
                &ControlEvent::Rejected {
                    code: reject.code,
                    message: reject.message,
                    retry_after_seconds: reject.retry_after_seconds,
                    upgrade_url: reject.upgrade_url,
                },
            )
            .await;
            mux_handle.close().await;
            return;
        }
    };

    let (control_tx, mut control_rx) = mpsc::channel::<ControlEvent>(32);

    let active_session = if let Some(token) = resume_token.as_deref()
        && let Some(resumed) = hub
            .try_resume_session(grant.workspace_id, token, mux_handle.clone(), control_tx.clone())
            .await
    {
        resumed
    } else {
        match hub
            .register_session(
                &grant,
                mux_handle.clone(),
                control_tx.clone(),
                &http_policies,
                &http_path_routes,
                &tcp_policies,
            )
            .await
        {
            Ok(session) => session,
            Err(taken) => {
                // Prevent orphan active DB session when local registration fails after control-plane auth.
                let _ = hub
                    .control_plane
                    .report_session_closed(crate::control_client::SessionDisconnectReport {
                        session_id: grant.session_id.clone(),
                        bytes_in: 0,
                        bytes_out: 0,
                        request_count: 0,
                        reason: format!("edge_register_failed:{taken}"),
                    })
                    .await;
                let code = if taken.starts_with("tcp:") {
                    RejectCode::NoFreeTcpPort
                } else {
                    RejectCode::SubdomainTaken
                };
                let _ = write_control_frame(
                    &mut control_stream,
                    &ControlEvent::Rejected {
                        code,
                        message: format!("Endpoint `{taken}` is already bound or unavailable."),
                        retry_after_seconds: None,
                        upgrade_url: None,
                    },
                )
                .await;
                mux_handle.close().await;
                return;
            }
        }
    };

    let welcome = ControlEvent::Welcome {
        session_id: active_session.session_id.clone(),
        edge_node_id: hub.config.node_id.clone(),
        region: hub.config.region.clone(),
        resume_token: active_session.resume_token.clone(),
        grace_hold_seconds: grant.grace_hold_seconds,
        tunnels: active_session.tunnels.clone(),
        max_session_seconds: grant.max_session_seconds,
        motd: grant.motd,
        update_notice: None,
    };

    if write_control_frame(&mut control_stream, &welcome).await.is_err() {
        hub.disconnect_session(&active_session.session_id, false, "welcome_write_failed")
            .await;
        return;
    }

    for (tunnel_key, queued_count) in grant.inbox_replays {
        if queued_count > 0 {
            let _ = write_control_frame(
                &mut control_stream,
                &ControlEvent::InboxReplayStarting {
                    tunnel_key,
                    queued_count,
                },
            )
            .await;
        }
    }

    let (mut ctrl_read, mut ctrl_write) = tokio::io::split(control_stream);

    let write_task = tokio::spawn(async move {
        while let Some(event) = control_rx.recv().await {
            if write_control_frame(&mut ctrl_write, &event).await.is_err() {
                break;
            }
        }
    });

    let (timeout_task, mut timeout_rx) = match grant.max_session_seconds {
        Some(max_secs) => {
            let (timeout_tx, timeout_rx) = tokio::sync::oneshot::channel::<()>();
            let tx = control_tx.clone();
            let handle = tokio::spawn(async move {
                if max_secs > 60 {
                    tokio::time::sleep(std::time::Duration::from_secs(max_secs - 60)).await;
                    let _ = tx
                        .send(ControlEvent::SessionWarning {
                            message: "This tunnel session will expire in 60 seconds.".to_owned(),
                            seconds_remaining: Some(60),
                        })
                        .await;
                    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                } else {
                    tokio::time::sleep(std::time::Duration::from_secs(max_secs)).await;
                }

                let _ = tx
                    .send(ControlEvent::ForceDisconnect {
                        code: DisconnectCode::SessionTimeout,
                        message: "Maximum session duration reached. Upgrade your plan for unlimited sessions."
                            .to_owned(),
                        reconnect_allowed: false,
                    })
                    .await;
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                let _ = timeout_tx.send(());
            });
            (Some(handle), Some(timeout_rx))
        }
        None => (None, None),
    };

    let (req_tx, mut req_rx) = mpsc::channel::<Result<ControlRequest, ()>>(16);
    let read_task = tokio::spawn(async move {
        loop {
            match read_control_frame::<_, ControlRequest>(&mut ctrl_read).await {
                Ok(frame) => {
                    if req_tx.send(Ok(frame)).await.is_err() {
                        break;
                    }
                }
                Err(_) => {
                    let _ = req_tx.send(Err(())).await;
                    break;
                }
            }
        }
    });

    let heartbeat_timeout = hub.config.heartbeat_timeout;
    let mut graceful = false;
    let mut disconnect_reason = "connection_dropped".to_owned();

    loop {
        tokio::select! {
            _ = async {
                match timeout_rx.as_mut() {
                    Some(rx) => { let _ = rx.await; }
                    None => std::future::pending::<()>().await,
                }
            } => {
                graceful = true;
                disconnect_reason = "session_timeout".to_owned();
                break;
            }
            next = tokio::time::timeout(heartbeat_timeout, req_rx.recv()) => {
                match next {
                    Ok(Some(Ok(ControlRequest::Ping { ts_millis }))) => {
                        if control_tx.send(ControlEvent::Pong { ts_millis }).await.is_err() {
                            break;
                        }
                    }
                    Ok(Some(Ok(ControlRequest::GracefulClose { reason }))) => {
                        graceful = true;
                        disconnect_reason = if reason.is_empty() {
                            "client_closed".to_owned()
                        } else {
                            reason
                        };
                        break;
                    }
                    Ok(Some(Ok(ControlRequest::Hello { .. }))) => {}
                    Ok(Some(Err(()))) | Ok(None) => {
                        break;
                    }
                    Err(_) => {
                        disconnect_reason = "heartbeat_timeout".to_owned();
                        break;
                    }
                }
            }
        }
    }

    if let Some(handle) = timeout_task {
        handle.abort();
    }
    read_task.abort();
    write_task.abort();
    mux_handle.close().await;
    hub.disconnect_session(&active_session.session_id, graceful, &disconnect_reason)
        .await;
}

async fn handle_tunnel_request(State(hub): State<Arc<SessionHub>>, mut req: Request<Body>) -> Response<Body> {
    let peer_addr = req.extensions().get::<ConnectInfo<std::net::SocketAddr>>().map(|c| c.0);
    let raw_host = req
        .headers()
        .get(HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_owned();

    if raw_host.is_empty() {
        return (StatusCode::BAD_REQUEST, "Missing Host header").into_response();
    }

    let normalized_host = strip_port(&raw_host).to_ascii_lowercase();

    if req.method() == axum::http::Method::POST && req.uri().path() == interstitial::INTERSTITIAL_CONTINUE_PATH {
        let is_https = extract_trusted_proto(
            req.headers(),
            peer_addr.map(|addr| addr.ip()),
            &hub.config.trusted_proxies,
            &hub.config.public_scheme,
        ) == "https";
        let body_bytes = axum::body::to_bytes(req.into_body(), 4096).await.unwrap_or_default();
        let redirect_to = interstitial::extract_redirect_from_form(&body_bytes);
        return interstitial::build_continue_response(
            &normalized_host,
            &redirect_to,
            &hub.config.interstitial_secret,
            is_https,
        );
    }

    let target = match hub.lookup_http_host(&raw_host).await {
        RouteLookup::Active(target) => target,
        RouteLookup::GraceHold => {
            let src_ip = policy::ip_filter::extract_trusted_client_ip(
                req.headers(),
                peer_addr.map(|addr| addr.ip()),
                &hub.config.trusted_proxies,
            )
            .to_string();
            match crate::offline_inbox::try_capture_offline_request(&hub, &normalized_host, req, &src_ip).await {
                Ok(resp) => return resp,
                Err(_) => {
                    return (
                        StatusCode::SERVICE_UNAVAILABLE,
                        "Tunnel is reconnecting (grace hold active). Please retry shortly.",
                    )
                        .into_response();
                }
            }
        }
        RouteLookup::NotFound => {
            let src_ip = policy::ip_filter::extract_trusted_client_ip(
                req.headers(),
                peer_addr.map(|addr| addr.ip()),
                &hub.config.trusted_proxies,
            )
            .to_string();
            let req =
                match crate::offline_inbox::try_capture_offline_request(&hub, &normalized_host, req, &src_ip).await {
                    Ok(resp) => return resp,
                    Err(req) => req,
                };

            if interstitial::is_browser_html_request(req.method(), req.headers())
                && let Ok(Some(custom_html)) = hub.control_plane.fetch_custom_error_page(&normalized_host).await
            {
                return (
                    StatusCode::NOT_FOUND,
                    [
                        ("content-type", "text/html; charset=utf-8"),
                        ("content-security-policy", "sandbox"),
                        ("x-content-type-options", "nosniff"),
                    ],
                    custom_html,
                )
                    .into_response();
            }
            return interstitial::render_tunnel_not_found(&normalized_host, req.headers());
        }
    };

    // Stage 2: IP Allowlist / Denylist (CIDR + Presets)
    let client_ip_addr = policy::ip_filter::extract_trusted_client_ip(
        req.headers(),
        peer_addr.map(|addr| addr.ip()),
        &hub.config.trusted_proxies,
    );
    let preset_cidrs = if target.policy.allow_presets.is_empty() {
        Vec::new()
    } else {
        hub.resolve_preset_cidrs(&target.policy.allow_presets).await
    };
    if !policy::ip_filter::is_ip_allowed(&target.policy, client_ip_addr, &preset_cidrs) {
        return (StatusCode::FORBIDDEN, "Access denied by tunnel IP policy.").into_response();
    }

    // Stage 3: Payload Size Cap & Rate Limiting (spec order: 413 before 429)
    let max_payload = policy::rate_limit::effective_max_payload(
        target.session.plan_max_payload_bytes,
        target.policy.max_payload_bytes,
    );
    if let Some(limit_bytes) = max_payload {
        let content_length = req
            .headers()
            .get(axum::http::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());

        if let Some(cl) = content_length {
            if cl > limit_bytes {
                return (StatusCode::PAYLOAD_TOO_LARGE, "Request payload exceeds tunnel limit.").into_response();
            }
        } else {
            let is_upgrade = req.headers().get(axum::http::header::UPGRADE).is_some();
            let may_have_body = matches!(
                *req.method(),
                axum::http::Method::POST | axum::http::Method::PUT | axum::http::Method::PATCH
            ) || req.headers().contains_key(axum::http::header::TRANSFER_ENCODING);

            if !is_upgrade && may_have_body {
                let cap = usize::try_from(limit_bytes).unwrap_or(usize::MAX);
                let (parts, body) = req.into_parts();
                let bytes = match axum::body::to_bytes(body, cap).await {
                    Ok(b) => b,
                    Err(_) => {
                        return (StatusCode::PAYLOAD_TOO_LARGE, "Request payload exceeds tunnel limit.")
                            .into_response();
                    }
                };
                req = Request::from_parts(parts, Body::from(bytes));
            }
        }
    }

    if let Some(rpm) = policy::rate_limit::effective_rpm(target.session.plan_rpm, target.policy.rate_limit_rpm)
        && let Err(retry_after) = hub
            .rate_limiter
            .check(hub.redis_client(), &target.session.session_id, rpm)
            .await
    {
        let mut resp = (StatusCode::TOO_MANY_REQUESTS, "Rate limit exceeded.").into_response();
        if let Ok(val) = HeaderValue::from_str(&retry_after.to_string()) {
            resp.headers_mut().insert(axum::http::header::RETRY_AFTER, val);
        }
        return resp;
    }

    // Stage 4: Anti-Phishing Interstitial (Free Tier Only)
    if !target.session.skip_interstitial
        && interstitial::is_browser_html_request(req.method(), req.headers())
        && !interstitial::has_skip_warning_header(req.headers())
        && !interstitial::has_valid_interstitial_cookie(
            req.headers(),
            &normalized_host,
            &hub.config.interstitial_secret,
        )
    {
        let path_and_query = req.uri().path_and_query().map(|pq| pq.as_str()).unwrap_or("/");
        return interstitial::render_interstitial_page(&normalized_host, path_and_query);
    }

    // Stage 5: Edge Webhook HMAC Signature Verification (if configured)
    if let Some(ref hmac_cfg) = target.policy.webhook_hmac {
        let cap = max_payload.unwrap_or(10 * 1024 * 1024) as usize;
        let (parts, body) = req.into_parts();
        let bytes = match axum::body::to_bytes(body, cap).await {
            Ok(b) => b,
            Err(_) => {
                return (StatusCode::PAYLOAD_TOO_LARGE, "Request payload exceeds tunnel limit.").into_response();
            }
        };
        if let Err(reason) = policy::hmac::verify_webhook_signature(hmac_cfg, &parts.headers, &bytes) {
            return (StatusCode::UNAUTHORIZED, reason).into_response();
        }
        req = Request::from_parts(parts, Body::from(bytes));
    }

    // Stage 6a: Edge Auth Gate — Basic & Bearer Auth
    if let Err(auth_resp) = policy::auth::check_basic_or_bearer(&target.policy, req.headers()) {
        return auth_resp;
    }

    // Stage 6b: Edge Auth Gate — Email OTP / Magic Link
    if !target.policy.email_auth_allowlist.is_empty() {
        let proto = req
            .headers()
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .unwrap_or(&hub.config.public_scheme)
            .to_owned();
        let is_https = proto.eq_ignore_ascii_case("https");
        let req_path = req.uri().path().to_owned();

        if req_path == format!("{}/send", policy::email_otp::EDGE_AUTH_PREFIX)
            && req.method() == axum::http::Method::POST
        {
            let body_bytes = axum::body::to_bytes(req.into_body(), 4096).await.unwrap_or_default();
            let fields = policy::email_otp::parse_form_fields(&body_bytes);
            let email = fields.get("email").map(String::as_str).unwrap_or("");
            let redirect_to = fields.get("redirect").map(String::as_str).unwrap_or("/");

            if !policy::email_otp::email_matches_allowlist(email, &target.policy.email_auth_allowlist) {
                return policy::email_otp::render_email_login_page(
                    &normalized_host,
                    redirect_to,
                    None,
                    Some("This email address is not permitted to access this tunnel."),
                );
            }

            return match hub
                .control_plane
                .create_edge_otp_challenge(
                    &target.session.session_id,
                    &normalized_host,
                    email,
                    &proto,
                    &interstitial::sanitize_relative_redirect(redirect_to),
                )
                .await
            {
                Ok(()) => policy::email_otp::render_email_login_page(
                    &normalized_host,
                    redirect_to,
                    Some("Verification code sent! Check your inbox and enter the 6-digit code below."),
                    None,
                ),
                Err(err) => policy::email_otp::render_email_login_page(&normalized_host, redirect_to, None, Some(&err)),
            };
        }

        if req_path == format!("{}/verify", policy::email_otp::EDGE_AUTH_PREFIX)
            && req.method() == axum::http::Method::POST
        {
            let body_bytes = axum::body::to_bytes(req.into_body(), 4096).await.unwrap_or_default();
            let fields = policy::email_otp::parse_form_fields(&body_bytes);
            let email = fields.get("email").map(String::as_str);
            let code = fields.get("code").map(String::as_str);
            let redirect_to = fields.get("redirect").map(String::as_str).unwrap_or("/");

            return match hub
                .control_plane
                .verify_edge_otp_challenge(&target.session.session_id, email, code, None)
                .await
            {
                Ok(_) => policy::email_otp::build_verified_redirect(
                    &target.session.session_id,
                    &normalized_host,
                    redirect_to,
                    &hub.config.interstitial_secret,
                    is_https,
                ),
                Err(err) => policy::email_otp::render_email_login_page(&normalized_host, redirect_to, None, Some(&err)),
            };
        }

        if req_path == format!("{}/magic", policy::email_otp::EDGE_AUTH_PREFIX)
            && req.method() == axum::http::Method::GET
        {
            let query_fields = policy::email_otp::parse_form_fields(req.uri().query().unwrap_or("").as_bytes());
            let token = query_fields.get("token").map(String::as_str);
            let redirect_to = query_fields.get("redirect").map(String::as_str).unwrap_or("/");

            return match hub
                .control_plane
                .verify_edge_otp_challenge(&target.session.session_id, None, None, token)
                .await
            {
                Ok(_) => policy::email_otp::build_verified_redirect(
                    &target.session.session_id,
                    &normalized_host,
                    redirect_to,
                    &hub.config.interstitial_secret,
                    is_https,
                ),
                Err(err) => policy::email_otp::render_email_login_page(&normalized_host, redirect_to, None, Some(&err)),
            };
        }

        if !policy::email_otp::has_valid_auth_cookie(
            req.headers(),
            &target.session.session_id,
            &normalized_host,
            &hub.config.interstitial_secret,
        ) {
            let path_and_query = req.uri().path_and_query().map(|pq| pq.as_str()).unwrap_or("/");
            return policy::email_otp::render_email_login_page(&normalized_host, path_and_query, None, None);
        }
    }

    let request_uuid = Uuid::new_v4();
    let request_id = request_uuid.to_string();
    let remote_ip = client_ip_addr.to_string();
    let is_ws_upgrade = is_websocket_upgrade(req.headers());

    let mut stream = match target.session.mux.open_stream().await {
        Ok(stream) => stream,
        Err(_) => {
            return (StatusCode::BAD_GATEWAY, "Tunnel client stream unavailable.").into_response();
        }
    };

    let matched_route_id =
        crate::hub::match_path_route(req.uri().path(), &target.path_routes).map(|route| route.id.clone());

    let is_trusted_replay_source = is_trusted_internal_source(
        peer_addr.map(|addr| addr.ip()),
        client_ip_addr,
        &hub.config.trusted_proxies,
    ) && (hub.config.internal_secret.trim().is_empty()
        || req
            .headers()
            .get("x-telpora-internal-secret")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v == hub.config.internal_secret.trim()));
    req.headers_mut().remove("x-telpora-internal-secret");
    let is_inbox_replay = is_trusted_replay_source
        && req
            .headers()
            .get("x-telpora-inbox-replay")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v == "1");
    let inbox_delivery_id = if is_inbox_replay {
        req.headers()
            .get("x-telpora-delivery-id")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
    } else {
        if !is_trusted_replay_source {
            req.headers_mut().remove("x-telpora-inbox-replay");
            req.headers_mut().remove("x-telpora-delivery-id");
        }
        None
    };

    let stream_header = StreamOpenHeader {
        stream_id: *request_uuid.as_bytes(),
        tunnel_key: target.tunnel_key.clone(),
        kind: if is_ws_upgrade {
            StreamKind::WebSocket {
                remote_ip: remote_ip.clone(),
                matched_route_id,
            }
        } else {
            StreamKind::Http {
                remote_ip: remote_ip.clone(),
                matched_route_id,
                is_inbox_replay,
                inbox_delivery_id,
            }
        },
    };

    if write_stream_header(&mut stream, &stream_header).await.is_err() {
        return (StatusCode::BAD_GATEWAY, "Failed to open tunnel data stream.").into_response();
    }

    let proto = extract_trusted_proto(
        req.headers(),
        peer_addr.map(|addr| addr.ip()),
        &hub.config.trusted_proxies,
        &hub.config.public_scheme,
    );

    inject_forwarding_headers(req.headers_mut(), &raw_host, &remote_ip, &proto, &request_id);

    let mut client_upgrade = if is_ws_upgrade {
        Some(hyper::upgrade::on(&mut req))
    } else {
        None
    };

    // Convert Axum request into a Hyper HTTP/1.1 request streamed over the Yamux stream.
    let (mut parts, body) = req.into_parts();
    parts.version = hyper::Version::HTTP_11;
    let counted_req_body = CountingBody::new(body, Arc::clone(&target.session.bytes_in));
    let upstream_req = Request::from_parts(parts, counted_req_body);

    let (mut sender, conn) = match tokio::time::timeout(
        std::time::Duration::from_secs(15),
        hyper::client::conn::http1::handshake(TokioIo::new(stream)),
    )
    .await
    {
        Ok(Ok(pair)) => pair,
        Ok(Err(err)) => {
            tracing::debug!(error = %err, "hyper handshake over yamux failed");
            return (StatusCode::BAD_GATEWAY, "Tunnel upstream handshake failed.").into_response();
        }
        Err(_) => {
            return (StatusCode::GATEWAY_TIMEOUT, "Tunnel upstream handshake timed out.").into_response();
        }
    };

    tokio::spawn(async move {
        if let Err(err) = conn.with_upgrades().await {
            tracing::debug!(error = %err, "tunnel upstream connection ended");
        }
    });

    let mut upstream_resp =
        match tokio::time::timeout(std::time::Duration::from_secs(60), sender.send_request(upstream_req)).await {
            Ok(Ok(resp)) => resp,
            Ok(Err(err)) => {
                tracing::debug!(error = %err, "tunnel upstream request failed");
                return (
                    StatusCode::BAD_GATEWAY,
                    "Local target did not return a valid HTTP response.",
                )
                    .into_response();
            }
            Err(_) => {
                return (
                    StatusCode::GATEWAY_TIMEOUT,
                    "Local target timed out waiting for headers.",
                )
                    .into_response();
            }
        };

    target.session.record_request(0, 0);

    if upstream_resp.status() == StatusCode::SWITCHING_PROTOCOLS
        && let Some(visitor_upgrade) = client_upgrade.take()
    {
        let upstream_upgrade = hyper::upgrade::on(&mut upstream_resp);
        let session = target.session.clone();
        tokio::spawn(async move {
            if let Ok((visitor_io, upstream_io)) = tokio::try_join!(visitor_upgrade, upstream_upgrade) {
                let mut visitor_stream = crate::tcp::CountingIo::new(
                    TokioIo::new(visitor_io),
                    Arc::clone(&session.bytes_in),
                    Arc::clone(&session.bytes_out),
                );
                let mut upstream_stream = TokioIo::new(upstream_io);
                let _ = tokio::io::copy_bidirectional(&mut visitor_stream, &mut upstream_stream).await;
            }
        });
    }

    let (resp_parts, resp_body) = upstream_resp.into_parts();
    let counted_resp_body = CountingBody::new(resp_body, Arc::clone(&target.session.bytes_out));
    Response::from_parts(resp_parts, Body::new(counted_resp_body))
}

struct CountingBody<B> {
    inner: B,
    counter: Arc<AtomicU64>,
}

impl<B> CountingBody<B> {
    fn new(inner: B, counter: Arc<AtomicU64>) -> Self {
        Self { inner, counter }
    }
}

impl<B> HttpBody for CountingBody<B>
where
    B: HttpBody<Data = Bytes> + Unpin,
{
    type Data = Bytes;
    type Error = B::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Self::Data>, Self::Error>>> {
        match Pin::new(&mut self.inner).poll_frame(cx) {
            Poll::Ready(Some(Ok(frame))) => {
                if let Some(data) = frame.data_ref() {
                    self.counter.fetch_add(data.len() as u64, Ordering::Relaxed);
                }
                Poll::Ready(Some(Ok(frame)))
            }
            other => other,
        }
    }

    fn is_end_stream(&self) -> bool {
        self.inner.is_end_stream()
    }

    fn size_hint(&self) -> SizeHint {
        self.inner.size_hint()
    }
}

fn inject_forwarding_headers(
    headers: &mut HeaderMap,
    original_host: &str,
    remote_ip: &str,
    proto: &str,
    request_id: &str,
) {
    if let Ok(val) = HeaderValue::from_str(original_host) {
        headers.insert("x-forwarded-host", val.clone());
        headers.insert("x-original-host", val);
    }
    if let Ok(val) = HeaderValue::from_str(remote_ip) {
        headers.insert("x-forwarded-for", val);
    }
    if let Ok(val) = HeaderValue::from_str(proto) {
        headers.insert("x-forwarded-proto", val);
    }
    if let Ok(val) = HeaderValue::from_str(request_id) {
        headers.insert(HEADER_REQUEST_ID, val);
    }
}

fn is_websocket_upgrade(headers: &HeaderMap) -> bool {
    let has_upgrade = headers
        .get(UPGRADE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.eq_ignore_ascii_case("websocket"));
    let has_connection = headers
        .get(CONNECTION)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.to_ascii_lowercase().contains("upgrade"));
    has_upgrade && has_connection
}

fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(axum::http::header::AUTHORIZATION)?.to_str().ok()?;
    let token = raw.strip_prefix("Bearer ")?.trim();
    if token.is_empty() { None } else { Some(token.to_owned()) }
}

/// Bridges Axum's `WebSocket` into a `Stream<Item = io::Result<Bytes>> + Sink<Bytes, Error = io::Error>`
/// for `telpora_protocol::transport::WsByteStream`.
struct AxumWsAdapter {
    socket: WebSocket,
}

impl AxumWsAdapter {
    fn new(socket: WebSocket) -> Self {
        Self { socket }
    }
}

impl Stream for AxumWsAdapter {
    type Item = Result<Bytes, io::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        loop {
            match Pin::new(&mut self.socket).poll_next(cx) {
                Poll::Ready(Some(Ok(Message::Binary(data)))) => return Poll::Ready(Some(Ok(data))),
                Poll::Ready(Some(Ok(Message::Close(_)))) => return Poll::Ready(None),
                Poll::Ready(Some(Ok(Message::Ping(_) | Message::Pong(_) | Message::Text(_)))) => continue,
                Poll::Ready(Some(Err(err))) => return Poll::Ready(Some(Err(io::Error::other(err)))),
                Poll::Ready(None) => return Poll::Ready(None),
                Poll::Pending => return Poll::Pending,
            }
        }
    }
}

impl Sink<Bytes> for AxumWsAdapter {
    type Error = io::Error;

    fn poll_ready(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.socket).poll_ready(cx).map_err(io::Error::other)
    }

    fn start_send(mut self: Pin<&mut Self>, item: Bytes) -> Result<(), Self::Error> {
        Pin::new(&mut self.socket)
            .start_send(Message::Binary(item))
            .map_err(io::Error::other)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.socket).poll_flush(cx).map_err(io::Error::other)
    }

    fn poll_close(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.socket).poll_close(cx).map_err(io::Error::other)
    }
}

fn is_trusted_internal_source(
    peer_ip: Option<std::net::IpAddr>,
    client_ip: std::net::IpAddr,
    trusted_proxies: &[String],
) -> bool {
    let is_trusted_ip = |ip: std::net::IpAddr| {
        ip.is_loopback() || trusted_proxies.iter().any(|cidr| crate::tcp::cidr_matches(cidr, ip))
    };
    let peer_ok = peer_ip.is_none_or(is_trusted_ip);
    peer_ok && is_trusted_ip(client_ip)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trusted_internal_source_rejects_external_peers_and_forwarded_external_clients() {
        let trusted = vec!["127.0.0.1/32".to_owned(), "10.0.0.0/8".to_owned()];

        assert!(is_trusted_internal_source(
            Some("127.0.0.1".parse().unwrap()),
            "127.0.0.1".parse().unwrap(),
            &trusted
        ));
        assert!(is_trusted_internal_source(
            Some("10.0.0.5".parse().unwrap()),
            "10.0.0.5".parse().unwrap(),
            &trusted
        ));
        // Public client behind Caddy (loopback peer, public XFF client IP) MUST NOT be trusted.
        assert!(!is_trusted_internal_source(
            Some("127.0.0.1".parse().unwrap()),
            "203.0.113.10".parse().unwrap(),
            &trusted
        ));
        // Direct untrusted peer MUST NOT be trusted.
        assert!(!is_trusted_internal_source(
            Some("198.51.100.7".parse().unwrap()),
            "198.51.100.7".parse().unwrap(),
            &trusted
        ));
    }
}
