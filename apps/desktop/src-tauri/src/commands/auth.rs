use serde_json::Value;
use tauri::State;
use telpora_client::auth::{DeviceCodeSession, DeviceFlowPollState, poll_device_flow_once, start_device_flow};

use crate::state::AppState;

#[tauri::command]
pub async fn auth_whoami(state: State<'_, AppState>) -> Result<Value, String> {
    let api = state.api_client()?;
    api.whoami().await
}

#[tauri::command]
pub async fn auth_start_device_flow(
    state: State<'_, AppState>,
    control_url: Option<String>,
) -> Result<DeviceCodeSession, String> {
    let cfg = state.load_config()?;
    let url = control_url
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(|| cfg.resolved_control_url(None));
    start_device_flow(&url, "Telpora Desktop").await
}

#[tauri::command]
pub async fn auth_poll_device_flow(
    state: State<'_, AppState>,
    device_code: String,
    control_url: Option<String>,
) -> Result<DeviceFlowPollState, String> {
    let mut cfg = state.load_config()?;
    let url = control_url
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(|| cfg.resolved_control_url(None));
    let poll = poll_device_flow_once(&url, &device_code).await;
    if let DeviceFlowPollState::Approved { ref access_token } = poll {
        cfg.auth_token = access_token.clone();
        cfg.control_url = url;
        cfg.save().map_err(|e| format!("Failed saving token: {e}"))?;
    }
    Ok(poll)
}

#[tauri::command]
pub async fn auth_set_token(
    state: State<'_, AppState>,
    token: String,
    control_url: Option<String>,
) -> Result<Value, String> {
    let trimmed = token.trim().to_owned();
    if trimmed.is_empty() {
        return Err("API token cannot be empty.".to_owned());
    }
    let mut cfg = state.load_config()?;
    if let Some(url) = control_url.filter(|u| !u.trim().is_empty()) {
        cfg.control_url = url;
    }
    let api = telpora_client::api_client::ControlPlaneApi::new(cfg.resolved_control_url(None), trimmed.clone());
    let whoami = api.whoami().await?;
    cfg.auth_token = trimmed;
    cfg.save().map_err(|e| format!("Failed saving credentials: {e}"))?;
    Ok(whoami)
}

#[tauri::command]
pub async fn auth_logout(state: State<'_, AppState>) -> Result<(), String> {
    state.tunnels.stop_all();
    let mut cfg = state.load_config()?;
    cfg.auth_token.clear();
    cfg.save().map_err(|e| format!("Failed clearing credentials: {e}"))
}
