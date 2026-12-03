use serde::Serialize;
use tauri::State;
use telpora_client::inspector::breakpoints::{BreakpointResolution, BreakpointRule, PausedRequest};
use telpora_client::inspector::diff::{EntryDiffResult, diff_entries};
use telpora_client::inspector::export::export_entry;
use telpora_client::inspector::mocks::MockRule;
use telpora_client::inspector::store::{EntryFilter, TrafficEntry};
use telpora_client::inspector::{ReplayModifiedPayload, execute_replay_core, replay_entry_direct};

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
    Ok(state.inspector.list_entries(&filter))
}

#[tauri::command]
pub async fn inspector_get(state: State<'_, AppState>, id: String) -> Result<Option<TrafficEntry>, String> {
    Ok(state.inspector.get_entry(&id))
}

#[tauri::command]
pub async fn inspector_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.inspector.clear();
    Ok(())
}

#[tauri::command]
pub async fn inspector_replay(state: State<'_, AppState>, id: String) -> Result<TrafficEntry, String> {
    replay_entry_direct(&state.inspector, &id).await
}

#[tauri::command]
pub async fn inspector_replay_modified(
    state: State<'_, AppState>,
    payload: ReplayModifiedPayload,
) -> Result<TrafficEntry, String> {
    execute_replay_core(&state.inspector, payload).await
}

#[tauri::command]
pub async fn inspector_export(state: State<'_, AppState>, id: String, format: String) -> Result<ExportResult, String> {
    let entry = state
        .inspector
        .get_entry(&id)
        .ok_or_else(|| format!("Traffic entry `{id}` not found."))?;
    let (content_type, body) = export_entry(&entry, &format)?;
    Ok(ExportResult {
        content_type: content_type.to_owned(),
        body,
    })
}

#[tauri::command]
pub async fn inspector_diff(
    state: State<'_, AppState>,
    left_id: String,
    right_id: String,
) -> Result<EntryDiffResult, String> {
    let left = state
        .inspector
        .get_entry(&left_id)
        .ok_or_else(|| format!("Left traffic entry `{left_id}` not found."))?;
    let right = state
        .inspector
        .get_entry(&right_id)
        .ok_or_else(|| format!("Right traffic entry `{right_id}` not found."))?;
    Ok(diff_entries(&left, &right))
}

// ---------------------------------------------------------------------------
// Live Breakpoints
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn breakpoints_list(state: State<'_, AppState>) -> Result<Vec<BreakpointRule>, String> {
    Ok(state.inspector.breakpoints.list_rules())
}

#[tauri::command]
pub async fn breakpoints_paused(state: State<'_, AppState>) -> Result<Vec<PausedRequest>, String> {
    Ok(state.inspector.breakpoints.list_paused())
}

#[tauri::command]
pub async fn breakpoints_upsert(state: State<'_, AppState>, rule: BreakpointRule) -> Result<BreakpointRule, String> {
    Ok(state.inspector.breakpoints.upsert_rule(rule))
}

#[tauri::command]
pub async fn breakpoints_delete(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    Ok(state.inspector.breakpoints.delete_rule(&id))
}

#[tauri::command]
pub async fn breakpoints_resolve(
    state: State<'_, AppState>,
    pause_id: String,
    resolution: BreakpointResolution,
) -> Result<bool, String> {
    let ok = state.inspector.breakpoints.resolve(&pause_id, resolution);
    if ok {
        state.inspector.emit_breakpoint_resolved(pause_id);
    }
    Ok(ok)
}

// ---------------------------------------------------------------------------
// Local Mock Rules
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn mocks_list(state: State<'_, AppState>) -> Result<Vec<MockRule>, String> {
    Ok(state.inspector.mocks.list())
}

#[tauri::command]
pub async fn mocks_upsert(state: State<'_, AppState>, rule: MockRule) -> Result<MockRule, String> {
    Ok(state.inspector.mocks.upsert(rule))
}

#[tauri::command]
pub async fn mocks_delete(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    Ok(state.inspector.mocks.delete(&id))
}
