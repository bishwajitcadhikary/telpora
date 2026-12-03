pub mod breakpoints;
pub mod diff;
pub mod export;
pub mod mocks;
pub mod store;
pub mod tap;

/// Shared HTTP request matcher used by both Live Breakpoints and Local Mock Rules.
pub fn matches_request_rule(
    enabled: bool,
    rule_tunnel_key: Option<&str>,
    rule_method: Option<&str>,
    path_pattern: &str,
    tunnel_key: &str,
    method: &str,
    path: &str,
) -> bool {
    if !enabled {
        return false;
    }
    if let Some(tk) = rule_tunnel_key
        && !tk.trim().is_empty()
        && tk != tunnel_key
    {
        return false;
    }
    if let Some(m) = rule_method
        && !m.trim().is_empty()
        && !m.eq_ignore_ascii_case("ANY")
        && !m.eq_ignore_ascii_case(method)
    {
        return false;
    }
    let pat = path_pattern.trim();
    if pat.is_empty() || pat == "*" {
        return true;
    }
    if let Some(prefix) = pat.strip_suffix('*') {
        path.starts_with(prefix)
    } else {
        path == pat || path.starts_with(&format!("{}/", pat.trim_end_matches('/')))
    }
}

use std::net::SocketAddr;
use std::sync::{Arc, OnceLock};
use std::time::Instant;

static SPA_FALLBACK_FACTORY: OnceLock<fn() -> Router> = OnceLock::new();

pub fn set_spa_fallback_factory(factory: fn() -> Router) {
    let _ = SPA_FALLBACK_FACTORY.set(factory);
}

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

use crate::inspector::store::{EntryFilter, InspectorStore, TrafficEntry, TrafficKind, now_millis};

pub struct InspectorServerHandle {
    pub addr: SocketAddr,
    task: JoinHandle<()>,
}

impl InspectorServerHandle {
    pub fn url(&self) -> String {
        format!("http://{}", self.addr)
    }
}

impl Drop for InspectorServerHandle {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Debug, Deserialize)]
struct EntriesQuery {
    q: Option<String>,
    method: Option<String>,
    status: Option<String>,
    kind: Option<String>,
    tunnel: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ExportQuery {
    #[serde(default = "default_export_format")]
    format: String,
}

fn default_export_format() -> String {
    "curl".to_owned()
}

#[derive(Debug, Deserialize)]
pub struct ReplayModifiedPayload {
    pub parent_entry_id: Option<String>,
    pub tunnel_key: Option<String>,
    pub local_target: Option<String>,
    pub public_url: Option<String>,
    pub method: String,
    pub path: String,
    pub query: Option<String>,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
}

pub async fn start_inspector_server(
    preferred_port: u16,
    store: Arc<InspectorStore>,
) -> Result<InspectorServerHandle, std::io::Error> {
    let fallback = SPA_FALLBACK_FACTORY.get().map(|f| f());
    start_inspector_server_with_fallback(preferred_port, store, fallback).await
}

pub async fn start_inspector_server_with_fallback(
    preferred_port: u16,
    store: Arc<InspectorStore>,
    spa_fallback: Option<Router>,
) -> Result<InspectorServerHandle, std::io::Error> {
    let mut last_err = None;
    let mut bound_listener = None;
    for offset in 0..25_u16 {
        let port = preferred_port.saturating_add(offset);
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(listener) => {
                bound_listener = Some(listener);
                break;
            }
            Err(err) => last_err = Some(err),
        }
    }

    let listener = bound_listener.ok_or_else(|| {
        last_err.unwrap_or_else(|| std::io::Error::new(std::io::ErrorKind::AddrInUse, "no free inspector port"))
    })?;
    let addr = listener.local_addr()?;

    let mut router = build_inspector_router(store);
    if let Some(fallback) = spa_fallback {
        router = router.fallback_service(fallback);
    } else {
        router = router.route(
            "/",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
                    "<!doctype html><title>Telpora Local Inspector</title>",
                )
            }),
        );
    }
    let task = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    Ok(InspectorServerHandle { addr, task })
}

pub fn build_inspector_router(store: Arc<InspectorStore>) -> Router {
    Router::new()
        .route("/api/tunnels", get(get_tunnels))
        .route("/api/entries", get(list_entries))
        .route("/api/entries", delete(clear_entries))
        .route("/api/entries/replay-modified", post(replay_modified))
        .route("/api/entries/{id}", get(get_entry))
        .route("/api/entries/{id}/replay", post(replay_entry))
        .route("/api/entries/{id}/export", get(export_entry_handler))
        .route("/api/ws", get(ws_handler))
        .with_state(store)
}

pub async fn replay_entry_direct(store: &Arc<InspectorStore>, id: &str) -> Result<TrafficEntry, String> {
    let original = store.get_entry(id).ok_or_else(|| format!("Entry `{id}` not found"))?;
    execute_replay_core(
        store,
        ReplayModifiedPayload {
            parent_entry_id: Some(original.id),
            tunnel_key: Some(original.tunnel_key),
            local_target: Some(original.local_target),
            public_url: Some(original.public_url),
            method: original.method,
            path: original.path,
            query: original.query,
            headers: original.request_headers,
            body: original.request_body,
        },
    )
    .await
}

pub async fn execute_replay_core(
    store: &Arc<InspectorStore>,
    payload: ReplayModifiedPayload,
) -> Result<TrafficEntry, String> {
    let parent = payload.parent_entry_id.as_deref().and_then(|pid| store.get_entry(pid));

    let local_target = payload
        .local_target
        .or_else(|| parent.as_ref().map(|p| p.local_target.clone()))
        .or_else(|| store.tunnels().first().map(|t| t.local_target.clone()))
        .ok_or_else(|| "No local target available for replay".to_owned())?;

    let tunnel_key = payload
        .tunnel_key
        .or_else(|| parent.as_ref().map(|p| p.tunnel_key.clone()))
        .unwrap_or_else(|| "primary".to_owned());
    let public_url = payload
        .public_url
        .or_else(|| parent.as_ref().map(|p| p.public_url.clone()))
        .unwrap_or_else(|| format!("http://{local_target}"));

    let method = Method::from_bytes(payload.method.trim().to_ascii_uppercase().as_bytes())
        .map_err(|_| "Invalid HTTP method".to_owned())?;

    let normalized_path = if payload.path.starts_with('/') {
        payload.path.clone()
    } else {
        format!("/{}", payload.path)
    };
    let target_base = if local_target.contains("://") {
        local_target.trim_end_matches('/').to_owned()
    } else {
        format!("http://{}", local_target.trim_end_matches('/'))
    };
    let url = match payload.query.as_deref().filter(|q| !q.is_empty()) {
        Some(q) => format!("{target_base}{normalized_path}?{q}"),
        None => format!("{target_base}{normalized_path}"),
    };

    let client = reqwest::Client::new();
    let mut builder = client.request(method.clone(), &url);
    for (k, v) in &payload.headers {
        if k.eq_ignore_ascii_case("host") || k.eq_ignore_ascii_case("content-length") {
            continue;
        }
        if let (Ok(name), Ok(val)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
            builder = builder.header(name, val);
        }
    }
    if let Some(ref body) = payload.body {
        builder = builder.body(body.clone());
    }

    let started_at_ms = now_millis();
    let timer = Instant::now();
    let resp = builder
        .send()
        .await
        .map_err(|err| format!("Replay request failed: {err}"))?;

    let status = resp.status().as_u16();
    let resp_headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();
    let resp_bytes = resp.bytes().await.unwrap_or_default();
    let duration_ms = timer.elapsed().as_millis() as u64;

    let (response_body, response_body_skipped) =
        store.sanitize_body(&normalized_path, Some(status), &resp_headers, &resp_bytes);
    let webhook = store.decode_webhook(&normalized_path, &payload.headers, payload.body.as_deref());

    let entry = TrafficEntry {
        id: uuid::Uuid::new_v4().to_string(),
        parent_entry_id: payload.parent_entry_id,
        tunnel_key,
        public_url,
        local_target,
        kind: TrafficKind::Http,
        method: method.as_str().to_owned(),
        path: normalized_path,
        query: payload.query,
        status: Some(status),
        duration_ms: Some(duration_ms),
        started_at_ms,
        request_headers: payload.headers,
        request_body: payload.body,
        request_body_skipped: None,
        response_headers: resp_headers,
        response_body,
        response_body_skipped,
        webhook,
        ws_frames: Vec::new(),
        sse_events: Vec::new(),
    };
    store.record_entry(entry.clone());
    Ok(entry)
}

async fn get_tunnels(State(store): State<Arc<InspectorStore>>) -> impl IntoResponse {
    Json(json!({ "tunnels": store.tunnels() }))
}

async fn list_entries(
    State(store): State<Arc<InspectorStore>>,
    Query(query): Query<EntriesQuery>,
) -> impl IntoResponse {
    let entries = store.list_entries(&EntryFilter {
        q: query.q,
        method: query.method,
        status: query.status,
        kind: query.kind,
        tunnel: query.tunnel,
    });
    Json(json!({ "entries": entries }))
}

async fn clear_entries(State(store): State<Arc<InspectorStore>>) -> impl IntoResponse {
    store.clear();
    StatusCode::NO_CONTENT
}

async fn get_entry(State(store): State<Arc<InspectorStore>>, Path(id): Path<String>) -> Response {
    match store.get_entry(&id) {
        Some(entry) => Json(entry).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "Entry not found" }))).into_response(),
    }
}

async fn export_entry_handler(
    State(store): State<Arc<InspectorStore>>,
    Path(id): Path<String>,
    Query(query): Query<ExportQuery>,
) -> Response {
    let Some(entry) = store.get_entry(&id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Entry not found" }))).into_response();
    };

    match export::export_entry(&entry, &query.format) {
        Ok((content_type, body)) => ([(header::CONTENT_TYPE, content_type)], body).into_response(),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn replay_entry(State(store): State<Arc<InspectorStore>>, Path(id): Path<String>) -> Response {
    let Some(original) = store.get_entry(&id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Entry not found" }))).into_response();
    };

    let payload = ReplayModifiedPayload {
        parent_entry_id: Some(original.id.clone()),
        tunnel_key: Some(original.tunnel_key.clone()),
        local_target: Some(original.local_target.clone()),
        public_url: Some(original.public_url.clone()),
        method: original.method.clone(),
        path: original.path.clone(),
        query: original.query.clone(),
        headers: original.request_headers.clone(),
        body: original.request_body.clone(),
    };

    execute_replay(store, payload).await
}

async fn replay_modified(
    State(store): State<Arc<InspectorStore>>,
    Json(payload): Json<ReplayModifiedPayload>,
) -> Response {
    execute_replay(store, payload).await
}

async fn execute_replay(store: Arc<InspectorStore>, payload: ReplayModifiedPayload) -> Response {
    let parent = payload.parent_entry_id.as_deref().and_then(|id| store.get_entry(id));

    let local_target = payload
        .local_target
        .or_else(|| parent.as_ref().map(|p| p.local_target.clone()))
        .or_else(|| store.tunnels().first().map(|t| t.local_target.clone()));

    let Some(local_target) = local_target else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "No local target available for replay" })),
        )
            .into_response();
    };

    let tunnel_key = payload
        .tunnel_key
        .or_else(|| parent.as_ref().map(|p| p.tunnel_key.clone()))
        .unwrap_or_else(|| "primary".to_owned());
    let public_url = payload
        .public_url
        .or_else(|| parent.as_ref().map(|p| p.public_url.clone()))
        .unwrap_or_else(|| format!("http://{local_target}"));

    let Ok(method) = Method::from_bytes(payload.method.trim().to_ascii_uppercase().as_bytes()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Invalid HTTP method" }))).into_response();
    };

    let normalized_path = if payload.path.starts_with('/') {
        payload.path.clone()
    } else {
        format!("/{}", payload.path)
    };
    let target_base = if local_target.contains("://") {
        local_target.trim_end_matches('/').to_owned()
    } else {
        format!("http://{}", local_target.trim_end_matches('/'))
    };
    let url = match payload.query.as_deref().filter(|q| !q.is_empty()) {
        Some(q) => format!("{target_base}{normalized_path}?{q}"),
        None => format!("{target_base}{normalized_path}"),
    };

    let client = reqwest::Client::new();
    let mut builder = client.request(method.clone(), &url);
    for (k, v) in &payload.headers {
        if k.eq_ignore_ascii_case("host") || k.eq_ignore_ascii_case("content-length") {
            continue;
        }
        if let (Ok(name), Ok(val)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
            builder = builder.header(name, val);
        }
    }
    if let Some(ref body) = payload.body {
        builder = builder.body(body.clone());
    }

    let started_at_ms = now_millis();
    let timer = Instant::now();
    let resp = match builder.send().await {
        Ok(r) => r,
        Err(err) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": format!("Replay request failed: {err}") })),
            )
                .into_response();
        }
    };

    let status = resp.status().as_u16();
    let resp_headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();
    let resp_bytes = resp.bytes().await.unwrap_or_default();
    let duration_ms = timer.elapsed().as_millis() as u64;

    let (response_body, response_body_skipped) =
        store.sanitize_body(&normalized_path, Some(status), &resp_headers, &resp_bytes);
    let webhook = store.decode_webhook(&normalized_path, &payload.headers, payload.body.as_deref());

    let entry = TrafficEntry {
        id: uuid::Uuid::new_v4().to_string(),
        parent_entry_id: payload.parent_entry_id,
        tunnel_key,
        public_url,
        local_target,
        kind: TrafficKind::Http,
        method: method.as_str().to_owned(),
        path: normalized_path,
        query: payload.query,
        status: Some(status),
        duration_ms: Some(duration_ms),
        started_at_ms,
        request_headers: payload.headers,
        request_body: payload.body,
        request_body_skipped: None,
        response_headers: resp_headers,
        response_body,
        response_body_skipped,
        webhook,
        ws_frames: Vec::new(),
        sse_events: Vec::new(),
    };

    store.record_entry(entry.clone());
    (StatusCode::OK, Json(entry)).into_response()
}

async fn ws_handler(ws: WebSocketUpgrade, State(store): State<Arc<InspectorStore>>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| serve_ws(socket, store))
}

async fn serve_ws(mut socket: WebSocket, store: Arc<InspectorStore>) {
    let mut rx = store.subscribe();
    while let Ok(event) = rx.recv().await {
        if let Ok(text) = serde_json::to_string(&event)
            && socket.send(Message::Text(text.into())).await.is_err()
        {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decoders::DecoderRegistry;
    use crate::inspector::store::SkipBodyLogConfig;
    use axum::routing::post as axum_post;

    #[tokio::test]
    async fn replay_and_replay_modified_create_linked_child_entries() {
        // Start a mock local target server.
        let echo = Router::new().route("/echo", axum_post(|body: String| async move { format!("echo:{body}") }));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let target_addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, echo).await;
        });

        let store = InspectorStore::new(50, SkipBodyLogConfig::default(), DecoderRegistry::load_default());
        let parent_id = "parent-1".to_owned();
        store.record_entry(TrafficEntry {
            id: parent_id.clone(),
            parent_entry_id: None,
            tunnel_key: "primary".into(),
            public_url: "https://demo.telpora.io".into(),
            local_target: target_addr.to_string(),
            kind: TrafficKind::Http,
            method: "POST".into(),
            path: "/echo".into(),
            query: None,
            status: Some(200),
            duration_ms: Some(5),
            started_at_ms: now_millis(),
            request_headers: vec![("content-type".into(), "text/plain".into())],
            request_body: Some("original".into()),
            request_body_skipped: None,
            response_headers: Vec::new(),
            response_body: Some("echo:original".into()),
            response_body_skipped: None,
            webhook: None,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        });

        let server = start_inspector_server(0, Arc::clone(&store)).await.unwrap();
        let client = reqwest::Client::new();

        // 1. Exact replay
        let replayed: TrafficEntry = client
            .post(format!("{}/api/entries/{parent_id}/replay", server.url()))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(replayed.parent_entry_id.as_deref(), Some("parent-1"));
        assert_eq!(replayed.response_body.as_deref(), Some("echo:original"));

        // 2. Modified replay
        let modified: TrafficEntry = client
            .post(format!("{}/api/entries/replay-modified", server.url()))
            .json(&json!({
                "parent_entry_id": parent_id,
                "method": "POST",
                "path": "/echo",
                "headers": [["content-type", "text/plain"]],
                "body": "edited-payload"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(modified.parent_entry_id.as_deref(), Some("parent-1"));
        assert_eq!(modified.response_body.as_deref(), Some("echo:edited-payload"));

        // 3. Export endpoint works
        let curl_text = client
            .get(format!("{}/api/entries/{parent_id}/export?format=curl", server.url()))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(curl_text.contains("curl -X POST"));

        // 4. Embedded SPA serves index.html cleanly from rust-embed
        let spa_resp = client.get(server.url()).send().await.unwrap();
        assert_eq!(spa_resp.status(), StatusCode::OK);
        let spa_html = spa_resp.text().await.unwrap();
        assert!(spa_html.contains("Telpora"));

        // 5. Clear endpoint empties store
        let del_resp = client
            .delete(format!("{}/api/entries", server.url()))
            .send()
            .await
            .unwrap();
        assert_eq!(del_resp.status(), StatusCode::NO_CONTENT);
        assert!(store.list_entries(&EntryFilter::default()).is_empty());
    }

    #[tokio::test]
    async fn auto_increments_inspector_port_when_occupied() {
        let occupied = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let busy_port = occupied.local_addr().unwrap().port();
        let store = InspectorStore::new(20, SkipBodyLogConfig::default(), DecoderRegistry::load_default());

        let handle = start_inspector_server(busy_port, store).await.unwrap();
        assert_ne!(handle.addr.port(), busy_port);
        assert!(handle.addr.port() > busy_port);
        drop(occupied);
    }
}
