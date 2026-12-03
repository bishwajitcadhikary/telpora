use tauri::State;
use telpora_client::ai_copilot::{self, AiCopilotConfig, AiCopilotConfigUpdate};
use telpora_client::detect::services::discover_local_services;
use telpora_client::inspector::mocks::MockRule;
use telpora_client::mcp::client_configs::{self, AgentSkillStatus, McpClientStatus};

use crate::state::AppState;

#[tauri::command]
pub async fn ai_config_get() -> Result<AiCopilotConfig, String> {
    Ok(ai_copilot::load_config())
}

#[tauri::command]
pub async fn ai_config_save(update: AiCopilotConfigUpdate) -> Result<AiCopilotConfig, String> {
    ai_copilot::save_config(update)
}

#[tauri::command]
pub async fn ai_test_connection() -> Result<String, String> {
    ai_copilot::test_connection().await
}

#[tauri::command]
pub async fn ai_mcp_clients_detect(read_only: Option<bool>) -> Result<Vec<McpClientStatus>, String> {
    let ro = read_only.unwrap_or_else(|| ai_copilot::load_config().mcp_read_only);
    Ok(client_configs::detect_mcp_clients(ro))
}

#[tauri::command]
pub async fn ai_mcp_client_install(client_id: String, read_only: Option<bool>) -> Result<McpClientStatus, String> {
    let ro = read_only.unwrap_or_else(|| ai_copilot::load_config().mcp_read_only);
    client_configs::install_mcp_client(&client_id, ro)
}

#[tauri::command]
pub async fn ai_mcp_client_uninstall(client_id: String) -> Result<McpClientStatus, String> {
    let ro = ai_copilot::load_config().mcp_read_only;
    client_configs::uninstall_mcp_client(&client_id, ro)
}

#[tauri::command]
pub async fn ai_skill_status(global: Option<bool>) -> Result<AgentSkillStatus, String> {
    client_configs::agent_skill_status(global.unwrap_or(true))
}

#[tauri::command]
pub async fn ai_install_skill(global: Option<bool>) -> Result<AgentSkillStatus, String> {
    let g = global.unwrap_or(true);
    client_configs::install_agent_skill(g)?;
    client_configs::agent_skill_status(g)
}

#[tauri::command]
pub async fn ai_uninstall_skill(global: Option<bool>) -> Result<AgentSkillStatus, String> {
    let g = global.unwrap_or(true);
    client_configs::uninstall_agent_skill(g)?;
    client_configs::agent_skill_status(g)
}

#[tauri::command]
pub async fn ai_explain_entry(state: State<'_, AppState>, entry_id: String) -> Result<String, String> {
    let entry = state
        .inspector_get(&entry_id)
        .await?
        .ok_or_else(|| format!("Traffic entry `{entry_id}` not found."))?;
    ai_copilot::explain_traffic_entry(&entry).await
}

#[tauri::command]
pub async fn ai_generate_mock(prompt: String, scope_key: Option<String>) -> Result<MockRule, String> {
    ai_copilot::generate_mock_rule(&prompt, scope_key).await
}

#[tauri::command]
pub async fn ai_generate_decoder(state: State<'_, AppState>, entry_id: String) -> Result<String, String> {
    let entry = state
        .inspector_get(&entry_id)
        .await?
        .ok_or_else(|| format!("Traffic entry `{entry_id}` not found."))?;
    ai_copilot::generate_decoder_toml(&entry).await
}

#[tauri::command]
pub async fn ai_generate_stack(prompt: String) -> Result<String, String> {
    let services = discover_local_services(&[]).await;
    ai_copilot::generate_stack_toml(&services, &prompt).await
}
