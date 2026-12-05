use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use telpora_client::api_client::{ClientLatestInfo, ControlPlaneApi};
use telpora_client::cli_installer::{CliInstallStatus, check_cli_status, install_bundled_cli, uninstall_bundled_cli};
use telpora_client::config::{DesktopPreferences, GlobalConfig, mask_token};
use telpora_client::decoders::{
    DecodedWebhook, DecoderSummary, delete_custom_decoder, list_decoder_summaries, save_custom_decoder,
    test_decoder_toml,
};

use crate::state::AppState;
use crate::tray::show_workbench;

#[derive(Debug, Clone, Serialize)]
pub struct DesktopSettingsResponse {
    pub control_url: String,
    pub default_region: String,
    pub default_domain: String,
    pub inspector_port: u16,
    pub max_logged_requests: usize,
    pub has_auth_token: bool,
    pub auth_token_masked: String,
    pub desktop: DesktopPreferences,
    pub app_version: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DesktopSettingsUpdate {
    pub control_url: Option<String>,
    pub default_region: Option<String>,
    pub default_domain: Option<String>,
    pub inspector_port: Option<u16>,
    pub max_logged_requests: Option<usize>,
    pub desktop: Option<DesktopPreferences>,
}

#[derive(Debug, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest: Option<ClientLatestInfo>,
    pub update_available: bool,
}

#[derive(Debug, Serialize)]
pub struct DaemonRuntimeInfo {
    pub connected: bool,
    pub mode: String,
    pub pid: Option<u32>,
    pub version: Option<String>,
    pub uptime_secs: u64,
    pub active_tunnels: usize,
    pub total_tunnels: usize,
    pub inspector_url: Option<String>,
    pub socket_path: String,
    pub config_path: String,
    pub log_path: String,
}

#[tauri::command]
pub async fn daemon_info(state: State<'_, AppState>) -> Result<DaemonRuntimeInfo, String> {
    let socket_path = telpora_client::daemon::socket_path()
        .map(|p| p.display().to_string())
        .unwrap_or_default();
    let config_path = GlobalConfig::default_path()
        .map(|p| p.display().to_string())
        .unwrap_or_default();
    let default_log = telpora_client::daemon::log_file_path()
        .map(|p| p.display().to_string())
        .unwrap_or_default();

    match state.daemon_health().await {
        Ok((mode, health)) => Ok(DaemonRuntimeInfo {
            connected: health.ok,
            mode,
            pid: Some(health.pid),
            version: Some(health.version),
            uptime_secs: health.uptime_secs,
            active_tunnels: health.active_tunnels,
            total_tunnels: health.total_tunnels,
            inspector_url: health.inspector_url,
            socket_path,
            config_path,
            log_path: health.log_path,
        }),
        Err(_) => Ok(DaemonRuntimeInfo {
            connected: false,
            mode: "offline".to_owned(),
            pid: None,
            version: None,
            uptime_secs: 0,
            active_tunnels: 0,
            total_tunnels: 0,
            inspector_url: None,
            socket_path,
            config_path,
            log_path: default_log,
        }),
    }
}

#[tauri::command]
pub async fn settings_get(app: AppHandle, state: State<'_, AppState>) -> Result<DesktopSettingsResponse, String> {
    let mut cfg = state.load_config()?;
    if let Ok(enabled) = app.autolaunch().is_enabled() {
        cfg.desktop.launch_at_login = enabled;
    }
    let token = cfg.resolved_token().unwrap_or_default();
    Ok(DesktopSettingsResponse {
        control_url: cfg.resolved_control_url(None),
        default_region: cfg.default_region,
        default_domain: cfg.default_domain,
        inspector_port: cfg.inspector_port,
        max_logged_requests: cfg.max_logged_requests,
        has_auth_token: !token.trim().is_empty(),
        auth_token_masked: if token.trim().is_empty() {
            String::new()
        } else {
            mask_token(&token)
        },
        desktop: cfg.desktop,
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
    })
}

#[tauri::command]
pub async fn settings_save(
    app: AppHandle,
    state: State<'_, AppState>,
    update: DesktopSettingsUpdate,
) -> Result<DesktopSettingsResponse, String> {
    let mut cfg: GlobalConfig = state.load_config()?;
    if let Some(url) = update.control_url.filter(|u| !u.trim().is_empty()) {
        cfg.control_url = url.trim().trim_end_matches('/').to_owned();
    }
    if let Some(region) = update.default_region.filter(|r| !r.trim().is_empty()) {
        cfg.default_region = region.trim().to_owned();
    }
    if let Some(domain) = update.default_domain {
        cfg.default_domain = domain.trim().to_owned();
    }
    if let Some(port) = update.inspector_port {
        cfg.inspector_port = port;
    }
    if let Some(max_req) = update.max_logged_requests {
        cfg.max_logged_requests = max_req.clamp(50, 10_000);
    }
    if let Some(desktop) = update.desktop {
        let want_autostart = desktop.launch_at_login;
        cfg.desktop = desktop.clone();
        state.update_desktop_prefs(desktop);
        let autolaunch = app.autolaunch();
        if want_autostart {
            let _ = autolaunch.enable();
        } else {
            let _ = autolaunch.disable();
        }
    }

    cfg.save().map_err(|e| format!("Failed saving config.toml: {e}"))?;
    let _ = app.emit("settings://updated", ());
    settings_get(app, state).await
}

// ---------------------------------------------------------------------------
// Bundled CLI Sidecar Auto-Installer
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cli_status() -> Result<CliInstallStatus, String> {
    Ok(check_cli_status())
}

#[tauri::command]
pub async fn cli_install() -> Result<CliInstallStatus, String> {
    let _ = install_bundled_cli()?;
    Ok(check_cli_status())
}

#[tauri::command]
pub async fn cli_uninstall() -> Result<CliInstallStatus, String> {
    let _ = uninstall_bundled_cli()?;
    Ok(check_cli_status())
}

// ---------------------------------------------------------------------------
// Custom TOML Webhook Decoder Studio
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn decoders_list() -> Result<Vec<DecoderSummary>, String> {
    Ok(list_decoder_summaries())
}

#[tauri::command]
pub async fn decoders_save(
    state: State<'_, AppState>,
    file_stem: String,
    raw_toml: String,
) -> Result<DecoderSummary, String> {
    let saved = save_custom_decoder(&file_stem, &raw_toml)?;
    let _ = state.decoders_reload().await;
    Ok(saved)
}

#[tauri::command]
pub async fn decoders_delete(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    let removed = delete_custom_decoder(&id)?;
    if removed {
        let _ = state.decoders_reload().await;
    }
    Ok(removed)
}

#[tauri::command]
pub async fn decoders_test(
    state: State<'_, AppState>,
    raw_toml: String,
    entry_id: Option<String>,
    path: Option<String>,
    headers: Option<Vec<(String, String)>>,
    body: Option<String>,
) -> Result<Option<DecodedWebhook>, String> {
    if let Some(eid) = entry_id
        && let Ok(Some(entry)) = state.inspector_get(&eid).await
    {
        return test_decoder_toml(
            &raw_toml,
            &entry.path,
            &entry.request_headers,
            entry.request_body.as_deref(),
        );
    }

    let test_path = path.unwrap_or_else(|| "/webhooks/test".to_owned());
    let test_headers = headers.unwrap_or_default();
    test_decoder_toml(&raw_toml, &test_path, &test_headers, body.as_deref())
}

// ---------------------------------------------------------------------------
// Updater & Window Controls
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn app_check_update(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    let cfg = state.load_config()?;
    let current = env!("CARGO_PKG_VERSION").to_owned();
    let api = ControlPlaneApi::new(cfg.resolved_control_url(None), cfg.resolved_token().unwrap_or_default());
    match api.client_latest().await {
        Ok(latest) => {
            let update_available = telpora_client::updater::is_newer_version(&current, &latest.latest_version);
            Ok(UpdateCheckResult {
                current_version: current,
                latest: Some(latest),
                update_available,
            })
        }
        Err(_) => Ok(UpdateCheckResult {
            current_version: current,
            latest: None,
            update_available: false,
        }),
    }
}

#[tauri::command]
pub async fn window_open_workbench(app: AppHandle) -> Result<(), String> {
    show_workbench(&app);
    Ok(())
}

#[tauri::command]
pub async fn window_hide_tray(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("tray") {
        let _ = win.hide();
    }
    Ok(())
}
