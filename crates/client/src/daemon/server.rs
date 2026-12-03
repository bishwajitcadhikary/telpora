use std::collections::HashMap;
use std::fs;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as AxumPath, Query, Request, State};
use axum::http::StatusCode;
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use serde_json::json;
use subtle::ConstantTimeEq;
use tokio::sync::{broadcast, watch};
use tokio::task::JoinHandle;

use crate::config::GlobalConfig;
use crate::daemon::protocol::{
    DaemonEvent, DaemonHealthResponse, DaemonMetadata, DiffRequest, ExportResponse, HEADER_DAEMON_TOKEN, OkResponse,
    ResolveBreakpointRequest, StartStackRequest, StopByQueryRequest, StopByQueryResponse,
};
use crate::daemon::store::{DaemonStateStore, recover_vite_hot_journal};
use crate::daemon::{
    append_daemon_log, daemon_dir, ensure_private_dir, generate_hex_secret, log_file_path, meta_path, socket_path,
    write_private_file_atomic,
};
use crate::decoders::DecoderRegistry;
use crate::inspector::breakpoints::BreakpointRule;
use crate::inspector::diff::diff_entries;
use crate::inspector::export::export_entry;
use crate::inspector::mocks::MockRule;
use crate::inspector::store::{EntryFilter, InspectorStore, now_millis};
use crate::inspector::{
    InspectorServerHandle, ReplayModifiedPayload, execute_replay_core, replay_entry_direct, start_inspector_server,
};
use crate::tunnel::manager::{
    StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest, TunnelManager, TunnelManagerEvent,
};

#[derive(Debug, Clone)]
pub struct DaemonStartOptions {
    pub enable_inspector: bool,
    pub inspector_port: Option<u16>,
}

impl Default for DaemonStartOptions {
    fn default() -> Self {
        Self {
            enable_inspector: true,
            inspector_port: None,
        }
    }
}

pub struct DaemonRuntime {
    pub inspector: Arc<InspectorStore>,
    pub tunnels: Arc<TunnelManager>,
    pub store: Arc<DaemonStateStore>,
    pub auth_token: String,
    pub inspector_url: Option<String>,
    pub events_tx: broadcast::Sender<DaemonEvent>,
    pub shutdown_tx: watch::Sender<bool>,
    started_at_ms: u64,
}

impl DaemonRuntime {
    pub fn uptime_secs(&self) -> u64 {
        now_millis().saturating_sub(self.started_at_ms) / 1000
    }

    pub fn health(&self) -> DaemonHealthResponse {
        DaemonHealthResponse {
            ok: true,
            pid: std::process::id(),
            version: env!("CARGO_PKG_VERSION").to_owned(),
            uptime_secs: self.uptime_secs(),
            active_tunnels: self.tunnels.active_count(),
            total_tunnels: self.tunnels.list().len(),
            inspector_url: self.inspector_url.clone(),
            log_path: log_file_path().map(|p| p.display().to_string()).unwrap_or_default(),
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<DaemonEvent> {
        self.events_tx.subscribe()
    }
}

pub struct DaemonServerHandle {
    pub runtime: Arc<DaemonRuntime>,
    pub metadata: DaemonMetadata,
    _inspector_handle: std::sync::Mutex<Option<InspectorServerHandle>>,
    server_task: tokio::sync::Mutex<Option<JoinHandle<()>>>,
    bridge_tasks: std::sync::Mutex<Vec<JoinHandle<()>>>,
}

impl DaemonServerHandle {
    pub async fn start(options: DaemonStartOptions) -> Result<Self, String> {
        // Recover any Vite `public/hot` files left behind by a previous crash.
        let _ = recover_vite_hot_journal();

        let dir = daemon_dir()?;
        ensure_private_dir(&dir)?;

        let cfg = GlobalConfig::load().unwrap_or_default();
        let skip_cfg = cfg.skip_body_log.to_inspector_config();
        let decoders = DecoderRegistry::load_default();
        let inspector = InspectorStore::new(cfg.max_logged_requests, skip_cfg, decoders);

        let store = Arc::new(DaemonStateStore::load_default()?);
        store.hydrate_inspector(&inspector);

        let tunnels = TunnelManager::new(Arc::clone(&inspector));

        let (inspector_url, inspector_handle) = if options.enable_inspector {
            let port = options.inspector_port.unwrap_or(cfg.inspector_port);
            match start_inspector_server(port, Arc::clone(&inspector)).await {
                Ok(handle) => (Some(handle.url()), Some(handle)),
                Err(err) => {
                    append_daemon_log("WARN", &format!("Failed starting Local Web Inspector: {err}"));
                    (None, None)
                }
            }
        } else {
            (None, None)
        };

        let auth_token = generate_hex_secret(32);
        let (events_tx, _) = broadcast::channel(512);
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let started_at_ms = now_millis();

        let runtime = Arc::new(DaemonRuntime {
            inspector: Arc::clone(&inspector),
            tunnels: Arc::clone(&tunnels),
            store,
            auth_token: auth_token.clone(),
            inspector_url: inspector_url.clone(),
            events_tx: events_tx.clone(),
            shutdown_tx,
            started_at_ms,
        });

        // Bridge TunnelManager and InspectorStore events into the unified DaemonEvent bus + rotating log.
        let mut bridge_tasks = Vec::new();
        {
            let mut rx = tunnels.subscribe();
            let tx = events_tx.clone();
            bridge_tasks.push(tokio::spawn(async move {
                while let Ok(evt) = rx.recv().await {
                    match &evt {
                        TunnelManagerEvent::Disconnected { name, reason, .. } => {
                            append_daemon_log("WARN", &format!("Tunnel `{name}` disconnected: {reason}"));
                        }
                        TunnelManagerEvent::Error { name, message, .. } => {
                            append_daemon_log("ERROR", &format!("Tunnel `{name}` error: {message}"));
                        }
                        TunnelManagerEvent::InboxReplaying {
                            subdomain,
                            queued_count,
                            ..
                        } => {
                            append_daemon_log(
                                "INFO",
                                &format!("Replaying {queued_count} queued webhook(s) to `{subdomain}`"),
                            );
                        }
                        TunnelManagerEvent::Updated { .. } => {}
                    }
                    let _ = tx.send(DaemonEvent::Tunnel(evt));
                }
            }));
        }
        {
            let mut rx = inspector.subscribe();
            let tx = events_tx.clone();
            bridge_tasks.push(tokio::spawn(async move {
                while let Ok(evt) = rx.recv().await {
                    let _ = tx.send(DaemonEvent::Inspector(evt));
                }
            }));
        }

        let router = build_daemon_router(Arc::clone(&runtime));

        #[cfg(unix)]
        let (metadata, server_task) = {
            use std::os::unix::fs::PermissionsExt;
            let sock = socket_path()?;
            if let Some(parent) = sock.parent() {
                ensure_private_dir(parent)?;
            }
            if sock.exists() {
                // Only remove stale socket if no live daemon responds.
                if crate::daemon::client::DaemonClient::try_connect()
                    .await
                    .ok()
                    .flatten()
                    .is_some()
                {
                    return Err("Another telpora daemon instance is already running.".to_owned());
                }
                let _ = fs::remove_file(&sock);
            }

            let listener = tokio::net::UnixListener::bind(&sock)
                .map_err(|e| format!("Failed binding daemon socket {}: {e}", sock.display()))?;
            fs::set_permissions(&sock, fs::Permissions::from_mode(0o600))
                .map_err(|e| format!("Failed securing daemon socket permissions: {e}"))?;

            let metadata = DaemonMetadata {
                pid: std::process::id(),
                version: env!("CARGO_PKG_VERSION").to_owned(),
                started_at_ms,
                socket_path: Some(sock.display().to_string()),
                bind_addr: None,
                inspector_url: inspector_url.clone(),
                auth_token,
            };

            let meta_bytes = serde_json::to_vec_pretty(&metadata).map_err(|e| e.to_string())?;
            write_private_file_atomic(&meta_path()?, &meta_bytes)?;

            let server_task = tokio::spawn(async move {
                let _ = axum::serve(listener, router)
                    .with_graceful_shutdown(async move {
                        let _ = shutdown_rx.changed().await;
                    })
                    .await;
            });

            (metadata, server_task)
        };

        #[cfg(not(unix))]
        let (metadata, server_task) = {
            if crate::daemon::client::DaemonClient::try_connect()
                .await
                .ok()
                .flatten()
                .is_some()
            {
                return Err("Another telpora daemon instance is already running.".to_owned());
            }
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
                .await
                .map_err(|e| format!("Failed binding local daemon loopback port: {e}"))?;
            let addr = listener
                .local_addr()
                .map_err(|e| format!("Failed reading local daemon addr: {e}"))?;

            let metadata = DaemonMetadata {
                pid: std::process::id(),
                version: env!("CARGO_PKG_VERSION").to_owned(),
                started_at_ms,
                socket_path: None,
                bind_addr: Some(addr.to_string()),
                inspector_url: inspector_url.clone(),
                auth_token,
            };

            let meta_bytes = serde_json::to_vec_pretty(&metadata).map_err(|e| e.to_string())?;
            write_private_file_atomic(&meta_path()?, &meta_bytes)?;

            let server_task = tokio::spawn(async move {
                let _ = axum::serve(listener, router)
                    .with_graceful_shutdown(async move {
                        let _ = shutdown_rx.changed().await;
                    })
                    .await;
            });

            (metadata, server_task)
        };

        append_daemon_log(
            "INFO",
            &format!(
                "telporad v{} started (pid={}, inspector={})",
                metadata.version,
                metadata.pid,
                metadata.inspector_url.as_deref().unwrap_or("disabled")
            ),
        );

        Ok(Self {
            runtime,
            metadata,
            _inspector_handle: std::sync::Mutex::new(inspector_handle),
            server_task: tokio::sync::Mutex::new(Some(server_task)),
            bridge_tasks: std::sync::Mutex::new(bridge_tasks),
        })
    }

    pub async fn wait_until_shutdown(self) {
        let mut shutdown_rx = self.runtime.shutdown_tx.subscribe();
        let ctrl_c = async {
            let _ = tokio::signal::ctrl_c().await;
        };

        #[cfg(unix)]
        let terminate = async {
            if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
                sig.recv().await;
            } else {
                std::future::pending::<()>().await;
            }
        };
        #[cfg(not(unix))]
        let terminate = std::future::pending::<()>();

        tokio::select! {
            _ = ctrl_c => {}
            _ = terminate => {}
            _ = async {
                while shutdown_rx.changed().await.is_ok() {
                    if *shutdown_rx.borrow() {
                        break;
                    }
                }
            } => {}
        }

        self.shutdown().await;
    }

    pub async fn shutdown(&self) {
        let _ = self.runtime.events_tx.send(DaemonEvent::Shutdown);
        let _ = self.runtime.shutdown_tx.send(true);
        let _ = self.runtime.store.persist_full_snapshot(&self.runtime.inspector);
        self.runtime.tunnels.stop_all();
        // Give GracefulClose frames a brief moment to flush before dropping socket.
        tokio::time::sleep(Duration::from_millis(250)).await;

        let bridges: Vec<JoinHandle<()>> = {
            let mut guard = self.bridge_tasks.lock().expect("bridge tasks lock");
            std::mem::take(&mut *guard)
        };
        for task in bridges {
            task.abort();
        }
        if let Some(task) = self.server_task.lock().await.take() {
            let _ = tokio::time::timeout(Duration::from_secs(2), task).await;
        }
        let _ = self._inspector_handle.lock().expect("inspector handle lock").take();
        cleanup_daemon_files(self.metadata.pid);
        append_daemon_log("INFO", "telporad shut down cleanly");
    }
}

fn cleanup_daemon_files(expected_pid: u32) {
    if let Ok(mp) = meta_path()
        && let Ok(raw) = fs::read_to_string(&mp)
        && let Ok(meta) = serde_json::from_str::<DaemonMetadata>(&raw)
        && meta.pid == expected_pid
    {
        let _ = fs::remove_file(&mp);
        if let Some(sp) = meta.socket_path {
            let _ = fs::remove_file(sp);
        }
    }
}

fn build_daemon_router(runtime: Arc<DaemonRuntime>) -> Router {
    Router::new()
        .route("/v1/health", get(api_health))
        .route("/v1/shutdown", post(api_shutdown))
        .route("/v1/events", get(api_events_ws))
        // Tunnels
        .route("/v1/tunnels", get(api_tunnels_list))
        .route("/v1/tunnels/http", post(api_tunnels_start_http))
        .route("/v1/tunnels/tcp", post(api_tunnels_start_tcp))
        .route("/v1/tunnels/static", post(api_tunnels_start_static))
        .route("/v1/tunnels/stack", post(api_tunnels_start_stack))
        .route("/v1/tunnels/{id}", delete(api_tunnels_stop))
        .route("/v1/tunnels/stop-query", post(api_tunnels_stop_query))
        .route("/v1/tunnels/stop-all", post(api_tunnels_stop_all))
        // Inspector
        .route(
            "/v1/inspector/entries",
            get(api_inspector_list).delete(api_inspector_clear),
        )
        .route("/v1/inspector/entries/{id}", get(api_inspector_get))
        .route("/v1/inspector/entries/{id}/replay", post(api_inspector_replay))
        .route(
            "/v1/inspector/entries/replay-modified",
            post(api_inspector_replay_modified),
        )
        .route("/v1/inspector/entries/{id}/export", get(api_inspector_export))
        .route("/v1/inspector/diff", post(api_inspector_diff))
        .route(
            "/v1/inspector/capture",
            get(api_inspector_paused_captures).post(api_inspector_set_capture_paused),
        )
        .route("/v1/inspector/stats", get(api_inspector_stats))
        // Breakpoints
        .route(
            "/v1/breakpoints",
            get(api_breakpoints_list).post(api_breakpoints_upsert),
        )
        .route("/v1/breakpoints/{id}", delete(api_breakpoints_delete))
        .route("/v1/breakpoints/paused", get(api_breakpoints_paused))
        .route("/v1/breakpoints/paused/{id}/resolve", post(api_breakpoints_resolve))
        // Mocks
        .route("/v1/mocks", get(api_mocks_list).post(api_mocks_upsert))
        .route("/v1/mocks/{id}", delete(api_mocks_delete))
        // Decoders
        .route("/v1/decoders/reload", post(api_decoders_reload))
        .layer(middleware::from_fn_with_state(
            Arc::clone(&runtime),
            verify_daemon_token,
        ))
        .with_state(runtime)
}

async fn verify_daemon_token(State(runtime): State<Arc<DaemonRuntime>>, req: Request, next: Next) -> Response {
    let header_token = req
        .headers()
        .get(HEADER_DAEMON_TOKEN)
        .and_then(|v| v.to_str().ok())
        .map(str::trim);

    let provided = header_token.unwrap_or("");
    let expected = runtime.auth_token.as_bytes();
    let valid = provided.len() == expected.len() && bool::from(provided.as_bytes().ct_eq(expected));
    if !valid {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid or missing daemon auth token" })),
        )
            .into_response();
    }

    next.run(req).await
}

fn err_response(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

async fn api_health(State(rt): State<Arc<DaemonRuntime>>) -> Json<DaemonHealthResponse> {
    Json(rt.health())
}

async fn api_shutdown(State(rt): State<Arc<DaemonRuntime>>) -> Json<OkResponse> {
    let _ = rt.shutdown_tx.send(true);
    Json(OkResponse { ok: true })
}

async fn api_events_ws(ws: WebSocketUpgrade, State(rt): State<Arc<DaemonRuntime>>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_events_ws(socket, rt))
}

async fn handle_events_ws(mut socket: WebSocket, rt: Arc<DaemonRuntime>) {
    // Send an immediate initial tunnel snapshot so newly attached clients sync immediately.
    let init = DaemonEvent::Tunnel(TunnelManagerEvent::Updated {
        tunnels: rt.tunnels.list(),
    });
    if let Ok(text) = serde_json::to_string(&init)
        && socket.send(Message::Text(text.into())).await.is_err()
    {
        return;
    }

    let mut rx = rt.subscribe();
    let mut ping = tokio::time::interval(Duration::from_secs(20));
    ping.tick().await;

    loop {
        tokio::select! {
            evt = rx.recv() => {
                match evt {
                    Ok(event) => {
                        let is_shutdown = matches!(event, DaemonEvent::Shutdown);
                        if let Ok(text) = serde_json::to_string(&event)
                            && socket.send(Message::Text(text.into())).await.is_err()
                        {
                            break;
                        }
                        if is_shutdown {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        // Resync tunnel snapshot on lag.
                        let sync = DaemonEvent::Tunnel(TunnelManagerEvent::Updated {
                            tunnels: rt.tunnels.list(),
                        });
                        if let Ok(text) = serde_json::to_string(&sync)
                            && socket.send(Message::Text(text.into())).await.is_err()
                        {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            _ = ping.tick() => {
                if socket.send(Message::Ping(Vec::new().into())).await.is_err() {
                    break;
                }
            }
            incoming = socket.next() => {
                match incoming {
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(Message::Ping(p))) => {
                        if socket.send(Message::Pong(p)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
        }
    }
}

async fn api_tunnels_list(State(rt): State<Arc<DaemonRuntime>>) -> impl IntoResponse {
    Json(rt.tunnels.list())
}

async fn api_tunnels_start_http(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(req): Json<StartHttpTunnelRequest>,
) -> Response {
    match rt.tunnels.start_http(req).await {
        Ok(snap) => {
            append_daemon_log("INFO", &format!("Started HTTP tunnel `{}` ({})", snap.name, snap.id));
            Json(snap).into_response()
        }
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_tunnels_start_tcp(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(req): Json<StartTcpTunnelRequest>,
) -> Response {
    match rt.tunnels.start_tcp(req).await {
        Ok(snap) => {
            append_daemon_log("INFO", &format!("Started TCP tunnel `{}` ({})", snap.name, snap.id));
            Json(snap).into_response()
        }
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_tunnels_start_static(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(req): Json<StartStaticFolderRequest>,
) -> Response {
    match rt.tunnels.start_static_folder(req).await {
        Ok(snap) => {
            append_daemon_log("INFO", &format!("Started Static tunnel `{}` ({})", snap.name, snap.id));
            Json(snap).into_response()
        }
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_tunnels_start_stack(State(rt): State<Arc<DaemonRuntime>>, Json(req): Json<StartStackRequest>) -> Response {
    match rt
        .tunnels
        .start_stack_with_options(req.name, req.config, req.control_url, req.edge_url, req.no_inbox_replay)
        .await
    {
        Ok(snap) => {
            append_daemon_log("INFO", &format!("Started Stack `{}` ({})", snap.name, snap.id));
            Json(snap).into_response()
        }
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_tunnels_stop(State(rt): State<Arc<DaemonRuntime>>, AxumPath(id): AxumPath<String>) -> Json<OkResponse> {
    let stopped = rt.tunnels.stop(&id);
    if stopped {
        append_daemon_log("INFO", &format!("Stopped tunnel {id}"));
    }
    Json(OkResponse { ok: stopped })
}

async fn api_tunnels_stop_query(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(req): Json<StopByQueryRequest>,
) -> Json<StopByQueryResponse> {
    let tunnel = rt.tunnels.stop_by_query(&req.query);
    if let Some(ref snap) = tunnel {
        append_daemon_log("INFO", &format!("Stopped tunnel `{}` ({})", snap.name, snap.id));
    }
    Json(StopByQueryResponse {
        stopped: tunnel.is_some(),
        tunnel,
    })
}

async fn api_tunnels_stop_all(State(rt): State<Arc<DaemonRuntime>>) -> Json<OkResponse> {
    rt.tunnels.stop_all();
    append_daemon_log("INFO", "Stopped all active tunnels");
    Json(OkResponse { ok: true })
}

async fn api_inspector_list(
    State(rt): State<Arc<DaemonRuntime>>,
    Query(filter): Query<EntryFilter>,
) -> impl IntoResponse {
    Json(rt.inspector.list_entries(&filter))
}

async fn api_inspector_get(State(rt): State<Arc<DaemonRuntime>>, AxumPath(id): AxumPath<String>) -> impl IntoResponse {
    Json(rt.inspector.get_entry(&id))
}

#[derive(Debug, Default, serde::Deserialize)]
struct ClearQuery {
    tunnel: Option<String>,
}

async fn api_inspector_clear(
    State(rt): State<Arc<DaemonRuntime>>,
    Query(query): Query<ClearQuery>,
) -> Json<OkResponse> {
    if let Some(tunnel) = query.tunnel.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rt.inspector.clear_tunnel(tunnel);
    } else {
        rt.inspector.clear();
    }
    Json(OkResponse { ok: true })
}

async fn api_inspector_paused_captures(
    State(rt): State<Arc<DaemonRuntime>>,
) -> Json<crate::daemon::protocol::PausedCapturesResponse> {
    Json(crate::daemon::protocol::PausedCapturesResponse {
        paused_scopes: rt.inspector.list_paused_capture_scopes(),
    })
}

async fn api_inspector_set_capture_paused(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(req): Json<crate::daemon::protocol::CaptureToggleRequest>,
) -> Json<crate::daemon::protocol::PausedCapturesResponse> {
    rt.inspector.set_capture_paused(&req.scope_key, req.paused);
    Json(crate::daemon::protocol::PausedCapturesResponse {
        paused_scopes: rt.inspector.list_paused_capture_scopes(),
    })
}

async fn api_inspector_stats(State(rt): State<Arc<DaemonRuntime>>) -> impl IntoResponse {
    Json(rt.inspector.tunnel_stats())
}

async fn api_inspector_replay(State(rt): State<Arc<DaemonRuntime>>, AxumPath(id): AxumPath<String>) -> Response {
    match replay_entry_direct(&rt.inspector, &id).await {
        Ok(entry) => Json(entry).into_response(),
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_inspector_replay_modified(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(payload): Json<ReplayModifiedPayload>,
) -> Response {
    match execute_replay_core(&rt.inspector, payload).await {
        Ok(entry) => Json(entry).into_response(),
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_inspector_export(
    State(rt): State<Arc<DaemonRuntime>>,
    AxumPath(id): AxumPath<String>,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    let format = params.get("format").map(String::as_str).unwrap_or("curl");
    let Some(entry) = rt.inspector.get_entry(&id) else {
        return err_response(StatusCode::NOT_FOUND, format!("Traffic entry `{id}` not found."));
    };
    match export_entry(&entry, format) {
        Ok((content_type, body)) => Json(ExportResponse {
            content_type: content_type.to_owned(),
            body,
        })
        .into_response(),
        Err(err) => err_response(StatusCode::BAD_REQUEST, err),
    }
}

async fn api_inspector_diff(State(rt): State<Arc<DaemonRuntime>>, Json(req): Json<DiffRequest>) -> Response {
    let Some(left) = rt.inspector.get_entry(&req.left_id) else {
        return err_response(
            StatusCode::NOT_FOUND,
            format!("Left traffic entry `{}` not found.", req.left_id),
        );
    };
    let Some(right) = rt.inspector.get_entry(&req.right_id) else {
        return err_response(
            StatusCode::NOT_FOUND,
            format!("Right traffic entry `{}` not found.", req.right_id),
        );
    };
    Json(diff_entries(&left, &right)).into_response()
}

async fn api_breakpoints_list(State(rt): State<Arc<DaemonRuntime>>) -> impl IntoResponse {
    Json(rt.inspector.breakpoints.list_rules())
}

async fn api_breakpoints_paused(State(rt): State<Arc<DaemonRuntime>>) -> impl IntoResponse {
    Json(rt.inspector.breakpoints.list_paused())
}

async fn api_breakpoints_upsert(
    State(rt): State<Arc<DaemonRuntime>>,
    Json(rule): Json<BreakpointRule>,
) -> impl IntoResponse {
    let saved = rt.inspector.breakpoints.upsert_rule(rule);
    let _ = rt.store.persist_rules(&rt.inspector);
    let _ = rt.events_tx.send(DaemonEvent::RulesChanged);
    Json(saved)
}

async fn api_breakpoints_delete(
    State(rt): State<Arc<DaemonRuntime>>,
    AxumPath(id): AxumPath<String>,
) -> Json<OkResponse> {
    let ok = rt.inspector.breakpoints.delete_rule(&id);
    if ok {
        let _ = rt.store.persist_rules(&rt.inspector);
        let _ = rt.events_tx.send(DaemonEvent::RulesChanged);
    }
    Json(OkResponse { ok })
}

async fn api_breakpoints_resolve(
    State(rt): State<Arc<DaemonRuntime>>,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<ResolveBreakpointRequest>,
) -> Json<OkResponse> {
    let ok = rt.inspector.breakpoints.resolve(&id, req.resolution);
    if ok {
        rt.inspector.emit_breakpoint_resolved(id);
    }
    Json(OkResponse { ok })
}

async fn api_mocks_list(State(rt): State<Arc<DaemonRuntime>>) -> impl IntoResponse {
    Json(rt.inspector.mocks.list())
}

async fn api_mocks_upsert(State(rt): State<Arc<DaemonRuntime>>, Json(rule): Json<MockRule>) -> impl IntoResponse {
    let saved = rt.inspector.mocks.upsert(rule);
    let _ = rt.store.persist_rules(&rt.inspector);
    let _ = rt.events_tx.send(DaemonEvent::RulesChanged);
    Json(saved)
}

async fn api_mocks_delete(State(rt): State<Arc<DaemonRuntime>>, AxumPath(id): AxumPath<String>) -> Json<OkResponse> {
    let ok = rt.inspector.mocks.delete(&id);
    if ok {
        let _ = rt.store.persist_rules(&rt.inspector);
        let _ = rt.events_tx.send(DaemonEvent::RulesChanged);
    }
    Json(OkResponse { ok })
}

async fn api_decoders_reload(State(rt): State<Arc<DaemonRuntime>>) -> Json<OkResponse> {
    rt.inspector.reload_decoders(DecoderRegistry::load_default());
    let _ = rt.events_tx.send(DaemonEvent::RulesChanged);
    Json(OkResponse { ok: true })
}
