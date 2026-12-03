use std::path::PathBuf;

use tauri::State;
use telpora_client::detect::services::{DiscoveredService, discover_local_services};
use telpora_client::tunnel::manager::{
    ManagedTunnelSnapshot, StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest, render_qr_svg,
};

use crate::state::AppState;

#[tauri::command]
pub async fn tunnels_list(state: State<'_, AppState>) -> Result<Vec<ManagedTunnelSnapshot>, String> {
    Ok(state.tunnels.list())
}

#[tauri::command]
pub async fn tunnels_start_http(
    state: State<'_, AppState>,
    req: StartHttpTunnelRequest,
) -> Result<ManagedTunnelSnapshot, String> {
    state.tunnels.start_http(req).await
}

#[tauri::command]
pub async fn tunnels_start_tcp(
    state: State<'_, AppState>,
    req: StartTcpTunnelRequest,
) -> Result<ManagedTunnelSnapshot, String> {
    state.tunnels.start_tcp(req).await
}

#[tauri::command]
pub async fn tunnels_start_static_folder(
    state: State<'_, AppState>,
    req: StartStaticFolderRequest,
) -> Result<ManagedTunnelSnapshot, String> {
    state.tunnels.start_static_folder(req).await
}

#[tauri::command]
pub async fn tunnels_stop(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    Ok(state.tunnels.stop(&id))
}

#[tauri::command]
pub async fn tunnels_stop_all(state: State<'_, AppState>) -> Result<(), String> {
    state.tunnels.stop_all();
    Ok(())
}

#[tauri::command]
pub async fn tunnels_qr_svg(url: String) -> Result<String, String> {
    render_qr_svg(&url)
}

#[tauri::command]
pub async fn services_discover(
    state: State<'_, AppState>,
    extra_dirs: Option<Vec<String>>,
) -> Result<Vec<DiscoveredService>, String> {
    let mut dirs: Vec<PathBuf> = extra_dirs.unwrap_or_default().into_iter().map(PathBuf::from).collect();
    if let Ok(cfg) = state.load_config() {
        for path in cfg.desktop.recent_stack_paths {
            if let Some(parent) = PathBuf::from(path).parent() {
                dirs.push(parent.to_path_buf());
            }
        }
    }
    Ok(discover_local_services(&dirs).await)
}
