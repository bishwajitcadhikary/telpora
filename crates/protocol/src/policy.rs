use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WebhookHmacConfig {
    /// One of: "stripe", "github", "slack", "shopify", "paddle".
    pub provider: String,
    pub secret: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct EdgePolicyConfig {
    pub allow_cidrs: Vec<String>,
    pub deny_cidrs: Vec<String>,
    pub allow_presets: Vec<String>,
    pub rate_limit_rpm: Option<u32>,
    pub max_payload_bytes: Option<u64>,
    pub webhook_hmac: Option<WebhookHmacConfig>,
    pub basic_auth: Option<String>,
    pub bearer_token: Option<String>,
    pub email_auth_allowlist: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TcpPolicyConfig {
    pub allow_cidrs: Vec<String>,
    pub deny_cidrs: Vec<String>,
}
