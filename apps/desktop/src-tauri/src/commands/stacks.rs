use std::path::Path;

use serde::Serialize;
use tauri::State;
use telpora_client::config::ProjectConfig;
use telpora_client::tunnel::manager::ManagedTunnelSnapshot;

use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct LoadedStack {
    pub path: String,
    pub config: ProjectConfig,
    pub raw_toml: String,
}

#[tauri::command]
pub async fn stack_load_file(state: State<'_, AppState>, path: String) -> Result<LoadedStack, String> {
    let p = Path::new(&path);
    let config = ProjectConfig::load_from(p).map_err(|e| e.to_string())?;
    let raw_toml = config.to_toml_string()?;

    if let Ok(mut global) = state.load_config() {
        global.desktop.recent_stack_paths.retain(|existing| existing != &path);
        global.desktop.recent_stack_paths.insert(0, path.clone());
        global.desktop.recent_stack_paths.truncate(8);
        let _ = global.save();
    }

    Ok(LoadedStack { path, config, raw_toml })
}

#[tauri::command]
pub async fn stack_save_file(
    state: State<'_, AppState>,
    path: String,
    config: ProjectConfig,
) -> Result<String, String> {
    let p = Path::new(&path);
    config.save_to_path(p)?;

    if let Ok(mut global) = state.load_config() {
        global.desktop.recent_stack_paths.retain(|existing| existing != &path);
        global.desktop.recent_stack_paths.insert(0, path.clone());
        global.desktop.recent_stack_paths.truncate(8);
        let _ = global.save();
    }

    config.to_toml_string()
}

#[tauri::command]
pub async fn stack_parse_toml(raw_toml: String) -> Result<ProjectConfig, String> {
    let parsed: ProjectConfig = toml::from_str(&raw_toml).map_err(|e| format!("TOML syntax error: {e}"))?;
    parsed.validate().map_err(|e| e.to_string())?;
    Ok(parsed)
}

#[tauri::command]
pub async fn stack_format_toml(config: ProjectConfig) -> Result<String, String> {
    config.validate().map_err(|e| e.to_string())?;
    config.to_toml_string()
}

#[tauri::command]
pub async fn stack_start(
    state: State<'_, AppState>,
    name: String,
    config: ProjectConfig,
) -> Result<ManagedTunnelSnapshot, String> {
    state.tunnels_start_stack(name, config).await
}

#[tauri::command]
pub async fn stack_stop(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state.tunnels_stop(&id).await
}
