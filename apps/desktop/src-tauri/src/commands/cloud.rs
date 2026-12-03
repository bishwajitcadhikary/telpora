use serde::Serialize;
use serde_json::Value;
use tauri::State;
use telpora_client::regions::{ProbedRegion, fetch_regions, probe_regions_concurrently};

use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct ProbedRegionsPayload {
    pub default_region: String,
    pub selected_region: String,
    pub regions: Vec<ProbedRegion>,
}

#[tauri::command]
pub async fn cloud_usage(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.usage().await
}

#[tauri::command]
pub async fn cloud_announcements_list(state: State<'_, AppState>) -> Result<Value, String> {
    let cfg = state.load_config()?;
    let api = telpora_client::api_client::ControlPlaneApi::new(cfg.control_url, cfg.auth_token);
    api.list_announcements().await
}

#[tauri::command]
pub async fn cloud_tunnels_list(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.list_tunnels().await
}

#[tauri::command]
pub async fn cloud_tunnel_disconnect(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    state.api_client()?.disconnect_tunnel(&id).await
}

// ---------------------------------------------------------------------------
// Reserved Subdomains
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cloud_subdomains_list(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.list_subdomains().await
}

#[tauri::command]
pub async fn cloud_subdomains_create(state: State<'_, AppState>, subdomain: String) -> Result<Value, String> {
    state.api_client()?.create_subdomain(&subdomain).await
}

#[tauri::command]
pub async fn cloud_subdomains_toggle_inbox(
    state: State<'_, AppState>,
    id: i64,
    enabled: bool,
) -> Result<Value, String> {
    state.api_client()?.toggle_subdomain_inbox(id, enabled).await
}

#[tauri::command]
pub async fn cloud_subdomains_delete(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.delete_subdomain(id).await
}

// ---------------------------------------------------------------------------
// Custom Domains
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cloud_domains_list(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.list_domains().await
}

#[tauri::command]
pub async fn cloud_domains_create(state: State<'_, AppState>, domain: String) -> Result<Value, String> {
    state.api_client()?.create_domain(&domain).await
}

#[tauri::command]
pub async fn cloud_domains_update_error_page(
    state: State<'_, AppState>,
    id: i64,
    error_page_html: Option<String>,
) -> Result<Value, String> {
    state.api_client()?.update_domain_error_page(id, error_page_html).await
}

#[tauri::command]
pub async fn cloud_domains_verify(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.verify_domain(id).await
}

#[tauri::command]
pub async fn cloud_domains_delete(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.delete_domain(id).await
}

// ---------------------------------------------------------------------------
// Static TCP Ports
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cloud_tcp_ports_list(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.list_tcp_ports().await
}

#[tauri::command]
pub async fn cloud_tcp_ports_allocate(
    state: State<'_, AppState>,
    region: Option<String>,
    label: Option<String>,
) -> Result<Value, String> {
    state.api_client()?.allocate_tcp_port(region, label).await
}

#[tauri::command]
pub async fn cloud_tcp_ports_delete(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.delete_tcp_port(id).await
}

// ---------------------------------------------------------------------------
// Cloud Webhook Inbox
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cloud_inbox_list(
    state: State<'_, AppState>,
    subdomain_id: Option<i64>,
    status: Option<String>,
) -> Result<Value, String> {
    state.api_client()?.list_inbox(subdomain_id, status.as_deref()).await
}

#[tauri::command]
pub async fn cloud_inbox_get(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    state.api_client()?.get_inbox_delivery(&id).await
}

#[tauri::command]
pub async fn cloud_inbox_replay(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    state.api_client()?.replay_inbox_delivery(&id).await
}

#[tauri::command]
pub async fn cloud_inbox_replay_all(state: State<'_, AppState>, reserved_subdomain_id: i64) -> Result<Value, String> {
    state.api_client()?.replay_all_inbox(reserved_subdomain_id).await
}

#[tauri::command]
pub async fn cloud_inbox_delete(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    state.api_client()?.delete_inbox_delivery(&id).await
}

// ---------------------------------------------------------------------------
// Scoped API Tokens
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cloud_tokens_list(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.list_tokens().await
}

#[tauri::command]
pub async fn cloud_tokens_create(
    state: State<'_, AppState>,
    name: String,
    scopes: Vec<String>,
    expires_in_days: Option<i64>,
    allowed_subdomains: Option<String>,
) -> Result<Value, String> {
    state
        .api_client()?
        .create_token(&name, scopes, expires_in_days, allowed_subdomains)
        .await
}

#[tauri::command]
pub async fn cloud_tokens_delete(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.delete_token(id).await
}

// ---------------------------------------------------------------------------
// Workspace Alert Channels
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cloud_alerts_list(state: State<'_, AppState>) -> Result<Value, String> {
    state.api_client()?.list_alerts().await
}

#[tauri::command]
pub async fn cloud_alerts_create(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    state.api_client()?.create_alert(payload).await
}

#[tauri::command]
pub async fn cloud_alerts_toggle(state: State<'_, AppState>, id: i64, is_enabled: bool) -> Result<Value, String> {
    state.api_client()?.toggle_alert(id, is_enabled).await
}

#[tauri::command]
pub async fn cloud_alerts_test(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.test_alert(id).await
}

#[tauri::command]
pub async fn cloud_alerts_delete(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    state.api_client()?.delete_alert(id).await
}

// ---------------------------------------------------------------------------
// Regions & Concurrent RTT Probes
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn regions_probe(state: State<'_, AppState>) -> Result<ProbedRegionsPayload, String> {
    let cfg = state.load_config()?;
    let resp = fetch_regions(&cfg.resolved_control_url(None)).await?;
    let probed = probe_regions_concurrently(resp.regions).await;
    Ok(ProbedRegionsPayload {
        default_region: resp.default_region,
        selected_region: cfg.default_region,
        regions: probed,
    })
}
