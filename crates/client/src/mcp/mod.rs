pub mod client_configs;
pub mod expose;
pub mod resources;
pub mod tools;

use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::post;
use axum::{Json, Router};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

const PROTOCOL_VERSION: &str = "2025-03-26";

#[derive(Debug, Clone, Default)]
pub struct McpServerOptions {
    pub read_only: bool,
    pub include_secrets: bool,
}

fn ok_rpc(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn err_rpc(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message.into()
        }
    })
}

pub async fn handle_rpc_message(msg: &Value, opts: &McpServerOptions) -> Option<Value> {
    let method = msg.get("method").and_then(Value::as_str)?;
    // Notifications (no `id`) require no response.
    let id = msg.get("id")?.clone();
    let params = msg.get("params").cloned().unwrap_or_else(|| json!({}));

    let response = match method {
        "initialize" => ok_rpc(
            id,
            json!({
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {
                    "tools": { "listChanged": false },
                    "resources": { "subscribe": false, "listChanged": false },
                    "prompts": { "listChanged": false }
                },
                "serverInfo": {
                    "name": "telpora-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
        ),
        "ping" => ok_rpc(id, json!({})),
        "tools/list" => ok_rpc(id, tools::list_tools(opts.read_only)),
        "tools/call" => {
            let Some(name) = params.get("name").and_then(Value::as_str) else {
                return Some(err_rpc(id, -32602, "Missing `params.name`"));
            };
            let tool_args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match tools::execute_tool(name, &tool_args, opts.read_only, opts.include_secrets).await {
                Ok(result) => ok_rpc(
                    id,
                    json!({
                        "content": [
                            {
                                "type": "text",
                                "text": serde_json::to_string_pretty(&result).unwrap_or_else(|_| "{}".to_owned())
                            }
                        ],
                        "isError": false
                    }),
                ),
                Err(err) => ok_rpc(
                    id,
                    json!({
                        "content": [
                            {
                                "type": "text",
                                "text": err
                            }
                        ],
                        "isError": true
                    }),
                ),
            }
        }
        "resources/list" => ok_rpc(id, resources::list_resources()),
        "resources/read" => {
            let Some(uri) = params.get("uri").and_then(Value::as_str) else {
                return Some(err_rpc(id, -32602, "Missing `params.uri`"));
            };
            match resources::read_resource(uri, opts.include_secrets).await {
                Ok(res) => ok_rpc(id, res),
                Err(err) => err_rpc(id, -32602, err),
            }
        }
        "prompts/list" => ok_rpc(id, resources::list_prompts()),
        "prompts/get" => {
            let Some(name) = params.get("name").and_then(Value::as_str) else {
                return Some(err_rpc(id, -32602, "Missing `params.name`"));
            };
            let prompt_args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match resources::get_prompt(name, &prompt_args) {
                Ok(res) => ok_rpc(id, res),
                Err(err) => err_rpc(id, -32602, err),
            }
        }
        other => err_rpc(id, -32601, format!("Method not found: `{other}`")),
    };

    Some(response)
}

/// Run the local MCP JSON-RPC 2.0 server over stdin/stdout (standard MCP stdio transport).
pub async fn run_stdio_server(opts: McpServerOptions) -> Result<(), String> {
    let stdin = tokio::io::stdin();
    let mut stdout = tokio::io::stdout();
    let mut lines = BufReader::new(stdin).lines();

    while let Ok(Some(line)) = lines.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parsed = match serde_json::from_str::<Value>(trimmed) {
            Ok(v) => v,
            Err(err) => {
                let err_resp = err_rpc(Value::Null, -32700, format!("Parse error: {err}"));
                let out = format!("{}\n", serde_json::to_string(&err_resp).unwrap_or_default());
                let _ = stdout.write_all(out.as_bytes()).await;
                let _ = stdout.flush().await;
                continue;
            }
        };

        if let Some(reply) = handle_rpc_message(&parsed, &opts).await {
            let out = format!("{}\n", serde_json::to_string(&reply).unwrap_or_default());
            stdout
                .write_all(out.as_bytes())
                .await
                .map_err(|e| format!("stdout write failed: {e}"))?;
            stdout.flush().await.map_err(|e| format!("stdout flush failed: {e}"))?;
        }
    }
    Ok(())
}

async fn http_mcp_handler(State(opts): State<Arc<McpServerOptions>>, Json(payload): Json<Value>) -> impl IntoResponse {
    match handle_rpc_message(&payload, &opts).await {
        Some(reply) => (StatusCode::OK, Json(reply)).into_response(),
        None => StatusCode::ACCEPTED.into_response(),
    }
}

/// Run the local MCP JSON-RPC 2.0 server over Streamable HTTP (`POST /mcp`).
pub async fn run_http_server(bind_addr: &str, opts: McpServerOptions) -> Result<(), String> {
    let state = Arc::new(opts);
    let app = Router::new().route("/mcp", post(http_mcp_handler)).with_state(state);

    let listener = tokio::net::TcpListener::bind(bind_addr)
        .await
        .map_err(|e| format!("Failed binding MCP HTTP server on {bind_addr}: {e}"))?;
    eprintln!("Telpora MCP HTTP server listening on http://{bind_addr}/mcp");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .map_err(|e| format!("MCP HTTP server error: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn mcp_initialize_lists_tools_and_enforces_read_only() {
        let ro_opts = McpServerOptions {
            read_only: true,
            include_secrets: false,
        };
        let init = handle_rpc_message(
            &json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }),
            &ro_opts,
        )
        .await
        .expect("init reply");
        assert_eq!(init["result"]["serverInfo"]["name"], "telpora-mcp");

        let tools_reply = handle_rpc_message(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }), &ro_opts)
            .await
            .expect("tools reply");
        let tools_arr = tools_reply["result"]["tools"].as_array().expect("tools array");
        assert!(tools_arr.iter().any(|t| t["name"] == "tunnels_list"));
        assert!(!tools_arr.iter().any(|t| t["name"] == "tunnel_stop"));

        let blocked = handle_rpc_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": { "name": "tunnel_stop", "arguments": { "all": true } }
            }),
            &ro_opts,
        )
        .await
        .expect("blocked reply");
        assert_eq!(blocked["result"]["isError"], true);
        assert!(
            blocked["result"]["content"][0]["text"]
                .as_str()
                .unwrap_or("")
                .contains("--read-only")
        );
    }
}
