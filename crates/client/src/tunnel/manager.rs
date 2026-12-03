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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManagedTunnelSnapshot {
    pub id: String,
    pub name: String,
    pub kind: String,   // "http", "tcp", "static", "stack"
    pub status: String, // "connecting", "connected", "reconnecting", "error", "stopped"
    pub region: String,
    pub public_urls: Vec<String>,
    pub local_target: String,
    pub motd: Option<String>,
    pub last_error: Option<String>,
    pub started_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartHttpTunnelRequest {
    pub name: Option<String>,
    pub target: String,
    pub subdomain: Option<String>,
    pub domain: Option<String>,
    pub region: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartTcpTunnelRequest {
    pub name: Option<String>,
    pub target: String,
    pub port: Option<u16>,
    pub region: Option<String>,
    #[serde(default)]
    pub allow_ips: Vec<String>,
    #[serde(default)]
    pub deny_ips: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartStaticFolderRequest {
    pub name: Option<String>,
    pub folder_path: String,
    pub subdomain: Option<String>,
    pub domain: Option<String>,
    pub region: Option<String>,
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

    pub fn stop(&self, id: &str) -> bool {
        let removed = self.sessions.write().expect("tunnel sessions write lock").remove(id);
        if let Some(session) = removed {
            session.task.abort();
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
            session.task.abort();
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
        let unique_key = make_unique_tunnel_key("http", req.subdomain.as_deref().unwrap_or(&name));

        let mut routing = TunnelRoutingMap::new();
        routing.insert(
            unique_key.clone(),
            TunnelRouteTable {
                default_target: Arc::clone(&local_target),
                path_routes: route_targets,
            },
        );

        let spec = TunnelSpec::Http {
            tunnel_key: unique_key,
            subdomain: req.subdomain.filter(|s| !s.trim().is_empty()),
            custom_domain: req.domain.filter(|s| !s.trim().is_empty()),
            local_target: local_target.connect_addr(),
            path_routes: path_specs,
            policy,
            replay_inbox: req.replay_inbox,
        };

        let region = req
            .region
            .filter(|r| !r.trim().is_empty())
            .unwrap_or_else(|| config.default_region.clone());

        self.spawn_managed_session(
            name,
            "http".to_owned(),
            req.target,
            region,
            token,
            config.resolved_control_url(None),
            vec![spec],
            Arc::new(routing),
            Vec::new(),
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
        let unique_key = make_unique_tunnel_key("tcp", &name);
        let mut routing = TunnelRoutingMap::new();
        routing.insert(unique_key.clone(), TunnelRouteTable::single(Arc::clone(&local_target)));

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
            region,
            token,
            config.resolved_control_url(None),
            vec![spec],
            Arc::new(routing),
            Vec::new(),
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
        let unique_key = make_unique_tunnel_key("static", req.subdomain.as_deref().unwrap_or(&name));

        let local_addr = static_handle.addr.to_string();
        let local_target = Arc::new(LocalTarget::parse(&local_addr, false)?);
        let mut routing = TunnelRoutingMap::new();
        routing.insert(unique_key.clone(), TunnelRouteTable::single(Arc::clone(&local_target)));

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
            subdomain: req.subdomain.filter(|s| !s.trim().is_empty()),
            custom_domain: req.domain.filter(|s| !s.trim().is_empty()),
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
            region,
            token,
            config.resolved_control_url(None),
            vec![spec],
            Arc::new(routing),
            vec![static_handle],
        )
        .await
    }

    pub async fn start_stack(
        self: &Arc<Self>,
        stack_name: String,
        project: ProjectConfig,
    ) -> Result<ManagedTunnelSnapshot, String> {
        let config = GlobalConfig::load().map_err(|e| e.to_string())?;
        let token = require_token(&config)?;
        let compiled = stack::compile_project_stack(&project, false).await?;
        let summary_target = format!("{} tunnel(s)", compiled.specs.len());
        self.spawn_managed_session(
            stack_name,
            "stack".to_owned(),
            summary_target,
            project.region,
            token,
            config.resolved_control_url(None),
            compiled.specs,
            Arc::new(compiled.routing),
            compiled.static_servers,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn spawn_managed_session(
        self: &Arc<Self>,
        name: String,
        kind: String,
        local_target_label: String,
        requested_region: String,
        token: String,
        control_url: String,
        specs: Vec<TunnelSpec>,
        routing: Arc<TunnelRoutingMap>,
        static_guards: Vec<crate::static_server::StaticServerHandle>,
    ) -> Result<ManagedTunnelSnapshot, String> {
        let (resolved_region, edge_ws_url) =
            if let Some((reg, url)) = crate::regions::resolve_region_edge_url(&control_url, &requested_region).await {
                (reg, url)
            } else {
                (requested_region, resolve_edge_ws_url(None, &control_url))
            };

        let id = Uuid::new_v4().to_string();
        let snapshot = ManagedTunnelSnapshot {
            id: id.clone(),
            name: name.clone(),
            kind,
            status: "connecting".to_owned(),
            region: resolved_region,
            public_urls: Vec::new(),
            local_target: local_target_label,
            motd: None,
            last_error: None,
            started_at_ms: crate::inspector::store::now_millis(),
        };

        let tunnel_keys: Vec<String> = specs
            .iter()
            .map(|spec| match spec {
                TunnelSpec::Http { tunnel_key, .. } | TunnelSpec::Tcp { tunnel_key, .. } => tunnel_key.clone(),
            })
            .collect();

        let mgr = Arc::clone(self);
        let task_id = id.clone();
        let task_name = name.clone();
        let task = tokio::spawn(async move {
            let _keep_static_alive = static_guards;
            let mut resume_token: Option<String> = None;
            let mut attempt: u32 = 0;

            loop {
                attempt += 1;
                if attempt > 1 {
                    mgr.update_snapshot(&task_id, |s| s.status = "reconnecting".to_owned());
                }

                match run_single_session(
                    &mgr,
                    &task_id,
                    &task_name,
                    &edge_ws_url,
                    &token,
                    &specs,
                    Arc::clone(&routing),
                    resume_token.clone(),
                )
                .await
                {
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

                let delay_secs = (1_u64 << attempt.min(5)).min(30);
                tokio::time::sleep(Duration::from_secs(delay_secs)).await;
            }
        });

        self.sessions.write().expect("tunnel sessions write lock").insert(
            id,
            RunningSession {
                snapshot: snapshot.clone(),
                tunnel_keys,
                task,
            },
        );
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
) -> Result<SessionExit, String> {
    let ws_req = session::build_ws_connect_request(edge_ws_url, token)?;

    let (ws_stream, _) = connect_async(ws_req)
        .await
        .map_err(|e| format!("Edge connection failed: {e}"))?;
    let ws_io = WsByteStream::new(session::TungsteniteAdapter::new(ws_stream));
    let (mux, mut inbound) = spawn_mux(ws_io, yamux::Mode::Client);

    let mut control = mux
        .open_stream()
        .await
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

    let first_event: ControlEvent = read_control_frame(&mut control)
        .await
        .map_err(|e| format!("Failed reading handshake response: {e}"))?;

    let (public_urls_map, next_resume) = match first_event {
        ControlEvent::Welcome {
            tunnels,
            resume_token,
            motd,
            ..
        } => {
            let mut url_map = HashMap::new();
            let mut display_urls = Vec::new();
            for t in tunnels {
                match t {
                    AssignedTunnel::Http {
                        tunnel_key, public_url, ..
                    } => {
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
            (Arc::new(url_map), Some(resume_token))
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

    let mut ping_interval = tokio::time::interval(Duration::from_secs(20));
    ping_interval.tick().await;

    let exit = loop {
        tokio::select! {
            _ = ping_interval.tick() => {
                let ts_millis = crate::inspector::store::now_millis();
                if write_control_frame(&mut control_write, &ControlRequest::Ping { ts_millis }).await.is_err() {
                    break SessionExit::Reconnect { next_resume: next_resume.clone() };
                }
            }
            ev = ev_rx.recv() => {
                match ev {
                    Some(Ok(ControlEvent::Pong { .. })) => {}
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
                    Some(Ok(_)) => {}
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
    mux.close().await;
    Ok(exit)
}

fn require_token(config: &GlobalConfig) -> Result<String, String> {
    config
        .resolved_token()
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| "Not authenticated. Sign in via Device Flow or set an API token in Settings.".to_owned())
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
