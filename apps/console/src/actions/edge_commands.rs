use std::sync::{Arc, OnceLock};

use telpora_edge::SessionHub;
use telpora_edge::pubsub::{ALL_EDGES_CHANNEL, EdgeCommand, apply_edge_command, node_channel};

static EMBEDDED_HUB: OnceLock<Arc<SessionHub>> = OnceLock::new();

pub fn register_embedded_hub(hub: Arc<SessionHub>) {
    let _ = EMBEDDED_HUB.set(hub);
}

pub async fn publish_force_disconnect(edge_node_id: &str, session_id: &str, reason: &str) -> laravel::Result<()> {
    let cmd = EdgeCommand::ForceDisconnect {
        session_id: session_id.to_owned(),
        reason: reason.to_owned(),
    };

    if let Some(hub) = EMBEDDED_HUB.get()
        && hub.config.node_id == edge_node_id
    {
        apply_edge_command(hub, cmd.clone()).await;
    }

    publish_redis_command(&node_channel(edge_node_id), &cmd).await;
    Ok(())
}

pub async fn publish_suspend_workspace(workspace_id: i64) -> laravel::Result<()> {
    let cmd = EdgeCommand::SuspendWorkspace { workspace_id };

    if let Some(hub) = EMBEDDED_HUB.get() {
        apply_edge_command(hub, cmd.clone()).await;
    }

    publish_redis_command(ALL_EDGES_CHANNEL, &cmd).await;
    Ok(())
}

async fn publish_redis_command(channel: &str, cmd: &EdgeCommand) {
    let Ok(redis_url) = std::env::var("REDIS_URL") else {
        return;
    };
    if redis_url.trim().is_empty() {
        return;
    }
    let Ok(payload) = serde_json::to_string(cmd) else {
        return;
    };

    if let Ok(client) = redis::Client::open(redis_url.trim())
        && let Ok(mut conn) = client.get_multiplexed_async_connection().await
    {
        let _: Result<i64, _> = redis::cmd("PUBLISH")
            .arg(channel)
            .arg(payload)
            .query_async(&mut conn)
            .await;
    }
}
