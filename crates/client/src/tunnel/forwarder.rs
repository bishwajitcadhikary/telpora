use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use bytes::Bytes;
use http::header::{
    ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS, ACCESS_CONTROL_ALLOW_ORIGIN, CONNECTION, HOST,
    HeaderName, HeaderValue, UPGRADE,
};
use http::{HeaderMap, Method, Request, Response, StatusCode};
use http_body_util::combinators::BoxBody;
use http_body_util::{BodyExt, Empty, Full};
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::rt::TokioIo;
use telpora_protocol::frame::{StreamKind, read_stream_header};
use tokio::net::TcpStream;
use url::Url;

use crate::inspector::store::{InspectorStore, TrafficEntry, TrafficKind, now_millis};
use crate::inspector::tap::{
    TappedRequestBody, TappedResponseBody, box_tapped_body, box_tapped_request_body, copy_bidirectional_sniffed,
};

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum HostHeaderMode {
    #[default]
    Rewrite,
    Preserve,
    Custom(String),
}

impl HostHeaderMode {
    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(str::trim).filter(|s| !s.is_empty()) {
            None => Self::Rewrite,
            Some(v) if v.eq_ignore_ascii_case("rewrite") => Self::Rewrite,
            Some(v) if v.eq_ignore_ascii_case("preserve") => Self::Preserve,
            Some(custom) => Self::Custom(custom.to_owned()),
        }
    }
}

#[derive(Debug, Clone)]
pub struct LocalTarget {
    pub host: String,
    pub port: u16,
    pub authority: String,
    pub host_header: HostHeaderMode,
    pub request_headers: Vec<(HeaderName, HeaderValue)>,
    pub response_headers: Vec<(HeaderName, HeaderValue)>,
    pub prevent_cors: bool,
}

impl LocalTarget {
    pub fn parse(raw: &str, prevent_cors: bool) -> Result<Self, String> {
        Self::parse_with_options(raw, HostHeaderMode::Rewrite, Vec::new(), Vec::new(), prevent_cors)
    }

    pub fn parse_with_options(
        raw: &str,
        host_header: HostHeaderMode,
        request_headers: Vec<(HeaderName, HeaderValue)>,
        response_headers: Vec<(HeaderName, HeaderValue)>,
        prevent_cors: bool,
    ) -> Result<Self, String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == ":" {
            return Err(format!("Invalid target `{raw}`: target cannot be empty"));
        }
        let normalized = if trimmed.contains("://") {
            trimmed.to_owned()
        } else if trimmed.starts_with(':') && trimmed.len() > 1 && trimmed[1..].chars().all(|c| c.is_ascii_digit()) {
            format!("http://127.0.0.1{trimmed}")
        } else if trimmed.chars().all(|c| c.is_ascii_digit()) {
            format!("http://127.0.0.1:{trimmed}")
        } else {
            format!("http://{trimmed}")
        };

        let parsed = Url::parse(&normalized).map_err(|err| format!("Invalid target `{raw}`: {err}"))?;
        let host = parsed
            .host_str()
            .ok_or_else(|| format!("Target `{raw}` has no host"))?
            .to_owned();
        let port = parsed
            .port_or_known_default()
            .ok_or_else(|| format!("Target `{raw}` has no port"))?;

        let authority = if (parsed.scheme() == "http" && port == 80) || (parsed.scheme() == "https" && port == 443) {
            host.clone()
        } else {
            format!("{host}:{port}")
        };

        Ok(Self {
            host,
            port,
            authority,
            host_header,
            request_headers,
            response_headers,
            prevent_cors,
        })
    }

    pub fn connect_addr(&self) -> String {
        format!("{}:{}", self.host, self.port)
    }
}

#[derive(Debug, Clone)]
pub struct TunnelRouteTable {
    pub default_target: Arc<LocalTarget>,
    pub path_routes: HashMap<String, Arc<LocalTarget>>,
}

impl TunnelRouteTable {
    pub fn single(target: Arc<LocalTarget>) -> Self {
        Self {
            default_target: target,
            path_routes: HashMap::new(),
        }
    }

    pub fn resolve_http(&self, matched_route_id: Option<&str>) -> Arc<LocalTarget> {
        matched_route_id
            .and_then(|id| self.path_routes.get(id))
            .map(Arc::clone)
            .unwrap_or_else(|| Arc::clone(&self.default_target))
    }
}

pub type TunnelRoutingMap = HashMap<String, TunnelRouteTable>;

pub fn parse_header_pair(raw: &str) -> Result<(HeaderName, HeaderValue), String> {
    let (name_raw, value_raw) = raw
        .split_once(':')
        .ok_or_else(|| format!("Header `{raw}` must be formatted as `Name: Value`"))?;
    let name = HeaderName::from_bytes(name_raw.trim().as_bytes())
        .map_err(|err| format!("Invalid header name `{}`: {err}", name_raw.trim()))?;
    let value = HeaderValue::from_str(value_raw.trim())
        .map_err(|err| format!("Invalid header value for `{}`: {err}", name_raw.trim()))?;
    Ok((name, value))
}

pub fn apply_request_rewrites(target: &LocalTarget, headers: &mut HeaderMap) {
    match &target.host_header {
        HostHeaderMode::Rewrite => {
            if let Ok(val) = HeaderValue::from_str(&target.authority) {
                headers.insert(HOST, val);
            }
        }
        HostHeaderMode::Preserve => {}
        HostHeaderMode::Custom(custom) => {
            if let Ok(val) = HeaderValue::from_str(custom) {
                headers.insert(HOST, val);
            }
        }
    }

    if target.prevent_cors {
        headers.remove("origin");
    }

    for (name, value) in &target.request_headers {
        headers.insert(name.clone(), value.clone());
    }
}

pub fn apply_response_rewrites(target: &LocalTarget, headers: &mut HeaderMap) {
    if target.prevent_cors {
        inject_cors_headers(headers);
    }

    for (name, value) in &target.response_headers {
        headers.insert(name.clone(), value.clone());
    }
}

pub async fn handle_incoming_stream(
    mut stream: telpora_protocol::mux::MuxStream,
    routing: Arc<TunnelRoutingMap>,
    active_tcp_connections: Arc<AtomicUsize>,
    inspector: Option<Arc<InspectorStore>>,
    public_urls: Arc<HashMap<String, String>>,
) {
    let header = match read_stream_header(&mut stream).await {
        Ok(header) => header,
        Err(err) => {
            tracing::debug!(error = %err, "failed reading stream open header");
            return;
        }
    };

    let Some(route_table) = routing
        .get(&header.tunnel_key)
        .or_else(|| (routing.len() == 1).then(|| routing.values().next()).flatten())
    else {
        tracing::warn!(tunnel_key = %header.tunnel_key, "no local route table for tunnel_key");
        return;
    };

    match header.kind {
        StreamKind::Http { matched_route_id, .. } | StreamKind::WebSocket { matched_route_id, .. } => {
            let target = route_table.resolve_http(matched_route_id.as_deref());
            let tunnel_key = header.tunnel_key.clone();
            let public_url = public_urls
                .get(&tunnel_key)
                .cloned()
                .unwrap_or_else(|| format!("http://{}", target.connect_addr()));
            let service = service_fn(move |req: Request<Incoming>| {
                let target = Arc::clone(&target);
                let inspector = inspector.clone();
                let tunnel_key = tunnel_key.clone();
                let public_url = public_url.clone();
                async move { Ok::<_, Infallible>(proxy_http_request(req, target, inspector, tunnel_key, public_url).await) }
            });

            if let Err(err) = hyper::server::conn::http1::Builder::new()
                .keep_alive(false)
                .serve_connection(TokioIo::new(stream), service)
                .with_upgrades()
                .await
            {
                tracing::debug!(error = %err, "local http forwarder connection ended");
            }
        }
        StreamKind::Tcp { remote_ip, remote_port } => {
            let target = Arc::clone(&route_table.default_target);
            let active = active_tcp_connections.fetch_add(1, Ordering::Relaxed) + 1;
            eprintln!("tcp + {remote_ip}:{remote_port} (active: {active})");

            match TcpStream::connect(target.connect_addr()).await {
                Ok(mut local_tcp) => {
                    let _ = tokio::io::copy_bidirectional(&mut stream, &mut local_tcp).await;
                }
                Err(err) => {
                    eprintln!("tcp ! failed connecting to {}: {err}", target.connect_addr());
                }
            }

            let remaining = active_tcp_connections.fetch_sub(1, Ordering::Relaxed).saturating_sub(1);
            eprintln!("tcp - {remote_ip}:{remote_port} (active: {remaining})");
        }
    }
}

type ProxyBody = BoxBody<Bytes, hyper::Error>;

async fn proxy_http_request(
    mut req: Request<Incoming>,
    target: Arc<LocalTarget>,
    inspector: Option<Arc<InspectorStore>>,
    tunnel_key: String,
    public_url: String,
) -> Response<ProxyBody> {
    if target.prevent_cors && req.method() == Method::OPTIONS {
        let mut resp = Response::builder()
            .status(StatusCode::NO_CONTENT)
            .body(empty_body())
            .expect("static preflight response");
        apply_response_rewrites(&target, resp.headers_mut());
        return resp;
    }

    let is_ws = is_websocket_upgrade(req.headers());
    let mut inbound_upgrade = if is_ws {
        Some(hyper::upgrade::on(&mut req))
    } else {
        None
    };

    let started_at_ms = now_millis();
    let timer = Instant::now();
    let method_str = req.method().as_str().to_owned();
    let path_str = req.uri().path().to_owned();
    let query_str = req.uri().query().map(ToOwned::to_owned);
    let captured_req_headers: Vec<(String, String)> = req
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();

    apply_request_rewrites(&target, req.headers_mut());

    // 1. Check Local Mock Rules (intercepts even when local server is stopped).
    if !is_ws
        && let Some(ref store) = inspector
        && let Some(mock) = store.mocks.match_request(&tunnel_key, &method_str, &path_str)
    {
        let req_bytes = req
            .into_body()
            .collect()
            .await
            .map(|c| c.to_bytes())
            .unwrap_or_default();
        if mock.delay_ms > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(mock.delay_ms.min(10_000))).await;
        }
        let status = StatusCode::from_u16(mock.status).unwrap_or(StatusCode::OK);
        let mut resp_builder = Response::builder().status(status);
        let mut resp_headers = mock.headers.clone();
        resp_headers.push(("x-telpora-mock".to_owned(), mock.name.clone()));
        for (k, v) in &resp_headers {
            if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
                resp_builder = resp_builder.header(hn, hv);
            }
        }
        let mut resp = resp_builder
            .body(full_body(Bytes::from(mock.body.clone())))
            .unwrap_or_else(|_| {
                Response::builder()
                    .status(status)
                    .body(empty_body())
                    .expect("mock resp")
            });
        apply_response_rewrites(&target, resp.headers_mut());

        let (req_body_str, req_skipped) = store.sanitize_body(&path_str, None, &captured_req_headers, &req_bytes);
        let webhook = store.decode_webhook(&path_str, &captured_req_headers, req_body_str.as_deref());
        store.record_entry(TrafficEntry {
            id: uuid::Uuid::new_v4().to_string(),
            parent_entry_id: None,
            tunnel_key,
            public_url,
            local_target: format!("mock:{}", mock.name),
            kind: TrafficKind::Http,
            method: method_str,
            path: path_str,
            query: query_str,
            status: Some(status.as_u16()),
            duration_ms: Some(timer.elapsed().as_millis() as u64),
            started_at_ms,
            request_headers: captured_req_headers,
            request_body: req_body_str,
            request_body_skipped: req_skipped,
            response_headers: resp_headers,
            response_body: Some(mock.body),
            response_body_skipped: None,
            webhook,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        });
        return resp;
    }

    // 2. Check Live Breakpoints (pauses matching request until user edits/forwards or aborts).
    let mut breakpoint_override_body: Option<Bytes> = None;
    let mut final_method_str = method_str.clone();
    let mut final_path_str = path_str.clone();
    let mut final_query_str = query_str.clone();
    let mut final_req_headers = captured_req_headers.clone();

    if !is_ws
        && let Some(ref store) = inspector
        && let Some(rule) = store.breakpoints.match_rule(&tunnel_key, &method_str, &path_str)
    {
        let (mut parts, body) = req.into_parts();
        let max_bp_bytes = store.max_body_bytes().max(64 * 1024);
        let req_bytes = match http_body_util::Limited::new(body, max_bp_bytes).collect().await {
            Ok(collected) => collected.to_bytes(),
            Err(_) => {
                return text_response(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    format!("Request body exceeded breakpoint capture limit ({max_bp_bytes} bytes)."),
                );
            }
        };
        let body_text = String::from_utf8_lossy(&req_bytes).to_string();
        let (paused, rx) = store.breakpoints.register_pause(
            &rule,
            &tunnel_key,
            &public_url,
            &method_str,
            &path_str,
            query_str.clone(),
            captured_req_headers.clone(),
            body_text,
        );
        let pause_id = paused.id.clone();
        store.emit_breakpoint_hit(paused);

        let resolution = store
            .breakpoints
            .wait_for_resolution(&pause_id, rx, std::time::Duration::from_secs(120))
            .await;
        store.emit_breakpoint_resolved(pause_id);

        match resolution {
            Some(crate::inspector::breakpoints::BreakpointResolution::MockResponse { status, headers, body }) => {
                let code = StatusCode::from_u16(status).unwrap_or(StatusCode::OK);
                let mut rb = Response::builder().status(code);
                for (k, v) in &headers {
                    if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
                        rb = rb.header(hn, hv);
                    }
                }
                let mut resp = rb
                    .body(full_body(Bytes::from(body.clone())))
                    .unwrap_or_else(|_| Response::builder().status(code).body(empty_body()).expect("bp resp"));
                apply_response_rewrites(&target, resp.headers_mut());

                let (req_body_str, req_skipped) =
                    store.sanitize_body(&path_str, None, &captured_req_headers, &req_bytes);
                let webhook = store.decode_webhook(&path_str, &captured_req_headers, req_body_str.as_deref());
                store.record_entry(TrafficEntry {
                    id: uuid::Uuid::new_v4().to_string(),
                    parent_entry_id: None,
                    tunnel_key,
                    public_url,
                    local_target: format!("breakpoint-mock:{}", rule.name),
                    kind: TrafficKind::Http,
                    method: method_str,
                    path: path_str,
                    query: query_str,
                    status: Some(code.as_u16()),
                    duration_ms: Some(timer.elapsed().as_millis() as u64),
                    started_at_ms,
                    request_headers: captured_req_headers,
                    request_body: req_body_str,
                    request_body_skipped: req_skipped,
                    response_headers: headers,
                    response_body: Some(body),
                    response_body_skipped: None,
                    webhook,
                    ws_frames: Vec::new(),
                    sse_events: Vec::new(),
                });
                return resp;
            }
            Some(crate::inspector::breakpoints::BreakpointResolution::Abort { status, message }) => {
                let code = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
                let (req_body_str, req_skipped) =
                    store.sanitize_body(&path_str, None, &captured_req_headers, &req_bytes);
                let webhook = store.decode_webhook(&path_str, &captured_req_headers, req_body_str.as_deref());
                store.record_entry(TrafficEntry {
                    id: uuid::Uuid::new_v4().to_string(),
                    parent_entry_id: None,
                    tunnel_key,
                    public_url,
                    local_target: format!("breakpoint-aborted:{}", rule.name),
                    kind: TrafficKind::Http,
                    method: method_str,
                    path: path_str,
                    query: query_str,
                    status: Some(code.as_u16()),
                    duration_ms: Some(timer.elapsed().as_millis() as u64),
                    started_at_ms,
                    request_headers: captured_req_headers,
                    request_body: req_body_str,
                    request_body_skipped: req_skipped,
                    response_headers: vec![("content-type".into(), "text/plain; charset=utf-8".into())],
                    response_body: Some(message.clone()),
                    response_body_skipped: None,
                    webhook,
                    ws_frames: Vec::new(),
                    sse_events: Vec::new(),
                });
                return Response::builder()
                    .status(code)
                    .body(full_body(Bytes::from(message)))
                    .expect("bp abort");
            }
            Some(crate::inspector::breakpoints::BreakpointResolution::Forward {
                method: edited_method,
                path: edited_path,
                query: edited_query,
                headers: edited_headers,
                body: edited_body,
            }) => {
                if let Ok(m) = Method::from_bytes(edited_method.trim().to_ascii_uppercase().as_bytes()) {
                    parts.method = m;
                    final_method_str = edited_method;
                }
                let new_pq = match edited_query.as_deref().filter(|q| !q.is_empty()) {
                    Some(q) => format!("{edited_path}?{q}"),
                    None => edited_path.clone(),
                };
                if let Ok(uri) = new_pq.parse::<http::Uri>() {
                    parts.uri = uri;
                    final_path_str = edited_path;
                    final_query_str = edited_query;
                }
                parts.headers.clear();
                for (k, v) in &edited_headers {
                    if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
                        parts.headers.insert(hn, hv);
                    }
                }
                apply_request_rewrites(&target, &mut parts.headers);
                final_req_headers = edited_headers;
                breakpoint_override_body = Some(Bytes::from(edited_body));
                let new_body = breakpoint_override_body.clone().unwrap_or_default();
                let mut forward_req = Request::from_parts(parts, full_body(new_body.clone()));
                forward_req.headers_mut().remove("content-length");
                let id = uuid::Uuid::new_v4().to_string();
                let (req_body_str, req_skipped) =
                    store.sanitize_body(&final_path_str, None, &final_req_headers, &new_body);
                let webhook = store.decode_webhook(&final_path_str, &final_req_headers, req_body_str.as_deref());
                store.record_entry(TrafficEntry {
                    id: id.clone(),
                    parent_entry_id: None,
                    tunnel_key,
                    public_url,
                    local_target: target.connect_addr(),
                    kind: TrafficKind::Http,
                    method: final_method_str,
                    path: final_path_str.clone(),
                    query: final_query_str,
                    status: None,
                    duration_ms: None,
                    started_at_ms,
                    request_headers: final_req_headers,
                    request_body: req_body_str,
                    request_body_skipped: req_skipped,
                    response_headers: Vec::new(),
                    response_body: None,
                    response_body_skipped: None,
                    webhook,
                    ws_frames: Vec::new(),
                    sse_events: Vec::new(),
                });
                return forward_prepared_http_request(
                    forward_req,
                    target,
                    Some(Arc::clone(store)),
                    Some(id),
                    final_path_str,
                    timer,
                )
                .await;
            }
            None => {
                // Timed out — record entry and forward original buffered body untouched.
                let id = uuid::Uuid::new_v4().to_string();
                let (req_body_str, req_skipped) =
                    store.sanitize_body(&final_path_str, None, &final_req_headers, &req_bytes);
                let webhook = store.decode_webhook(&final_path_str, &final_req_headers, req_body_str.as_deref());
                store.record_entry(TrafficEntry {
                    id: id.clone(),
                    parent_entry_id: None,
                    tunnel_key,
                    public_url,
                    local_target: target.connect_addr(),
                    kind: TrafficKind::Http,
                    method: final_method_str,
                    path: final_path_str.clone(),
                    query: final_query_str,
                    status: None,
                    duration_ms: None,
                    started_at_ms,
                    request_headers: final_req_headers,
                    request_body: req_body_str,
                    request_body_skipped: req_skipped,
                    response_headers: Vec::new(),
                    response_body: None,
                    response_body_skipped: None,
                    webhook,
                    ws_frames: Vec::new(),
                    sse_events: Vec::new(),
                });
                let mut forward_req = Request::from_parts(parts, full_body(req_bytes.clone()));
                forward_req.headers_mut().remove("content-length");
                return forward_prepared_http_request(
                    forward_req,
                    target,
                    Some(Arc::clone(store)),
                    Some(id),
                    final_path_str,
                    timer,
                )
                .await;
            }
        }
    }
    let _ = (
        &breakpoint_override_body,
        &final_method_str,
        &final_path_str,
        &final_query_str,
        &final_req_headers,
    );

    let (entry_id, upstream_req): (Option<String>, Request<ProxyBody>) = if let Some(ref store) = inspector {
        let id = uuid::Uuid::new_v4().to_string();
        if is_ws {
            let (parts, body) = req.into_parts();
            store.record_entry(TrafficEntry {
                id: id.clone(),
                parent_entry_id: None,
                tunnel_key,
                public_url,
                local_target: target.connect_addr(),
                kind: TrafficKind::Ws,
                method: method_str,
                path: path_str.clone(),
                query: query_str,
                status: None,
                duration_ms: None,
                started_at_ms,
                request_headers: captured_req_headers,
                request_body: None,
                request_body_skipped: None,
                response_headers: Vec::new(),
                response_body: None,
                response_body_skipped: None,
                webhook: None,
                ws_frames: Vec::new(),
                sse_events: Vec::new(),
            });
            (Some(id), Request::from_parts(parts, body.boxed()))
        } else {
            let (parts, body) = req.into_parts();
            let initial_webhook = store.decode_webhook(&path_str, &captured_req_headers, None);
            store.record_entry(TrafficEntry {
                id: id.clone(),
                parent_entry_id: None,
                tunnel_key,
                public_url,
                local_target: target.connect_addr(),
                kind: TrafficKind::Http,
                method: method_str,
                path: path_str.clone(),
                query: query_str,
                status: None,
                duration_ms: None,
                started_at_ms,
                request_headers: captured_req_headers.clone(),
                request_body: None,
                request_body_skipped: None,
                response_headers: Vec::new(),
                response_body: None,
                response_body_skipped: None,
                webhook: initial_webhook,
                ws_frames: Vec::new(),
                sse_events: Vec::new(),
            });
            let tapped_req = TappedRequestBody::new(
                body,
                Arc::clone(store),
                id.clone(),
                path_str.clone(),
                captured_req_headers,
            );
            (
                Some(id),
                Request::from_parts(parts, box_tapped_request_body(tapped_req)),
            )
        }
    } else {
        let (parts, body) = req.into_parts();
        (None, Request::from_parts(parts, body.boxed()))
    };

    let tcp = match TcpStream::connect(target.connect_addr()).await {
        Ok(stream) => stream,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(
                StatusCode::BAD_GATEWAY,
                format!(
                    "Telpora could not connect to local target {}: {err}",
                    target.connect_addr()
                ),
            );
        }
    };

    let (mut sender, conn) = match hyper::client::conn::http1::handshake(TokioIo::new(tcp)).await {
        Ok(pair) => pair,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(StatusCode::BAD_GATEWAY, format!("Local HTTP handshake failed: {err}"));
        }
    };

    tokio::spawn(async move {
        if let Err(err) = conn.with_upgrades().await {
            tracing::debug!(error = %err, "local upstream connection closed");
        }
    });

    let mut upstream_resp = match sender.send_request(upstream_req).await {
        Ok(resp) => resp,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(
                StatusCode::BAD_GATEWAY,
                format!("Local target failed to respond: {err}"),
            );
        }
    };

    if upstream_resp.status() == StatusCode::SWITCHING_PROTOCOLS
        && let Some(edge_upgrade) = inbound_upgrade.take()
    {
        let local_upgrade = hyper::upgrade::on(&mut upstream_resp);
        let ws_inspector = inspector.clone();
        let ws_entry_id = entry_id.clone();
        tokio::spawn(async move {
            if let Ok((edge_io, local_io)) = tokio::try_join!(edge_upgrade, local_upgrade) {
                let mut edge_stream = TokioIo::new(edge_io);
                let mut local_stream = TokioIo::new(local_io);
                if let (Some(store), Some(id)) = (ws_inspector, ws_entry_id) {
                    let _ = copy_bidirectional_sniffed(&mut edge_stream, &mut local_stream, id, store).await;
                } else {
                    let _ = tokio::io::copy_bidirectional(&mut edge_stream, &mut local_stream).await;
                }
            }
        });
    }

    apply_response_rewrites(&target, upstream_resp.headers_mut());

    let resp_status = upstream_resp.status().as_u16();
    let resp_headers: Vec<(String, String)> = upstream_resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();
    let is_sse = resp_headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("content-type") && v.to_ascii_lowercase().contains("text/event-stream"));

    let (parts, body) = upstream_resp.into_parts();
    if let (Some(store), Some(id)) = (inspector, entry_id) {
        store.update_entry(&id, |e| {
            e.status = Some(resp_status);
            e.duration_ms = Some(timer.elapsed().as_millis() as u64);
            e.response_headers = resp_headers.clone();
            if is_sse {
                e.kind = TrafficKind::Sse;
            }
        });
        let tapped = TappedResponseBody::new(body, store, id, path_str, resp_status, resp_headers, is_sse);
        Response::from_parts(parts, box_tapped_body(tapped))
    } else {
        Response::from_parts(parts, body.boxed())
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
        .is_some_and(|v| v.split(',').any(|token| token.trim().eq_ignore_ascii_case("upgrade")));
    has_upgrade && has_connection
}

fn inject_cors_headers(headers: &mut HeaderMap) {
    headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    headers.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, PATCH, DELETE, OPTIONS"),
    );
    headers.insert(ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("*"));
}

fn full_body(bytes: Bytes) -> ProxyBody {
    Full::new(bytes).map_err(|never| match never {}).boxed()
}

async fn forward_prepared_http_request(
    upstream_req: Request<ProxyBody>,
    target: Arc<LocalTarget>,
    inspector: Option<Arc<InspectorStore>>,
    entry_id: Option<String>,
    path_str: String,
    timer: Instant,
) -> Response<ProxyBody> {
    let tcp = match TcpStream::connect(target.connect_addr()).await {
        Ok(stream) => stream,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(
                StatusCode::BAD_GATEWAY,
                format!(
                    "Telpora could not connect to local target {}: {err}",
                    target.connect_addr()
                ),
            );
        }
    };

    let (mut sender, conn) = match hyper::client::conn::http1::handshake(TokioIo::new(tcp)).await {
        Ok(pair) => pair,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(StatusCode::BAD_GATEWAY, format!("Local HTTP handshake failed: {err}"));
        }
    };
    tokio::spawn(async move {
        let _ = conn.with_upgrades().await;
    });

    let mut upstream_resp = match sender.send_request(upstream_req).await {
        Ok(resp) => resp,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(
                StatusCode::BAD_GATEWAY,
                format!("Local target failed to respond: {err}"),
            );
        }
    };

    apply_response_rewrites(&target, upstream_resp.headers_mut());
    let resp_status = upstream_resp.status().as_u16();
    let resp_headers: Vec<(String, String)> = upstream_resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();
    let is_sse = resp_headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("content-type") && v.to_ascii_lowercase().contains("text/event-stream"));

    let (parts, body) = upstream_resp.into_parts();
    if let (Some(store), Some(id)) = (inspector, entry_id) {
        store.update_entry(&id, |e| {
            e.status = Some(resp_status);
            e.duration_ms = Some(timer.elapsed().as_millis() as u64);
            e.response_headers = resp_headers.clone();
            if is_sse {
                e.kind = TrafficKind::Sse;
            }
        });
        let tapped = TappedResponseBody::new(body, store, id, path_str, resp_status, resp_headers, is_sse);
        Response::from_parts(parts, box_tapped_body(tapped))
    } else {
        Response::from_parts(parts, body.boxed())
    }
}

fn empty_body() -> ProxyBody {
    Empty::<Bytes>::new().map_err(|never| match never {}).boxed()
}

fn text_response(status: StatusCode, body: String) -> Response<ProxyBody> {
    Response::builder()
        .status(status)
        .header("content-type", "text/plain; charset=utf-8")
        .body(Full::new(Bytes::from(body)).map_err(|never| match never {}).boxed())
        .expect("static error response")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_host_and_custom_request_response_headers() {
        let req_h = vec![parse_header_pair("X-Env: tunnel").unwrap()];
        let resp_h = vec![parse_header_pair("X-Frame-Options: SAMEORIGIN").unwrap()];
        let target = LocalTarget::parse_with_options(
            "http://127.0.0.1:3000",
            HostHeaderMode::Custom("myapp.local".to_owned()),
            req_h,
            resp_h,
            true,
        )
        .unwrap();

        let mut req_headers = HeaderMap::new();
        req_headers.insert(HOST, HeaderValue::from_static("demo.telpora.io"));
        req_headers.insert("origin", HeaderValue::from_static("https://evil.example"));
        apply_request_rewrites(&target, &mut req_headers);

        assert_eq!(req_headers.get(HOST).unwrap(), "myapp.local");
        assert_eq!(req_headers.get("x-env").unwrap(), "tunnel");
        assert!(req_headers.get("origin").is_none());

        let mut resp_headers = HeaderMap::new();
        apply_response_rewrites(&target, &mut resp_headers);
        assert_eq!(resp_headers.get("x-frame-options").unwrap(), "SAMEORIGIN");
        assert_eq!(resp_headers.get(ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(), "*");
    }

    #[test]
    fn preserve_host_header_mode_keeps_original_host() {
        let target =
            LocalTarget::parse_with_options(":8080", HostHeaderMode::Preserve, Vec::new(), Vec::new(), false).unwrap();
        assert_eq!(target.connect_addr(), "127.0.0.1:8080");

        let mut req_headers = HeaderMap::new();
        req_headers.insert(HOST, HeaderValue::from_static("demo.telpora.io"));
        apply_request_rewrites(&target, &mut req_headers);
        assert_eq!(req_headers.get(HOST).unwrap(), "demo.telpora.io");

        assert!(LocalTarget::parse("", false).is_err());
        assert!(LocalTarget::parse(":", false).is_err());
    }

    #[tokio::test]
    async fn prevent_cors_handles_options_preflight_without_upstream() {
        let target = Arc::new(
            LocalTarget::parse_with_options(
                "http://127.0.0.1:1",
                HostHeaderMode::Rewrite,
                Vec::new(),
                vec![parse_header_pair("X-Custom: ok").unwrap()],
                true,
            )
            .unwrap(),
        );

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server_target = Arc::clone(&target);
        let server_task = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let service = service_fn(move |req: Request<Incoming>| {
                let t = Arc::clone(&server_target);
                async move {
                    Ok::<_, Infallible>(
                        proxy_http_request(req, t, None, "primary".to_owned(), "http://127.0.0.1:1".to_owned()).await,
                    )
                }
            });
            let _ = hyper::server::conn::http1::Builder::new()
                .keep_alive(false)
                .serve_connection(TokioIo::new(stream), service)
                .await;
        });

        let resp = reqwest::Client::new()
            .request(Method::OPTIONS, format!("http://{addr}/api/test"))
            .header("origin", "https://app.example.com")
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::NO_CONTENT);
        assert_eq!(resp.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(), "*");
        assert!(resp.headers().get(ACCESS_CONTROL_ALLOW_METHODS).is_some());
        assert_eq!(resp.headers().get("x-custom").unwrap(), "ok");

        let _ = server_task.await;
    }
}
