use std::path::PathBuf;

use tauri::State;
use telpora_client::detect::services::{DiscoveredService, discover_local_services};
use telpora_client::tunnel::manager::{
    ManagedTunnelSnapshot, StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest, render_qr_svg,
};

use crate::state::AppState;

fn is_sensitive_static_path(raw: &str) -> Result<(), String> {
    let candidate = PathBuf::from(raw);
    let canonical = std::fs::canonicalize(&candidate).unwrap_or(candidate);

    if let Some(home) = dirs::home_dir() {
        let canonical_home = std::fs::canonicalize(&home).unwrap_or(home);
        if canonical == canonical_home {
            return Err("Refusing to expose your entire home directory via a static tunnel.".to_owned());
        }
        for sensitive in [".ssh", ".aws", ".gnupg", ".kube", ".docker", ".config/telpora"] {
            let restricted = canonical_home.join(sensitive);
            if canonical == restricted || canonical.starts_with(&restricted) {
                return Err(format!(
                    "Refusing to expose sensitive directory `{}` via a static tunnel.",
                    canonical.display()
                ));
            }
        }
    }

    #[cfg(unix)]
    {
        for root in ["/", "/etc", "/var", "/private/etc", "/System", "/Library", "/root"] {
            let p = PathBuf::from(root);
            if canonical == p || (root != "/" && canonical.starts_with(&p)) {
                return Err(format!(
                    "Refusing to expose system directory `{}` via a static tunnel.",
                    canonical.display()
                ));
            }
        }
    }

    #[cfg(windows)]
    {
        let upper = canonical.to_string_lossy().to_ascii_uppercase();
        if upper == "C:\\" || upper.starts_with("C:\\WINDOWS") || upper.starts_with("C:\\PROGRAMDATA") {
            return Err(format!(
                "Refusing to expose system directory `{}` via a static tunnel.",
                canonical.display()
            ));
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn tunnels_list(state: State<'_, AppState>) -> Result<Vec<ManagedTunnelSnapshot>, String> {
    state.tunnels_list().await
}

#[tauri::command]
pub async fn tunnels_start_http(
    state: State<'_, AppState>,
    req: StartHttpTunnelRequest,
) -> Result<ManagedTunnelSnapshot, String> {
    state.tunnels_start_http(req).await
}

#[tauri::command]
pub async fn tunnels_start_tcp(
    state: State<'_, AppState>,
    req: StartTcpTunnelRequest,
) -> Result<ManagedTunnelSnapshot, String> {
    state.tunnels_start_tcp(req).await
}

#[tauri::command]
pub async fn tunnels_start_static_folder(
    state: State<'_, AppState>,
    req: StartStaticFolderRequest,
) -> Result<ManagedTunnelSnapshot, String> {
    is_sensitive_static_path(&req.folder_path)?;
    state.tunnels_start_static_folder(req).await
}

#[tauri::command]
pub async fn tunnels_stop(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state.tunnels_stop(&id).await
}

#[tauri::command]
pub async fn tunnels_stop_all(state: State<'_, AppState>) -> Result<(), String> {
    state.tunnels_stop_all().await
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
