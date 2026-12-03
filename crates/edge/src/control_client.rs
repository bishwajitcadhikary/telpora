use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use telpora_protocol::control::{AssignedTunnel, RejectCode, TunnelSpec};

use crate::EdgeError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthSessionRequest {
    pub bearer_token: String,
    pub client_version: String,
    pub client_ip: String,
    pub edge_node_id: String,
    pub region: String,
    #[serde(default)]
    pub resume_session_id: Option<String>,
    pub tunnels: Vec<TunnelSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionGrant {
    pub session_id: String,
    pub workspace_id: i64,
    pub user_id: i64,
    pub tunnels: Vec<AssignedTunnel>,
    pub max_session_seconds: Option<u64>,
    pub grace_hold_seconds: u32,
    pub motd: Option<String>,
    pub skip_interstitial: bool,
    #[serde(default)]
    pub requests_per_minute: Option<u32>,
    #[serde(default)]
    pub max_payload_bytes: Option<u64>,
    #[serde(default)]
    pub inbox_replays: Vec<(String, u32)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OfflineWebhookPayload {
    pub host: String,
    pub method: String,
    pub path: String,
    pub query_string: Option<String>,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    pub source_ip: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum OfflineCaptureResult {
    Queued { delivery_id: String },
    NotEnabled,
    PayloadTooLarge,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RejectPayload {
    pub code: RejectCode,
    pub message: String,
    pub retry_after_seconds: Option<u64>,
    pub upgrade_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionDisconnectReport {
    pub session_id: String,
    pub bytes_in: u64,
    pub bytes_out: u64,
    pub request_count: u64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionUsageDelta {
    pub session_id: String,
    pub bytes_in: u64,
    pub bytes_out: u64,
    pub request_count: u64,
}

#[async_trait]
pub trait ControlPlaneClient: Send + Sync {
    fn mode_name(&self) -> &'static str;

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload>;

    async fn report_session_closed(&self, report: SessionDisconnectReport) -> Result<(), EdgeError>;

    async fn report_usage_batch(&self, deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError>;

    async fn fetch_custom_error_page(&self, _host: &str) -> Result<Option<String>, EdgeError> {
        Ok(None)
    }

    async fn create_edge_otp_challenge(
        &self,
        _tunnel_session_id: &str,
        _host: &str,
        _email: &str,
        _scheme: &str,
        _redirect_path: &str,
    ) -> Result<(), String> {
        Err("Email OTP is not configured on this control plane.".to_owned())
    }

    async fn verify_edge_otp_challenge(
        &self,
        _tunnel_session_id: &str,
        _email: Option<&str>,
        _code: Option<&str>,
        _magic_token: Option<&str>,
    ) -> Result<String, String> {
        Err("Email OTP is not configured on this control plane.".to_owned())
    }

    async fn fetch_ip_preset(&self, _slug: &str) -> Result<Vec<String>, EdgeError> {
        Ok(Vec::new())
    }

    async fn capture_offline_webhook(
        &self,
        _payload: OfflineWebhookPayload,
    ) -> Result<OfflineCaptureResult, EdgeError> {
        Ok(OfflineCaptureResult::NotEnabled)
    }
}

/// Standalone HTTP ControlPlaneClient calling `/internal/v1/*` with `X-Telpora-Internal-Secret`.
pub struct HttpControlPlaneClient {
    base_url: String,
    internal_secret: String,
    http: reqwest::Client,
}

impl HttpControlPlaneClient {
    pub fn new(base_url: impl Into<String>, internal_secret: impl Into<String>) -> Self {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .connect_timeout(std::time::Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            base_url: base_url.into().trim_end_matches('/').to_owned(),
            internal_secret: internal_secret.into(),
            http,
        }
    }
}

#[async_trait]
impl ControlPlaneClient for HttpControlPlaneClient {
    fn mode_name(&self) -> &'static str {
        "standalone-http"
    }

    async fn authenticate_session(&self, req: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
        let resp = self
            .http
            .post(format!("{}/internal/v1/sessions/authenticate", self.base_url))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .json(&req)
            .send()
            .await
            .map_err(|err| RejectPayload {
                code: RejectCode::InternalError,
                message: format!("control plane unreachable: {err}"),
                retry_after_seconds: Some(5),
                upgrade_url: None,
            })?;

        if resp.status().is_success() {
            resp.json::<SessionGrant>().await.map_err(|err| RejectPayload {
                code: RejectCode::InternalError,
                message: format!("invalid control plane grant: {err}"),
                retry_after_seconds: None,
                upgrade_url: None,
            })
        } else {
            Err(resp.json::<RejectPayload>().await.unwrap_or(RejectPayload {
                code: RejectCode::InvalidToken,
                message: "Session authentication rejected.".to_owned(),
                retry_after_seconds: None,
                upgrade_url: None,
            }))
        }
    }

    async fn report_session_closed(&self, report: SessionDisconnectReport) -> Result<(), EdgeError> {
        let session_id = report.session_id.clone();
        let resp = self
            .http
            .post(format!(
                "{}/internal/v1/sessions/{session_id}/disconnect",
                self.base_url
            ))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .json(&report)
            .send()
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))?;

        if !resp.status().is_success() {
            return Err(EdgeError::ControlPlane(format!(
                "disconnect report returned HTTP {}",
                resp.status().as_u16()
            )));
        }

        Ok(())
    }

    async fn report_usage_batch(&self, deltas: Vec<SessionUsageDelta>) -> Result<Vec<i64>, EdgeError> {
        if deltas.is_empty() {
            return Ok(Vec::new());
        }

        #[derive(Deserialize)]
        struct FlushResponse {
            #[serde(default)]
            exceeded_workspace_ids: Vec<i64>,
        }

        let resp = self
            .http
            .post(format!("{}/internal/v1/usage/flush", self.base_url))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .json(&serde_json::json!({ "deltas": deltas }))
            .send()
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))?;

        if resp.status().is_success() {
            let parsed = resp.json::<FlushResponse>().await.unwrap_or(FlushResponse {
                exceeded_workspace_ids: Vec::new(),
            });
            Ok(parsed.exceeded_workspace_ids)
        } else {
            Err(EdgeError::ControlPlane(format!(
                "usage flush returned HTTP {}",
                resp.status().as_u16()
            )))
        }
    }

    async fn fetch_custom_error_page(&self, host: &str) -> Result<Option<String>, EdgeError> {
        #[derive(Deserialize)]
        struct ErrorPageResponse {
            html: String,
        }

        let resp = self
            .http
            .get(format!("{}/internal/v1/domains/error-page", self.base_url))
            .query(&[("host", host)])
            .header("x-telpora-internal-secret", &self.internal_secret)
            .send()
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))?;

        if resp.status().is_success() {
            Ok(resp.json::<ErrorPageResponse>().await.ok().map(|r| r.html))
        } else {
            Ok(None)
        }
    }

    async fn create_edge_otp_challenge(
        &self,
        tunnel_session_id: &str,
        host: &str,
        email: &str,
        scheme: &str,
        redirect_path: &str,
    ) -> Result<(), String> {
        let resp = self
            .http
            .post(format!("{}/internal/v1/edge-otp/send", self.base_url))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .json(&serde_json::json!({
                "tunnel_session_id": tunnel_session_id,
                "host": host,
                "email": email,
                "scheme": scheme,
                "redirect_path": redirect_path,
            }))
            .send()
            .await
            .map_err(|err| err.to_string())?;

        if resp.status().is_success() {
            Ok(())
        } else {
            let body = resp.json::<serde_json::Value>().await.unwrap_or_default();
            Err(body["error"]
                .as_str()
                .unwrap_or("Failed sending verification email.")
                .to_owned())
        }
    }

    async fn verify_edge_otp_challenge(
        &self,
        tunnel_session_id: &str,
        email: Option<&str>,
        code: Option<&str>,
        magic_token: Option<&str>,
    ) -> Result<String, String> {
        let resp = self
            .http
            .post(format!("{}/internal/v1/edge-otp/verify", self.base_url))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .json(&serde_json::json!({
                "tunnel_session_id": tunnel_session_id,
                "email": email,
                "code": code,
                "magic_token": magic_token,
            }))
            .send()
            .await
            .map_err(|err| err.to_string())?;

        if resp.status().is_success() {
            let body = resp.json::<serde_json::Value>().await.unwrap_or_default();
            body["email"]
                .as_str()
                .map(ToOwned::to_owned)
                .ok_or_else(|| "Invalid verification response.".to_owned())
        } else {
            let body = resp.json::<serde_json::Value>().await.unwrap_or_default();
            Err(body["error"].as_str().unwrap_or("Verification failed.").to_owned())
        }
    }

    async fn fetch_ip_preset(&self, slug: &str) -> Result<Vec<String>, EdgeError> {
        #[derive(Deserialize)]
        struct PresetResp {
            #[serde(default)]
            cidrs: Vec<String>,
        }

        let resp = self
            .http
            .get(format!("{}/internal/v1/ip-presets/{slug}", self.base_url))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .send()
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))?;

        if resp.status().is_success() {
            Ok(resp.json::<PresetResp>().await.map(|r| r.cidrs).unwrap_or_default())
        } else {
            Ok(Vec::new())
        }
    }

    async fn capture_offline_webhook(&self, payload: OfflineWebhookPayload) -> Result<OfflineCaptureResult, EdgeError> {
        let resp = self
            .http
            .post(format!("{}/internal/v1/inbox/capture", self.base_url))
            .header("x-telpora-internal-secret", &self.internal_secret)
            .json(&payload)
            .send()
            .await
            .map_err(|err| EdgeError::ControlPlane(err.to_string()))?;

        if resp.status().is_success() {
            resp.json::<OfflineCaptureResult>()
                .await
                .map_err(|err| EdgeError::ControlPlane(err.to_string()))
        } else if resp.status() == reqwest::StatusCode::PAYLOAD_TOO_LARGE {
            Ok(OfflineCaptureResult::PayloadTooLarge)
        } else {
            Ok(OfflineCaptureResult::NotEnabled)
        }
    }
}
