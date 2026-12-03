use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use http::{Method, Request, header};
use http_body_util::{BodyExt, Full};
use hyper_util::rt::TokioIo;
use serde::Serialize;
use serde::de::DeserializeOwned;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

use crate::config::ProjectConfig;
use crate::daemon::meta_path;
use crate::daemon::protocol::{
    DaemonEvent, DaemonHealthResponse, DaemonMetadata, DiffRequest, ExportResponse, HEADER_DAEMON_TOKEN, OkResponse,
    ResolveBreakpointRequest, StartStackRequest, StopByQueryRequest, StopByQueryResponse,
};
use crate::inspector::ReplayModifiedPayload;
use crate::inspector::breakpoints::{BreakpointResolution, BreakpointRule, PausedRequest};
use crate::inspector::diff::EntryDiffResult;
use crate::inspector::mocks::MockRule;
use crate::inspector::store::{EntryFilter, TrafficEntry};
use crate::tunnel::manager::{
    ManagedTunnelSnapshot, StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest,
};

#[derive(Debug, Clone)]
pub struct DaemonClient {
    meta: DaemonMetadata,
}

impl DaemonClient {
    pub fn metadata(&self) -> &DaemonMetadata {
        &self.meta
    }

    pub fn load_metadata() -> Result<Option<DaemonMetadata>, String> {
        let path = meta_path()?;
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(&path).map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
        match serde_json::from_str::<DaemonMetadata>(&raw) {
            Ok(meta) => Ok(Some(meta)),
            Err(_) => Ok(None),
        }
    }

    /// Attempts to connect to an already-running local `telporad` instance.
    pub async fn try_connect() -> Result<Option<Self>, String> {
        let Some(meta) = Self::load_metadata()? else {
            return Ok(None);
        };
        let client = Self { meta };
        match tokio::time::timeout(Duration::from_millis(1200), client.health()).await {
            Ok(Ok(health)) if health.ok => Ok(Some(client)),
            _ => Ok(None),
        }
    }

    /// Connects to the running `telporad` daemon or spawns `telpora daemon run`
    /// detached in the background and waits until it becomes healthy.
    pub async fn connect_or_start() -> Result<Self, String> {
        if let Some(client) = Self::try_connect().await? {
            return Ok(client);
        }

        spawn_detached_daemon()?;

        for _ in 0..40 {
            tokio::time::sleep(Duration::from_millis(100)).await;
            if let Some(client) = Self::try_connect().await? {
                return Ok(client);
            }
        }

        Err("Timed out waiting for local telpora daemon to start. Check `telpora logs`.".to_owned())
    }

    pub async fn health(&self) -> Result<DaemonHealthResponse, String> {
        self.request_json(Method::GET, "/v1/health", Option::<&()>::None).await
    }

    pub async fn shutdown(&self) -> Result<(), String> {
        let _: OkResponse = self
            .request_json(Method::POST, "/v1/shutdown", Option::<&()>::None)
            .await?;
        Ok(())
    }

    pub async fn tunnels_list(&self) -> Result<Vec<ManagedTunnelSnapshot>, String> {
        self.request_json(Method::GET, "/v1/tunnels", Option::<&()>::None).await
    }

    pub async fn tunnels_start_http(&self, req: &StartHttpTunnelRequest) -> Result<ManagedTunnelSnapshot, String> {
        self.request_json(Method::POST, "/v1/tunnels/http", Some(req)).await
    }

    pub async fn tunnels_start_tcp(&self, req: &StartTcpTunnelRequest) -> Result<ManagedTunnelSnapshot, String> {
        self.request_json(Method::POST, "/v1/tunnels/tcp", Some(req)).await
    }

    pub async fn tunnels_start_static(&self, req: &StartStaticFolderRequest) -> Result<ManagedTunnelSnapshot, String> {
        self.request_json(Method::POST, "/v1/tunnels/static", Some(req)).await
    }

    pub async fn tunnels_start_stack(
        &self,
        name: String,
        config: ProjectConfig,
        control_url: Option<String>,
        edge_url: Option<String>,
        no_inbox_replay: bool,
    ) -> Result<ManagedTunnelSnapshot, String> {
        let body = StartStackRequest {
            name,
            config,
            control_url,
            edge_url,
            no_inbox_replay,
        };
        self.request_json(Method::POST, "/v1/tunnels/stack", Some(&body)).await
    }

    pub async fn tunnels_stop(&self, id: &str) -> Result<bool, String> {
        let res: OkResponse = self
            .request_json(Method::DELETE, &format!("/v1/tunnels/{id}"), Option::<&()>::None)
            .await?;
        Ok(res.ok)
    }

    pub async fn tunnels_stop_query(&self, query: &str) -> Result<StopByQueryResponse, String> {
        let body = StopByQueryRequest {
            query: query.to_owned(),
        };
        self.request_json(Method::POST, "/v1/tunnels/stop-query", Some(&body))
            .await
    }

    pub async fn tunnels_stop_all(&self) -> Result<(), String> {
        let _: OkResponse = self
            .request_json(Method::POST, "/v1/tunnels/stop-all", Option::<&()>::None)
            .await?;
        Ok(())
    }

    pub async fn inspector_list(&self, filter: &EntryFilter) -> Result<Vec<TrafficEntry>, String> {
        let encoded = {
            let mut qs = url::form_urlencoded::Serializer::new(String::new());
            if let Some(ref v) = filter.q {
                qs.append_pair("q", v);
            }
            if let Some(ref v) = filter.method {
                qs.append_pair("method", v);
            }
            if let Some(ref v) = filter.status {
                qs.append_pair("status", v);
            }
            if let Some(ref v) = filter.kind {
                qs.append_pair("kind", v);
            }
            if let Some(ref v) = filter.tunnel {
                qs.append_pair("tunnel", v);
            }
            qs.finish()
        };
        let path = if encoded.is_empty() {
            "/v1/inspector/entries".to_owned()
        } else {
            format!("/v1/inspector/entries?{encoded}")
        };
        self.request_json(Method::GET, &path, Option::<&()>::None).await
    }

    pub async fn inspector_get(&self, id: &str) -> Result<Option<TrafficEntry>, String> {
        self.request_json(Method::GET, &format!("/v1/inspector/entries/{id}"), Option::<&()>::None)
            .await
    }

    pub async fn inspector_clear(&self, tunnel: Option<&str>) -> Result<(), String> {
        let path = if let Some(scope) = tunnel.map(str::trim).filter(|s| !s.is_empty()) {
            let mut qs = url::form_urlencoded::Serializer::new(String::new());
            qs.append_pair("tunnel", scope);
            format!("/v1/inspector/entries?{}", qs.finish())
        } else {
            "/v1/inspector/entries".to_owned()
        };
        let _: OkResponse = self.request_json(Method::DELETE, &path, Option::<&()>::None).await?;
        Ok(())
    }

    pub async fn inspector_paused_captures(&self) -> Result<Vec<String>, String> {
        let resp: crate::daemon::protocol::PausedCapturesResponse = self
            .request_json(Method::GET, "/v1/inspector/capture", Option::<&()>::None)
            .await?;
        Ok(resp.paused_scopes)
    }

    pub async fn inspector_set_capture_paused(&self, scope_key: &str, paused: bool) -> Result<Vec<String>, String> {
        let body = crate::daemon::protocol::CaptureToggleRequest {
            scope_key: scope_key.to_owned(),
            paused,
        };
        let resp: crate::daemon::protocol::PausedCapturesResponse = self
            .request_json(Method::POST, "/v1/inspector/capture", Some(&body))
            .await?;
        Ok(resp.paused_scopes)
    }

    pub async fn inspector_tunnel_stats(
        &self,
    ) -> Result<std::collections::HashMap<String, crate::inspector::store::TunnelTrafficStats>, String> {
        self.request_json(Method::GET, "/v1/inspector/stats", Option::<&()>::None)
            .await
    }

    pub async fn inspector_replay(&self, id: &str) -> Result<TrafficEntry, String> {
        self.request_json(
            Method::POST,
            &format!("/v1/inspector/entries/{id}/replay"),
            Option::<&()>::None,
        )
        .await
    }

    pub async fn inspector_replay_modified(&self, payload: &ReplayModifiedPayload) -> Result<TrafficEntry, String> {
        self.request_json(Method::POST, "/v1/inspector/entries/replay-modified", Some(payload))
            .await
    }

    pub async fn inspector_export(&self, id: &str, format: &str) -> Result<ExportResponse, String> {
        let encoded = {
            let mut qs = url::form_urlencoded::Serializer::new(String::new());
            qs.append_pair("format", format);
            qs.finish()
        };
        self.request_json(
            Method::GET,
            &format!("/v1/inspector/entries/{id}/export?{encoded}"),
            Option::<&()>::None,
        )
        .await
    }

    pub async fn inspector_diff(&self, left_id: &str, right_id: &str) -> Result<EntryDiffResult, String> {
        let body = DiffRequest {
            left_id: left_id.to_owned(),
            right_id: right_id.to_owned(),
        };
        self.request_json(Method::POST, "/v1/inspector/diff", Some(&body)).await
    }

    pub async fn breakpoints_list(&self) -> Result<Vec<BreakpointRule>, String> {
        self.request_json(Method::GET, "/v1/breakpoints", Option::<&()>::None)
            .await
    }

    pub async fn breakpoints_paused(&self) -> Result<Vec<PausedRequest>, String> {
        self.request_json(Method::GET, "/v1/breakpoints/paused", Option::<&()>::None)
            .await
    }

    pub async fn breakpoints_upsert(&self, rule: &BreakpointRule) -> Result<BreakpointRule, String> {
        self.request_json(Method::POST, "/v1/breakpoints", Some(rule)).await
    }

    pub async fn breakpoints_delete(&self, id: &str) -> Result<bool, String> {
        let res: OkResponse = self
            .request_json(Method::DELETE, &format!("/v1/breakpoints/{id}"), Option::<&()>::None)
            .await?;
        Ok(res.ok)
    }

    pub async fn breakpoints_resolve(&self, pause_id: &str, resolution: BreakpointResolution) -> Result<bool, String> {
        let body = ResolveBreakpointRequest { resolution };
        let res: OkResponse = self
            .request_json(
                Method::POST,
                &format!("/v1/breakpoints/paused/{pause_id}/resolve"),
                Some(&body),
            )
            .await?;
        Ok(res.ok)
    }

    pub async fn mocks_list(&self) -> Result<Vec<MockRule>, String> {
        self.request_json(Method::GET, "/v1/mocks", Option::<&()>::None).await
    }

    pub async fn mocks_upsert(&self, rule: &MockRule) -> Result<MockRule, String> {
        self.request_json(Method::POST, "/v1/mocks", Some(rule)).await
    }

    pub async fn mocks_delete(&self, id: &str) -> Result<bool, String> {
        let res: OkResponse = self
            .request_json(Method::DELETE, &format!("/v1/mocks/{id}"), Option::<&()>::None)
            .await?;
        Ok(res.ok)
    }

    pub async fn decoders_reload(&self) -> Result<(), String> {
        let _: OkResponse = self
            .request_json(Method::POST, "/v1/decoders/reload", Option::<&()>::None)
            .await?;
        Ok(())
    }

    /// Subscribes to the live WebSocket delta stream from `telporad`.
    pub async fn subscribe_events(&self) -> Result<mpsc::Receiver<DaemonEvent>, String> {
        let mut ws_req = "ws://localhost/v1/events"
            .into_client_request()
            .map_err(|e| format!("Failed building daemon WS request: {e}"))?;
        let token_val = header::HeaderValue::from_str(&self.meta.auth_token)
            .map_err(|e| format!("Invalid daemon token header: {e}"))?;
        ws_req.headers_mut().insert(HEADER_DAEMON_TOKEN, token_val);

        let (tx, rx) = mpsc::channel(256);

        #[cfg(unix)]
        if let Some(ref sock) = self.meta.socket_path {
            let stream = tokio::net::UnixStream::connect(sock)
                .await
                .map_err(|e| format!("Failed connecting to daemon socket {sock}: {e}"))?;
            let (mut ws, _) = tokio_tungstenite::client_async(ws_req, stream)
                .await
                .map_err(|e| format!("Daemon WS handshake failed: {e}"))?;

            tokio::spawn(async move {
                while let Some(Ok(msg)) = ws.next().await {
                    match msg {
                        WsMessage::Text(text) => {
                            if let Ok(evt) = serde_json::from_str::<DaemonEvent>(&text)
                                && tx.send(evt).await.is_err()
                            {
                                break;
                            }
                        }
                        WsMessage::Ping(p) => {
                            let _ = ws.send(WsMessage::Pong(p)).await;
                        }
                        WsMessage::Close(_) => break,
                        _ => {}
                    }
                }
            });

            return Ok(rx);
        }

        let addr = self
            .meta
            .bind_addr
            .as_deref()
            .ok_or_else(|| "Daemon metadata missing bind address.".to_owned())?;
        let stream = tokio::net::TcpStream::connect(addr)
            .await
            .map_err(|e| format!("Failed connecting to daemon at {addr}: {e}"))?;
        let (mut ws, _) = tokio_tungstenite::client_async(ws_req, stream)
            .await
            .map_err(|e| format!("Daemon WS handshake failed: {e}"))?;

        tokio::spawn(async move {
            while let Some(Ok(msg)) = ws.next().await {
                match msg {
                    WsMessage::Text(text) => {
                        if let Ok(evt) = serde_json::from_str::<DaemonEvent>(&text)
                            && tx.send(evt).await.is_err()
                        {
                            break;
                        }
                    }
                    WsMessage::Ping(p) => {
                        let _ = ws.send(WsMessage::Pong(p)).await;
                    }
                    WsMessage::Close(_) => break,
                    _ => {}
                }
            }
        });

        Ok(rx)
    }

    async fn request_json<Req: Serialize, Resp: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&Req>,
    ) -> Result<Resp, String> {
        let payload_bytes = match body {
            Some(b) => Bytes::from(serde_json::to_vec(b).map_err(|e| format!("Serialize error: {e}"))?),
            None => Bytes::new(),
        };

        let mut builder = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, "localhost")
            .header(HEADER_DAEMON_TOKEN, &self.meta.auth_token);

        if body.is_some() {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
        }

        let req = builder
            .body(Full::new(payload_bytes))
            .map_err(|e| format!("Failed building daemon HTTP request: {e}"))?;

        let (status, resp_bytes) = self.send_raw(req).await?;
        if !status.is_success() {
            let msg = serde_json::from_slice::<serde_json::Value>(&resp_bytes)
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_owned))
                .unwrap_or_else(|| String::from_utf8_lossy(&resp_bytes).trim().chars().take(240).collect());
            return Err(if msg.is_empty() {
                format!("Daemon request failed with HTTP {status}")
            } else {
                msg
            });
        }

        serde_json::from_slice(&resp_bytes).map_err(|e| format!("Failed decoding daemon response for {path}: {e}"))
    }

    async fn send_raw(&self, req: Request<Full<Bytes>>) -> Result<(http::StatusCode, Bytes), String> {
        #[cfg(unix)]
        if let Some(ref sock) = self.meta.socket_path {
            let stream = tokio::net::UnixStream::connect(sock)
                .await
                .map_err(|e| format!("Daemon socket unreachable ({sock}): {e}"))?;
            let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(stream))
                .await
                .map_err(|e| format!("Daemon HTTP handshake failed: {e}"))?;
            tokio::spawn(async move {
                let _ = conn.await;
            });
            let resp = sender
                .send_request(req)
                .await
                .map_err(|e| format!("Daemon HTTP request failed: {e}"))?;
            let status = resp.status();
            let collected = resp
                .into_body()
                .collect()
                .await
                .map_err(|e| format!("Failed reading daemon response body: {e}"))?;
            return Ok((status, collected.to_bytes()));
        }

        let addr = self
            .meta
            .bind_addr
            .as_deref()
            .ok_or_else(|| "Daemon metadata has no socket path or bind address.".to_owned())?;
        let stream = tokio::net::TcpStream::connect(addr)
            .await
            .map_err(|e| format!("Daemon loopback unreachable ({addr}): {e}"))?;
        let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(stream))
            .await
            .map_err(|e| format!("Daemon HTTP handshake failed: {e}"))?;
        tokio::spawn(async move {
            let _ = conn.await;
        });
        let resp = sender
            .send_request(req)
            .await
            .map_err(|e| format!("Daemon HTTP request failed: {e}"))?;
        let status = resp.status();
        let collected = resp
            .into_body()
            .collect()
            .await
            .map_err(|e| format!("Failed reading daemon response body: {e}"))?;
        Ok((status, collected.to_bytes()))
    }
}

fn find_daemon_executable() -> PathBuf {
    if let Ok(exe) = std::env::current_exe()
        && let Some(stem) = exe.file_stem().and_then(|s| s.to_str())
        && stem.eq_ignore_ascii_case("telpora")
    {
        return exe;
    }

    if let Some(bundled) = crate::cli_installer::detect_bundled_cli_path()
        && bundled.exists()
    {
        return bundled;
    }

    PathBuf::from("telpora")
}

fn spawn_detached_daemon() -> Result<(), String> {
    let bin = find_daemon_executable();
    let mut cmd = Command::new(&bin);
    cmd.args(["daemon", "run"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // Start in its own process group so Ctrl-C in the spawning terminal does not kill the daemon.
        cmd.process_group(0);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NO_WINDOW);
    }

    cmd.spawn()
        .map_err(|e| format!("Failed spawning `{}` daemon run: {e}", bin.display()))?;
    Ok(())
}
