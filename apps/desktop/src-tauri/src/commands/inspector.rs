use serde::Serialize;
use tauri::State;
use telpora_client::inspector::ReplayModifiedPayload;
use telpora_client::inspector::breakpoints::{BreakpointResolution, BreakpointRule, PausedRequest};
use telpora_client::inspector::diff::EntryDiffResult;
use telpora_client::inspector::mocks::MockRule;
use telpora_client::inspector::store::{EntryFilter, TrafficEntry};

use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct ExportResult {
    pub content_type: String,
    pub body: String,
}

#[tauri::command]
pub async fn inspector_list(
    state: State<'_, AppState>,
    q: Option<String>,
    method: Option<String>,
    status: Option<String>,
    kind: Option<String>,
    tunnel: Option<String>,
) -> Result<Vec<TrafficEntry>, String> {
    let filter = EntryFilter {
        q,
        method,
        status,
        kind,
        tunnel,
    };
    state.inspector_list(filter).await
}

#[tauri::command]
pub async fn inspector_get(state: State<'_, AppState>, id: String) -> Result<Option<TrafficEntry>, String> {
    state.inspector_get(&id).await
}

#[tauri::command]
pub async fn inspector_clear(state: State<'_, AppState>, tunnel: Option<String>) -> Result<(), String> {
    state.inspector_clear(tunnel.as_deref()).await
}

#[tauri::command]
pub async fn inspector_paused_captures(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.inspector_paused_captures().await
}

#[tauri::command]
pub async fn inspector_set_capture_paused(
    state: State<'_, AppState>,
    scope_key: String,
    paused: bool,
) -> Result<Vec<String>, String> {
    state.inspector_set_capture_paused(&scope_key, paused).await
}

#[tauri::command]
pub async fn inspector_replay(state: State<'_, AppState>, id: String) -> Result<TrafficEntry, String> {
    state.inspector_replay(&id).await
}

#[tauri::command]
pub async fn inspector_replay_modified(
    state: State<'_, AppState>,
    payload: ReplayModifiedPayload,
) -> Result<TrafficEntry, String> {
    state.inspector_replay_modified(payload).await
}

#[tauri::command]
pub async fn inspector_export(state: State<'_, AppState>, id: String, format: String) -> Result<ExportResult, String> {
    let exported = state.inspector_export(&id, &format).await?;
    Ok(ExportResult {
        content_type: exported.content_type,
        body: exported.body,
    })
}

#[tauri::command]
pub async fn inspector_diff(
    state: State<'_, AppState>,
    left_id: String,
    right_id: String,
) -> Result<EntryDiffResult, String> {
    state.inspector_diff(&left_id, &right_id).await
}

// ---------------------------------------------------------------------------
// Live Breakpoints
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn breakpoints_list(state: State<'_, AppState>) -> Result<Vec<BreakpointRule>, String> {
    state.breakpoints_list().await
}

#[tauri::command]
pub async fn breakpoints_paused(state: State<'_, AppState>) -> Result<Vec<PausedRequest>, String> {
    state.breakpoints_paused().await
}

#[tauri::command]
pub async fn breakpoints_upsert(state: State<'_, AppState>, rule: BreakpointRule) -> Result<BreakpointRule, String> {
    state.breakpoints_upsert(rule).await
}

#[tauri::command]
pub async fn breakpoints_delete(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state.breakpoints_delete(&id).await
}

#[tauri::command]
pub async fn breakpoints_resolve(
    state: State<'_, AppState>,
    pause_id: String,
    resolution: BreakpointResolution,
) -> Result<bool, String> {
    state.breakpoints_resolve(&pause_id, resolution).await
}

// ---------------------------------------------------------------------------
// Local Mock Rules
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn mocks_list(state: State<'_, AppState>) -> Result<Vec<MockRule>, String> {
    state.mocks_list().await
}

#[tauri::command]
pub async fn mocks_upsert(state: State<'_, AppState>, rule: MockRule) -> Result<MockRule, String> {
    state.mocks_upsert(rule).await
}

#[tauri::command]
pub async fn mocks_delete(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state.mocks_delete(&id).await
}
