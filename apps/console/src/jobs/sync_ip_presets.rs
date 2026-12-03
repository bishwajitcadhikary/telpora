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

        let mut errors: Vec<String> = Vec::new();

        match client.get(STRIPE_WEBHOOKS_URL).send().await {
            Ok(resp) if resp.status().is_success() => match resp.json::<serde_json::Value>().await {
                Ok(json) => {
                    if let Some(arr) = json.get("WEBHOOKS").and_then(|v| v.as_array()) {
                        let cidrs: Vec<String> = arr.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect();
                        if let Err(err) = edge_security::upsert_ip_preset("stripe", &cidrs, STRIPE_WEBHOOKS_URL).await {
                            errors.push(format!("stripe upsert failed: {err}"));
                        }
                    } else {
                        errors.push("stripe payload missing WEBHOOKS array".to_owned());
                    }
                }
                Err(err) => errors.push(format!("stripe json decode failed: {err}")),
            },
            Ok(resp) => errors.push(format!("stripe HTTP {}", resp.status())),
            Err(err) => errors.push(format!("stripe fetch failed: {err}")),
        }

        match client.get(GITHUB_META_URL).send().await {
            Ok(resp) if resp.status().is_success() => match resp.json::<serde_json::Value>().await {
                Ok(json) => {
                    if let Some(arr) = json.get("hooks").and_then(|v| v.as_array()) {
                        let cidrs: Vec<String> = arr.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect();
                        if let Err(err) = edge_security::upsert_ip_preset("github", &cidrs, GITHUB_META_URL).await {
                            errors.push(format!("github upsert failed: {err}"));
                        }
                    } else {
                        errors.push("github payload missing hooks array".to_owned());
                    }
                }
                Err(err) => errors.push(format!("github json decode failed: {err}")),
            },
            Ok(resp) => errors.push(format!("github HTTP {}", resp.status())),
            Err(err) => errors.push(format!("github fetch failed: {err}")),
        }

        if !errors.is_empty() {
            return Err(laravel::Error::msg(format!(
                "IP preset sync failed: {}",
                errors.join("; ")
            )));
        }

        Ok(())
    }
}
