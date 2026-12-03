use serde_json::{Value, json};

use crate::daemon::client::DaemonClient;
use crate::inspector::export::redact_headers;
use crate::inspector::store::EntryFilter;

pub fn list_resources() -> Value {
    json!({
        "resources": [
            {
                "uri": "telpora://tunnels",
                "name": "Active Tunnels",
                "description": "All active local HTTP, static, stack, and TCP tunnels managed by telporad.",
                "mimeType": "application/json"
            },
            {
                "uri": "telpora://traffic/recent",
                "name": "Recent Traffic",
                "description": "Most recent 50 captured HTTP/WS/SSE requests across all active tunnels (secrets redacted).",
                "mimeType": "application/json"
            },
            {
                "uri": "telpora://traffic/errors",
                "name": "Recent 4xx & 5xx Errors",
                "description": "Recent failed requests (status >= 400) for rapid root-cause debugging.",
                "mimeType": "application/json"
            },
            {
                "uri": "telpora://rules/breakpoints",
                "name": "Breakpoint Rules & Paused Requests",
                "description": "Configured mid-flight breakpoint rules and currently paused inbound requests.",
                "mimeType": "application/json"
            },
            {
                "uri": "telpora://rules/mocks",
                "name": "Local Mock Rules",
                "description": "Configured local mock response rules (global and per-tunnel).",
                "mimeType": "application/json"
            }
        ]
    })
}

pub async fn read_resource(uri: &str, include_secrets: bool) -> Result<Value, String> {
    let client = DaemonClient::connect_or_start().await?;
    let payload: Value = match uri {
        "telpora://tunnels" => {
            let tunnels = client.tunnels_list().await?;
            json!({ "tunnels": tunnels })
        }
        "telpora://traffic/recent" => {
            let entries = client.inspector_list(&EntryFilter::default()).await?;
            let compact: Vec<Value> = entries
                .into_iter()
                .take(50)
                .map(|e| {
                    json!({
                        "id": e.id,
                        "scope_key": e.effective_scope(),
                        "method": e.method,
                        "path": e.path,
                        "query": e.query,
                        "status": e.status,
                        "duration_ms": e.duration_ms,
                        "kind": e.kind,
                        "webhook": e.webhook,
                        "request_headers": redact_headers(&e.request_headers, include_secrets),
                    })
                })
                .collect();
            json!({ "entries": compact })
        }
        "telpora://traffic/errors" => {
            let entries = client.inspector_list(&EntryFilter::default()).await?;
            let errs: Vec<Value> = entries
                .into_iter()
                .filter(|e| e.status.is_some_and(|s| s >= 400))
                .take(30)
                .map(|e| {
                    json!({
                        "id": e.id,
                        "scope_key": e.effective_scope(),
                        "method": e.method,
                        "path": e.path,
                        "status": e.status,
                        "duration_ms": e.duration_ms,
                        "response_body_preview": e.response_body.as_deref().map(|b| b.chars().take(500).collect::<String>()),
                    })
                })
                .collect();
            json!({ "errors": errs })
        }
        "telpora://rules/breakpoints" => {
            let rules = client.breakpoints_list().await?;
            let paused = client.breakpoints_paused().await?;
            json!({ "rules": rules, "paused": paused })
        }
        "telpora://rules/mocks" => {
            let mocks = client.mocks_list().await?;
            json!({ "mocks": mocks })
        }
        other => return Err(format!("Unknown Telpora MCP resource URI `{other}`")),
    };

    Ok(json!({
        "contents": [
            {
                "uri": uri,
                "mimeType": "application/json",
                "text": serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".to_owned())
            }
        ]
    }))
}

pub fn list_prompts() -> Value {
    json!({
        "prompts": [
            {
                "name": "debug_last_5xx",
                "description": "Inspect the most recent HTTP 5xx error in Telpora, diagnose the root cause in the codebase, and replay the request to verify the fix.",
                "arguments": [
                    { "name": "tunnel", "description": "Optional tunnel scope or name (e.g. http:kitchen)", "required": false }
                ]
            },
            {
                "name": "debug_webhook_failure",
                "description": "Inspect recent webhook deliveries (Stripe, GitHub, Shopify, etc.), verify signatures/payloads, and replay once fixed.",
                "arguments": [
                    { "name": "provider", "description": "Optional webhook provider name (e.g. stripe, github)", "required": false }
                ]
            },
            {
                "name": "create_mock_for_endpoint",
                "description": "Create a local Telpora mock rule for an endpoint so frontend or webhook consumers can be tested offline.",
                "arguments": [
                    { "name": "path", "description": "Path pattern to mock (e.g. /api/orders/*)", "required": true },
                    { "name": "status", "description": "HTTP status code (default 200)", "required": false }
                ]
            },
            {
                "name": "audit_tunnel_security",
                "description": "Review all active Telpora tunnels and check whether auth gates, IP allowlists, webhook HMAC verification, and rate limits are configured.",
                "arguments": []
            }
        ]
    })
}

pub fn get_prompt(name: &str, args: &Value) -> Result<Value, String> {
    let text = match name {
        "debug_last_5xx" => {
            let tunnel = args.get("tunnel").and_then(Value::as_str).unwrap_or("");
            let scope_hint = if tunnel.is_empty() {
                String::new()
            } else {
                format!(" scoped to tunnel `{tunnel}`")
            };
            format!(
                "Use Telpora MCP tools to debug the latest HTTP 5xx error{scope_hint}:\n\
                 1. Call `traffic_list` with `status: \"5xx\"`.\n\
                 2. Call `traffic_get` on the most recent failing entry.\n\
                 3. Inspect the matching route/controller in the local codebase and identify the root cause.\n\
                 4. Apply the fix and call `traffic_replay` with the failing entry ID to verify it now returns 2xx."
            )
        }
        "debug_webhook_failure" => {
            let provider = args.get("provider").and_then(Value::as_str).unwrap_or("any provider");
            format!(
                "Debug recent webhook deliveries for `{provider}`:\n\
                 1. Call `traffic_list` with `q: \"{provider}\"` (or check `inbox_list` for offline queued deliveries).\n\
                 2. Call `traffic_get` to inspect headers, decoded event summary, and response status.\n\
                 3. Fix the handler in the codebase and replay the exact webhook via `traffic_replay`."
            )
        }
        "create_mock_for_endpoint" => {
            let path = args.get("path").and_then(Value::as_str).unwrap_or("/api/mock/*");
            let status = args.get("status").and_then(Value::as_str).unwrap_or("200");
            format!(
                "Create a local mock rule in Telpora for `{path}` returning HTTP {status}:\n\
                 1. Call `tunnels_list` to find the target tunnel's `scope_key`.\n\
                 2. Call `mock_upsert` with `path_pattern: \"{path}\"`, `status: {status}`, and a realistic JSON body."
            )
        }
        "audit_tunnel_security" => {
            "Call `tunnels_list` and review every active tunnel's `policy_summary` (Basic/Bearer/Email auth, Allow/Deny CIDRs, Webhook HMAC verification, rate limits). Highlight any publicly exposed sensitive endpoints that lack protection.".to_owned()
        }
        other => return Err(format!("Unknown Telpora MCP prompt `{other}`")),
    };

    Ok(json!({
        "description": format!("Telpora workflow prompt: {name}"),
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": text
                }
            }
        ]
    }))
}
