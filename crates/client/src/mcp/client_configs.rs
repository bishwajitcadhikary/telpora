use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpClientStatus {
    pub id: String,
    pub name: String,
    pub config_path: String,
    pub detected: bool,
    pub installed: bool,
    pub snippet: String,
}

fn telpora_mcp_entry(read_only: bool) -> Value {
    let mut args = vec!["mcp"];
    if read_only {
        args.push("--read-only");
    }
    json!({
        "command": "telpora",
        "args": args
    })
}

fn client_targets() -> Vec<(&'static str, &'static str, Option<PathBuf>, &'static str)> {
    let home = dirs::home_dir();
    let cfg_dir = dirs::config_dir();

    let antigravity = home
        .as_ref()
        .map(|h| h.join(".gemini").join("antigravity").join("mcp_config.json"));
    let claude_desktop = if cfg!(target_os = "macos") {
        home.as_ref().map(|h| {
            h.join("Library")
                .join("Application Support")
                .join("Claude")
                .join("claude_desktop_config.json")
        })
    } else if cfg!(target_os = "windows") {
        cfg_dir
            .as_ref()
            .map(|c| c.join("Claude").join("claude_desktop_config.json"))
    } else {
        cfg_dir
            .as_ref()
            .map(|c| c.join("Claude").join("claude_desktop_config.json"))
    };
    let claude_code = home.as_ref().map(|h| h.join(".claude.json"));
    let cursor = home.as_ref().map(|h| h.join(".cursor").join("mcp.json"));
    let windsurf = home
        .as_ref()
        .map(|h| h.join(".codeium").join("windsurf").join("mcp_config.json"));
    let vscode = if cfg!(target_os = "macos") {
        home.as_ref().map(|h| {
            h.join("Library")
                .join("Application Support")
                .join("Code")
                .join("User")
                .join("mcp.json")
        })
    } else {
        cfg_dir.as_ref().map(|c| c.join("Code").join("User").join("mcp.json"))
    };

    vec![
        ("antigravity", "Antigravity", antigravity, "mcpServers"),
        ("claude-desktop", "Claude Desktop", claude_desktop, "mcpServers"),
        ("claude-code", "Claude Code", claude_code, "mcpServers"),
        ("cursor", "Cursor", cursor, "mcpServers"),
        ("windsurf", "Windsurf", windsurf, "mcpServers"),
        ("vscode", "VS Code", vscode, "servers"),
    ]
}

fn is_installed_in_file(path: &Path, root_key: &str) -> bool {
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    val.get(root_key)
        .and_then(Value::as_object)
        .is_some_and(|m| m.contains_key("telpora"))
}

pub fn detect_mcp_clients(read_only: bool) -> Vec<McpClientStatus> {
    client_targets()
        .into_iter()
        .filter_map(|(id, name, path_opt, root_key)| {
            let path = path_opt?;
            let detected = path.exists() || path.parent().is_some_and(Path::exists);
            let installed = is_installed_in_file(&path, root_key);
            let snippet = serde_json::to_string_pretty(&json!({
                root_key: {
                    "telpora": telpora_mcp_entry(read_only)
                }
            }))
            .unwrap_or_default();

            Some(McpClientStatus {
                id: id.to_owned(),
                name: name.to_owned(),
                config_path: path.display().to_string(),
                detected,
                installed,
                snippet,
            })
        })
        .collect()
}

pub fn install_mcp_client(client_id: &str, read_only: bool) -> Result<McpClientStatus, String> {
    let Some((_, _, Some(path), root_key)) = client_targets().into_iter().find(|(id, ..)| *id == client_id) else {
        return Err(format!("Unknown MCP client `{client_id}`."));
    };

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating {}: {e}", parent.display()))?;
    }

    let mut root: Map<String, Value> = if path.exists() {
        let raw = fs::read_to_string(&path).map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
        if raw.trim().is_empty() {
            Map::new()
        } else {
            serde_json::from_str::<Value>(&raw)
                .map_err(|e| format!("Invalid JSON in {}: {e}", path.display()))?
                .as_object()
                .cloned()
                .unwrap_or_default()
        }
    } else {
        Map::new()
    };

    let servers = root
        .entry(root_key.to_owned())
        .or_insert_with(|| Value::Object(Map::new()));
    if !servers.is_object() {
        *servers = Value::Object(Map::new());
    }
    if let Some(obj) = servers.as_object_mut() {
        obj.insert("telpora".to_owned(), telpora_mcp_entry(read_only));
    }

    let serialized = serde_json::to_string_pretty(&Value::Object(root)).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.telpora.tmp");
    fs::write(&tmp, format!("{serialized}\n")).map_err(|e| format!("Failed writing {}: {e}", tmp.display()))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Failed updating {}: {e}", path.display()))?;

    detect_mcp_clients(read_only)
        .into_iter()
        .find(|c| c.id == client_id)
        .ok_or_else(|| format!("Installed `{client_id}` but could not reload status."))
}

pub fn uninstall_mcp_client(client_id: &str, read_only: bool) -> Result<McpClientStatus, String> {
    let Some((_, _, Some(path), root_key)) = client_targets().into_iter().find(|(id, ..)| *id == client_id) else {
        return Err(format!("Unknown MCP client `{client_id}`."));
    };

    if path.exists() {
        let raw = fs::read_to_string(&path).map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
        if let Ok(mut val) = serde_json::from_str::<Value>(&raw)
            && let Some(obj) = val.get_mut(root_key).and_then(Value::as_object_mut)
        {
            obj.remove("telpora");
            let serialized = serde_json::to_string_pretty(&val).map_err(|e| e.to_string())?;
            let tmp = path.with_extension("json.telpora.tmp");
            fs::write(&tmp, format!("{serialized}\n")).map_err(|e| format!("Failed writing {}: {e}", tmp.display()))?;
            fs::rename(&tmp, &path).map_err(|e| format!("Failed updating {}: {e}", path.display()))?;
        }
    }

    detect_mcp_clients(read_only)
        .into_iter()
        .find(|c| c.id == client_id)
        .ok_or_else(|| format!("Uninstalled `{client_id}` but could not reload status."))
}

pub const TELPORA_AGENT_SKILL_MD: &str = r#"---
name: telpora
description: Manage local Telpora tunnels, inspect live HTTP/WebSocket/SSE/MCP traffic, replay webhooks, and configure local breakpoints and mocks via Telpora MCP tools or the `telpora` CLI.
---

# Telpora Local Tunneling & Debugging Skill

Use this skill whenever the user wants to expose a local service over HTTPS/TCP, debug incoming webhooks or HTTP 5xx errors, replay requests, or mock endpoints locally.

## Preferred Workflow (MCP Tools)
When the `telpora` MCP server is connected:
1. **Discover & Share**: Call `services_discover` to find local Valet/Herd/Vite/Docker/port services, then `tunnel_start_http` / `tunnel_start_tcp` / `tunnel_start_static`.
2. **Debug Failures**: Call `traffic_list` (filter by `tunnel`, `status: "5xx"`, or `q`), then `traffic_get` on the failing entry ID (sensitive headers are automatically redacted).
3. **Verify Fixes**: After editing local code, call `traffic_replay` (or `traffic_replay_modified`) with the failing entry ID and confirm it returns `2xx`.
4. **Mock & Intercept**: Use `mock_upsert` to short-circuit endpoints locally, or `breakpoint_upsert` + `breakpoint_resolve` to inspect/mutate live requests mid-flight.
5. **Offline Webhooks**: Use `inbox_list` and `inbox_replay` to inspect and replay webhooks captured while offline.

## CLI Quick Reference
- `telpora share 3000 --subdomain myapp` — Expose local port over HTTPS
- `telpora share ./dist --spa` — Publish a static folder
- `telpora share-tcp 5432` — Expose raw TCP service
- `telpora mcp-expose --bearer <secret> -- node dist/mcp.js` — Expose a local stdio MCP server over HTTPS
- `telpora ls --json` / `telpora status --json` — Machine-readable tunnel status
- `telpora mcp` — Run the local stdio MCP server
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillStatus {
    pub installed: bool,
    pub path: String,
    pub content: String,
}

pub fn agent_skill_path(global: bool) -> Result<PathBuf, String> {
    let base = if global {
        dirs::home_dir()
            .ok_or_else(|| "Could not resolve home directory.".to_owned())?
            .join(".agents")
            .join("skills")
            .join("telpora")
    } else {
        std::env::current_dir()
            .map_err(|e| format!("Failed reading current directory: {e}"))?
            .join(".agents")
            .join("skills")
            .join("telpora")
    };
    Ok(base.join("SKILL.md"))
}

pub fn agent_skill_status(global: bool) -> Result<AgentSkillStatus, String> {
    let skill_path = agent_skill_path(global)?;
    Ok(AgentSkillStatus {
        installed: skill_path.exists(),
        path: skill_path.display().to_string(),
        content: TELPORA_AGENT_SKILL_MD.to_owned(),
    })
}

pub fn install_agent_skill(global: bool) -> Result<PathBuf, String> {
    let skill_path = agent_skill_path(global)?;
    if let Some(base) = skill_path.parent() {
        fs::create_dir_all(base).map_err(|e| format!("Failed creating {}: {e}", base.display()))?;
    }
    fs::write(&skill_path, TELPORA_AGENT_SKILL_MD)
        .map_err(|e| format!("Failed writing {}: {e}", skill_path.display()))?;
    Ok(skill_path)
}

pub fn uninstall_agent_skill(global: bool) -> Result<PathBuf, String> {
    let skill_path = agent_skill_path(global)?;
    if skill_path.exists() {
        fs::remove_file(&skill_path).map_err(|e| format!("Failed removing {}: {e}", skill_path.display()))?;
    }
    if let Some(base) = skill_path.parent() {
        let _ = fs::remove_dir(base);
    }
    Ok(skill_path)
}
