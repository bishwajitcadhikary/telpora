use serde_json::{Value, json};

use crate::api_client::ControlPlaneApi;
use crate::config::GlobalConfig;
use crate::daemon::client::DaemonClient;
use crate::detect::services::discover_local_services;
use crate::inspector::ReplayModifiedPayload;
use crate::inspector::breakpoints::{BreakpointResolution, BreakpointRule};
use crate::inspector::export::{redact_body_secrets, redact_headers};
use crate::inspector::mocks::MockRule;
use crate::inspector::store::EntryFilter;
use crate::tunnel::manager::{StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest};

const MUTATING_TOOLS: &[&str] = &[
    "tunnel_start_http",
    "tunnel_start_tcp",
    "tunnel_start_static",
    "tunnel_stop",
    "traffic_replay",
    "traffic_replay_modified",
    "traffic_clear",
    "capture_toggle",
    "breakpoint_upsert",
    "breakpoint_resolve",
    "mock_upsert",
    "mock_delete",
    "inbox_replay",
];

pub fn is_mutating_tool(name: &str) -> bool {
    MUTATING_TOOLS.contains(&name)
}

pub fn list_tools(read_only: bool) -> Value {
    let all = vec![
        json!({
            "name": "tunnels_list",
            "description": "List all active local HTTP, static, stack, and TCP tunnels managed by telporad, including public URLs, scope_key, region, status, and active edge policies.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "tunnel_start_http",
            "description": "Start a new local HTTP/HTTPS tunnel through Telpora Edge.",
            "inputSchema": {
                "type": "object",
                "required": ["target"],
                "properties": {
                    "target": { "type": "string", "description": "Local target port, URL, or hostname (e.g. '3000', 'http://127.0.0.1:8000', 'https://kitchen.test')." },
                    "subdomain": { "type": "string", "description": "Optional requested subdomain." },
                    "region": { "type": "string", "description": "Optional edge region slug or 'auto'." },
                    "bearer_token": { "type": "string", "description": "Optional edge Bearer token gate." },
                    "prevent_cors": { "type": "boolean", "description": "Handle CORS preflight OPTIONS locally." }
                }
            }
        }),
        json!({
            "name": "tunnel_start_tcp",
            "description": "Start a new raw TCP tunnel (Postgres, Redis, MySQL, SSH, etc.).",
            "inputSchema": {
                "type": "object",
                "required": ["target"],
                "properties": {
                    "target": { "type": "string", "description": "Local TCP target (e.g. '127.0.0.1:5432')." },
                    "port": { "type": "integer", "description": "Optional reserved remote TCP port." },
                    "region": { "type": "string", "description": "Optional edge region slug or 'auto'." }
                }
            }
        }),
        json!({
            "name": "tunnel_start_static",
            "description": "Publish a local static directory over HTTPS.",
            "inputSchema": {
                "type": "object",
                "required": ["folder_path"],
                "properties": {
                    "folder_path": { "type": "string", "description": "Absolute path to local folder." },
                    "subdomain": { "type": "string" },
                    "spa": { "type": "boolean", "description": "Fallback unknown routes to index.html." },
                    "dir_listing": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "tunnel_stop",
            "description": "Stop an active tunnel by ID, name, or subdomain (or pass all: true to stop all).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Tunnel ID, name, or subdomain." },
                    "all": { "type": "boolean", "description": "Stop all active tunnels." }
                }
            }
        }),
        json!({
            "name": "services_discover",
            "description": "Discover local running services (Laravel Herd/Valet sites, Vite dev servers, Docker Compose ports, and listening loopback ports).",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "traffic_list",
            "description": "List captured HTTP/WebSocket/SSE traffic entries with optional per-tunnel, status, method, kind, and search filters.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tunnel": { "type": "string", "description": "Filter by tunnel scope_key (e.g. 'http:kitchen') or tunnel_key." },
                    "method": { "type": "string", "description": "HTTP method filter (GET, POST, etc.)." },
                    "status": { "type": "string", "description": "Status class ('2xx', '4xx', '5xx') or exact code ('500')." },
                    "kind": { "type": "string", "description": "Traffic kind ('http', 'ws', 'sse')." },
                    "q": { "type": "string", "description": "Substring search across path, query, webhook provider/event, and bodies." },
                    "limit": { "type": "integer", "description": "Max entries to return (default 25, max 100)." }
                }
            }
        }),
        json!({
            "name": "traffic_get",
            "description": "Get full request/response headers, bodies, decoded webhook/MCP metadata, and WS/SSE frames for a specific traffic entry ID (secrets redacted by default).",
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": {
                    "id": { "type": "string", "description": "Traffic entry ID." }
                }
            }
        }),
        json!({
            "name": "traffic_replay",
            "description": "Replay an existing captured traffic entry against localhost and return the new response entry.",
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": {
                    "id": { "type": "string", "description": "Traffic entry ID to replay." }
                }
            }
        }),
        json!({
            "name": "traffic_replay_modified",
            "description": "Replay a modified HTTP request against a local target (mutating method, path, headers, or body).",
            "inputSchema": {
                "type": "object",
                "required": ["method", "path"],
                "properties": {
                    "parent_entry_id": { "type": "string" },
                    "local_target": { "type": "string" },
                    "method": { "type": "string" },
                    "path": { "type": "string" },
                    "query": { "type": "string" },
                    "headers": {
                        "type": "array",
                        "items": { "type": "array", "items": { "type": "string" }, "minItems": 2, "maxItems": 2 }
                    },
                    "body": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "traffic_diff",
            "description": "Compute a structured header and line-by-line body diff between two captured traffic entries.",
            "inputSchema": {
                "type": "object",
                "required": ["left_id", "right_id"],
                "properties": {
                    "left_id": { "type": "string" },
                    "right_id": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "traffic_clear",
            "description": "Clear captured traffic entries globally or scoped to a single tunnel scope_key.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tunnel": { "type": "string", "description": "Optional tunnel scope_key to clear only that tunnel." }
                }
            }
        }),
        json!({
            "name": "capture_toggle",
            "description": "Pause or resume traffic recording for a specific tunnel scope_key while keeping the tunnel live.",
            "inputSchema": {
                "type": "object",
                "required": ["scope_key", "paused"],
                "properties": {
                    "scope_key": { "type": "string" },
                    "paused": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "breakpoints_list",
            "description": "List configured breakpoint rules and any currently paused mid-flight requests.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "breakpoint_upsert",
            "description": "Create or update a breakpoint rule (global or scoped to a tunnel scope_key).",
            "inputSchema": {
                "type": "object",
                "required": ["path_pattern"],
                "properties": {
                    "id": { "type": "string" },
                    "name": { "type": "string" },
                    "enabled": { "type": "boolean" },
                    "method": { "type": "string" },
                    "path_pattern": { "type": "string" },
                    "tunnel_key": { "type": "string", "description": "Optional tunnel scope_key (omit for global rule)." }
                }
            }
        }),
        json!({
            "name": "breakpoint_resolve",
            "description": "Resolve a paused mid-flight request by forwarding, returning a synthetic mock response, or aborting with 502.",
            "inputSchema": {
                "type": "object",
                "required": ["pause_id", "action"],
                "properties": {
                    "pause_id": { "type": "string" },
                    "action": { "type": "string", "enum": ["forward", "mock_response", "abort"] },
                    "status": { "type": "integer" },
                    "body": { "type": "string" },
                    "message": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "mocks_list",
            "description": "List all configured local mock response rules.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "mock_upsert",
            "description": "Create or update a local mock response rule (short-circuits matching requests before dialing localhost).",
            "inputSchema": {
                "type": "object",
                "required": ["path_pattern"],
                "properties": {
                    "id": { "type": "string" },
                    "name": { "type": "string" },
                    "enabled": { "type": "boolean" },
                    "method": { "type": "string" },
                    "path_pattern": { "type": "string" },
                    "tunnel_key": { "type": "string", "description": "Optional tunnel scope_key (omit for global rule)." },
                    "status": { "type": "integer", "description": "HTTP status code (default 200)." },
                    "body": { "type": "string", "description": "Response body string." },
                    "delay_ms": { "type": "integer" }
                }
            }
        }),
        json!({
            "name": "mock_delete",
            "description": "Delete a local mock rule by ID.",
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": { "id": { "type": "string" } }
            }
        }),
        json!({
            "name": "inbox_list",
            "description": "List offline webhook deliveries captured by Telpora Cloud Inbox.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "subdomain_id": { "type": "integer" },
                    "status": { "type": "string", "enum": ["queued", "replayed", "failed"] }
                }
            }
        }),
        json!({
            "name": "inbox_replay",
            "description": "Replay an offline Cloud Webhook Inbox delivery by ID into the live tunnel.",
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": { "id": { "type": "string" } }
            }
        }),
    ];

    let filtered: Vec<Value> = if read_only {
        all.into_iter()
            .filter(|t| {
                t.get("name")
                    .and_then(Value::as_str)
                    .is_none_or(|n| !is_mutating_tool(n))
            })
            .collect()
    } else {
        all
    };

    json!({ "tools": filtered })
}

fn cloud_api() -> Result<ControlPlaneApi, String> {
    let cfg = GlobalConfig::load().map_err(|e| format!("Failed loading config: {e}"))?;
    if cfg.auth_token.trim().is_empty() {
        return Err("Not signed in to Telpora Console. Run `telpora login` first.".to_owned());
    }
    Ok(ControlPlaneApi::new(cfg.control_url, cfg.auth_token))
}

pub async fn execute_tool(name: &str, args: &Value, read_only: bool, include_secrets: bool) -> Result<Value, String> {
    if read_only && is_mutating_tool(name) {
        return Err(format!(
            "Tool `{name}` is disabled because `telpora mcp` is running in `--read-only` mode."
        ));
    }

    match name {
        "tunnels_list" => {
            let client = DaemonClient::connect_or_start().await?;
            let tunnels = client.tunnels_list().await?;
            Ok(json!({ "tunnels": tunnels }))
        }
        "tunnel_start_http" => {
            let target = args
                .get("target")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing required argument `target`.".to_owned())?
                .to_owned();
            let req = StartHttpTunnelRequest {
                name: args.get("name").and_then(Value::as_str).map(ToOwned::to_owned),
                target,
                subdomain: args.get("subdomain").and_then(Value::as_str).map(ToOwned::to_owned),
                domain: args.get("domain").and_then(Value::as_str).map(ToOwned::to_owned),
                region: args.get("region").and_then(Value::as_str).map(ToOwned::to_owned),
                bearer_token: args.get("bearer_token").and_then(Value::as_str).map(ToOwned::to_owned),
                prevent_cors: args.get("prevent_cors").and_then(Value::as_bool).unwrap_or(false),
                ..StartHttpTunnelRequest::default()
            };
            let client = DaemonClient::connect_or_start().await?;
            let snap = client.tunnels_start_http(&req).await?;
            Ok(serde_json::to_value(snap).unwrap_or(Value::Null))
        }
        "tunnel_start_tcp" => {
            let target = args
                .get("target")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing required argument `target`.".to_owned())?
                .to_owned();
            let req = StartTcpTunnelRequest {
                name: args.get("name").and_then(Value::as_str).map(ToOwned::to_owned),
                target,
                port: args.get("port").and_then(Value::as_u64).map(|p| p as u16),
                region: args.get("region").and_then(Value::as_str).map(ToOwned::to_owned),
                ..StartTcpTunnelRequest::default()
            };
            let client = DaemonClient::connect_or_start().await?;
            let snap = client.tunnels_start_tcp(&req).await?;
            Ok(serde_json::to_value(snap).unwrap_or(Value::Null))
        }
        "tunnel_start_static" => {
            let folder_path = args
                .get("folder_path")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing required argument `folder_path`.".to_owned())?
                .to_owned();
            let req = StartStaticFolderRequest {
                name: args.get("name").and_then(Value::as_str).map(ToOwned::to_owned),
                folder_path,
                subdomain: args.get("subdomain").and_then(Value::as_str).map(ToOwned::to_owned),
                spa: args.get("spa").and_then(Value::as_bool).unwrap_or(true),
                dir_listing: args.get("dir_listing").and_then(Value::as_bool).unwrap_or(false),
                ..StartStaticFolderRequest::default()
            };
            let client = DaemonClient::connect_or_start().await?;
            let snap = client.tunnels_start_static(&req).await?;
            Ok(serde_json::to_value(snap).unwrap_or(Value::Null))
        }
        "tunnel_stop" => {
            let client = DaemonClient::connect_or_start().await?;
            if args.get("all").and_then(Value::as_bool).unwrap_or(false) {
                client.tunnels_stop_all().await?;
                return Ok(json!({ "stopped_all": true }));
            }
            let query = args
                .get("query")
                .and_then(Value::as_str)
                .ok_or_else(|| "Provide `query` or set `all: true`.".to_owned())?;
            let res = client.tunnels_stop_query(query).await?;
            Ok(serde_json::to_value(res).unwrap_or(Value::Null))
        }
        "services_discover" => {
            let services = discover_local_services(&[]).await;
            Ok(json!({ "services": services }))
        }
        "traffic_list" => {
            let filter = EntryFilter {
                tunnel: args.get("tunnel").and_then(Value::as_str).map(ToOwned::to_owned),
                method: args.get("method").and_then(Value::as_str).map(ToOwned::to_owned),
                status: args.get("status").and_then(Value::as_str).map(ToOwned::to_owned),
                kind: args.get("kind").and_then(Value::as_str).map(ToOwned::to_owned),
                q: args.get("q").and_then(Value::as_str).map(ToOwned::to_owned),
            };
            let limit = args
                .get("limit")
                .and_then(Value::as_u64)
                .map(|l| (l as usize).clamp(1, 100))
                .unwrap_or(25);
            let client = DaemonClient::connect_or_start().await?;
            let entries = client.inspector_list(&filter).await?;
            let summary: Vec<Value> = entries
                .into_iter()
                .take(limit)
                .map(|e| {
                    json!({
                        "id": e.id,
                        "scope_key": e.effective_scope(),
                        "public_url": e.public_url,
                        "kind": e.kind,
                        "method": e.method,
                        "path": e.path,
                        "query": e.query,
                        "status": e.status,
                        "duration_ms": e.duration_ms,
                        "started_at_ms": e.started_at_ms,
                        "webhook": e.webhook,
                    })
                })
                .collect();
            Ok(json!({ "count": summary.len(), "entries": summary }))
        }
        "traffic_get" => {
            let id = args
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing required argument `id`.".to_owned())?;
            let client = DaemonClient::connect_or_start().await?;
            let Some(mut entry) = client.inspector_get(id).await? else {
                return Err(format!("Traffic entry `{id}` not found."));
            };
            if !include_secrets {
                entry.request_headers = redact_headers(&entry.request_headers, false);
                entry.response_headers = redact_headers(&entry.response_headers, false);
                entry.request_body = entry.request_body.map(|b| redact_body_secrets(&b, false));
                entry.response_body = entry.response_body.map(|b| redact_body_secrets(&b, false));
            }
            Ok(serde_json::to_value(entry).unwrap_or(Value::Null))
        }
        "traffic_replay" => {
            let id = args
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing required argument `id`.".to_owned())?;
            let client = DaemonClient::connect_or_start().await?;
            let mut replayed = client.inspector_replay(id).await?;
            if !include_secrets {
                replayed.request_headers = redact_headers(&replayed.request_headers, false);
                replayed.response_headers = redact_headers(&replayed.response_headers, false);
            }
            Ok(serde_json::to_value(replayed).unwrap_or(Value::Null))
        }
        "traffic_replay_modified" => {
            let payload: ReplayModifiedPayload =
                serde_json::from_value(args.clone()).map_err(|e| format!("Invalid replay payload: {e}"))?;
            let client = DaemonClient::connect_or_start().await?;
            let created = client.inspector_replay_modified(&payload).await?;
            Ok(serde_json::to_value(created).unwrap_or(Value::Null))
        }
        "traffic_diff" => {
            let left_id = args
                .get("left_id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `left_id`.".to_owned())?;
            let right_id = args
                .get("right_id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `right_id`.".to_owned())?;
            let client = DaemonClient::connect_or_start().await?;
            let diff = client.inspector_diff(left_id, right_id).await?;
            Ok(serde_json::to_value(diff).unwrap_or(Value::Null))
        }
        "traffic_clear" => {
            let tunnel = args.get("tunnel").and_then(Value::as_str);
            let client = DaemonClient::connect_or_start().await?;
            client.inspector_clear(tunnel).await?;
            Ok(json!({ "cleared": true, "tunnel": tunnel }))
        }
        "capture_toggle" => {
            let scope_key = args
                .get("scope_key")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `scope_key`.".to_owned())?;
            let paused = args
                .get("paused")
                .and_then(Value::as_bool)
                .ok_or_else(|| "Missing boolean `paused`.".to_owned())?;
            let client = DaemonClient::connect_or_start().await?;
            let paused_scopes = client.inspector_set_capture_paused(scope_key, paused).await?;
            Ok(json!({ "paused_scopes": paused_scopes }))
        }
        "breakpoints_list" => {
            let client = DaemonClient::connect_or_start().await?;
            let rules = client.breakpoints_list().await?;
            let paused = client.breakpoints_paused().await?;
            Ok(json!({ "rules": rules, "paused": paused }))
        }
        "breakpoint_upsert" => {
            let path_pattern = args
                .get("path_pattern")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `path_pattern`.".to_owned())?
                .to_owned();
            let method = args.get("method").and_then(Value::as_str).map(ToOwned::to_owned);
            let rule = BreakpointRule {
                id: args.get("id").and_then(Value::as_str).unwrap_or("").to_owned(),
                name: args
                    .get("name")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("{} {path_pattern}", method.as_deref().unwrap_or("ANY"))),
                enabled: args.get("enabled").and_then(Value::as_bool).unwrap_or(true),
                method,
                path_pattern,
                tunnel_key: args.get("tunnel_key").and_then(Value::as_str).map(ToOwned::to_owned),
            };
            let client = DaemonClient::connect_or_start().await?;
            let saved = client.breakpoints_upsert(&rule).await?;
            Ok(serde_json::to_value(saved).unwrap_or(Value::Null))
        }
        "breakpoint_resolve" => {
            let pause_id = args
                .get("pause_id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `pause_id`.".to_owned())?;
            let action = args
                .get("action")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `action`.".to_owned())?;
            let client = DaemonClient::connect_or_start().await?;
            let resolution = match action {
                "forward" => {
                    let paused_list = client.breakpoints_paused().await?;
                    let orig = paused_list
                        .into_iter()
                        .find(|p| p.id == pause_id)
                        .ok_or_else(|| format!("Paused request `{pause_id}` not found."))?;
                    BreakpointResolution::Forward {
                        method: orig.method,
                        path: orig.path,
                        query: orig.query,
                        headers: orig.headers,
                        body: args
                            .get("body")
                            .and_then(Value::as_str)
                            .map(ToOwned::to_owned)
                            .unwrap_or(orig.body),
                    }
                }
                "mock_response" => BreakpointResolution::MockResponse {
                    status: args.get("status").and_then(Value::as_u64).unwrap_or(200) as u16,
                    headers: vec![("content-type".to_owned(), "application/json".to_owned())],
                    body: args
                        .get("body")
                        .and_then(Value::as_str)
                        .unwrap_or("{\"ok\":true}")
                        .to_owned(),
                },
                "abort" => BreakpointResolution::Abort {
                    status: args.get("status").and_then(Value::as_u64).unwrap_or(502) as u16,
                    message: args
                        .get("message")
                        .and_then(Value::as_str)
                        .unwrap_or("Aborted via Telpora MCP")
                        .to_owned(),
                },
                other => return Err(format!("Unsupported action `{other}`")),
            };
            let ok = client.breakpoints_resolve(pause_id, resolution).await?;
            Ok(json!({ "resolved": ok }))
        }
        "mocks_list" => {
            let client = DaemonClient::connect_or_start().await?;
            let mocks = client.mocks_list().await?;
            Ok(json!({ "mocks": mocks }))
        }
        "mock_upsert" => {
            let path_pattern = args
                .get("path_pattern")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `path_pattern`.".to_owned())?
                .to_owned();
            let method = args.get("method").and_then(Value::as_str).map(ToOwned::to_owned);
            let rule = MockRule {
                id: args.get("id").and_then(Value::as_str).unwrap_or("").to_owned(),
                name: args
                    .get("name")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("Mock {} {path_pattern}", method.as_deref().unwrap_or("ANY"))),
                enabled: args.get("enabled").and_then(Value::as_bool).unwrap_or(true),
                method,
                path_pattern,
                tunnel_key: args.get("tunnel_key").and_then(Value::as_str).map(ToOwned::to_owned),
                status: args.get("status").and_then(Value::as_u64).unwrap_or(200) as u16,
                headers: vec![("content-type".to_owned(), "application/json".to_owned())],
                body: args
                    .get("body")
                    .and_then(Value::as_str)
                    .unwrap_or("{\"mocked\":true}")
                    .to_owned(),
                delay_ms: args.get("delay_ms").and_then(Value::as_u64).unwrap_or(0),
            };
            let client = DaemonClient::connect_or_start().await?;
            let saved = client.mocks_upsert(&rule).await?;
            Ok(serde_json::to_value(saved).unwrap_or(Value::Null))
        }
        "mock_delete" => {
            let id = args
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `id`.".to_owned())?;
            let client = DaemonClient::connect_or_start().await?;
            let ok = client.mocks_delete(id).await?;
            Ok(json!({ "deleted": ok }))
        }
        "inbox_list" => {
            let api = cloud_api()?;
            let sub_id = args.get("subdomain_id").and_then(Value::as_i64);
            let status = args.get("status").and_then(Value::as_str);
            api.list_inbox(sub_id, status).await
        }
        "inbox_replay" => {
            let id = args
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing `id`.".to_owned())?;
            let api = cloud_api()?;
            api.replay_inbox_delivery(id).await
        }
        other => Err(format!("Unknown Telpora MCP tool `{other}`")),
    }
}
