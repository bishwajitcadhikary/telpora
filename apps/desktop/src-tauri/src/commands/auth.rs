use serde_json::Value;
use tauri::{AppHandle, Emitter, State};
use telpora_client::auth::{DeviceCodeSession, DeviceFlowPollState, poll_device_flow_once, start_device_flow};

use crate::commands::system::{DesktopSettingsResponse, settings_get};
use crate::state::AppState;
use crate::tray::update_tray_tunnel_count;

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
    app: AppHandle,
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
        cfg.control_url = url;
        cfg.store_token(access_token)
            .map_err(|e| format!("Failed saving token: {e}"))?;
        update_tray_tunnel_count(&app, 0);
        let _ = app.emit("settings://updated", ());
    }
    Ok(poll)
}

#[tauri::command]
pub async fn auth_set_token(
    app: AppHandle,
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
    cfg.store_token(&trimmed)
        .map_err(|e| format!("Failed saving credentials: {e}"))?;
    update_tray_tunnel_count(&app, 0);
    let _ = app.emit("settings://updated", ());
    Ok(whoami)
}

#[tauri::command]
pub async fn auth_logout(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let _ = state.tunnels_stop_all().await;
    let mut cfg = state.load_config()?;
    cfg.clear_token()
        .map_err(|e| format!("Failed clearing credentials: {e}"))?;
    update_tray_tunnel_count(&app, 0);
    let _ = app.emit("settings://updated", ());
    Ok(())
}

#[tauri::command]
pub async fn auth_switch_console_url(
    app: AppHandle,
    state: State<'_, AppState>,
    control_url: String,
) -> Result<DesktopSettingsResponse, String> {
    let normalized = control_url.trim().trim_end_matches('/').to_owned();
    if normalized.is_empty() {
        return Err("Console URL cannot be empty.".to_owned());
    }
    if !(normalized.starts_with("https://") || normalized.starts_with("http://")) {
        return Err("Console URL must start with https:// or http://.".to_owned());
    }

    // Stop active tunnels and wipe old Console credentials & domain state cleanly.
    let _ = state.tunnels_stop_all().await;
    let mut cfg = state.load_config()?;
    cfg.control_url = normalized;
    cfg.default_domain.clear();
    cfg.default_region = "auto".to_owned();
    cfg.clear_token()
        .map_err(|e| format!("Failed resetting Console URL state: {e}"))?;

    update_tray_tunnel_count(&app, 0);
    let _ = app.emit("settings://updated", ());
    settings_get(app, state).await
}
