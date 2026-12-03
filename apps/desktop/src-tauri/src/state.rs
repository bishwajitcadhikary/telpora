use std::sync::{Arc, RwLock as StdRwLock};

use telpora_client::api_client::ControlPlaneApi;
use telpora_client::config::{DesktopPreferences, GlobalConfig, ProjectConfig};
use telpora_client::daemon::client::DaemonClient;
use telpora_client::daemon::protocol::{DaemonEvent, ExportResponse};
use telpora_client::daemon::server::{DaemonRuntime, DaemonServerHandle, DaemonStartOptions};
use telpora_client::decoders::DecoderRegistry;
use telpora_client::inspector::breakpoints::{BreakpointResolution, BreakpointRule, PausedRequest};
use telpora_client::inspector::diff::{EntryDiffResult, diff_entries};
use telpora_client::inspector::export::export_entry;
use telpora_client::inspector::mocks::MockRule;
use telpora_client::inspector::store::{EntryFilter, TrafficEntry};
use telpora_client::inspector::{ReplayModifiedPayload, execute_replay_core, replay_entry_direct};
use telpora_client::tunnel::manager::{
    ManagedTunnelSnapshot, StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest,
};
use tokio::sync::RwLock;

#[derive(Clone)]
pub enum DaemonBackend {
    /// Connected over authenticated IPC (`telporad.sock`) to an external `telpora daemon run`.
    Remote(DaemonClient),
    /// Desktop booted `telporad` in-process and bound `telporad.sock` so CLI attaches directly to it.
    Embedded(Arc<DaemonServerHandle>),
}

pub struct AppState {
    backend: Arc<RwLock<Option<DaemonBackend>>>,
    prefs: Arc<StdRwLock<DesktopPreferences>>,
}

impl AppState {
    pub fn new() -> Self {
        let cfg = GlobalConfig::load().unwrap_or_default();
        Self {
            backend: Arc::new(RwLock::new(None)),
            prefs: Arc::new(StdRwLock::new(cfg.desktop)),
        }
    }

    pub fn desktop_prefs(&self) -> DesktopPreferences {
        self.prefs.read().map(|p| p.clone()).unwrap_or_default()
    }

    pub fn update_desktop_prefs(&self, prefs: DesktopPreferences) {
        if let Ok(mut guard) = self.prefs.write() {
            *guard = prefs;
        }
    }

    pub fn load_config(&self) -> Result<GlobalConfig, String> {
        GlobalConfig::load().map_err(|e| e.to_string())
    }

    pub fn api_client(&self) -> Result<ControlPlaneApi, String> {
        let cfg = self.load_config()?;
        let token = cfg
            .resolved_token()
            .filter(|t| !t.trim().is_empty())
            .ok_or_else(|| "Not signed in. Connect your account in Settings first.".to_owned())?;
        Ok(ControlPlaneApi::new(cfg.resolved_control_url(None), token))
    }

    /// Ensures Desktop is connected to the unified local `telporad` runtime:
    /// attaches to an already-running external daemon if present, otherwise hosts
    /// `telporad` in-process (binding `telporad.sock` so CLI shares live state).
    pub async fn ensure_backend(&self) -> Result<DaemonBackend, String> {
        {
            let guard = self.backend.read().await;
            if let Some(ref b) = *guard {
                return Ok(b.clone());
            }
        }

        let mut guard = self.backend.write().await;
        if let Some(ref b) = *guard {
            return Ok(b.clone());
        }

        if let Ok(Some(client)) = DaemonClient::try_connect().await {
            let b = DaemonBackend::Remote(client);
            *guard = Some(b.clone());
            return Ok(b);
        }

        match DaemonServerHandle::start(DaemonStartOptions::default()).await {
            Ok(handle) => {
                let b = DaemonBackend::Embedded(Arc::new(handle));
                *guard = Some(b.clone());
                Ok(b)
            }
            Err(first_err) => {
                // Race: CLI daemon may have just bound the socket simultaneously.
                if let Ok(Some(client)) = DaemonClient::try_connect().await {
                    let b = DaemonBackend::Remote(client);
                    *guard = Some(b.clone());
                    return Ok(b);
                }
                Err(first_err)
            }
        }
    }

    pub async fn reset_remote_backend(&self) {
        let mut guard = self.backend.write().await;
        if matches!(*guard, Some(DaemonBackend::Remote(_))) {
            *guard = None;
        }
    }

    pub async fn shutdown_if_embedded(&self) {
        let handle = {
            let mut guard = self.backend.write().await;
            match guard.take() {
                Some(DaemonBackend::Embedded(h)) => Some(h),
                other => {
                    *guard = other;
                    None
                }
            }
        };
        if let Some(h) = handle {
            h.shutdown().await;
        }
    }

    pub async fn tunnels_list(&self) -> Result<Vec<ManagedTunnelSnapshot>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.tunnels.list()),
            DaemonBackend::Remote(c) => match c.tunnels_list().await {
                Ok(v) => Ok(v),
                Err(_) => {
                    self.reset_remote_backend().await;
                    match self.ensure_backend().await? {
                        DaemonBackend::Embedded(h) => Ok(h.runtime.tunnels.list()),
                        DaemonBackend::Remote(c2) => c2.tunnels_list().await,
                    }
                }
            },
        }
    }

    pub async fn tunnels_start_http(&self, req: StartHttpTunnelRequest) -> Result<ManagedTunnelSnapshot, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => h.runtime.tunnels.start_http(req).await,
            DaemonBackend::Remote(c) => c.tunnels_start_http(&req).await,
        }
    }

    pub async fn tunnels_start_tcp(&self, req: StartTcpTunnelRequest) -> Result<ManagedTunnelSnapshot, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => h.runtime.tunnels.start_tcp(req).await,
            DaemonBackend::Remote(c) => c.tunnels_start_tcp(&req).await,
        }
    }

    pub async fn tunnels_start_static_folder(
        &self,
        req: StartStaticFolderRequest,
    ) -> Result<ManagedTunnelSnapshot, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => h.runtime.tunnels.start_static_folder(req).await,
            DaemonBackend::Remote(c) => c.tunnels_start_static(&req).await,
        }
    }

    pub async fn tunnels_start_stack(
        &self,
        name: String,
        config: ProjectConfig,
    ) -> Result<ManagedTunnelSnapshot, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => h.runtime.tunnels.start_stack(name, config).await,
            DaemonBackend::Remote(c) => c.tunnels_start_stack(name, config, None, None, false).await,
        }
    }

    pub async fn tunnels_stop(&self, id: &str) -> Result<bool, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.tunnels.stop(id)),
            DaemonBackend::Remote(c) => c.tunnels_stop(id).await,
        }
    }

    pub async fn tunnels_stop_all(&self) -> Result<(), String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                h.runtime.tunnels.stop_all();
                Ok(())
            }
            DaemonBackend::Remote(c) => c.tunnels_stop_all().await,
        }
    }

    pub async fn inspector_list(&self, filter: EntryFilter) -> Result<Vec<TrafficEntry>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.inspector.list_entries(&filter)),
            DaemonBackend::Remote(c) => c.inspector_list(&filter).await,
        }
    }

    pub async fn inspector_get(&self, id: &str) -> Result<Option<TrafficEntry>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.inspector.get_entry(id)),
            DaemonBackend::Remote(c) => c.inspector_get(id).await,
        }
    }

    pub async fn inspector_clear(&self, tunnel: Option<&str>) -> Result<(), String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                if let Some(scope) = tunnel.map(str::trim).filter(|s| !s.is_empty()) {
                    h.runtime.inspector.clear_tunnel(scope);
                } else {
                    h.runtime.inspector.clear();
                }
                Ok(())
            }
            DaemonBackend::Remote(c) => c.inspector_clear(tunnel).await,
        }
    }

    pub async fn inspector_paused_captures(&self) -> Result<Vec<String>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.inspector.list_paused_capture_scopes()),
            DaemonBackend::Remote(c) => c.inspector_paused_captures().await,
        }
    }

    pub async fn inspector_set_capture_paused(&self, scope_key: &str, paused: bool) -> Result<Vec<String>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                h.runtime.inspector.set_capture_paused(scope_key, paused);
                Ok(h.runtime.inspector.list_paused_capture_scopes())
            }
            DaemonBackend::Remote(c) => c.inspector_set_capture_paused(scope_key, paused).await,
        }
    }

    pub async fn inspector_replay(&self, id: &str) -> Result<TrafficEntry, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => replay_entry_direct(&h.runtime.inspector, id).await,
            DaemonBackend::Remote(c) => c.inspector_replay(id).await,
        }
    }

    pub async fn inspector_replay_modified(&self, payload: ReplayModifiedPayload) -> Result<TrafficEntry, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => execute_replay_core(&h.runtime.inspector, payload).await,
            DaemonBackend::Remote(c) => c.inspector_replay_modified(&payload).await,
        }
    }

    pub async fn inspector_export(&self, id: &str, format: &str) -> Result<ExportResponse, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let entry = h
                    .runtime
                    .inspector
                    .get_entry(id)
                    .ok_or_else(|| format!("Traffic entry `{id}` not found."))?;
                let (content_type, body) = export_entry(&entry, format)?;
                Ok(ExportResponse {
                    content_type: content_type.to_owned(),
                    body,
                })
            }
            DaemonBackend::Remote(c) => c.inspector_export(id, format).await,
        }
    }

    pub async fn inspector_diff(&self, left_id: &str, right_id: &str) -> Result<EntryDiffResult, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let left = h
                    .runtime
                    .inspector
                    .get_entry(left_id)
                    .ok_or_else(|| format!("Left traffic entry `{left_id}` not found."))?;
                let right = h
                    .runtime
                    .inspector
                    .get_entry(right_id)
                    .ok_or_else(|| format!("Right traffic entry `{right_id}` not found."))?;
                Ok(diff_entries(&left, &right))
            }
            DaemonBackend::Remote(c) => c.inspector_diff(left_id, right_id).await,
        }
    }

    pub async fn breakpoints_list(&self) -> Result<Vec<BreakpointRule>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.inspector.breakpoints.list_rules()),
            DaemonBackend::Remote(c) => c.breakpoints_list().await,
        }
    }

    pub async fn breakpoints_paused(&self) -> Result<Vec<PausedRequest>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.inspector.breakpoints.list_paused()),
            DaemonBackend::Remote(c) => c.breakpoints_paused().await,
        }
    }

    pub async fn breakpoints_upsert(&self, rule: BreakpointRule) -> Result<BreakpointRule, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let saved = h.runtime.inspector.breakpoints.upsert_rule(rule);
                let _ = h.runtime.store.persist_rules(&h.runtime.inspector);
                let _ = h.runtime.events_tx.send(DaemonEvent::RulesChanged);
                Ok(saved)
            }
            DaemonBackend::Remote(c) => c.breakpoints_upsert(&rule).await,
        }
    }

    pub async fn breakpoints_delete(&self, id: &str) -> Result<bool, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let ok = h.runtime.inspector.breakpoints.delete_rule(id);
                if ok {
                    let _ = h.runtime.store.persist_rules(&h.runtime.inspector);
                    let _ = h.runtime.events_tx.send(DaemonEvent::RulesChanged);
                }
                Ok(ok)
            }
            DaemonBackend::Remote(c) => c.breakpoints_delete(id).await,
        }
    }

    pub async fn breakpoints_resolve(&self, pause_id: &str, resolution: BreakpointResolution) -> Result<bool, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let ok = h.runtime.inspector.breakpoints.resolve(pause_id, resolution);
                if ok {
                    h.runtime.inspector.emit_breakpoint_resolved(pause_id.to_owned());
                }
                Ok(ok)
            }
            DaemonBackend::Remote(c) => c.breakpoints_resolve(pause_id, resolution).await,
        }
    }

    pub async fn mocks_list(&self) -> Result<Vec<MockRule>, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(h.runtime.inspector.mocks.list()),
            DaemonBackend::Remote(c) => c.mocks_list().await,
        }
    }

    pub async fn mocks_upsert(&self, rule: MockRule) -> Result<MockRule, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let saved = h.runtime.inspector.mocks.upsert(rule);
                let _ = h.runtime.store.persist_rules(&h.runtime.inspector);
                let _ = h.runtime.events_tx.send(DaemonEvent::RulesChanged);
                Ok(saved)
            }
            DaemonBackend::Remote(c) => c.mocks_upsert(&rule).await,
        }
    }

    pub async fn mocks_delete(&self, id: &str) -> Result<bool, String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                let ok = h.runtime.inspector.mocks.delete(id);
                if ok {
                    let _ = h.runtime.store.persist_rules(&h.runtime.inspector);
                    let _ = h.runtime.events_tx.send(DaemonEvent::RulesChanged);
                }
                Ok(ok)
            }
            DaemonBackend::Remote(c) => c.mocks_delete(id).await,
        }
    }

    pub async fn decoders_reload(&self) -> Result<(), String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => {
                h.runtime.inspector.reload_decoders(DecoderRegistry::load_default());
                let _ = h.runtime.events_tx.send(DaemonEvent::RulesChanged);
                Ok(())
            }
            DaemonBackend::Remote(c) => c.decoders_reload().await,
        }
    }

    pub fn embedded_runtime(&self, backend: &DaemonBackend) -> Option<Arc<DaemonRuntime>> {
        match backend {
            DaemonBackend::Embedded(h) => Some(Arc::clone(&h.runtime)),
            DaemonBackend::Remote(_) => None,
        }
    }

    pub async fn daemon_health(
        &self,
    ) -> Result<(String, telpora_client::daemon::protocol::DaemonHealthResponse), String> {
        match self.ensure_backend().await? {
            DaemonBackend::Embedded(h) => Ok(("embedded".to_owned(), h.runtime.health())),
            DaemonBackend::Remote(c) => {
                let health = c.health().await?;
                Ok(("remote".to_owned(), health))
            }
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}
