use laravel::crypt;
use laravel::mail;
use laravel::model::update;
use serde::{Deserialize, Serialize};
use telpora_edge::policy::hmac::hmac_sha256;

use crate::jobs::dispatch_alert::DispatchAlert;
use crate::mail::alert_notification::AlertNotificationEmail;
use crate::models::{AlertChannel, Workspace};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertChannelConfig {
    pub email: Option<String>,
    pub webhook_url: Option<String>,
    pub secret: Option<String>,
}

pub fn encrypt_channel_config(config: &AlertChannelConfig) -> laravel::Result<String> {
    let raw = serde_json::to_string(config)
        .map_err(|e| laravel::Error::msg(format!("failed serializing alert channel config: {e}")))?;
    crypt::encrypt_string(&raw)
}

pub fn decrypt_channel_config(encrypted: &str) -> laravel::Result<AlertChannelConfig> {
    let raw = crypt::decrypt_string(encrypted)?;
    serde_json::from_str(&raw)
        .map_err(|e| laravel::Error::msg(format!("failed deserializing alert channel config: {e}")))
}

/// Pure RFC 2104 HMAC-SHA256 hex digest for outbound webhook signing (shared from `telpora-edge`).
pub fn sign_webhook_payload(secret: &str, body: &[u8]) -> String {
    format!("sha256={}", hex::encode(hmac_sha256(secret.as_bytes(), body)))
}

/// UTF-8 safe masked destination preview for UI & API responses.
pub fn mask_destination(channel: &AlertChannel) -> String {
    let Ok(cfg) = decrypt_channel_config(&channel.config_encrypted) else {
        return "Configured".to_owned();
    };
    match channel.channel_type.as_str() {
        "email" => cfg.email.unwrap_or_else(|| "Email".to_owned()),
        _ => cfg
            .webhook_url
            .map(|u| {
                if u.chars().count() > 36 {
                    let prefix: String = u.chars().take(36).collect();
                    format!("{prefix}...")
                } else {
                    u
                }
            })
            .unwrap_or_else(|| "Webhook".to_owned()),
    }
}

pub async fn trigger_workspace_event(
    workspace_id: i64,
    event: &str,
    summary: &str,
    payload: serde_json::Value,
) -> laravel::Result<usize> {
    let channels = AlertChannel::query()
        .filter(AlertChannel::workspace_id.eq(workspace_id) & AlertChannel::is_enabled.eq(true))
        .get()
        .await?;

    let mut dispatched = 0_usize;
    for channel in channels {
        if !channel.subscribes_to(event) {
            continue;
        }
        DispatchAlert {
            alert_channel_id: channel.id,
            event: event.to_owned(),
            summary: summary.to_owned(),
            payload_json: payload.to_string(),
        }
        .dispatch()
        .await?;
        dispatched += 1;
    }

    Ok(dispatched)
}

pub async fn deliver_alert(
    mut channel: AlertChannel,
    event: &str,
    summary: &str,
    payload_json: &str,
) -> laravel::Result<Result<(), String>> {
    let config = match decrypt_channel_config(&channel.config_encrypted) {
        Ok(cfg) => cfg,
        Err(err) => {
            let msg = format!("Could not decrypt channel configuration: {err}");
            record_delivery_result(&mut channel, Some(msg.clone())).await?;
            return Ok(Err(msg));
        }
    };

    let workspace_name = Workspace::find(channel.workspace_id)
        .await?
        .map_or_else(|| format!("Workspace #{}", channel.workspace_id), |w| w.name);

    let outcome: Result<(), String> = match channel.channel_type.as_str() {
        "email" => {
            let Some(recipient) = config.email.as_deref().filter(|s| !s.trim().is_empty()) else {
                return finish_delivery(&mut channel, Err("Missing recipient email.".to_owned())).await;
            };
            let email = AlertNotificationEmail {
                workspace_name,
                event: event.to_owned(),
                summary: summary.to_owned(),
                details_json: payload_json.to_owned(),
            };
            mail::to(recipient.trim())
                .send(email)
                .await
                .map(|_| ())
                .map_err(|e| format!("Email delivery failed: {e}"))
        }
        "slack" => {
            let Some(url) = config.webhook_url.as_deref().filter(|s| !s.trim().is_empty()) else {
                return finish_delivery(&mut channel, Err("Missing Slack webhook URL.".to_owned())).await;
            };
            post_json_webhook(
                url.trim(),
                &serde_json::json!({
                    "text": format!("*[Telpora — {}]* `{}`\n{}", workspace_name, event, summary)
                }),
                None,
                event,
            )
            .await
        }
        "discord" => {
            let Some(url) = config.webhook_url.as_deref().filter(|s| !s.trim().is_empty()) else {
                return finish_delivery(&mut channel, Err("Missing Discord webhook URL.".to_owned())).await;
            };
            post_json_webhook(
                url.trim(),
                &serde_json::json!({
                    "content": format!("**[Telpora — {}]** `{}`\n{}", workspace_name, event, summary)
                }),
                None,
                event,
            )
            .await
        }
        "webhook" => {
            let Some(url) = config.webhook_url.as_deref().filter(|s| !s.trim().is_empty()) else {
                return finish_delivery(&mut channel, Err("Missing webhook URL.".to_owned())).await;
            };
            let parsed_payload: serde_json::Value =
                serde_json::from_str(payload_json).unwrap_or_else(|_| serde_json::json!({}));
            post_json_webhook(
                url.trim(),
                &serde_json::json!({
                    "event": event,
                    "workspace": workspace_name,
                    "summary": summary,
                    "data": parsed_payload,
                }),
                config.secret.as_deref(),
                event,
            )
            .await
        }
        other => Err(format!("Unsupported alert channel type `{other}`.")),
    };

    finish_delivery(&mut channel, outcome).await
}

async fn finish_delivery(
    channel: &mut AlertChannel,
    outcome: Result<(), String>,
) -> laravel::Result<Result<(), String>> {
    match outcome {
        Ok(()) => {
            record_delivery_result(channel, None).await?;
            Ok(Ok(()))
        }
        Err(err) => {
            record_delivery_result(channel, Some(err.clone())).await?;
            Ok(Err(err))
        }
    }
}

async fn record_delivery_result(channel: &mut AlertChannel, last_error: Option<String>) -> laravel::Result<()> {
    update!(*channel {
        last_triggered_at: Some(laravel::now()),
        last_error: last_error,
    })
    .await?;
    Ok(())
}

fn is_disallowed_webhook_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            let octets = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_multicast()
                || v4.is_unspecified()
                // Carrier-Grade NAT 100.64.0.0/10
                || (octets[0] == 100 && (octets[1] & 0b1100_0000) == 64)
                // Benchmarking 198.18.0.0/15
                || (octets[0] == 198 && (octets[1] == 18 || octets[1] == 19))
        }
        std::net::IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_disallowed_webhook_ip(std::net::IpAddr::V4(mapped));
            }
            let seg0 = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                // Unique Local fc00::/7
                || (seg0 & 0xfe00) == 0xfc00
                // Link-local fe80::/10
                || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

pub async fn validate_and_resolve_webhook_url(raw_url: &str) -> Result<(String, std::net::SocketAddr), String> {
    let parsed = url::Url::parse(raw_url.trim()).map_err(|_| "Webhook URL is invalid.".to_owned())?;
    if !matches!(parsed.scheme(), "https" | "http") {
        return Err("Webhook URL must use http:// or https://.".to_owned());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Webhook URL must include a hostname.".to_owned())?
        .trim_matches(['[', ']'])
        .to_ascii_lowercase();
    if host.is_empty() || host == "localhost" || host.ends_with(".localhost") || host.ends_with(".internal") {
        return Err("Webhook URL cannot target localhost or internal hostnames.".to_owned());
    }
    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "Webhook URL has no port.".to_owned())?;

    let allow_private = std::env::var("TELPORA_ALLOW_PRIVATE_WEBHOOKS")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        if !allow_private && is_disallowed_webhook_ip(ip) {
            return Err("Webhook URL cannot target private, loopback, or link-local IP addresses.".to_owned());
        }
        return Ok((host, std::net::SocketAddr::new(ip, port)));
    }

    let addrs: Vec<std::net::SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
        .await
        .map_err(|e| format!("Failed resolving webhook host `{host}`: {e}"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("Webhook host `{host}` did not resolve to any IP address."));
    }
    if !allow_private && addrs.iter().any(|a| is_disallowed_webhook_ip(a.ip())) {
        return Err("Webhook URL resolves to a private, loopback, or link-local IP address.".to_owned());
    }

    Ok((host, addrs[0]))
}

async fn post_json_webhook(
    url: &str,
    body_json: &serde_json::Value,
    secret: Option<&str>,
    event: &str,
) -> Result<(), String> {
    let (host, resolved_addr) = validate_and_resolve_webhook_url(url).await?;
    let body_bytes = serde_json::to_vec(body_json).map_err(|e| e.to_string())?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .connect_timeout(std::time::Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .resolve(&host, resolved_addr)
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = client
        .post(url)
        .header("content-type", "application/json")
        .header("x-telpora-event", event);

    if let Some(sec) = secret.filter(|s| !s.is_empty()) {
        req = req.header("x-telpora-signature", sign_webhook_payload(sec, &body_bytes));
    }

    let resp = req
        .body(body_bytes)
        .send()
        .await
        .map_err(|e| format!("HTTP webhook error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Webhook endpoint returned HTTP {}", resp.status().as_u16()));
    }

    Ok(())
}
