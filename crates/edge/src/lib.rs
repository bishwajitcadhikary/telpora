pub mod config;
pub mod control_client;
pub mod http_util;
pub mod hub;
pub mod ingress;
pub mod interstitial;
pub mod offline_inbox;
pub mod policy;
pub mod pubsub;
pub mod tcp;

use std::net::SocketAddr;
use std::sync::Arc;

pub use config::EdgeConfig;
pub use control_client::{
    AuthSessionRequest, ControlPlaneClient, HttpControlPlaneClient, OfflineCaptureResult, OfflineWebhookPayload,
    RejectPayload, SessionDisconnectReport, SessionGrant, SessionUsageDelta,
};
pub use hub::SessionHub;
pub use telpora_protocol::PROTOCOL_VERSION;
use thiserror::Error;
use tokio::net::TcpListener;

#[derive(Debug, Error)]
pub enum EdgeError {
    #[error("edge bootstrap error: {0}")]
    Bootstrap(String),
    #[error("control plane communication error: {0}")]
    ControlPlane(String),
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
}

pub async fn health_check(config: &EdgeConfig) -> Result<(), EdgeError> {
    if config.tunnel_domain.trim().is_empty() {
        return Err(EdgeError::Bootstrap("tunnel_domain must not be empty".to_owned()));
    }

    Ok(())
}

/// Bind and serve `telpora-edge` (used in both embedded and standalone modes).
pub async fn serve(
    config: EdgeConfig,
    control_plane: Arc<dyn ControlPlaneClient>,
) -> Result<
    (
        SocketAddr,
        Arc<SessionHub>,
        tokio::task::JoinHandle<Result<(), EdgeError>>,
    ),
    EdgeError,
> {
    health_check(&config).await?;
    let listener = TcpListener::bind(config.listen_addr).await?;
    let local_addr = listener.local_addr()?;

    let mut effective_config = config;
    effective_config.listen_addr = local_addr;

    let redis_url_for_pubsub = effective_config
        .redis_url
        .clone()
        .or_else(|| std::env::var("REDIS_URL").ok())
        .filter(|v| !v.trim().is_empty());
    let hub = SessionHub::new(effective_config, control_plane);
    if let Some(redis_url) = redis_url_for_pubsub {
        pubsub::spawn_command_subscriber(Arc::clone(&hub), redis_url.trim().to_owned());
    }
    let app = ingress::router(Arc::clone(&hub));

    let handle = tokio::spawn(async move {
        axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
            .await
            .map_err(EdgeError::Io)
    });

    Ok((local_addr, hub, handle))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn default_config_passes_health_check() {
        let config = EdgeConfig::default();
        assert_eq!(PROTOCOL_VERSION, 1);
        assert!(health_check(&config).await.is_ok());
    }

    #[tokio::test]
    async fn empty_tunnel_domain_fails_health_check() {
        let config = EdgeConfig {
            tunnel_domain: String::new(),
            ..EdgeConfig::default()
        };
        assert!(health_check(&config).await.is_err());
    }
}
