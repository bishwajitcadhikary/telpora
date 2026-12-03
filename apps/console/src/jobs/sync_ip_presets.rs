use laravel::queue::{Queueable, job};
use serde::{Deserialize, Serialize};

use crate::actions::edge_security;

const STRIPE_WEBHOOKS_URL: &str = "https://stripe.com/files/ips/ips_webhooks.json";
const GITHUB_META_URL: &str = "https://api.github.com/meta";

#[derive(Debug, Clone, Default, Serialize, Deserialize, Queueable)]
pub struct SyncIpPresets;

#[job]
impl SyncIpPresets {
    pub async fn handle(self) -> laravel::Result<()> {
        let client = reqwest::Client::builder()
            .user_agent("telpora-control-plane/0.1")
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|err| laravel::Error::msg(format!("http client init failed: {err}")))?;

        if let Ok(resp) = client.get(STRIPE_WEBHOOKS_URL).send().await
            && resp.status().is_success()
            && let Ok(json) = resp.json::<serde_json::Value>().await
            && let Some(arr) = json.get("WEBHOOKS").and_then(|v| v.as_array())
        {
            let cidrs: Vec<String> = arr.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect();
            let _ = edge_security::upsert_ip_preset("stripe", &cidrs, STRIPE_WEBHOOKS_URL).await;
        }

        if let Ok(resp) = client.get(GITHUB_META_URL).send().await
            && resp.status().is_success()
            && let Ok(json) = resp.json::<serde_json::Value>().await
            && let Some(arr) = json.get("hooks").and_then(|v| v.as_array())
        {
            let cidrs: Vec<String> = arr.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect();
            let _ = edge_security::upsert_ip_preset("github", &cidrs, GITHUB_META_URL).await;
        }

        Ok(())
    }
}
