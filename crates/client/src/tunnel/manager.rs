use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicUsize;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use qrcode::QrCode;
use qrcode::render::svg;
use serde::{Deserialize, Serialize};
use telpora_protocol::PROTOCOL_VERSION;
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, PathRouteSpec, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::mux::spawn_mux;
use telpora_protocol::policy::TcpPolicyConfig;
use telpora_protocol::transport::WsByteStream;
use tokio::sync::broadcast;
use tokio::task::JoinHandle;
use tokio_tungstenite::connect_async;
use uuid::Uuid;

use crate::config::{GlobalConfig, ProjectConfig};
use crate::inspector::store::{ActiveTunnelStatus, InspectorStore};
use crate::static_server::{StaticServerOptions, start_static_server};
use crate::tunnel::forwarder::{
    HostHeaderMode, LocalTarget, TunnelRouteTable, TunnelRoutingMap, handle_incoming_stream, parse_header_pair,
};
use crate::tunnel::{build_edge_policy, resolve_edge_ws_url, session, stack};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TunnelPolicySummary {
    #[serde(default)]
    pub host_header: Option<String>,
    #[serde(default)]
    pub prevent_cors: bool,
    #[serde(default)]
    pub replay_inbox: bool,
    #[serde(default)]
    pub spa: bool,
    #[serde(default)]
    pub dir_listing: bool,
    #[serde(default)]
    pub has_basic_auth: bool,
    #[serde(default)]
    pub has_bearer_token: bool,
    #[serde(default)]
    pub email_auth: Vec<String>,
    #[serde(default)]
    pub allow_ips: Vec<String>,
    #[serde(default)]
    pub deny_ips: Vec<String>,
    #[serde(default)]
    pub allow_presets: Vec<String>,
    #[serde(default)]
    pub verify_webhook: Option<String>,
    #[serde(default)]
    pub rate_limit_rpm: Option<u32>,
    #[serde(default)]
    pub max_body: Option<String>,
    #[serde(default)]
    pub request_headers: Vec<String>,
    #[serde(default)]
    pub response_headers: Vec<String>,
    #[serde(default)]
    pub routes: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManagedTunnelSnapshot {
    pub id: String,
    pub name: String,
    pub kind: String,   // "http", "tcp", "static", "stack"
    pub status: String, // "connecting", "connected", "reconnecting", "error", "stopped"
    pub region: String,
    pub public_urls: Vec<String>,
    pub local_target: String,
    #[serde(default)]
    pub scope_key: String,
    #[serde(default)]
    pub tunnel_keys: Vec<String>,
    #[serde(default)]
    pub subdomain: Option<String>,
    #[serde(default)]
    pub policy_summary: TunnelPolicySummary,
    pub motd: Option<String>,
    pub last_error: Option<String>,
    pub started_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TunnelManagerEvent {
    Updated {
        tunnels: Vec<ManagedTunnelSnapshot>,
    },
    Disconnected {
        id: String,
        name: String,
        reason: String,
    },
    InboxReplaying {
        id: String,
        subdomain: String,
        queued_count: u64,
    },
    Error {
        id: String,
        name: String,
        message: String,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StartHttpTunnelRequest {
    pub name: Option<String>,
    pub target: String,
    pub subdomain: Option<String>,
    pub domain: Option<String>,
    pub region: Option<String>,
    #[serde(default)]
    pub control_url: Option<String>,
    #[serde(default)]
    pub edge_url: Option<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub no_vite: bool,
    #[serde(default)]
    pub routes: Vec<(String, String)>,
    pub host_header: Option<String>,
    #[serde(default)]
    pub request_headers: Vec<String>,
    #[serde(default)]
    pub response_headers: Vec<String>,
    #[serde(default)]
    pub prevent_cors: bool,
    #[serde(default)]
    pub replay_inbox: bool,
    pub basic_auth: Option<String>,
    pub bearer_token: Option<String>,
    #[serde(default)]
    pub email_auth: Vec<String>,
    #[serde(default)]
    pub allow_ips: Vec<String>,
    #[serde(default)]
    pub deny_ips: Vec<String>,
    #[serde(default)]
    pub allow_presets: Vec<String>,
    pub verify_webhook: Option<String>,
    pub rate_limit: Option<u32>,
    pub max_body: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StartTcpTunnelRequest {
    pub name: Option<String>,
    pub target: String,
    pub port: Option<u16>,
    pub region: Option<String>,
    #[serde(default)]
    pub control_url: Option<String>,
    #[serde(default)]
    pub edge_url: Option<String>,
    #[serde(default)]
    pub allow_ips: Vec<String>,
    #[serde(default)]
    pub deny_ips: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StartStaticFolderRequest {
    pub name: Option<String>,
    pub folder_path: String,
    pub subdomain: Option<String>,
    pub domain: Option<String>,
    pub region: Option<String>,
    #[serde(default)]
    pub control_url: Option<String>,
    #[serde(default)]
    pub edge_url: Option<String>,
    #[serde(default)]
    pub spa: bool,
    #[serde(default)]
    pub dir_listing: bool,
    pub basic_auth: Option<String>,
    #[serde(default)]
    pub email_auth: Vec<String>,
}

struct RunningSession {
    snapshot: ManagedTunnelSnapshot,
    tunnel_keys: Vec<String>,
    shutdown_tx: tokio::sync::watch::Sender<bool>,
    task: JoinHandle<()>,
}

pub struct TunnelManager {
    inspector: Arc<InspectorStore>,
    sessions: Arc<RwLock<HashMap<String, RunningSession>>>,
    events_tx: broadcast::Sender<TunnelManagerEvent>,
}

impl TunnelManager {
    pub fn new(inspector: Arc<InspectorStore>) -> Arc<Self> {
        let (events_tx, _) = broadcast::channel(256);
        Arc::new(Self {
            inspector,
            sessions: Arc::new(RwLock::new(HashMap::new())),
            events_tx,
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<TunnelManagerEvent> {
        self.events_tx.subscribe()
    }

    pub fn list(&self) -> Vec<ManagedTunnelSnapshot> {
        let mut items: Vec<ManagedTunnelSnapshot> = self
            .sessions
            .read()
            .expect("tunnel sessions read lock")
            .values()
            .map(|s| s.snapshot.clone())
            .collect();
        items.sort_by_key(|s| s.started_at_ms);
        items
    }

    pub fn active_count(&self) -> usize {
        self.sessions
            .read()
            .expect("tunnel sessions read lock")
            .values()
            .filter(|s| matches!(s.snapshot.status.as_str(), "connected" | "connecting" | "reconnecting"))
            .count()
    }

    pub fn stop_by_query(&self, query: &str) -> Option<ManagedTunnelSnapshot> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return None;
        }
        let lower = trimmed.to_ascii_lowercase();
        let target_id = {
            let guard = self.sessions.read().expect("tunnel sessions read lock");
            guard
                .values()
                .find(|s| {
                    s.snapshot.id == trimmed
                        || s.snapshot.id.starts_with(trimmed)
                        || s.snapshot.name.eq_ignore_ascii_case(trimmed)
                        || s.snapshot.public_urls.iter().any(|u| {
                            let ul = u.to_ascii_lowercase();
                            ul == lower || ul.contains(&format!("://{lower}.")) || ul.contains(&lower)
                        })
                })
                .map(|s| s.snapshot.id.clone())
        }?;
        let snap = self
            .sessions
            .read()
            .expect("tunnel sessions read lock")
            .get(&target_id)
            .map(|s| s.snapshot.clone());
        if self.stop(&target_id) { snap } else { None }
    }

    pub fn stop(&self, id: &str) -> bool {
        let removed = self.sessions.write().expect("tunnel sessions write lock").remove(id);
        if let Some(session) = removed {
            let _ = session.shutdown_tx.send(true);
            let task = session.task;
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(1500)).await;
                task.abort();
            });
            self.sync_inspector_and_emit();
            true
        } else {
            false
        }
    }

    pub fn stop_all(&self) {
        let drained: Vec<RunningSession> = {
            let mut guard = self.sessions.write().expect("tunnel sessions write lock");
            guard.drain().map(|(_, v)| v).collect()
        };
        for session in drained {
            let _ = session.shutdown_tx.send(true);
            let task = session.task;
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(1500)).await;
                task.abort();
            });
        }
        self.sync_inspector_and_emit();
    }

    pub async fn start_http(self: &Arc<Self>, req: StartHttpTunnelRequest) -> Result<ManagedTunnelSnapshot, String> {
        let config = GlobalConfig::load().map_err(|e| e.to_string())?;
        let token = require_token(&config)?;

        let mut req_headers = Vec::new();
        for raw in &req.request_headers {
            req_headers.push(parse_header_pair(raw)?);
        }
        let mut resp_headers = Vec::new();
        for raw in &req.response_headers {
            resp_headers.push(parse_header_pair(raw)?);
        }

        let host_mode = HostHeaderMode::parse(req.host_header.as_deref());
        let local_target = Arc::new(LocalTarget::parse_with_options(
            &req.target,
            host_mode.clone(),
            req_headers.clone(),
            resp_headers.clone(),
            req.prevent_cors,
        )?);

        let max_bytes = req
            .max_body
            .as_deref()
            .and_then(crate::config::parse_byte_size)
            .map(|n| n as u64);

        let policy_summary = TunnelPolicySummary {
            host_header: req.host_header.clone(),
            prevent_cors: req.prevent_cors,
            replay_inbox: req.replay_inbox,
            spa: false,
            dir_listing: false,
            has_basic_auth: req.basic_auth.as_deref().is_some_and(|s| !s.trim().is_empty()),
            has_bearer_token: req.bearer_token.as_deref().is_some_and(|s| !s.trim().is_empty()),
            email_auth: req.email_auth.clone(),
            allow_ips: req.allow_ips.clone(),
            deny_ips: req.deny_ips.clone(),
            allow_presets: req.allow_presets.clone(),
            verify_webhook: req
                .verify_webhook
                .as_deref()
                .and_then(|v| v.split(':').next())
                .map(str::to_owned),
            rate_limit_rpm: req.rate_limit,
            max_body: req.max_body.clone(),
            request_headers: req.request_headers.clone(),
            response_headers: req.response_headers.clone(),
            routes: req.routes.clone(),
        };

        let policy = build_edge_policy(
            req.allow_ips,
            req.deny_ips,
            req.allow_presets,
            req.basic_auth,
            req.bearer_token,
            req.email_auth,
            req.verify_webhook,
            req.rate_limit,
            max_bytes,
        )?;

        let mut path_specs = Vec::new();
        let mut route_targets = HashMap::new();
        for (idx, (prefix, route_target)) in req.routes.iter().enumerate() {
            let rid = format!("route-{idx}");
            let parsed = Arc::new(LocalTarget::parse_with_options(
                route_target,
                host_mode.clone(),
                req_headers.clone(),
                resp_headers.clone(),
                req.prevent_cors,
            )?);
            path_specs.push(PathRouteSpec {
                id: rid.clone(),
                prefix: prefix.clone(),
                target: parsed.connect_addr(),
            });
            route_targets.insert(rid, parsed);
        }

        let name = req
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| req.target.clone());
        let clean_subdomain = req.subdomain.filter(|s| !s.trim().is_empty());
        let clean_domain = req.domain.filter(|s| !s.trim().is_empty());
        let scope_key = make_scope_key(
            "http",
            clean_subdomain.as_deref(),
            clean_domain.as_deref(),
            &local_target.authority,
        );
        let unique_key = make_unique_tunnel_key("http", clean_subdomain.as_deref().unwrap_or(&name));

        let mut routing = TunnelRoutingMap::new();
        routing.insert(
            unique_key.clone(),
            TunnelRouteTable {
                scope_key: scope_key.clone(),
                default_target: Arc::clone(&local_target),
                path_routes: route_targets,
            },
        );

        let custom_domain = clean_domain.or_else(|| {
            let trimmed = config.default_domain.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_owned())
            }
        });

        let mut specs = vec![TunnelSpec::Http {
            tunnel_key: unique_key,
            subdomain: clean_subdomain.clone(),
            custom_domain,
            local_target: local_target.connect_addr(),
            path_routes: path_specs,
            policy,
            replay_inbox: req.replay_inbox,
        }];

        let mut vite_info = None;
        if !req.no_vite
            && let Some(ref cwd_str) = req.cwd
            && let Some(hot) = crate::detect::vite::detect_vite_hot(std::path::Path::new(cwd_str))
            && let Ok(vite_target) = LocalTarget::parse(&hot.local_url, true)
        {
            let vite_target = Arc::new(vite_target);
            specs.push(TunnelSpec::Http {
                tunnel_key: "vite-hmr".to_owned(),
                subdomain: None,
                custom_domain: None,
                local_target: vite_target.connect_addr(),
                path_routes: Vec::new(),
                policy: telpora_protocol::policy::EdgePolicyConfig::default(),
                replay_inbox: false,
            });
            routing.insert(
                "vite-hmr".to_owned(),
                TunnelRouteTable::single_scoped(vite_target, scope_key.clone()),
            );
            vite_info = Some(hot);
        }

        let region = req
            .region
            .filter(|r| !r.trim().is_empty())
            .unwrap_or_else(|| config.default_region.clone());

        self.spawn_managed_session(
            name,
            "http".to_owned(),
            req.target,
            scope_key,
            clean_subdomain,
            policy_summary,
            region,
            token,
            config.resolved_control_url(req.control_url.as_deref()),
            req.edge_url,
            specs,
            Arc::new(routing),
            Vec::new(),
            vite_info,
        )
        .await
    }

    pub async fn start_tcp(self: &Arc<Self>, req: StartTcpTunnelRequest) -> Result<ManagedTunnelSnapshot, String> {
        let config = GlobalConfig::load().map_err(|e| e.to_string())?;
        let token = require_token(&config)?;
        let local_target = Arc::new(LocalTarget::parse(&req.target, false)?);
        let name = req
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| format!("tcp:{}", req.target));
        let scope_key = make_scope_key("tcp", None, None, &local_target.connect_addr());
        let unique_key = make_unique_tunnel_key("tcp", &name);
        let mut routing = TunnelRoutingMap::new();
        routing.insert(
            unique_key.clone(),
            TunnelRouteTable::single_scoped(Arc::clone(&local_target), scope_key.clone()),
        );

        let policy_summary = TunnelPolicySummary {
            allow_ips: req.allow_ips.clone(),
            deny_ips: req.deny_ips.clone(),
            ..TunnelPolicySummary::default()
        };

        let spec = TunnelSpec::Tcp {
            tunnel_key: unique_key,
            requested_port: req.port,
            local_target: local_target.connect_addr(),
            policy: TcpPolicyConfig {
                allow_cidrs: req.allow_ips,
                deny_cidrs: req.deny_ips,
            },
        };

        let region = req
            .region
            .filter(|r| !r.trim().is_empty())
            .unwrap_or_else(|| config.default_region.clone());

        self.spawn_managed_session(
            name,
            "tcp".to_owned(),
            req.target,
            scope_key,
            None,
            policy_summary,
            region,
            token,
            config.resolved_control_url(req.control_url.as_deref()),
            req.edge_url,
            vec![spec],
            Arc::new(routing),
            Vec::new(),
            None,
        )
        .await
    }

    pub async fn start_static_folder(
        self: &Arc<Self>,
        req: StartStaticFolderRequest,
    ) -> Result<ManagedTunnelSnapshot, String> {
        let config = GlobalConfig::load().map_err(|e| e.to_string())?;
        let token = require_token(&config)?;

        let root = PathBuf::from(&req.folder_path);
        if !root.exists() {
            return Err(format!("Path `{}` does not exist.", req.folder_path));
        }

        let static_handle = start_static_server(StaticServerOptions {
            root: root.clone(),
            spa: req.spa,
            dir_listing: req.dir_listing,
        })
        .await
        .map_err(|e| format!("Failed starting static server: {e}"))?;

        let folder_name = root
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| req.folder_path.clone());
        let name = req.name.filter(|n| !n.trim().is_empty()).unwrap_or(folder_name);
        let clean_subdomain = req.subdomain.filter(|s| !s.trim().is_empty());
        let clean_domain = req.domain.filter(|s| !s.trim().is_empty());
        let scope_key = make_scope_key("static", clean_subdomain.as_deref(), clean_domain.as_deref(), &name);
        let unique_key = make_unique_tunnel_key("static", clean_subdomain.as_deref().unwrap_or(&name));

        let local_addr = static_handle.addr.to_string();
        let local_target = Arc::new(LocalTarget::parse(&local_addr, false)?);
        let mut routing = TunnelRoutingMap::new();
        routing.insert(
            unique_key.clone(),
            TunnelRouteTable::single_scoped(Arc::clone(&local_target), scope_key.clone()),
        );

        let policy_summary = TunnelPolicySummary {
            spa: req.spa,
            dir_listing: req.dir_listing,
            has_basic_auth: req.basic_auth.as_deref().is_some_and(|s| !s.trim().is_empty()),
            email_auth: req.email_auth.clone(),
            ..TunnelPolicySummary::default()
        };

        let policy = build_edge_policy(
            Vec::new(),
            Vec::new(),
            Vec::new(),
            req.basic_auth,
            None,
            req.email_auth,
            None,
            None,
            None,
        )?;

        let spec = TunnelSpec::Http {
            tunnel_key: unique_key,
            subdomain: clean_subdomain.clone(),
            custom_domain: clean_domain,
            local_target: local_target.connect_addr(),
            path_routes: Vec::new(),
            policy,
            replay_inbox: false,
        };

        let region = req
            .region
            .filter(|r| !r.trim().is_empty())
            .unwrap_or_else(|| config.default_region.clone());

        self.spawn_managed_session(
            name,
            "static".to_owned(),
            req.folder_path,
            scope_key,
            clean_subdomain,
            policy_summary,
            region,
            token,
            config.resolved_control_url(req.control_url.as_deref()),
            req.edge_url,
            vec![spec],
            Arc::new(routing),
            vec![static_handle],
            None,
        )
        .await
    }

    pub async fn start_stack(
        self: &Arc<Self>,
        stack_name: String,
        project: ProjectConfig,
    ) -> Result<ManagedTunnelSnapshot, String> {
        self.start_stack_with_options(stack_name, project, None, None, false)
            .await
    }

    pub async fn start_stack_with_options(
        self: &Arc<Self>,
        stack_name: String,
        project: ProjectConfig,
        control_url_override: Option<String>,
        edge_url_override: Option<String>,
        no_inbox_replay: bool,
    ) -> Result<ManagedTunnelSnapshot, String> {
        let config = GlobalConfig::load().map_err(|e| e.to_string())?;
        let token = require_token(&config)?;
        let compiled = stack::compile_project_stack(&project, no_inbox_replay).await?;
        let summary_target = format!("{} tunnel(s)", compiled.specs.len());
        let scope_key = make_scope_key("stack", None, None, &stack_name);
        self.spawn_managed_session(
            stack_name,
            "stack".to_owned(),
            summary_target,
            scope_key,
            None,
            TunnelPolicySummary::default(),
            project.region,
            token,
            config.resolved_control_url(control_url_override.as_deref()),
            edge_url_override,
            compiled.specs,
            Arc::new(compiled.routing),
            compiled.static_servers,
            None,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn spawn_managed_session(
        self: &Arc<Self>,
        name: String,
        kind: String,
        local_target_label: String,
        scope_key: String,
        subdomain: Option<String>,
        policy_summary: TunnelPolicySummary,
        requested_region: String,
        token: String,
        control_url: String,
        edge_url_override: Option<String>,
        specs: Vec<TunnelSpec>,
        routing: Arc<TunnelRoutingMap>,
        static_guards: Vec<crate::static_server::StaticServerHandle>,
        vite_hot: Option<crate::detect::vite::ViteHotInfo>,
    ) -> Result<ManagedTunnelSnapshot, String> {
        let (resolved_region, edge_ws_url) = if edge_url_override.is_none()
            && let Some((reg, url)) = crate::regions::resolve_region_edge_url(&control_url, &requested_region).await
        {
            (reg, url)
        } else {
            (
                requested_region.clone(),
                resolve_edge_ws_url(edge_url_override.as_deref(), &control_url),
            )
        };

        let tunnel_keys: Vec<String> = specs
            .iter()
            .map(|spec| match spec {
                TunnelSpec::Http { tunnel_key, .. } | TunnelSpec::Tcp { tunnel_key, .. } => tunnel_key.clone(),
            })
            .collect();

        let id = Uuid::new_v4().to_string();
        let snapshot = ManagedTunnelSnapshot {
            id: id.clone(),
            name: name.clone(),
            kind,
            status: "connecting".to_owned(),
            region: resolved_region,
            public_urls: Vec::new(),
            local_target: local_target_label,
            scope_key,
            tunnel_keys: tunnel_keys.clone(),
            subdomain,
            policy_summary,
            motd: None,
            last_error: None,
            started_at_ms: crate::inspector::store::now_millis(),
        };

        let mgr = Arc::clone(self);
        let task_id = id.clone();
        let task_name = name.clone();
        let req_region_for_task = requested_region;
        let control_url_for_task = control_url;
        let has_explicit_edge = edge_url_override.is_some();
        let ready = Arc::new(tokio::sync::Notify::new());
        let ready_for_task = Arc::clone(&ready);
        let (shutdown_tx, mut shutdown_rx) = tokio::sync::watch::channel(false);
        let task = tokio::spawn(async move {
            ready_for_task.notified().await;
            let _keep_static_alive = static_guards;
            let mut resume_token: Option<String> = None;
            let mut current_edge_ws_url = edge_ws_url;
            let mut attempt: u32 = 0;

            loop {
                if *shutdown_rx.borrow() {
                    break;
                }
                attempt += 1;
                if attempt > 1 {
                    mgr.update_snapshot(&task_id, |s| s.status = "reconnecting".to_owned());
                    // Re-probe healthy regions on reconnect so drained/failed edge nodes fail over cleanly.
                    if !has_explicit_edge
                        && let Some((reg, url)) =
                            crate::regions::resolve_region_edge_url(&control_url_for_task, &req_region_for_task).await
                    {
                        current_edge_ws_url = url;
                        mgr.update_snapshot(&task_id, |s| s.region = reg);
                    }
                }

                match run_single_session(
                    &mgr,
                    &task_id,
                    &task_name,
                    &current_edge_ws_url,
                    &token,
                    &specs,
                    Arc::clone(&routing),
                    resume_token.clone(),
                    vite_hot.as_ref(),
                    &mut shutdown_rx,
                )
                .await
                {
                    Ok(SessionExit::GracefulStop) => {
                        break;
                    }
                    Ok(SessionExit::Reconnect { next_resume }) => {
                        resume_token = next_resume;
                        attempt = 0;
                    }
                    Ok(SessionExit::Stop { reason }) => {
                        mgr.update_snapshot(&task_id, |s| {
                            s.status = "stopped".to_owned();
                            s.last_error = Some(reason.clone());
                        });
                        let _ = mgr.events_tx.send(TunnelManagerEvent::Disconnected {
                            id: task_id.clone(),
                            name: task_name.clone(),
                            reason,
                        });
                        break;
                    }
                    Err(err) => {
                        mgr.update_snapshot(&task_id, |s| {
                            s.status = "reconnecting".to_owned();
                            s.last_error = Some(err.clone());
                        });
                        let _ = mgr.events_tx.send(TunnelManagerEvent::Error {
                            id: task_id.clone(),
                            name: task_name.clone(),
                            message: err,
                        });
                    }
                }

                if *shutdown_rx.borrow() {
                    break;
                }

                let base_secs = match attempt {
                    0..=1 => 1_u64,
                    2 => 2,
                    3 => 4,
                    4 => 8,
                    _ => 15,
                };
                let jitter_ms = rand::Rng::random_range(&mut rand::rng(), 0..500_u64);
                let backoff = Duration::from_secs(base_secs) + Duration::from_millis(jitter_ms);
                tokio::select! {
                    _ = tokio::time::sleep(backoff) => {}
                    _ = shutdown_rx.changed() => {
                        if *shutdown_rx.borrow() {
                            break;
                        }
                    }
                }
            }
        });

        self.sessions.write().expect("tunnel sessions write lock").insert(
            id,
            RunningSession {
                snapshot: snapshot.clone(),
                tunnel_keys,
                shutdown_tx,
                task,
            },
        );
        ready.notify_one();
        self.sync_inspector_and_emit();
        Ok(snapshot)
    }

    fn update_snapshot<F: FnOnce(&mut ManagedTunnelSnapshot)>(&self, id: &str, f: F) {
        if let Some(session) = self.sessions.write().expect("tunnel sessions write lock").get_mut(id) {
            f(&mut session.snapshot);
        }
        self.sync_inspector_and_emit();
    }

    fn sync_inspector_and_emit(&self) {
        let mut sessions_copy: Vec<(ManagedTunnelSnapshot, Vec<String>)> = self
            .sessions
            .read()
            .expect("tunnel sessions read lock")
            .values()
            .map(|s| (s.snapshot.clone(), s.tunnel_keys.clone()))
            .collect();
        sessions_copy.sort_by_key(|(s, _)| s.started_at_ms);

        let inspector_tunnels: Vec<ActiveTunnelStatus> = sessions_copy
            .iter()
            .flat_map(|(s, keys)| {
                let urls = if s.public_urls.is_empty() {
                    vec![s.name.clone()]
                } else {
                    s.public_urls.clone()
                };
                urls.into_iter().enumerate().map(move |(idx, url)| {
                    let key = keys
                        .get(idx)
                        .or_else(|| keys.first())
                        .cloned()
                        .unwrap_or_else(|| s.name.clone());
                    ActiveTunnelStatus {
                        tunnel_key: key,
                        scope_key: s.scope_key.clone(),
                        kind: s.kind.clone(),
                        public_url: url,
                        local_target: s.local_target.clone(),
                        status: s.status.clone(),
                    }
                })
            })
            .collect();
        let list: Vec<ManagedTunnelSnapshot> = sessions_copy.into_iter().map(|(s, _)| s).collect();
        self.inspector.set_tunnels(inspector_tunnels);
        let _ = self.events_tx.send(TunnelManagerEvent::Updated { tunnels: list });
    }
}

enum SessionExit {
    Reconnect { next_resume: Option<String> },
    Stop { reason: String },
    GracefulStop,
}

#[allow(clippy::too_many_arguments)]
async fn run_single_session(
    mgr: &Arc<TunnelManager>,
    id: &str,
    name: &str,
    edge_ws_url: &str,
    token: &str,
    specs: &[TunnelSpec],
    routing: Arc<TunnelRoutingMap>,
    resume_token: Option<String>,
    vite_hot: Option<&crate::detect::vite::ViteHotInfo>,
    shutdown_rx: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<SessionExit, String> {
    let ws_req = session::build_ws_connect_request(edge_ws_url, token)?;

    let (ws_stream, _) = tokio::time::timeout(Duration::from_secs(10), connect_async(ws_req))
        .await
        .map_err(|_| "Edge connection timed out (10s).".to_owned())?
        .map_err(|e| format!("Edge connection failed: {e}"))?;
    let ws_io = WsByteStream::new(session::TungsteniteAdapter::new(ws_stream));
    let (mux, mut inbound) = spawn_mux(ws_io, yamux::Mode::Client);

    let mut control = tokio::time::timeout(Duration::from_secs(10), mux.open_stream())
        .await
        .map_err(|_| "Timed out opening control stream.".to_owned())?
        .map_err(|e| format!("Failed opening control stream: {e}"))?;

    let hello = ControlRequest::Hello {
        protocol_version: PROTOCOL_VERSION,
        client_version: env!("CARGO_PKG_VERSION").to_owned(),
        tunnels: specs.to_vec(),
        resume_token,
    };
    write_control_frame(&mut control, &hello)
        .await
        .map_err(|e| format!("Failed sending Hello: {e}"))?;

    let first_event: ControlEvent = tokio::time::timeout(Duration::from_secs(15), read_control_frame(&mut control))
        .await
        .map_err(|_| "Edge handshake timed out (15s).".to_owned())?
        .map_err(|e| format!("Failed reading handshake response: {e}"))?;

    let (public_urls_map, next_resume, _vite_guard) = match first_event {
        ControlEvent::Welcome {
            tunnels,
            resume_token,
            motd,
            ..
        } => {
            let mut url_map = HashMap::new();
            let mut display_urls = Vec::new();
            let mut vite_guard = None;
            for t in tunnels {
                match t {
                    AssignedTunnel::Http {
                        tunnel_key, public_url, ..
                    } => {
                        if tunnel_key == "vite-hmr"
                            && let Some(hot) = vite_hot
                            && let Ok(original) = std::fs::read_to_string(&hot.path)
                            && let Ok(guard) = crate::detect::vite::ViteHotGuard::rewrite(hot.path.clone(), &public_url)
                        {
                            let _ = crate::daemon::store::record_vite_hot_journal(&hot.path, &original);
                            vite_guard = Some((hot.path.clone(), guard));
                        }
                        display_urls.push(public_url.clone());
                        url_map.insert(tunnel_key, public_url);
                    }
                    AssignedTunnel::Tcp {
                        tunnel_key,
                        public_addr,
                        ..
                    } => {
                        display_urls.push(public_addr.clone());
                        url_map.insert(tunnel_key, public_addr);
                    }
                }
            }
            mgr.update_snapshot(id, |s| {
                s.status = "connected".to_owned();
                s.public_urls = display_urls;
                s.motd = motd;
                s.last_error = None;
            });
            (Arc::new(url_map), Some(resume_token), vite_guard)
        }
        ControlEvent::Rejected { message, .. } => {
            return Ok(SessionExit::Stop { reason: message });
        }
        other => {
            return Err(format!("Unexpected handshake event: {other:?}"));
        }
    };

    let active_tcp = Arc::new(AtomicUsize::new(0));
    let inspector = Arc::clone(&mgr.inspector);
    let inbound_task = tokio::spawn(async move {
        while let Some(stream) = inbound.accept().await {
            let r = Arc::clone(&routing);
            let tcp_counter = Arc::clone(&active_tcp);
            let insp = Some(Arc::clone(&inspector));
            let urls = Arc::clone(&public_urls_map);
            tokio::spawn(async move {
                handle_incoming_stream(stream, r, tcp_counter, insp, urls).await;
            });
        }
    });

    let (mut control_read, mut control_write) = tokio::io::split(control);
    let (ev_tx, mut ev_rx) = tokio::sync::mpsc::channel::<Result<ControlEvent, String>>(32);
    let reader_task = tokio::spawn(async move {
        loop {
            match read_control_frame::<_, ControlEvent>(&mut control_read).await {
                Ok(event) => {
                    if ev_tx.send(Ok(event)).await.is_err() {
                        break;
                    }
                }
                Err(err) => {
                    let _ = ev_tx.send(Err(err.to_string())).await;
                    break;
                }
            }
        }
    });

    let mut ping_interval = tokio::time::interval(Duration::from_secs(15));
    ping_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    ping_interval.tick().await;
    let mut last_pong = tokio::time::Instant::now();
    let mut last_wall = std::time::SystemTime::now();

    let exit = loop {
        tokio::select! {
            _ = shutdown_rx.changed() => {
                if *shutdown_rx.borrow() {
                    let _ = tokio::time::timeout(
                        Duration::from_millis(500),
                        write_control_frame(
                            &mut control_write,
                            &ControlRequest::GracefulClose {
                                reason: "client_graceful_close".to_owned(),
                            },
                        ),
                    ).await;
                    break SessionExit::GracefulStop;
                }
            }
            _ = ping_interval.tick() => {
                // Detect laptop sleep/wake via wall-clock jump (>20s beyond 15s tick) or missed Pong (>35s).
                let wall_now = std::time::SystemTime::now();
                let wall_elapsed = wall_now.duration_since(last_wall).unwrap_or_default();
                last_wall = wall_now;
                if wall_elapsed > Duration::from_secs(30) || last_pong.elapsed() > Duration::from_secs(35) {
                    tracing::info!(id, "dead peer or system wake detected; triggering fast reconnect");
                    break SessionExit::Reconnect { next_resume: next_resume.clone() };
                }
                let ts_millis = crate::inspector::store::now_millis();
                if write_control_frame(&mut control_write, &ControlRequest::Ping { ts_millis }).await.is_err() {
                    break SessionExit::Reconnect { next_resume: next_resume.clone() };
                }
            }
            ev = ev_rx.recv() => {
                match ev {
                    Some(Ok(ControlEvent::Pong { .. })) => {
                        last_pong = tokio::time::Instant::now();
                    }
                    Some(Ok(ControlEvent::InboxReplayStarting { tunnel_key, queued_count })) => {
                        let _ = mgr.events_tx.send(TunnelManagerEvent::InboxReplaying {
                            id: id.to_owned(),
                            subdomain: tunnel_key,
                            queued_count: u64::from(queued_count),
                        });
                    }
                    Some(Ok(ControlEvent::ForceDisconnect { message, reconnect_allowed, .. })) => {
                        if reconnect_allowed {
                            break SessionExit::Reconnect { next_resume: next_resume.clone() };
                        } else {
                            break SessionExit::Stop { reason: message };
                        }
                    }
                    Some(Ok(_)) => {
                        last_pong = tokio::time::Instant::now();
                    }
                    Some(Err(_)) | None => {
                        let _ = name;
                        break SessionExit::Reconnect { next_resume: next_resume.clone() };
                    }
                }
            }
        }
    };

    reader_task.abort();
    inbound_task.abort();
    if let Some((hot_path, guard)) = _vite_guard {
        drop(guard);
        let _ = crate::daemon::store::clear_vite_hot_journal(&hot_path);
    }
    mux.close().await;
    Ok(exit)
}

fn require_token(config: &GlobalConfig) -> Result<String, String> {
    config
        .resolved_token()
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| "Not authenticated. Sign in via Device Flow or set an API token in Settings.".to_owned())
}

fn make_scope_key(kind: &str, subdomain: Option<&str>, domain: Option<&str>, fallback: &str) -> String {
    let raw = subdomain
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| domain.map(str::trim).filter(|s| !s.is_empty()))
        .unwrap_or(fallback)
        .trim()
        .to_ascii_lowercase();
    let clean: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '_') {
                c
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(48)
        .collect();
    if clean.is_empty() {
        format!("{kind}:default")
    } else {
        format!("{kind}:{clean}")
    }
}

fn make_unique_tunnel_key(prefix: &str, hint: &str) -> String {
    let clean: String = hint
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(20)
        .collect();
    let short_id = &Uuid::new_v4().simple().to_string()[..6];
    if clean.is_empty() {
        format!("{prefix}-{short_id}")
    } else {
        format!("{prefix}-{clean}-{short_id}")
    }
}

pub fn render_qr_svg(content: &str) -> Result<String, String> {
    let code = QrCode::new(content.as_bytes()).map_err(|e| format!("QR generation failed: {e}"))?;
    Ok(code
        .render::<svg::Color>()
        .min_dimensions(200, 200)
        .dark_color(svg::Color("#0f172a"))
        .light_color(svg::Color("#ffffff"))
        .build())
}
