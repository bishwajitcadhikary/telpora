use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use rand::Rng;
use redis::AsyncCommands;
use serde_json::json;
use telpora_protocol::control::{AssignedTunnel, ControlEvent, DisconnectCode, PathRouteSpec};
use telpora_protocol::mux::MuxHandle;
use telpora_protocol::policy::{EdgePolicyConfig, TcpPolicyConfig};
use tokio::sync::{RwLock, mpsc};

use crate::config::EdgeConfig;
use crate::control_client::{ControlPlaneClient, SessionDisconnectReport, SessionGrant, SessionUsageDelta};
use crate::policy::rate_limit::RateLimiter;
use crate::tcp::{TcpListenerHandle, spawn_tcp_listener};

#[derive(Clone)]
pub struct ActiveSession {
    pub session_id: String,
    pub workspace_id: i64,
    pub user_id: i64,
    pub resume_token: String,
    pub skip_interstitial: bool,
    pub plan_rpm: Option<u32>,
    pub plan_max_payload_bytes: Option<u64>,
    pub mux: MuxHandle,
    pub control_tx: mpsc::Sender<ControlEvent>,
    pub tunnels: Vec<AssignedTunnel>,
    pub http_policies: HashMap<String, EdgePolicyConfig>,
    pub http_path_routes: HashMap<String, Vec<PathRouteSpec>>,
    pub bytes_in: Arc<AtomicU64>,
    pub bytes_out: Arc<AtomicU64>,
    pub request_count: Arc<AtomicU64>,
}

impl ActiveSession {
    pub fn record_request(&self, bytes_in: u64, bytes_out: u64) {
        self.request_count.fetch_add(1, Ordering::Relaxed);
        self.bytes_in.fetch_add(bytes_in, Ordering::Relaxed);
        self.bytes_out.fetch_add(bytes_out, Ordering::Relaxed);
    }

    pub fn take_usage_delta(&self) -> (u64, u64, u64) {
        (
            self.bytes_in.swap(0, Ordering::Relaxed),
            self.bytes_out.swap(0, Ordering::Relaxed),
            self.request_count.swap(0, Ordering::Relaxed),
        )
    }
}

#[derive(Clone)]
pub struct RouteTarget {
    pub session: ActiveSession,
    pub tunnel_key: String,
    pub local_target: String,
    pub policy: EdgePolicyConfig,
    pub path_routes: Vec<PathRouteSpec>,
}

#[allow(clippy::large_enum_variant)]
pub enum RouteLookup {
    Active(RouteTarget),
    GraceHold,
    NotFound,
}

struct GraceHoldEntry {
    session_id: String,
    workspace_id: i64,
    user_id: i64,
    #[allow(dead_code)]
    resume_token: String,
    skip_interstitial: bool,
    plan_rpm: Option<u32>,
    plan_max_payload_bytes: Option<u64>,
    tunnels: Vec<AssignedTunnel>,
    http_policies: HashMap<String, EdgePolicyConfig>,
    http_path_routes: HashMap<String, Vec<PathRouteSpec>>,
    hosts: Vec<String>,
    tcp_ports: Vec<u16>,
    bytes_in: Arc<AtomicU64>,
    bytes_out: Arc<AtomicU64>,
    request_count: Arc<AtomicU64>,
    cancel_tx: tokio::sync::oneshot::Sender<()>,
}

struct HubState {
    routes: HashMap<String, RouteTarget>,
    sessions: HashMap<String, ActiveSession>,
    grace_holds: HashMap<String, GraceHoldEntry>,
    grace_hosts: HashMap<String, String>,
    tcp_listeners: HashMap<u16, TcpListenerHandle>,
    grace_tcp_ports: HashMap<u16, String>,
}

pub struct SessionHub {
    pub config: EdgeConfig,
    pub control_plane: Arc<dyn ControlPlaneClient>,
    pub rate_limiter: RateLimiter,
    state: RwLock<HubState>,
    redis: Option<redis::Client>,
    draining: std::sync::atomic::AtomicBool,
}

impl SessionHub {
    pub fn new(config: EdgeConfig, control_plane: Arc<dyn ControlPlaneClient>) -> Arc<Self> {
        let redis = config
            .redis_url
            .as_deref()
            .and_then(|url| redis::Client::open(url).ok());

        let hub = Arc::new(Self {
            config,
            control_plane,
            rate_limiter: RateLimiter::new(),
            state: RwLock::new(HubState {
                routes: HashMap::new(),
                sessions: HashMap::new(),
                grace_holds: HashMap::new(),
                grace_hosts: HashMap::new(),
                tcp_listeners: HashMap::new(),
                grace_tcp_ports: HashMap::new(),
            }),
            redis,
            draining: std::sync::atomic::AtomicBool::new(false),
        });

        hub.spawn_background_tasks();
        hub
    }

    pub fn is_draining(&self) -> bool {
        self.draining.load(Ordering::Relaxed)
    }

    pub async fn active_session_count(&self) -> usize {
        self.state.read().await.sessions.len()
    }

    fn spawn_background_tasks(self: &Arc<Self>) {
        let hub = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(10));
            loop {
                interval.tick().await;
                hub.sync_redis_presence().await;
            }
        });

        let hub = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(30));
            loop {
                interval.tick().await;
                let deltas = hub.collect_usage_deltas().await;
                if !deltas.is_empty() {
                    match hub.control_plane.report_usage_batch(deltas.clone()).await {
                        Ok(exceeded_workspaces) => {
                            for workspace_id in exceeded_workspaces {
                                hub.force_disconnect_workspace(
                                    workspace_id,
                                    DisconnectCode::BandwidthQuotaExceeded,
                                    "Monthly bandwidth quota exceeded for this workspace.".to_owned(),
                                )
                                .await;
                            }
                        }
                        Err(err) => {
                            // Re-credit failed deltas so metered usage is never silently lost on transient outages.
                            hub.recredit_usage_deltas(&deltas).await;
                            tracing::warn!(error = %err, "usage batch flush failed; deltas re-credited");
                        }
                    }
                }
            }
        });
    }

    pub async fn try_resume_session(
        &self,
        workspace_id: i64,
        resume_token: &str,
        mux: MuxHandle,
        control_tx: mpsc::Sender<ControlEvent>,
    ) -> Option<ActiveSession> {
        let mut state = self.state.write().await;
        let held = state.grace_holds.remove(resume_token)?;
        if held.workspace_id != workspace_id {
            state.grace_holds.insert(resume_token.to_owned(), held);
            return None;
        }

        let _ = held.cancel_tx.send(());
        for host in &held.hosts {
            state.grace_hosts.remove(host);
        }
        for port in &held.tcp_ports {
            state.grace_tcp_ports.remove(port);
        }

        // Rotate resume_token on every successful resume to prevent replay/reuse of old tokens.
        let rotated_resume_token = uuid::Uuid::new_v4().to_string();
        let session = ActiveSession {
            session_id: held.session_id.clone(),
            workspace_id: held.workspace_id,
            user_id: held.user_id,
            resume_token: rotated_resume_token,
            skip_interstitial: held.skip_interstitial,
            plan_rpm: held.plan_rpm,
            plan_max_payload_bytes: held.plan_max_payload_bytes,
            mux,
            control_tx,
            tunnels: held.tunnels.clone(),
            http_policies: held.http_policies.clone(),
            http_path_routes: held.http_path_routes.clone(),
            bytes_in: held.bytes_in,
            bytes_out: held.bytes_out,
            request_count: held.request_count,
        };

        for port in &held.tcp_ports {
            if let Some(listener) = state.tcp_listeners.get(port) {
                listener.set_session(Some(session.clone()));
            }
        }

        for tunnel in &held.tunnels {
            if let AssignedTunnel::Http {
                tunnel_key,
                subdomain,
                domain,
                local_target,
                ..
            } = tunnel
            {
                let host = format!("{}.{}", subdomain.to_lowercase(), domain.to_lowercase());
                let policy = held.http_policies.get(tunnel_key).cloned().unwrap_or_default();
                let path_routes = held.http_path_routes.get(tunnel_key).cloned().unwrap_or_default();
                state.routes.insert(
                    host,
                    RouteTarget {
                        session: session.clone(),
                        tunnel_key: tunnel_key.clone(),
                        local_target: local_target.clone(),
                        policy,
                        path_routes,
                    },
                );
            }
        }

        state.sessions.insert(session.session_id.clone(), session.clone());
        drop(state);

        self.sync_redis_routes(&session, "active").await;
        Some(session)
    }

    pub async fn register_session(
        &self,
        grant: &SessionGrant,
        mux: MuxHandle,
        control_tx: mpsc::Sender<ControlEvent>,
        http_policies: &HashMap<String, EdgePolicyConfig>,
        http_path_routes: &HashMap<String, Vec<PathRouteSpec>>,
        tcp_policies: &HashMap<String, TcpPolicyConfig>,
    ) -> Result<ActiveSession, String> {
        let resume_token = generate_resume_token();
        let session = ActiveSession {
            session_id: grant.session_id.clone(),
            workspace_id: grant.workspace_id,
            user_id: grant.user_id,
            resume_token,
            skip_interstitial: grant.skip_interstitial,
            plan_rpm: grant.requests_per_minute,
            plan_max_payload_bytes: grant.max_payload_bytes,
            mux,
            control_tx,
            tunnels: grant.tunnels.clone(),
            http_policies: http_policies.clone(),
            http_path_routes: http_path_routes.clone(),
            bytes_in: Arc::new(AtomicU64::new(0)),
            bytes_out: Arc::new(AtomicU64::new(0)),
            request_count: Arc::new(AtomicU64::new(0)),
        };

        let mut state = self.state.write().await;

        // Ensure none of the requested HTTP hosts or TCP ports are already claimed.
        for tunnel in &grant.tunnels {
            match tunnel {
                AssignedTunnel::Http { subdomain, domain, .. } => {
                    let host = format!("{}.{}", subdomain.to_lowercase(), domain.to_lowercase());
                    if state.routes.contains_key(&host) || state.grace_hosts.contains_key(&host) {
                        return Err(host);
                    }
                }
                AssignedTunnel::Tcp { port, .. } => {
                    if state.tcp_listeners.contains_key(port) || state.grace_tcp_ports.contains_key(port) {
                        return Err(format!("tcp:{port}"));
                    }
                }
            }
        }

        // Bind any TCP listeners before inserting routes.
        let mut bound_listeners: Vec<TcpListenerHandle> = Vec::new();
        for tunnel in &grant.tunnels {
            if let AssignedTunnel::Tcp { tunnel_key, port, .. } = tunnel {
                let policy = tcp_policies.get(tunnel_key).cloned().unwrap_or_default();
                match spawn_tcp_listener(
                    &self.config.tcp_bind_host,
                    *port,
                    tunnel_key.clone(),
                    session.clone(),
                    policy,
                )
                .await
                {
                    Ok(handle) => bound_listeners.push(handle),
                    Err(_) => {
                        drop(bound_listeners);
                        return Err(format!("tcp:{port}"));
                    }
                }
            }
        }

        for listener in bound_listeners {
            state.tcp_listeners.insert(listener.port, listener);
        }

        for tunnel in &grant.tunnels {
            if let AssignedTunnel::Http {
                tunnel_key,
                subdomain,
                domain,
                local_target,
                ..
            } = tunnel
            {
                let host = format!("{}.{}", subdomain.to_lowercase(), domain.to_lowercase());
                let policy = http_policies.get(tunnel_key).cloned().unwrap_or_default();
                let path_routes = http_path_routes.get(tunnel_key).cloned().unwrap_or_default();
                state.routes.insert(
                    host,
                    RouteTarget {
                        session: session.clone(),
                        tunnel_key: tunnel_key.clone(),
                        local_target: local_target.clone(),
                        policy,
                        path_routes,
                    },
                );
            }
        }

        state.sessions.insert(session.session_id.clone(), session.clone());
        drop(state);

        self.sync_redis_routes(&session, "active").await;
        Ok(session)
    }

    pub fn redis_client(&self) -> Option<&redis::Client> {
        self.redis.as_ref()
    }

    pub async fn resolve_preset_cidrs(&self, slugs: &[String]) -> Vec<String> {
        let mut all = Vec::new();
        for slug in slugs {
            if let Some(client) = &self.redis
                && let Ok(mut conn) = client.get_multiplexed_async_connection().await
                && let Ok(raw) = conn.get::<_, String>(format!("telpora:ip_preset:{slug}")).await
                && let Ok(list) = serde_json::from_str::<Vec<String>>(&raw)
            {
                all.extend(list);
                continue;
            }
            if let Ok(list) = self.control_plane.fetch_ip_preset(slug).await {
                all.extend(list);
            }
        }
        all
    }

    pub async fn lookup_http_host(&self, raw_host: &str) -> RouteLookup {
        let host = strip_port(raw_host).to_lowercase();
        let state = self.state.read().await;
        if let Some(target) = state.routes.get(&host) {
            return RouteLookup::Active(target.clone());
        }
        if state.grace_hosts.contains_key(&host) {
            return RouteLookup::GraceHold;
        }
        RouteLookup::NotFound
    }

    pub async fn disconnect_session(self: &Arc<Self>, session_id: &str, graceful: bool, reason: &str) {
        let removed = {
            let mut state = self.state.write().await;
            let Some(session) = state.sessions.remove(session_id) else {
                return;
            };

            let mut hosts = Vec::new();
            let mut tcp_ports = Vec::new();
            for tunnel in &session.tunnels {
                match tunnel {
                    AssignedTunnel::Http { subdomain, domain, .. } => {
                        let host = format!("{}.{}", subdomain.to_lowercase(), domain.to_lowercase());
                        state.routes.remove(&host);
                        hosts.push(host);
                    }
                    AssignedTunnel::Tcp { port, .. } => {
                        tcp_ports.push(*port);
                    }
                }
            }

            if !graceful && !self.config.grace_hold_duration.is_zero() {
                let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel();
                for host in &hosts {
                    state.grace_hosts.insert(host.clone(), session.resume_token.clone());
                }
                for port in &tcp_ports {
                    state.grace_tcp_ports.insert(*port, session.resume_token.clone());
                    if let Some(listener) = state.tcp_listeners.get(port) {
                        listener.set_session(None);
                    }
                }
                let resume_token = session.resume_token.clone();
                state.grace_holds.insert(
                    resume_token.clone(),
                    GraceHoldEntry {
                        session_id: session.session_id.clone(),
                        workspace_id: session.workspace_id,
                        user_id: session.user_id,
                        resume_token: resume_token.clone(),
                        skip_interstitial: session.skip_interstitial,
                        plan_rpm: session.plan_rpm,
                        plan_max_payload_bytes: session.plan_max_payload_bytes,
                        tunnels: session.tunnels.clone(),
                        http_policies: session.http_policies.clone(),
                        http_path_routes: session.http_path_routes.clone(),
                        hosts,
                        tcp_ports,
                        bytes_in: Arc::clone(&session.bytes_in),
                        bytes_out: Arc::clone(&session.bytes_out),
                        request_count: Arc::clone(&session.request_count),
                        cancel_tx,
                    },
                );

                let hub = Arc::clone(self);
                let hold_duration = self.config.grace_hold_duration;
                let reason_owned = reason.to_owned();
                tokio::spawn(async move {
                    tokio::select! {
                        _ = tokio::time::sleep(hold_duration) => {
                            hub.expire_grace_hold(&resume_token, &reason_owned).await;
                        }
                        _ = cancel_rx => {}
                    }
                });

                Some((session, true))
            } else {
                for port in &tcp_ports {
                    state.tcp_listeners.remove(port);
                }
                Some((session, false))
            }
        };

        if let Some((session, held)) = removed {
            if held {
                self.sync_redis_routes(&session, "grace_hold").await;
            } else {
                self.delete_redis_routes(&session).await;
                let (bytes_in, bytes_out, request_count) = session.take_usage_delta();
                let _ = self
                    .control_plane
                    .report_session_closed(SessionDisconnectReport {
                        session_id: session.session_id,
                        bytes_in,
                        bytes_out,
                        request_count,
                        reason: reason.to_owned(),
                    })
                    .await;
            }
        }
    }

    pub async fn peek_grace_hold_session_id(&self, resume_token: &str) -> Option<String> {
        let state = self.state.read().await;
        state
            .grace_holds
            .get(resume_token)
            .map(|entry| entry.session_id.clone())
    }

    async fn expire_grace_hold(&self, resume_token: &str, reason: &str) {
        let expired = {
            let mut state = self.state.write().await;
            let Some(entry) = state.grace_holds.remove(resume_token) else {
                return;
            };
            for host in &entry.hosts {
                state.grace_hosts.remove(host);
            }
            for port in &entry.tcp_ports {
                state.grace_tcp_ports.remove(port);
                state.tcp_listeners.remove(port);
            }
            entry
        };

        self.delete_redis_hosts(&expired.hosts).await;
        self.delete_redis_tcp_ports(&expired.tcp_ports).await;
        let _ = self
            .control_plane
            .report_session_closed(SessionDisconnectReport {
                session_id: expired.session_id,
                bytes_in: expired.bytes_in.swap(0, Ordering::Relaxed),
                bytes_out: expired.bytes_out.swap(0, Ordering::Relaxed),
                request_count: expired.request_count.swap(0, Ordering::Relaxed),
                reason: reason.to_owned(),
            })
            .await;
    }

    pub async fn force_disconnect(self: &Arc<Self>, session_id: &str, code: DisconnectCode, message: String) {
        let maybe_session = {
            let state = self.state.read().await;
            state.sessions.get(session_id).cloned()
        };

        if let Some(session) = maybe_session {
            let reason = match code {
                DisconnectCode::SessionTimeout => "session_timeout",
                DisconnectCode::AdminForceDisconnect => "admin_force_disconnect",
                DisconnectCode::BandwidthQuotaExceeded => "bandwidth_quota_exceeded",
                DisconnectCode::AccountSuspended => "account_suspended",
                DisconnectCode::EdgeDraining => "edge_draining",
                DisconnectCode::HeartbeatTimeout => "heartbeat_timeout",
            };

            let _ = session
                .control_tx
                .send(ControlEvent::ForceDisconnect {
                    code,
                    message,
                    reconnect_allowed: false,
                })
                .await;
            tokio::time::sleep(Duration::from_millis(50)).await;
            self.disconnect_session(session_id, true, reason).await;
            session.mux.close().await;
        }
    }

    pub async fn force_disconnect_workspace(
        self: &Arc<Self>,
        workspace_id: i64,
        code: DisconnectCode,
        message: String,
    ) {
        let session_ids: Vec<String> = {
            let state = self.state.read().await;
            state
                .sessions
                .values()
                .filter(|s| s.workspace_id == workspace_id)
                .map(|s| s.session_id.clone())
                .collect()
        };

        for session_id in session_ids {
            self.force_disconnect(&session_id, code, message.clone()).await;
        }
    }

    /// Gracefully drain all active tunnel sessions AND grace-held sessions (e.g. on SIGTERM).
    pub async fn drain_all(self: &Arc<Self>, message: String) {
        self.draining.store(true, Ordering::Relaxed);
        let sessions: Vec<ActiveSession> = {
            let state = self.state.read().await;
            state.sessions.values().cloned().collect()
        };

        for session in &sessions {
            let _ = session
                .control_tx
                .send(ControlEvent::ForceDisconnect {
                    code: DisconnectCode::EdgeDraining,
                    message: message.clone(),
                    reconnect_allowed: true,
                })
                .await;
        }

        if !sessions.is_empty() {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }

        for session in sessions {
            self.disconnect_session(&session.session_id, true, "edge_draining")
                .await;
            session.mux.close().await;
        }

        // Also flush any grace-held sessions so they don't stay orphaned in PostgreSQL.
        let held_entries: Vec<GraceHoldEntry> = {
            let mut state = self.state.write().await;
            state.grace_hosts.clear();
            state.grace_tcp_ports.clear();
            state.grace_holds.drain().map(|(_, v)| v).collect()
        };
        for held in held_entries {
            let _ = held.cancel_tx.send(());
            let _ = self
                .control_plane
                .report_session_closed(SessionDisconnectReport {
                    session_id: held.session_id,
                    bytes_in: held.bytes_in.swap(0, Ordering::Relaxed),
                    bytes_out: held.bytes_out.swap(0, Ordering::Relaxed),
                    request_count: held.request_count.swap(0, Ordering::Relaxed),
                    reason: "edge_draining".to_owned(),
                })
                .await;
        }

        if let Some(client) = &self.redis
            && let Ok(mut conn) = client.get_multiplexed_async_connection().await
        {
            let node_key = format!("telpora:edge:node:{}", self.config.node_id);
            let _: Result<i64, _> = redis::cmd("DEL").arg(&node_key).query_async(&mut conn).await;
        }
    }

    async fn recredit_usage_deltas(&self, deltas: &[SessionUsageDelta]) {
        let state = self.state.read().await;
        for d in deltas {
            if let Some(session) = state.sessions.get(&d.session_id) {
                session.bytes_in.fetch_add(d.bytes_in, Ordering::Relaxed);
                session.bytes_out.fetch_add(d.bytes_out, Ordering::Relaxed);
                session.request_count.fetch_add(d.request_count, Ordering::Relaxed);
            }
        }
    }

    async fn collect_usage_deltas(&self) -> Vec<SessionUsageDelta> {
        let state = self.state.read().await;
        state
            .sessions
            .values()
            .filter_map(|session| {
                let (bytes_in, bytes_out, request_count) = session.take_usage_delta();
                if bytes_in == 0 && bytes_out == 0 && request_count == 0 {
                    None
                } else {
                    Some(SessionUsageDelta {
                        session_id: session.session_id.clone(),
                        bytes_in,
                        bytes_out,
                        request_count,
                    })
                }
            })
            .collect()
    }

    async fn sync_redis_presence(&self) {
        let Some(client) = &self.redis else {
            return;
        };
        let Ok(mut conn) = client.get_multiplexed_async_connection().await else {
            return;
        };

        let active_sessions: Vec<ActiveSession> = {
            let state = self.state.read().await;
            state.sessions.values().cloned().collect()
        };

        let node_key = format!("telpora:edge:node:{}", self.config.node_id);
        let _: Result<(), _> = conn
            .hset_multiple(
                &node_key,
                &[
                    ("region", self.config.region.as_str()),
                    ("public_host", self.config.tunnel_domain.as_str()),
                    ("tunnel_domain", self.config.tunnel_domain.as_str()),
                    ("listen_addr", &self.config.listen_addr.to_string()),
                    ("active_tunnels", &active_sessions.len().to_string()),
                ],
            )
            .await;
        let _: Result<(), _> = conn.expire(&node_key, 30).await;

        for session in &active_sessions {
            self.sync_redis_routes(session, "active").await;
        }
    }

    async fn sync_redis_routes(&self, session: &ActiveSession, state_label: &str) {
        let Some(client) = &self.redis else {
            return;
        };
        let Ok(mut conn) = client.get_multiplexed_async_connection().await else {
            return;
        };

        for tunnel in &session.tunnels {
            match tunnel {
                AssignedTunnel::Http { subdomain, domain, .. } => {
                    let host = format!("{}.{}", subdomain.to_lowercase(), domain.to_lowercase());
                    let key = format!("telpora:route:http:{host}");
                    let value = json!({
                        "edge_node_id": self.config.node_id,
                        "session_id": session.session_id,
                        "workspace_id": session.workspace_id,
                        "state": state_label,
                    })
                    .to_string();
                    let _: Result<(), _> = conn.set_ex(key, value, 60).await;
                }
                AssignedTunnel::Tcp { port, .. } => {
                    let key = format!("telpora:route:tcp:{}:{port}", self.config.region);
                    let value = json!({
                        "edge_node_id": self.config.node_id,
                        "session_id": session.session_id,
                        "workspace_id": session.workspace_id,
                        "state": state_label,
                    })
                    .to_string();
                    let _: Result<(), _> = conn.set_ex(key, value, 60).await;
                }
            }
        }
    }

    async fn delete_redis_routes(&self, session: &ActiveSession) {
        let mut hosts = Vec::new();
        let mut ports = Vec::new();
        for tunnel in &session.tunnels {
            match tunnel {
                AssignedTunnel::Http { subdomain, domain, .. } => {
                    hosts.push(format!("{}.{}", subdomain.to_lowercase(), domain.to_lowercase()));
                }
                AssignedTunnel::Tcp { port, .. } => {
                    ports.push(*port);
                }
            }
        }
        self.delete_redis_hosts(&hosts).await;
        self.delete_redis_tcp_ports(&ports).await;
    }

    async fn delete_redis_hosts(&self, hosts: &[String]) {
        let Some(client) = &self.redis else {
            return;
        };
        let Ok(mut conn) = client.get_multiplexed_async_connection().await else {
            return;
        };

        for host in hosts {
            let key = format!("telpora:route:http:{host}");
            let _: Result<(), _> = conn.del(key).await;
        }
    }

    async fn delete_redis_tcp_ports(&self, ports: &[u16]) {
        let Some(client) = &self.redis else {
            return;
        };
        let Ok(mut conn) = client.get_multiplexed_async_connection().await else {
            return;
        };

        for port in ports {
            let key = format!("telpora:route:tcp:{}:{port}", self.config.region);
            let _: Result<(), _> = conn.del(key).await;
        }
    }
}

pub fn strip_port(host: &str) -> &str {
    let trimmed = host.trim();
    let without_port = if let Some(rest) = trimmed.strip_prefix('[') {
        rest.split_once(']').map_or(trimmed, |(ip, _)| &trimmed[..ip.len() + 2])
    } else {
        trimmed.split(':').next().unwrap_or(trimmed)
    };
    without_port.trim_end_matches('.')
}

/// Longest-prefix path route matcher.
/// A prefix `/api` matches `/api` and `/api/...`, NOT `/apiv2`.
/// A prefix `/` matches any path starting with `/`.
pub fn match_path_route<'a>(path: &str, routes: &'a [PathRouteSpec]) -> Option<&'a PathRouteSpec> {
    let mut best: Option<(&PathRouteSpec, usize)> = None;
    for route in routes {
        let prefix = route.prefix.trim();
        if prefix.is_empty() {
            continue;
        }
        let normalized = if prefix == "/" {
            "/"
        } else {
            let trimmed = prefix.trim_end_matches('/');
            if trimmed.is_empty() { "/" } else { trimmed }
        };
        let matched = if normalized == "/" {
            path.starts_with('/')
        } else {
            path == normalized || path.strip_prefix(normalized).is_some_and(|rest| rest.starts_with('/'))
        };
        if matched && best.is_none_or(|(_, best_len)| normalized.len() > best_len) {
            best = Some((route, normalized.len()));
        }
    }
    best.map(|(route, _)| route)
}

fn generate_resume_token() -> String {
    const ALPHABET: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    let mut rng = rand::rng();
    let suffix: String = (0..32)
        .map(|_| ALPHABET[rng.random_range(0..ALPHABET.len())] as char)
        .collect();
    format!("res_{suffix}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn longest_prefix_path_matching_respects_segment_boundaries() {
        let routes = vec![
            PathRouteSpec {
                id: "api".to_owned(),
                prefix: "/api".to_owned(),
                target: "127.0.0.1:8000".to_owned(),
            },
            PathRouteSpec {
                id: "api-v2".to_owned(),
                prefix: "/api/v2/".to_owned(),
                target: "127.0.0.1:8002".to_owned(),
            },
            PathRouteSpec {
                id: "root".to_owned(),
                prefix: "/".to_owned(),
                target: "127.0.0.1:3000".to_owned(),
            },
        ];

        assert_eq!(match_path_route("/api", &routes).map(|r| r.id.as_str()), Some("api"));
        assert_eq!(
            match_path_route("/api/users", &routes).map(|r| r.id.as_str()),
            Some("api")
        );
        assert_eq!(
            match_path_route("/api/v2/orders", &routes).map(|r| r.id.as_str()),
            Some("api-v2")
        );
        // Must NOT match `/api` on `/apiv2`; falls back to `/`.
        assert_eq!(
            match_path_route("/apiv2/orders", &routes).map(|r| r.id.as_str()),
            Some("root")
        );
    }
}
