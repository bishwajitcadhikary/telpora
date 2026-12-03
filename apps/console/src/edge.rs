use std::net::SocketAddr;
use std::sync::Arc;

use async_trait::async_trait;
use telpora_edge::EdgeError;
use telpora_edge::config::EdgeConfig;
use telpora_edge::control_client::{
    AuthSessionRequest, ControlPlaneClient, RejectPayload, SessionDisconnectReport, SessionGrant, SessionUsageDelta,
};

use crate::actions::tunnels;
use crate::config::Telpora;

#[derive(Debug, Default)]
pub struct EmbeddedControlPlaneClient;

#[async_trait]
impl ControlPlaneClient for EmbeddedControlPlaneClient {
    fn mode_name(&self) -> &'static str {
        "embedded"
    }

    async fn authenticate_session(&self, request: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        tunnels::authenticate_session(request).await
    }

    async fn report_session_closed(&self, report: SessionDisconnectReport) -> Result<(), EdgeError> {
        tunnels::report_session_closed(report)
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))
    }

    async fn report_usage_batch(&self, deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError> {
        tunnels::report_usage_batch(deltas)
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))
    }

    async fn fetch_custom_error_page(&self, host: &str) -> Result<Option<String>, EdgeError> {
        crate::actions::domains::lookup_offline_error_page(host)
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))
    }

    async fn create_edge_otp_challenge(
        &self,
        tunnel_session_id: &str,
        host: &str,
        email: &str,
        scheme: &str,
        redirect_path: &str,
    ) -> Result<(), String> {
        match crate::actions::edge_security::send_otp_challenge(tunnel_session_id, host, email, scheme, redirect_path)
            .await
        {
            Ok(Ok(())) => Ok(()),
            Ok(Err(err)) => Err(err.message().to_owned()),
            Err(err) => Err(err.to_string()),
        }
    }

    async fn verify_edge_otp_challenge(
        &self,
        tunnel_session_id: &str,
        email: Option<&str>,
        code: Option<&str>,
        magic_token: Option<&str>,
    ) -> Result<String, String> {
        match crate::actions::edge_security::verify_otp_challenge(tunnel_session_id, email, code, magic_token).await {
            Ok(Ok(verified_email)) => Ok(verified_email),
            Ok(Err(err)) => Err(err.message().to_owned()),
            Err(err) => Err(err.to_string()),
        }
    }

    async fn fetch_ip_preset(&self, slug: &str) -> Result<Vec<String>, EdgeError> {
        crate::actions::edge_security::lookup_ip_preset(slug)
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))
    }

    async fn capture_offline_webhook(
        &self,
        payload: telpora_edge::OfflineWebhookPayload,
    ) -> Result<telpora_edge::OfflineCaptureResult, EdgeError> {
        match crate::actions::webhook_inbox::capture_offline_webhook(
            &payload.host,
            &payload.method,
            &payload.path,
            payload.query_string.as_deref(),
            &payload.headers,
            payload.body,
            &payload.source_ip,
        )
        .await
        {
            Ok(crate::actions::webhook_inbox::CaptureOutcome::Queued { delivery_id }) => {
                Ok(telpora_edge::OfflineCaptureResult::Queued { delivery_id })
            }
            Ok(crate::actions::webhook_inbox::CaptureOutcome::PayloadTooLarge { .. }) => {
                Ok(telpora_edge::OfflineCaptureResult::PayloadTooLarge)
            }
            Ok(crate::actions::webhook_inbox::CaptureOutcome::NotEnabled) => {
                Ok(telpora_edge::OfflineCaptureResult::NotEnabled)
            }
            Err(err) => Err(EdgeError::ControlPlane(err.to_string())),
        }
    }
}

pub fn spawn_embedded_edge() -> laravel::Result<()> {
    let telpora = Telpora::current();
    if !telpora.embedded_edge {
        return Ok(());
    }

    if std::env::var("APP_ENV").ok().as_deref() == Some("testing") {
        return Ok(());
    }

    let is_serving = std::env::args().nth(1).is_none_or(|arg| arg == "serve");
    if !is_serving {
        return Ok(());
    }

    let listen_addr: SocketAddr = telpora
        .edge_addr
        .parse()
        .unwrap_or_else(|_| SocketAddr::from(([127, 0, 0, 1], 8080)));

    let use_https = !telpora.tunnel_domain.ends_with(".localhost")
        && telpora.tunnel_domain != "localhost"
        && !telpora.tunnel_domain.starts_with("127.0.0.1");

    let mut config = EdgeConfig::from_env("127.0.0.1").unwrap_or_default();
    config.listen_addr = listen_addr;
    config.node_id = telpora.edge_node_id;
    config.region = telpora.edge_region;
    config.app_host = telpora.app_host;
    config.tunnel_domain = telpora.tunnel_domain;
    config.public_scheme = if use_https { "https" } else { "http" }.to_owned();
    config.public_port = if use_https { None } else { Some(listen_addr.port()) };
    if !telpora.edge_secret.is_empty() {
        config.interstitial_secret = telpora.edge_secret;
    }

    let client = Arc::new(EmbeddedControlPlaneClient);

    tokio::spawn(async move {
        match telpora_edge::serve(config, client).await {
            Ok((bound_addr, hub, handle)) => {
                crate::actions::edge_commands::register_embedded_hub(hub);
                tracing::info!(addr = %bound_addr, "embedded telpora-edge listening");
                if let Ok(Err(err)) = handle.await {
                    tracing::error!(error = %err, "embedded telpora-edge exited with error");
                }
            }
            Err(err) => {
                tracing::error!(error = %err, "embedded telpora-edge failed to bind");
            }
        }
    });

    Ok(())
}
