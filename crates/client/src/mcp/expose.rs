use std::collections::HashMap;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};
use tokio::sync::{Mutex, oneshot};

use crate::daemon::client::DaemonClient;
use crate::tunnel::manager::StartHttpTunnelRequest;

struct StdioBridgeState {
    stdin: Mutex<ChildStdin>,
    pending: Mutex<HashMap<String, oneshot::Sender<Value>>>,
}

fn id_key(id: &Value) -> String {
    match id {
        Value::String(s) => format!("s:{s}"),
        Value::Number(n) => format!("n:{n}"),
        other => other.to_string(),
    }
}

pub struct McpExposeOptions {
    pub command: Vec<String>,
    pub subdomain: Option<String>,
    pub region: Option<String>,
    pub bearer_token: Option<String>,
}

async fn bridge_post_mcp(State(state): State<Arc<StdioBridgeState>>, Json(payload): Json<Value>) -> impl IntoResponse {
    let maybe_id = payload.get("id").cloned();
    let rx_opt = if let Some(ref id) = maybe_id {
        let (tx, rx) = oneshot::channel();
        state.pending.lock().await.insert(id_key(id), tx);
        Some((id_key(id), rx))
    } else {
        None
    };

    let line = match serde_json::to_string(&payload) {
        Ok(s) => format!("{s}\n"),
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("Invalid JSON-RPC payload: {err}") })),
            )
                .into_response();
        }
    };

    {
        let mut stdin = state.stdin.lock().await;
        if let Err(err) = stdin.write_all(line.as_bytes()).await {
            if let Some((k, _)) = rx_opt {
                state.pending.lock().await.remove(&k);
            }
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": format!("Failed writing to stdio MCP child: {err}") })),
            )
                .into_response();
        }
        let _ = stdin.flush().await;
    }

    let Some((key, rx)) = rx_opt else {
        return StatusCode::ACCEPTED.into_response();
    };

    match tokio::time::timeout(Duration::from_secs(60), rx).await {
        Ok(Ok(reply)) => (StatusCode::OK, Json(reply)).into_response(),
        Ok(Err(_)) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": "Stdio MCP child exited before responding" })),
        )
            .into_response(),
        Err(_) => {
            state.pending.lock().await.remove(&key);
            (
                StatusCode::GATEWAY_TIMEOUT,
                Json(json!({ "error": "Timed out waiting for stdio MCP response (60s)" })),
            )
                .into_response()
        }
    }
}

/// Spawn a local stdio MCP server, bridge it to an ephemeral HTTP endpoint (`POST /mcp`),
/// and publish it over HTTPS through the unified Telpora daemon.
pub async fn run_mcp_expose(opts: McpExposeOptions) -> Result<(), String> {
    let Some((program, args)) = opts.command.split_first() else {
        return Err(
            "Provide a stdio MCP command after `--` (e.g. `telpora mcp-expose -- node dist/mcp.js`).".to_owned(),
        );
    };

    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Failed spawning stdio MCP server `{program}`: {e}"))?;

    let child_stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed capturing stdio MCP child stdin.".to_owned())?;
    let child_stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed capturing stdio MCP child stdout.".to_owned())?;

    let bridge = Arc::new(StdioBridgeState {
        stdin: Mutex::new(child_stdin),
        pending: Mutex::new(HashMap::new()),
    });

    // Background reader routing stdout JSON-RPC responses back to awaiting HTTP callers.
    let reader_state = Arc::clone(&bridge);
    let reader_task = tokio::spawn(async move {
        let mut lines = BufReader::new(child_stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(val) = serde_json::from_str::<Value>(trimmed)
                && let Some(id) = val.get("id")
                && let Some(tx) = reader_state.pending.lock().await.remove(&id_key(id))
            {
                let _ = tx.send(val);
            }
        }
    });

    let app = Router::new()
        .route("/mcp", post(bridge_post_mcp))
        .route(
            "/health",
            get(|| async { Json(json!({ "ok": true, "bridge": "telpora-mcp-expose" })) }),
        )
        .with_state(Arc::clone(&bridge));

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed binding local MCP bridge port: {e}"))?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    let (shutdown_tx, mut shutdown_rx) = tokio::sync::watch::channel(false);
    let server_task = tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.changed().await;
            })
            .await;
    });

    let daemon = DaemonClient::connect_or_start().await?;
    let req = StartHttpTunnelRequest {
        name: Some(format!("mcp:{program}")),
        target: format!("http://{addr}"),
        subdomain: opts.subdomain,
        region: opts.region,
        bearer_token: opts.bearer_token.clone(),
        prevent_cors: true,
        ..StartHttpTunnelRequest::default()
    };
    let snap = daemon.tunnels_start_http(&req).await?;
    let public_base = snap.public_urls.first().cloned().unwrap_or_default();

    println!("Telpora MCP Bridge active!");
    println!("  Local bridge : http://{addr}/mcp");
    if !public_base.is_empty() {
        println!("  Public MCP   : {}/mcp", public_base.trim_end_matches('/'));
    }
    if opts.bearer_token.is_some() {
        println!("  Auth         : Authorization: Bearer <configured>");
    }
    println!("Press Ctrl+C to stop the bridge and tunnel.");

    let _ = tokio::signal::ctrl_c().await;
    let _ = daemon.tunnels_stop(&snap.id).await;
    let _ = shutdown_tx.send(true);
    let _ = child.kill().await;
    reader_task.abort();
    let _ = server_task.await;
    Ok(())
}
