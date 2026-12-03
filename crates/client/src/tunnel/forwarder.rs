use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use bytes::Bytes;
use http::header::{
    ACCESS_CONTROL_ALLOW_CREDENTIALS, ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS,
    ACCESS_CONTROL_ALLOW_ORIGIN, CONNECTION, CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_TYPE, HOST, HeaderName,
    HeaderValue, LOCATION, ORIGIN, REFERER, SET_COOKIE, TRANSFER_ENCODING, UPGRADE, VARY,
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
    pub use_tls: bool,
    pub dual_stack_loopback: bool,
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
        let port_only =
            (trimmed.starts_with(':') && trimmed.len() > 1 && trimmed[1..].chars().all(|c| c.is_ascii_digit()))
                || trimmed.chars().all(|c| c.is_ascii_digit());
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

        let use_tls = parsed.scheme().eq_ignore_ascii_case("https");
        let dual_stack_loopback = port_only || host.eq_ignore_ascii_case("localhost");
        let authority = if (!use_tls && port == 80) || (use_tls && port == 443) {
            host.clone()
        } else {
            format!("{host}:{port}")
        };

        Ok(Self {
            host,
            port,
            authority,
            use_tls,
            dual_stack_loopback,
            host_header,
            request_headers,
            response_headers,
            prevent_cors,
        })
    }

    pub fn scheme(&self) -> &'static str {
        if self.use_tls { "https" } else { "http" }
    }

    pub fn origin(&self) -> String {
        format!("{}://{}", self.scheme(), self.authority)
    }

    pub fn connect_addr(&self) -> String {
        format!("{}:{}", self.host, self.port)
    }
}

#[derive(Debug, Clone)]
pub struct TunnelRouteTable {
    pub scope_key: String,
    pub default_target: Arc<LocalTarget>,
    pub path_routes: HashMap<String, Arc<LocalTarget>>,
}

impl TunnelRouteTable {
    pub fn single(target: Arc<LocalTarget>) -> Self {
        Self {
            scope_key: String::new(),
            default_target: target,
            path_routes: HashMap::new(),
        }
    }

    pub fn single_scoped(target: Arc<LocalTarget>, scope_key: String) -> Self {
        Self {
            scope_key,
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
    apply_request_rewrites_with_public_url(target, headers, None);
}

pub fn apply_request_rewrites_with_public_url(target: &LocalTarget, headers: &mut HeaderMap, public_url: Option<&str>) {
    let mut parsed_public_origin: Option<String> = None;
    if let Some(pub_url) = public_url
        && let Ok(parsed) = Url::parse(pub_url)
    {
        if let Some(pub_host) = parsed.host_str() {
            let pub_authority = match parsed.port() {
                Some(p) => format!("{pub_host}:{p}"),
                None => pub_host.to_owned(),
            };
            parsed_public_origin = Some(format!("{}://{pub_authority}", parsed.scheme()));
            if !headers.contains_key("x-forwarded-host")
                && let Ok(val) = HeaderValue::from_str(&pub_authority)
            {
                headers.insert(HeaderName::from_static("x-forwarded-host"), val.clone());
                headers.insert(HeaderName::from_static("x-original-host"), val);
            }
        }
        if !headers.contains_key("x-forwarded-proto")
            && let Ok(val) = HeaderValue::from_str(parsed.scheme())
        {
            headers.insert(HeaderName::from_static("x-forwarded-proto"), val);
        }
        if !headers.contains_key("x-forwarded-port") {
            let port_str = parsed
                .port_or_known_default()
                .map(|p| p.to_string())
                .unwrap_or_else(|| {
                    if parsed.scheme() == "https" {
                        "443".into()
                    } else {
                        "80".into()
                    }
                });
            if let Ok(val) = HeaderValue::from_str(&port_str) {
                headers.insert(HeaderName::from_static("x-forwarded-port"), val);
            }
        }
    }

    match &target.host_header {
        HostHeaderMode::Rewrite => {
            if let Ok(val) = HeaderValue::from_str(&target.authority) {
                headers.insert(HOST, val);
            }
            // Rewrite same-tunnel Origin & Referer to local target origin so Laravel CSRF/Sanctum,
            // Rails, Django, phpMyAdmin, and Vite 6 accept proxied browser mutations seamlessly.
            if let Some(ref pub_origin) = parsed_public_origin {
                let target_origin = target.origin();
                let alt_pub_origin = pub_origin
                    .strip_prefix("https://")
                    .map(|h| format!("http://{h}"))
                    .or_else(|| pub_origin.strip_prefix("http://").map(|h| format!("https://{h}")));

                if !target.prevent_cors
                    && let Some(orig) = headers.get(ORIGIN).and_then(|v| v.to_str().ok()).map(str::to_owned)
                    && (orig.eq_ignore_ascii_case(pub_origin)
                        || alt_pub_origin.as_deref().is_some_and(|a| orig.eq_ignore_ascii_case(a)))
                    && let Ok(val) = HeaderValue::from_str(&target_origin)
                {
                    headers.insert(ORIGIN, val);
                }

                if let Some(referer) = headers.get(REFERER).and_then(|v| v.to_str().ok()).map(str::to_owned) {
                    let rewritten = rewrite_origin_prefix(&referer, pub_origin, &target_origin).or_else(|| {
                        alt_pub_origin
                            .as_deref()
                            .and_then(|a| rewrite_origin_prefix(&referer, a, &target_origin))
                    });
                    if let Some(new_ref) = rewritten
                        && let Ok(val) = HeaderValue::from_str(&new_ref)
                    {
                        headers.insert(REFERER, val);
                    }
                }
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
        headers.remove(ORIGIN);
    }

    for (name, value) in &target.request_headers {
        headers.insert(name.clone(), value.clone());
    }
}

fn rewrite_origin_prefix(value: &str, from_origin: &str, to_origin: &str) -> Option<String> {
    if value.len() < from_origin.len() {
        return None;
    }
    if value[..from_origin.len()].eq_ignore_ascii_case(from_origin) {
        let rest = &value[from_origin.len()..];
        if rest.is_empty() || rest.starts_with('/') || rest.starts_with('?') || rest.starts_with('#') {
            return Some(format!("{to_origin}{rest}"));
        }
    }
    None
}

pub fn apply_response_rewrites(target: &LocalTarget, headers: &mut HeaderMap) {
    apply_response_rewrites_with_context(target, headers, None, None);
}

pub fn apply_response_rewrites_with_public_url(
    target: &LocalTarget,
    headers: &mut HeaderMap,
    public_url: Option<&str>,
) {
    apply_response_rewrites_with_context(target, headers, public_url, None);
}

pub fn apply_response_rewrites_with_context(
    target: &LocalTarget,
    headers: &mut HeaderMap,
    public_url: Option<&str>,
    request_origin: Option<&str>,
) {
    if let Some(pub_url) = public_url {
        let public_origin = pub_url.trim_end_matches('/');
        if let Some(loc) = headers
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned)
            && let Some(rewritten) = rewrite_redirect_location(&loc, target, public_origin)
            && let Ok(val) = HeaderValue::from_str(&rewritten)
        {
            headers.insert(LOCATION, val);
        }

        // Strip local host Domain=<target.host> from Set-Cookie so browser accepts cookies on the tunnel host.
        if headers.contains_key(SET_COOKIE) {
            let cookies: Vec<HeaderValue> = headers
                .get_all(SET_COOKIE)
                .iter()
                .map(|val| {
                    let Ok(raw) = val.to_str() else {
                        return val.clone();
                    };
                    let stripped = strip_cookie_domain(raw, &target.host);
                    HeaderValue::from_str(&stripped).unwrap_or_else(|_| val.clone())
                })
                .collect();
            headers.remove(SET_COOKIE);
            for c in cookies {
                headers.append(SET_COOKIE, c);
            }
        }
    }

    if target.prevent_cors {
        inject_cors_headers(headers, request_origin);
    }

    for (name, value) in &target.response_headers {
        headers.insert(name.clone(), value.clone());
    }
}

fn rewrite_redirect_location(location: &str, target: &LocalTarget, public_origin: &str) -> Option<String> {
    let mut candidates = vec![
        format!("https://{}", target.authority),
        format!("http://{}", target.authority),
        format!("https://{}", target.host),
        format!("http://{}", target.host),
    ];
    // If public origin is HTTPS, also upgrade insecure http://<public_host> redirects to https://.
    if let Some(pub_rest) = public_origin.strip_prefix("https://") {
        candidates.push(format!("http://{pub_rest}"));
    }
    // Alias localhost <-> 127.0.0.1 <-> [::1] on the same port so local redirects rewrite seamlessly.
    if matches!(
        target.host.to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "[::1]"
    ) {
        for alias in ["localhost", "127.0.0.1", "[::1]"] {
            if !alias.eq_ignore_ascii_case(&target.host) {
                let auth = if (!target.use_tls && target.port == 80) || (target.use_tls && target.port == 443) {
                    alias.to_owned()
                } else {
                    format!("{alias}:{}", target.port)
                };
                candidates.push(format!("https://{auth}"));
                candidates.push(format!("http://{auth}"));
            }
        }
    }
    for prefix in candidates {
        if let Some(rewritten) = rewrite_origin_prefix(location, &prefix, public_origin) {
            return Some(rewritten);
        }
    }
    None
}

fn strip_cookie_domain(cookie: &str, local_host: &str) -> String {
    let lower_host = local_host.to_ascii_lowercase();
    let dotted_host = format!(".{lower_host}");
    cookie
        .split(';')
        .filter(|part| {
            let trimmed = part.trim();
            if let Some((k, v)) = trimmed.split_once('=')
                && k.trim().eq_ignore_ascii_case("domain")
            {
                let dom = v.trim().to_ascii_lowercase();
                return dom != lower_host && dom != dotted_host;
            }
            true
        })
        .collect::<Vec<_>>()
        .join(";")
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
            let scope_key = if route_table.scope_key.trim().is_empty() {
                tunnel_key.clone()
            } else {
                route_table.scope_key.clone()
            };
            let public_url = public_urls
                .get(&tunnel_key)
                .cloned()
                .unwrap_or_else(|| format!("http://{}", target.connect_addr()));
            let service = service_fn(move |req: Request<Incoming>| {
                let target = Arc::clone(&target);
                let inspector = inspector.clone();
                let tunnel_key = tunnel_key.clone();
                let scope_key = scope_key.clone();
                let public_url = public_url.clone();
                async move {
                    Ok::<_, Infallible>(
                        proxy_http_request(req, target, inspector, tunnel_key, scope_key, public_url).await,
                    )
                }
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
            tracing::info!(remote = %format!("{remote_ip}:{remote_port}"), active, "tcp stream opened");

            match connect_local_tcp(&target).await {
                Ok(mut local_tcp) => {
                    let _ = tokio::io::copy_bidirectional(&mut stream, &mut local_tcp).await;
                }
                Err(err) => {
                    tracing::warn!(target = %target.connect_addr(), error = %err, "tcp local connect failed");
                }
            }

            let remaining = active_tcp_connections.fetch_sub(1, Ordering::Relaxed).saturating_sub(1);
            tracing::info!(remote = %format!("{remote_ip}:{remote_port}"), active = remaining, "tcp stream closed");
        }
    }
}

type ProxyBody = BoxBody<Bytes, hyper::Error>;

async fn proxy_http_request(
    mut req: Request<Incoming>,
    target: Arc<LocalTarget>,
    inspector: Option<Arc<InspectorStore>>,
    tunnel_key: String,
    scope_key: String,
    public_url: String,
) -> Response<ProxyBody> {
    let capture_enabled = inspector
        .as_ref()
        .is_some_and(|s| !s.is_capture_paused(&tunnel_key, &scope_key));
    let incoming_origin = req
        .headers()
        .get(ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);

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

    if target.prevent_cors && req.method() == Method::OPTIONS {
        let mut resp = Response::builder()
            .status(StatusCode::NO_CONTENT)
            .body(empty_body())
            .expect("static preflight response");
        apply_response_rewrites_with_context(
            &target,
            resp.headers_mut(),
            Some(&public_url),
            incoming_origin.as_deref(),
        );
        if capture_enabled && let Some(ref store) = inspector {
            let resp_headers: Vec<(String, String)> = resp
                .headers()
                .iter()
                .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
                .collect();
            store.record_entry(TrafficEntry {
                id: uuid::Uuid::new_v4().to_string(),
                parent_entry_id: None,
                tunnel_key,
                scope_key,
                public_url,
                local_target: "cors-preflight".to_owned(),
                kind: TrafficKind::Http,
                method: method_str,
                path: path_str,
                query: query_str,
                status: Some(204),
                duration_ms: Some(timer.elapsed().as_millis() as u64),
                started_at_ms,
                request_headers: captured_req_headers,
                request_body: None,
                request_body_skipped: None,
                response_headers: resp_headers,
                response_body: None,
                response_body_skipped: None,
                webhook: None,
                ws_frames: Vec::new(),
                sse_events: Vec::new(),
            });
        }
        return resp;
    }

    let is_ws = is_websocket_upgrade(req.headers());
    let mut inbound_upgrade = if is_ws {
        Some(hyper::upgrade::on(&mut req))
    } else {
        None
    };

    apply_request_rewrites_with_public_url(&target, req.headers_mut(), Some(&public_url));

    // 1. Check Local Mock Rules (intercepts even when local server is stopped).
    if !is_ws
        && let Some(ref store) = inspector
        && let Some(mock) = store
            .mocks
            .match_request(&tunnel_key, &scope_key, &method_str, &path_str)
    {
        let max_mock_bytes = store.max_body_bytes().max(64 * 1024);
        let req_bytes = http_body_util::Limited::new(req.into_body(), max_mock_bytes)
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

        if capture_enabled {
            let (req_body_str, req_skipped) = store.sanitize_body(&path_str, None, &captured_req_headers, &req_bytes);
            let webhook = store.decode_webhook(&path_str, &captured_req_headers, req_body_str.as_deref());
            store.record_entry(TrafficEntry {
                id: uuid::Uuid::new_v4().to_string(),
                parent_entry_id: None,
                tunnel_key,
                scope_key,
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
        }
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
        && let Some(rule) = store
            .breakpoints
            .match_rule(&tunnel_key, &scope_key, &method_str, &path_str)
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
            &scope_key,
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
                    scope_key,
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
                    scope_key,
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
                    if k.eq_ignore_ascii_case("content-encoding") {
                        continue;
                    }
                    if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
                        parts.headers.append(hn, hv);
                    }
                }
                apply_request_rewrites_with_public_url(&target, &mut parts.headers, Some(&public_url));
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
                    scope_key,
                    public_url: public_url.clone(),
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
                    public_url,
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
                    scope_key,
                    public_url: public_url.clone(),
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
                    public_url,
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

    let (entry_id, upstream_req): (Option<String>, Request<ProxyBody>) =
        if capture_enabled && let Some(ref store) = inspector {
            let id = uuid::Uuid::new_v4().to_string();
            if is_ws {
                let (parts, body) = req.into_parts();
                store.record_entry(TrafficEntry {
                    id: id.clone(),
                    parent_entry_id: None,
                    tunnel_key,
                    scope_key,
                    public_url: public_url.clone(),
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
                    scope_key,
                    public_url: public_url.clone(),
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

    let mut sender = match connect_local_http1(&target).await {
        Ok(sender) => sender,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(StatusCode::BAD_GATEWAY, err);
        }
    };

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

    apply_response_rewrites_with_context(
        &target,
        upstream_resp.headers_mut(),
        Some(&public_url),
        incoming_origin.as_deref(),
    );

    let resp_status = upstream_resp.status().as_u16();
    let resp_headers: Vec<(String, String)> = upstream_resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();
    let is_sse = resp_headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("content-type") && v.to_ascii_lowercase().contains("text/event-stream"));

    let (mut parts, body) = upstream_resp.into_parts();

    // Rewrite embedded local HTTP/HTTPS origins & mixed-content http://<public_host> URLs
    // in HTML/JSON/CSS responses (bounded to 4 MiB) so local Valet/Herd/Laravel/Vite apps
    // served over HTTPS tunnels load assets cleanly without `(blocked:mixed-content)`.
    if target.host_header == HostHeaderMode::Rewrite && !is_sse && should_rewrite_response_body(&parts.headers) {
        let raw_bytes = match body.collect().await {
            Ok(collected) => collected.to_bytes(),
            Err(_) => return Response::from_parts(parts, empty_body()),
        };
        let final_bytes = if raw_bytes.len() <= MAX_REWRITE_BODY_BYTES {
            let encoding = parts
                .headers
                .get(CONTENT_ENCODING)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_ascii_lowercase());
            let decoded = match encoding.as_deref() {
                None | Some("") | Some("identity") => Some((raw_bytes.to_vec(), false)),
                Some(enc) => decompress_for_rewrite(enc, &raw_bytes).map(|b| (b, true)),
            };
            if let Some((plain, was_compressed)) = decoded
                && let Ok(text) = String::from_utf8(plain)
            {
                if let Some(rewritten) = rewrite_body_urls(&text, &target, &public_url) {
                    let bytes = Bytes::from(rewritten.into_bytes());
                    if was_compressed {
                        parts.headers.remove(CONTENT_ENCODING);
                    }
                    bytes
                } else {
                    raw_bytes
                }
            } else {
                raw_bytes
            }
        } else {
            raw_bytes
        };

        // `full_body(final_bytes)` sends a known-length body; strip `Transfer-Encoding`
        // so HTTP/1.1 never carries both `Transfer-Encoding: chunked` and `Content-Length`.
        parts.headers.remove(TRANSFER_ENCODING);
        if let Ok(len_val) = HeaderValue::from_str(&final_bytes.len().to_string()) {
            parts.headers.insert(CONTENT_LENGTH, len_val);
        } else {
            parts.headers.remove(CONTENT_LENGTH);
        }

        let updated_headers: Vec<(String, String)> = parts
            .headers
            .iter()
            .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
            .collect();
        if let (Some(store), Some(id)) = (inspector, entry_id) {
            let (resp_body_str, resp_skipped) =
                store.sanitize_body(&path_str, Some(resp_status), &updated_headers, &final_bytes);
            store.update_entry(&id, |e| {
                e.status = Some(resp_status);
                e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                e.response_headers = updated_headers;
                e.response_body = resp_body_str;
                e.response_body_skipped = resp_skipped;
            });
        }
        return Response::from_parts(parts, full_body(final_bytes));
    }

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

const MAX_REWRITE_BODY_BYTES: usize = 4 * 1024 * 1024;

fn should_rewrite_response_body(headers: &HeaderMap) -> bool {
    if let Some(len) = headers
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<usize>().ok())
        && len > MAX_REWRITE_BODY_BYTES
    {
        return false;
    }
    let ct = headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    ct.contains("text/html") || ct.contains("application/json") || ct.contains("+json") || ct.contains("text/css")
}

fn decompress_for_rewrite(encoding: &str, data: &[u8]) -> Option<Vec<u8>> {
    use std::io::Read;
    let mut out = Vec::new();
    match encoding {
        "gzip" => {
            let dec = flate2::read::GzDecoder::new(data);
            dec.take((MAX_REWRITE_BODY_BYTES + 1) as u64)
                .read_to_end(&mut out)
                .ok()?;
        }
        "deflate" => {
            let dec = flate2::read::ZlibDecoder::new(data);
            dec.take((MAX_REWRITE_BODY_BYTES + 1) as u64)
                .read_to_end(&mut out)
                .ok()?;
        }
        "br" => {
            let dec = brotli::Decompressor::new(data, 4096);
            dec.take((MAX_REWRITE_BODY_BYTES + 1) as u64)
                .read_to_end(&mut out)
                .ok()?;
        }
        "zstd" => {
            let dec = zstd::stream::read::Decoder::new(data).ok()?;
            dec.take((MAX_REWRITE_BODY_BYTES + 1) as u64)
                .read_to_end(&mut out)
                .ok()?;
        }
        _ => return None,
    }
    (out.len() <= MAX_REWRITE_BODY_BYTES).then_some(out)
}

pub fn rewrite_body_urls(body: &str, target: &LocalTarget, public_url: &str) -> Option<String> {
    let public_origin = public_url.trim_end_matches('/');
    let parsed_pub = Url::parse(public_origin).ok()?;
    let pub_host = parsed_pub.host_str()?;
    let pub_authority = match parsed_pub.port() {
        Some(p) => format!("{pub_host}:{p}"),
        None => pub_host.to_owned(),
    };
    let pub_scheme = parsed_pub.scheme();
    let escaped_public = format!("{pub_scheme}:\\/\\/{pub_authority}");

    let mut pairs: Vec<(String, String)> = Vec::new();
    if pub_scheme.eq_ignore_ascii_case("https") {
        // Fix mixed-content when upstream generated http://<public_host> URLs.
        pairs.push((format!("http://{pub_authority}"), public_origin.to_owned()));
        pairs.push((format!("http:\\/\\/{pub_authority}"), escaped_public.clone()));
    }

    // Rewrite embedded local target URLs (e.g. http://kitchen.test -> https://kitchen.tpl.qd.je).
    let mut local_authorities = vec![target.authority.clone()];
    if target.host != target.authority {
        local_authorities.push(target.host.clone());
    }
    for auth in local_authorities {
        if !auth.eq_ignore_ascii_case(&pub_authority) {
            pairs.push((format!("https://{auth}"), public_origin.to_owned()));
            pairs.push((format!("http://{auth}"), public_origin.to_owned()));
            pairs.push((format!("https:\\/\\/{auth}"), escaped_public.clone()));
            pairs.push((format!("http:\\/\\/{auth}"), escaped_public.clone()));
        }
    }

    let mut out = body.to_owned();
    let mut changed = false;
    for (from, to) in pairs {
        if out.contains(&from) {
            out = out.replace(&from, &to);
            changed = true;
        }
    }
    changed.then_some(out)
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

fn inject_cors_headers(headers: &mut HeaderMap, request_origin: Option<&str>) {
    if let Some(origin) = request_origin.map(str::trim).filter(|o| !o.is_empty())
        && let Ok(val) = HeaderValue::from_str(origin)
    {
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, val);
        headers.insert(ACCESS_CONTROL_ALLOW_CREDENTIALS, HeaderValue::from_static("true"));
        headers.append(VARY, HeaderValue::from_static("Origin"));
    } else {
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    }
    headers.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, PATCH, DELETE, OPTIONS"),
    );
    headers.insert(ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("*"));
}

fn full_body(bytes: Bytes) -> ProxyBody {
    Full::new(bytes).map_err(|never| match never {}).boxed()
}

static SHARED_LOCAL_TLS_CONFIG: OnceLock<Arc<rustls::ClientConfig>> = OnceLock::new();

fn local_tls_config() -> Arc<rustls::ClientConfig> {
    Arc::clone(SHARED_LOCAL_TLS_CONFIG.get_or_init(|| {
        let mut tls_cfg =
            rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .with_safe_default_protocol_versions()
                .expect("local TLS protocol versions")
                .dangerous()
                .with_custom_certificate_verifier(Arc::new(LocalInsecureCertVerifier))
                .with_no_client_auth();
        tls_cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
        Arc::new(tls_cfg)
    }))
}

/// Connects to the local target with `TCP_NODELAY`, a 10s connect timeout, and
/// Happy-Eyeballs IPv4/IPv6 loopback fallback for port-only and `localhost` targets
/// (critical for Vite/Next.js servers bound only to `[::1]`).
async fn connect_local_tcp(target: &LocalTarget) -> Result<TcpStream, String> {
    let connect_timeout = Duration::from_secs(10);
    let stream = if target.dual_stack_loopback {
        let v4_addr = std::net::SocketAddr::from(([127, 0, 0, 1], target.port));
        let v6_addr = std::net::SocketAddr::from(([0, 0, 0, 0, 0, 0, 0, 1], target.port));
        match tokio::time::timeout(Duration::from_millis(250), TcpStream::connect(v4_addr)).await {
            Ok(Ok(s)) => s,
            _ => match tokio::time::timeout(connect_timeout, TcpStream::connect(v6_addr)).await {
                Ok(Ok(s)) => s,
                _ => tokio::time::timeout(connect_timeout, TcpStream::connect(v4_addr))
                    .await
                    .map_err(|_| format!("Timed out connecting to local target {}", target.connect_addr()))?
                    .map_err(|err| {
                        format!(
                            "Telpora could not connect to local target {} (tried 127.0.0.1 and [::1]): {err}",
                            target.connect_addr()
                        )
                    })?,
            },
        }
    } else {
        tokio::time::timeout(connect_timeout, TcpStream::connect(target.connect_addr()))
            .await
            .map_err(|_| format!("Timed out connecting to local target {}", target.connect_addr()))?
            .map_err(|err| {
                format!(
                    "Telpora could not connect to local target {}: {err}",
                    target.connect_addr()
                )
            })?
    };

    let _ = stream.set_nodelay(true);
    Ok(stream)
}

async fn connect_local_http1(
    target: &LocalTarget,
) -> Result<hyper::client::conn::http1::SendRequest<ProxyBody>, String> {
    let tcp = connect_local_tcp(target).await?;

    if target.use_tls {
        let connector = tokio_rustls::TlsConnector::from(local_tls_config());
        // Strip IPv6 brackets (e.g. "[::1]" -> "::1") before calling ServerName::try_from.
        let sni_host = target.host.trim_start_matches('[').trim_end_matches(']').to_owned();
        let server_name = rustls::pki_types::ServerName::try_from(sni_host)
            .map_err(|_| format!("Invalid TLS host `{}`", target.host))?;
        let tls_stream = tokio::time::timeout(Duration::from_secs(10), connector.connect(server_name, tcp))
            .await
            .map_err(|_| format!("Local TLS handshake to {} timed out (10s)", target.connect_addr()))?
            .map_err(|err| format!("Local TLS handshake to {} failed: {err}", target.connect_addr()))?;

        let (sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tls_stream))
            .await
            .map_err(|err| format!("Local HTTPS HTTP/1 handshake failed: {err}"))?;
        tokio::spawn(async move {
            if let Err(err) = conn.with_upgrades().await {
                tracing::debug!(error = %err, "local TLS upstream connection closed");
            }
        });
        Ok(sender)
    } else {
        let (sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp))
            .await
            .map_err(|err| format!("Local HTTP handshake failed: {err}"))?;
        tokio::spawn(async move {
            if let Err(err) = conn.with_upgrades().await {
                tracing::debug!(error = %err, "local upstream connection closed");
            }
        });
        Ok(sender)
    }
}

#[derive(Debug)]
struct LocalInsecureCertVerifier;

impl rustls::client::danger::ServerCertVerifier for LocalInsecureCertVerifier {
    fn verify_server_cert(
        &self,
        _end_entity: &rustls::pki_types::CertificateDer<'_>,
        _intermediates: &[rustls::pki_types::CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        _ocsp_response: &[u8],
        _now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &rustls::pki_types::CertificateDer<'_>,
        _dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &rustls::pki_types::CertificateDer<'_>,
        _dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        rustls::crypto::ring::default_provider()
            .signature_verification_algorithms
            .supported_schemes()
    }
}

async fn forward_prepared_http_request(
    upstream_req: Request<ProxyBody>,
    target: Arc<LocalTarget>,
    inspector: Option<Arc<InspectorStore>>,
    entry_id: Option<String>,
    path_str: String,
    public_url: String,
    timer: Instant,
) -> Response<ProxyBody> {
    let mut sender = match connect_local_http1(&target).await {
        Ok(sender) => sender,
        Err(err) => {
            if let (Some(store), Some(id)) = (&inspector, &entry_id) {
                store.update_entry(id, |e| {
                    e.status = Some(502);
                    e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                });
            }
            return text_response(StatusCode::BAD_GATEWAY, err);
        }
    };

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

    apply_response_rewrites_with_context(&target, upstream_resp.headers_mut(), Some(&public_url), None);
    let resp_status = upstream_resp.status().as_u16();
    let resp_headers: Vec<(String, String)> = upstream_resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();
    let is_sse = resp_headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("content-type") && v.to_ascii_lowercase().contains("text/event-stream"));

    let (mut parts, body) = upstream_resp.into_parts();

    // Rewrite embedded local HTTP/HTTPS origins & mixed-content http://<public_host> URLs
    // in HTML/JSON/CSS responses (bounded to 4 MiB) so local Valet/Herd/Laravel/Vite apps
    // served over HTTPS tunnels load assets cleanly without `(blocked:mixed-content)`.
    if target.host_header == HostHeaderMode::Rewrite && !is_sse && should_rewrite_response_body(&parts.headers) {
        let raw_bytes = match body.collect().await {
            Ok(collected) => collected.to_bytes(),
            Err(_) => return Response::from_parts(parts, empty_body()),
        };
        let final_bytes = if raw_bytes.len() <= MAX_REWRITE_BODY_BYTES {
            let encoding = parts
                .headers
                .get(CONTENT_ENCODING)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_ascii_lowercase());
            let decoded = match encoding.as_deref() {
                None | Some("") | Some("identity") => Some((raw_bytes.to_vec(), false)),
                Some(enc) => decompress_for_rewrite(enc, &raw_bytes).map(|b| (b, true)),
            };
            if let Some((plain, was_compressed)) = decoded
                && let Ok(text) = String::from_utf8(plain)
            {
                if let Some(rewritten) = rewrite_body_urls(&text, &target, &public_url) {
                    let bytes = Bytes::from(rewritten.into_bytes());
                    if was_compressed {
                        parts.headers.remove(CONTENT_ENCODING);
                    }
                    bytes
                } else {
                    raw_bytes
                }
            } else {
                raw_bytes
            }
        } else {
            raw_bytes
        };

        // `full_body(final_bytes)` sends a known-length body; strip `Transfer-Encoding`
        // so HTTP/1.1 never carries both `Transfer-Encoding: chunked` and `Content-Length`.
        parts.headers.remove(TRANSFER_ENCODING);
        if let Ok(len_val) = HeaderValue::from_str(&final_bytes.len().to_string()) {
            parts.headers.insert(CONTENT_LENGTH, len_val);
        } else {
            parts.headers.remove(CONTENT_LENGTH);
        }

        let updated_headers: Vec<(String, String)> = parts
            .headers
            .iter()
            .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
            .collect();
        if let (Some(store), Some(id)) = (inspector, entry_id) {
            let (resp_body_str, resp_skipped) =
                store.sanitize_body(&path_str, Some(resp_status), &updated_headers, &final_bytes);
            store.update_entry(&id, |e| {
                e.status = Some(resp_status);
                e.duration_ms = Some(timer.elapsed().as_millis() as u64);
                e.response_headers = updated_headers;
                e.response_body = resp_body_str;
                e.response_body_skipped = resp_skipped;
            });
        }
        return Response::from_parts(parts, full_body(final_bytes));
    }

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
    fn rewrites_local_and_mixed_content_urls_in_html_and_inertia_json() {
        let target = LocalTarget::parse("http://kitchen.test", false).unwrap();
        let html = r#"
            <link rel="stylesheet" href="http://kitchen.test/build/assets/app.css" />
            <script type="module" src="http://kitchen.tpl.qd.je/build/assets/app.js"></script>
            <div data-page='{"url":"http:\/\/kitchen.test\/login","api":"http:\/\/kitchen.tpl.qd.je\/api"}'></div>
        "#;
        let rewritten = rewrite_body_urls(html, &target, "https://kitchen.tpl.qd.je").expect("should rewrite");
        assert!(rewritten.contains("https://kitchen.tpl.qd.je/build/assets/app.css"));
        assert!(rewritten.contains("https://kitchen.tpl.qd.je/build/assets/app.js"));
        assert!(rewritten.contains(r#"https:\/\/kitchen.tpl.qd.je\/login"#));
        assert!(rewritten.contains(r#"https:\/\/kitchen.tpl.qd.je\/api"#));
        assert!(!rewritten.contains("http://kitchen.test"));
        assert!(!rewritten.contains("http://kitchen.tpl.qd.je"));
    }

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
                        proxy_http_request(
                            req,
                            t,
                            None,
                            "primary".to_owned(),
                            "http:primary".to_owned(),
                            "http://127.0.0.1:1".to_owned(),
                        )
                        .await,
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
        assert_eq!(
            resp.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(),
            "https://app.example.com"
        );
        assert_eq!(resp.headers().get(ACCESS_CONTROL_ALLOW_CREDENTIALS).unwrap(), "true");
        assert!(resp.headers().get(ACCESS_CONTROL_ALLOW_METHODS).is_some());
        assert_eq!(resp.headers().get("x-custom").unwrap(), "ok");

        let _ = server_task.await;
    }

    #[test]
    fn rewrites_same_tunnel_origin_referer_and_loopback_redirects() {
        let target = LocalTarget::parse("http://127.0.0.1:8000", false).unwrap();
        let mut req_headers = HeaderMap::new();
        req_headers.insert(ORIGIN, HeaderValue::from_static("https://app.tpl.qd.je"));
        req_headers.insert(
            REFERER,
            HeaderValue::from_static("https://app.tpl.qd.je/login?next=/dashboard"),
        );
        apply_request_rewrites_with_public_url(&target, &mut req_headers, Some("https://app.tpl.qd.je"));
        assert_eq!(req_headers.get(HOST).unwrap(), "127.0.0.1:8000");
        assert_eq!(req_headers.get(ORIGIN).unwrap(), "http://127.0.0.1:8000");
        assert_eq!(
            req_headers.get(REFERER).unwrap(),
            "http://127.0.0.1:8000/login?next=/dashboard"
        );

        let mut resp_headers = HeaderMap::new();
        resp_headers.insert(
            LOCATION,
            HeaderValue::from_static("http://localhost:8000/dashboard?ok=1"),
        );
        apply_response_rewrites_with_public_url(&target, &mut resp_headers, Some("https://app.tpl.qd.je"));
        assert_eq!(
            resp_headers.get(LOCATION).unwrap(),
            "https://app.tpl.qd.je/dashboard?ok=1"
        );
    }
}
