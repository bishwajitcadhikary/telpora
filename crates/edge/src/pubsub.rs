use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use telpora_protocol::control::DisconnectCode;
use tracing::{info, warn};

use crate::hub::SessionHub;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EdgeCommand {
    ForceDisconnect { session_id: String, reason: String },
    SuspendWorkspace { workspace_id: i64 },
    ReloadSettings,
    ReloadBlockedSubdomains,
}

pub fn node_channel(node_id: &str) -> String {
    format!("telpora:cmd:edge:{node_id}")
}

pub const ALL_EDGES_CHANNEL: &str = "telpora:cmd:edge:all";

pub async fn apply_edge_command(hub: &Arc<SessionHub>, cmd: EdgeCommand) {
    match cmd {
        EdgeCommand::ForceDisconnect { session_id, reason } => {
            info!(%session_id, %reason, "applying EdgeCommand::ForceDisconnect");
            hub.force_disconnect(
                &session_id,
                DisconnectCode::AdminForceDisconnect,
                if reason.trim().is_empty() {
                    "Disconnected by administrator.".to_owned()
                } else {
                    reason
                },
            )
            .await;
        }
        EdgeCommand::SuspendWorkspace { workspace_id } => {
            info!(workspace_id, "applying EdgeCommand::SuspendWorkspace");
            hub.force_disconnect_workspace(
                workspace_id,
                DisconnectCode::AccountSuspended,
                "Workspace has been suspended by an administrator.".to_owned(),
            )
            .await;
        }
        EdgeCommand::ReloadSettings | EdgeCommand::ReloadBlockedSubdomains => {
            info!(?cmd, "received edge reload command");
        }
    }
}

pub fn spawn_command_subscriber(hub: Arc<SessionHub>, redis_url: String) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let node_ch = node_channel(&hub.config.node_id);
        loop {
            match redis::Client::open(redis_url.as_str()) {
                Ok(client) => match client.get_async_pubsub().await {
                    Ok(mut pubsub) => {
                        if let Err(err) = pubsub.subscribe(&node_ch).await {
                            warn!(error = %err, channel = %node_ch, "edge pubsub subscribe failed");
                            tokio::time::sleep(Duration::from_secs(2)).await;
                            continue;
                        }
                        if let Err(err) = pubsub.subscribe(ALL_EDGES_CHANNEL).await {
                            warn!(error = %err, channel = ALL_EDGES_CHANNEL, "edge pubsub subscribe failed");
                            tokio::time::sleep(Duration::from_secs(2)).await;
                            continue;
                        }

                        info!(node_channel = %node_ch, "edge Redis Pub/Sub command subscriber active");
                        let mut stream = pubsub.on_message();
                        while let Some(msg) = stream.next().await {
                            if let Ok(payload) = msg.get_payload::<String>() {
                                match serde_json::from_str::<EdgeCommand>(&payload) {
                                    Ok(cmd) => apply_edge_command(&hub, cmd).await,
                                    Err(err) => {
                                        warn!(error = %err, "ignoring invalid EdgeCommand JSON payload");
                                    }
                                }
                            }
                        }
                    }
                    Err(err) => {
                        warn!(error = %err, "edge Redis Pub/Sub connection failed; retrying");
                    }
                },
                Err(err) => {
                    warn!(error = %err, "invalid Redis URL for edge command subscriber");
                    return;
                }
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    })
}
