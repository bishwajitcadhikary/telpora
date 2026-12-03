use serde::{Deserialize, Serialize};

use crate::config::ProjectConfig;
use crate::inspector::breakpoints::BreakpointResolution;
use crate::inspector::store::InspectorEvent;
use crate::tunnel::manager::{ManagedTunnelSnapshot, TunnelManagerEvent};

pub const HEADER_DAEMON_TOKEN: &str = "x-telpora-daemon-token";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonMetadata {
    pub pid: u32,
    pub version: String,
    pub started_at_ms: u64,
    pub socket_path: Option<String>,
    pub bind_addr: Option<String>,
    pub inspector_url: Option<String>,
    pub auth_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonHealthResponse {
    pub ok: bool,
    pub pid: u32,
    pub version: String,
    pub uptime_secs: u64,
    pub active_tunnels: usize,
    pub total_tunnels: usize,
    pub inspector_url: Option<String>,
    pub log_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", content = "payload", rename_all = "snake_case")]
pub enum DaemonEvent {
    Tunnel(TunnelManagerEvent),
    Inspector(InspectorEvent),
    RulesChanged,
    Shutdown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartStackRequest {
    pub name: String,
    pub config: ProjectConfig,
    #[serde(default)]
    pub control_url: Option<String>,
    #[serde(default)]
    pub edge_url: Option<String>,
    #[serde(default)]
    pub no_inbox_replay: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StopByQueryRequest {
    pub query: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StopByQueryResponse {
    pub stopped: bool,
    pub tunnel: Option<ManagedTunnelSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolveBreakpointRequest {
    pub resolution: BreakpointResolution,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportResponse {
    pub content_type: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffRequest {
    pub left_id: String,
    pub right_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptureToggleRequest {
    pub scope_key: String,
    pub paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PausedCapturesResponse {
    pub paused_scopes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OkResponse {
    pub ok: bool,
}
