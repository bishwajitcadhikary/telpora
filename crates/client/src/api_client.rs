use std::time::Duration;

use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone)]
pub struct ControlPlaneApi {
    base_url: String,
    token: String,
    http: reqwest::Client,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhoamiResponse {
    pub user: Value,
    pub workspace: Value,
    pub plan: Value,
    pub limits: Value,
    pub token: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsageResponse {
    pub workspace: Value,
    pub plan: Value,
    pub limits: Value,
    pub monthly_bandwidth_used: i64,
    pub monthly_request_count: i64,
    pub active_tunnel_count: i64,
    pub reserved_subdomain_count: i64,
    pub custom_domain_count: i64,
    pub static_tcp_port_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientLatestInfo {
    pub version: String,
    pub latest_version: String,
    pub min_client_version: Option<String>,
    pub block_below_min_version: bool,
    pub release_url: String,
}

impl ControlPlaneApi {
    pub fn new(base_url: impl Into<String>, token: impl Into<String>) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            base_url: base_url.into().trim_end_matches('/').to_owned(),
            token: token.into(),
            http,
        }
    }

    async fn send_json(&self, method: reqwest::Method, path: &str, body: Option<Value>) -> Result<Value, String> {
        let url = format!("{}{}", self.base_url, path);
        let mut req = self.http.request(method, &url).header(ACCEPT, "application/json");
        if !self.token.trim().is_empty() {
            req = req.header(AUTHORIZATION, format!("Bearer {}", self.token.trim()));
        }
        if let Some(payload) = body {
            req = req.header(CONTENT_TYPE, "application/json").json(&payload);
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Network error contacting {url}: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            if let Ok(json_err) = serde_json::from_str::<Value>(&text)
                && let Some(msg) = json_err
                    .get("message")
                    .or_else(|| json_err.get("error"))
                    .and_then(Value::as_str)
            {
                return Err(format!("HTTP {}: {msg}", status.as_u16()));
            }
            return Err(format!("HTTP {}: {}", status.as_u16(), text.trim()));
        }

        if text.trim().is_empty() {
            Ok(Value::Null)
        } else {
            serde_json::from_str(&text).map_err(|e| format!("Invalid JSON response: {e}"))
        }
    }

    pub async fn whoami(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/whoami", None).await
    }

    pub async fn usage(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/usage", None).await
    }

    pub async fn list_announcements(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/announcements", None)
            .await
    }

    pub async fn list_tunnels(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/tunnels", None).await
    }

    pub async fn disconnect_tunnel(&self, id: &str) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/tunnels/{id}"), None)
            .await
    }

    pub async fn client_latest(&self) -> Result<ClientLatestInfo, String> {
        let val = self
            .send_json(reqwest::Method::GET, "/api/v1/client/latest", None)
            .await?;
        serde_json::from_value(val).map_err(|e| e.to_string())
    }

    // Subdomains
    pub async fn list_subdomains(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/subdomains", None).await
    }

    pub async fn create_subdomain(&self, subdomain: &str) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::POST,
            "/api/v1/subdomains",
            Some(serde_json::json!({ "subdomain": subdomain })),
        )
        .await
    }

    pub async fn toggle_subdomain_inbox(&self, id: i64, enabled: bool) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::PATCH,
            &format!("/api/v1/subdomains/{id}/inbox"),
            Some(serde_json::json!({ "inbox_enabled": enabled })),
        )
        .await
    }

    pub async fn delete_subdomain(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/subdomains/{id}"), None)
            .await
    }

    // Custom Domains
    pub async fn list_domains(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/domains", None).await
    }

    pub async fn create_domain(&self, domain: &str) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::POST,
            "/api/v1/domains",
            Some(serde_json::json!({ "domain": domain })),
        )
        .await
    }

    pub async fn update_domain_error_page(&self, id: i64, error_page_html: Option<String>) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::PATCH,
            &format!("/api/v1/domains/{id}"),
            Some(serde_json::json!({ "error_page_html": error_page_html })),
        )
        .await
    }

    pub async fn verify_domain(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::POST, &format!("/api/v1/domains/{id}/verify"), None)
            .await
    }

    pub async fn delete_domain(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/domains/{id}"), None)
            .await
    }

    // Static TCP Ports
    pub async fn list_tcp_ports(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/tcp-ports", None).await
    }

    pub async fn allocate_tcp_port(&self, region: Option<String>, label: Option<String>) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::POST,
            "/api/v1/tcp-ports",
            Some(serde_json::json!({ "region": region, "label": label })),
        )
        .await
    }

    pub async fn delete_tcp_port(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/tcp-ports/{id}"), None)
            .await
    }

    // Cloud Webhook Inbox
    pub async fn list_inbox(&self, subdomain_id: Option<i64>, status: Option<&str>) -> Result<Value, String> {
        let mut qs = Vec::new();
        if let Some(sid) = subdomain_id {
            qs.push(format!("subdomain_id={sid}"));
        }
        if let Some(st) = status.filter(|s| !s.is_empty()) {
            qs.push(format!("status={st}"));
        }
        let suffix = if qs.is_empty() {
            String::new()
        } else {
            format!("?{}", qs.join("&"))
        };
        self.send_json(reqwest::Method::GET, &format!("/api/v1/webhook-inbox{suffix}"), None)
            .await
    }

    pub async fn get_inbox_delivery(&self, id: &str) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, &format!("/api/v1/webhook-inbox/{id}"), None)
            .await
    }

    pub async fn replay_inbox_delivery(&self, id: &str) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::POST,
            &format!("/api/v1/webhook-inbox/{id}/replay"),
            None,
        )
        .await
    }

    pub async fn replay_all_inbox(&self, reserved_subdomain_id: i64) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::POST,
            "/api/v1/webhook-inbox/replay-all",
            Some(serde_json::json!({ "reserved_subdomain_id": reserved_subdomain_id })),
        )
        .await
    }

    pub async fn delete_inbox_delivery(&self, id: &str) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/webhook-inbox/{id}"), None)
            .await
    }

    // Scoped API Tokens
    pub async fn list_tokens(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/tokens", None).await
    }

    pub async fn create_token(
        &self,
        name: &str,
        scopes: Vec<String>,
        expires_in_days: Option<i64>,
        allowed_subdomains: Option<String>,
    ) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::POST,
            "/api/v1/tokens",
            Some(serde_json::json!({
                "name": name,
                "scopes": scopes,
                "expires_in_days": expires_in_days,
                "allowed_subdomains": allowed_subdomains,
            })),
        )
        .await
    }

    pub async fn delete_token(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/tokens/{id}"), None)
            .await
    }

    // Alert Channels
    pub async fn list_alerts(&self) -> Result<Value, String> {
        self.send_json(reqwest::Method::GET, "/api/v1/alerts", None).await
    }

    pub async fn create_alert(&self, payload: Value) -> Result<Value, String> {
        self.send_json(reqwest::Method::POST, "/api/v1/alerts", Some(payload))
            .await
    }

    pub async fn toggle_alert(&self, id: i64, is_enabled: bool) -> Result<Value, String> {
        self.send_json(
            reqwest::Method::PATCH,
            &format!("/api/v1/alerts/{id}"),
            Some(serde_json::json!({ "is_enabled": is_enabled })),
        )
        .await
    }

    pub async fn test_alert(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::POST, &format!("/api/v1/alerts/{id}/test"), None)
            .await
    }

    pub async fn delete_alert(&self, id: i64) -> Result<Value, String> {
        self.send_json(reqwest::Method::DELETE, &format!("/api/v1/alerts/{id}"), None)
            .await
    }
}
