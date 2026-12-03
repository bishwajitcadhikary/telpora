use std::sync::Arc;

use telpora_edge::{EdgeConfig, HttpControlPlaneClient, PROTOCOL_VERSION, serve};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let json_logs = std::env::var("LOG_FORMAT")
        .ok()
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("json"));
    if json_logs {
        tracing_subscriber::fmt().json().with_env_filter(filter).init();
    } else {
        tracing_subscriber::fmt().with_env_filter(filter).init();
    }

    let control_url = std::env::var("TELPORA_CONTROL_URL").unwrap_or_else(|_| "http://127.0.0.1:8000".to_owned());
    let internal_secret = std::env::var("TELPORA_EDGE_SECRET").unwrap_or_default();
    let config = EdgeConfig::from_env("0.0.0.0")?;

    let control_plane = Arc::new(HttpControlPlaneClient::new(control_url, internal_secret));
    let (bound_addr, hub, handle) = serve(config.clone(), control_plane).await?;

    tracing::info!(
        node_id = %config.node_id,
        region = %config.region,
        listen_addr = %bound_addr,
        protocol_version = PROTOCOL_VERSION,
        "telpora-edge standalone gateway listening"
    );

    tokio::select! {
        res = handle => {
            if let Ok(Err(err)) = res {
                tracing::error!(error = %err, "telpora-edge stopped with error");
            }
        }
        _ = shutdown_signal() => {
            tracing::info!(node_id = %config.node_id, "draining active tunnels before shutdown");
            hub.drain_all("Edge node is draining for maintenance; reconnecting...".to_owned()).await;
            tracing::info!(node_id = %config.node_id, "telpora-edge shutdown complete");
        }
    }

    Ok(())
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut sigterm =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM handler");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {},
            _ = sigterm.recv() => {},
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
