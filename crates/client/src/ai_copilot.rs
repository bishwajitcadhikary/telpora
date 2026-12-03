use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::detect::services::DiscoveredService;
use crate::inspector::export::to_ai_markdown;
use crate::inspector::mocks::MockRule;
use crate::inspector::store::TrafficEntry;

const KEYRING_SERVICE: &str = "telpora-ai-copilot";
const KEYRING_ACCOUNT: &str = "api-key";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiCopilotConfig {
    pub enabled: bool,
    pub provider: String, // "ollama" | "lmstudio" | "openai" | "anthropic" | "gemini" | "openrouter"
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub has_api_key: bool,
    #[serde(default)]
    pub mcp_read_only: bool,
    #[serde(default)]
    pub mcp_include_secrets: bool,
}

impl Default for AiCopilotConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: "ollama".to_owned(),
            base_url: "http://127.0.0.1:11434/v1".to_owned(),
            model: "llama3.2".to_owned(),
            has_api_key: false,
            mcp_read_only: false,
            mcp_include_secrets: false,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct AiCopilotConfigUpdate {
    pub enabled: bool,
    pub provider: String,
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
    #[serde(default)]
    pub mcp_read_only: bool,
    #[serde(default)]
    pub mcp_include_secrets: bool,
}

fn config_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or_else(|| "Could not resolve OS config directory.".to_owned())?;
    Ok(base.join("telpora").join("ai_copilot.json"))
}

fn read_api_key() -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT)
        .ok()
        .and_then(|e| e.get_password().ok())
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn write_api_key(key: &str) -> Result<(), String> {
    let entry =
        keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT).map_err(|e| format!("Keychain unavailable: {e}"))?;
    entry
        .set_password(key.trim())
        .map_err(|e| format!("Failed saving AI API key to Keychain: {e}"))
}

fn delete_api_key() {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT) {
        let _ = entry.delete_credential();
    }
}

pub fn load_config() -> AiCopilotConfig {
    let mut cfg = config_path()
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<AiCopilotConfig>(&raw).ok())
        .unwrap_or_default();
    cfg.has_api_key = read_api_key().is_some();
    cfg
}

pub fn save_config(update: AiCopilotConfigUpdate) -> Result<AiCopilotConfig, String> {
    if update.clear_api_key {
        delete_api_key();
    } else if let Some(ref key) = update.api_key
        && !key.trim().is_empty()
    {
        write_api_key(key)?;
    }

    let cfg = AiCopilotConfig {
        enabled: update.enabled,
        provider: update.provider.trim().to_ascii_lowercase(),
        base_url: update.base_url.trim().trim_end_matches('/').to_owned(),
        model: update.model.trim().to_owned(),
        has_api_key: read_api_key().is_some(),
        mcp_read_only: update.mcp_read_only,
        mcp_include_secrets: update.mcp_include_secrets,
    };

    let path = config_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating {}: {e}", parent.display()))?;
    }
    let bytes = serde_json::to_vec_pretty(&cfg).map_err(|e| e.to_string())?;
    fs::write(&path, bytes).map_err(|e| format!("Failed writing {}: {e}", path.display()))?;
    Ok(cfg)
}

async fn complete_prompt(system: &str, user: &str) -> Result<String, String> {
    let cfg = load_config();
    if !cfg.enabled {
        return Err("AI Copilot is disabled. Enable it in Settings → AI & MCP.".to_owned());
    }
    let api_key = read_api_key().unwrap_or_default();
    let requires_key = matches!(cfg.provider.as_str(), "openai" | "anthropic" | "gemini" | "openrouter");
    if requires_key && api_key.is_empty() {
        return Err(format!(
            "No API key configured for provider `{}`. Add one in Settings → AI & MCP (stored in OS Keychain).",
            cfg.provider
        ));
    }

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| e.to_string())?;

    match cfg.provider.as_str() {
        "anthropic" => {
            let base = if cfg.base_url.is_empty() {
                "https://api.anthropic.com"
            } else {
                cfg.base_url.as_str()
            };
            let url = format!("{}/v1/messages", base.trim_end_matches('/'));
            let resp = http
                .post(&url)
                .header("x-api-key", &api_key)
                .header("anthropic-version", "2023-06-01")
                .json(&json!({
                    "model": cfg.model,
                    "max_tokens": 1200,
                    "system": system,
                    "messages": [{ "role": "user", "content": user }]
                }))
                .send()
                .await
                .map_err(|e| format!("Anthropic request failed: {e}"))?;
            let status = resp.status();
            let val: Value = resp.json().await.map_err(|e| format!("Invalid JSON: {e}"))?;
            if !status.is_success() {
                return Err(format!("Anthropic HTTP {}: {}", status.as_u16(), val));
            }
            val.pointer("/content/0/text")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
                .ok_or_else(|| "Empty Anthropic response.".to_owned())
        }
        "gemini" => {
            let base = if cfg.base_url.is_empty() {
                "https://generativelanguage.googleapis.com/v1beta"
            } else {
                cfg.base_url.as_str()
            };
            let url = format!("{}/models/{}:generateContent", base.trim_end_matches('/'), cfg.model);
            let resp = http
                .post(&url)
                .header("x-goog-api-key", &api_key)
                .json(&json!({
                    "systemInstruction": { "parts": [{ "text": system }] },
                    "contents": [{ "role": "user", "parts": [{ "text": user }] }]
                }))
                .send()
                .await
                .map_err(|e| format!("Gemini request failed: {e}"))?;
            let status = resp.status();
            let val: Value = resp.json().await.map_err(|e| format!("Invalid JSON: {e}"))?;
            if !status.is_success() {
                return Err(format!("Gemini HTTP {}: {}", status.as_u16(), val));
            }
            val.pointer("/candidates/0/content/parts/0/text")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
                .ok_or_else(|| "Empty Gemini response.".to_owned())
        }
        _ => {
            // OpenAI-compatible: openai, openrouter, ollama, lmstudio
            let base = if cfg.base_url.is_empty() {
                "https://api.openai.com/v1"
            } else {
                cfg.base_url.as_str()
            };
            let url = format!("{}/chat/completions", base.trim_end_matches('/'));
            let mut req = http.post(&url).json(&json!({
                "model": cfg.model,
                "temperature": 0.2,
                "messages": [
                    { "role": "system", "content": system },
                    { "role": "user", "content": user }
                ]
            }));
            if !api_key.is_empty() {
                req = req.header("authorization", format!("Bearer {api_key}"));
            }
            let resp = req
                .send()
                .await
                .map_err(|e| format!("AI provider request failed ({url}): {e}"))?;
            let status = resp.status();
            let val: Value = resp.json().await.map_err(|e| format!("Invalid JSON: {e}"))?;
            if !status.is_success() {
                return Err(format!("Provider HTTP {}: {}", status.as_u16(), val));
            }
            val.pointer("/choices/0/message/content")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
                .ok_or_else(|| "Empty completion response.".to_owned())
        }
    }
}

fn strip_code_fences(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        let without_lang = rest.find('\n').map(|i| &rest[i + 1..]).unwrap_or(rest);
        return without_lang
            .trim_end()
            .strip_suffix("```")
            .unwrap_or(without_lang)
            .trim()
            .to_owned();
    }
    trimmed.to_owned()
}

pub async fn test_connection() -> Result<String, String> {
    complete_prompt("You are a concise connectivity check.", "Reply with exactly: OK").await
}

pub async fn explain_traffic_entry(entry: &TrafficEntry) -> Result<String, String> {
    let md = to_ai_markdown(entry, false);
    complete_prompt(
        "You are a senior backend & HTTP debugging engineer inside Telpora. Analyze the captured HTTP request/response (secrets already redacted) and provide: 1) Likely Root Cause (2-3 crisp bullets), 2) Concrete Fix Steps, 3) What to verify on replay. Be concise and direct.",
        &md,
    )
    .await
}

pub async fn generate_mock_rule(prompt: &str, scope_key: Option<String>) -> Result<MockRule, String> {
    let raw = complete_prompt(
        "Return ONLY valid JSON (no markdown fences) for a Telpora HTTP mock rule with keys: name (string), method (string or null), path_pattern (string, supports * wildcards), status (integer), headers (array of [key, value] string pairs), body (string), delay_ms (integer).",
        prompt,
    )
    .await?;
    let cleaned = strip_code_fences(&raw);
    let val: Value =
        serde_json::from_str(&cleaned).map_err(|e| format!("AI did not return valid MockRule JSON: {e}"))?;

    let headers = val
        .get("headers")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|pair| {
                    let a = pair.as_array()?;
                    Some((a.first()?.as_str()?.to_owned(), a.get(1)?.as_str()?.to_owned()))
                })
                .collect::<Vec<_>>()
        })
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| vec![("content-type".to_owned(), "application/json".to_owned())]);

    Ok(MockRule {
        id: String::new(),
        name: val
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("AI Generated Mock")
            .to_owned(),
        enabled: true,
        method: val
            .get("method")
            .and_then(Value::as_str)
            .map(|s| s.to_ascii_uppercase())
            .filter(|s| !s.is_empty() && s != "ANY"),
        path_pattern: val
            .get("path_pattern")
            .and_then(Value::as_str)
            .unwrap_or("/api/mock/*")
            .to_owned(),
        tunnel_key: scope_key,
        status: val.get("status").and_then(Value::as_u64).unwrap_or(200) as u16,
        headers,
        body: val
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or("{\"ok\":true}")
            .to_owned(),
        delay_ms: val.get("delay_ms").and_then(Value::as_u64).unwrap_or(0),
    })
}

pub async fn generate_decoder_toml(entry: &TrafficEntry) -> Result<String, String> {
    let md = to_ai_markdown(entry, false);
    let raw = complete_prompt(
        "Return ONLY valid Telpora custom webhook decoder TOML (no markdown fences) with fields: id, title, badge_color, [match] (headers_present, path_prefix), [extract] (event_label_json_path, id_json_path, [[extract.summary_fields]] with label & json_path).",
        &md,
    )
    .await?;
    Ok(strip_code_fences(&raw))
}

pub async fn generate_stack_toml(services: &[DiscoveredService], prompt: &str) -> Result<String, String> {
    let svc_json = serde_json::to_string_pretty(services).unwrap_or_else(|_| "[]".to_owned());
    let raw = complete_prompt(
        "Return ONLY a valid Telpora `telpora.toml` (version = 1, region = \"auto\", inspector_port = 4040, and [tunnels.<name>] tables with kind, target, subdomain). No markdown fences.",
        &format!("User goal: {prompt}\n\nDiscovered local services:\n{svc_json}"),
    )
    .await?;
    Ok(strip_code_fences(&raw))
}
