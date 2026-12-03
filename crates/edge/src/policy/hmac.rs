use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use telpora_protocol::policy::WebhookHmacConfig;

const REPLAY_TOLERANCE_SECS: i64 = 300;

pub fn verify_webhook_signature(
    config: &WebhookHmacConfig,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(), &'static str> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    verify_webhook_signature_at(config, headers, body, now)
}

pub fn verify_webhook_signature_at(
    config: &WebhookHmacConfig,
    headers: &HeaderMap,
    body: &[u8],
    now_unix: i64,
) -> Result<(), &'static str> {
    match config.provider.trim().to_ascii_lowercase().as_str() {
        "stripe" => verify_stripe(&config.secret, headers, body, now_unix),
        "github" => verify_github(&config.secret, headers, body),
        "slack" => verify_slack(&config.secret, headers, body, now_unix),
        "shopify" => verify_shopify(&config.secret, headers, body),
        "paddle" => verify_paddle(&config.secret, headers, body, now_unix),
        _ => Err("Unsupported webhook HMAC provider."),
    }
}

fn verify_stripe(secret: &str, headers: &HeaderMap, body: &[u8], now_unix: i64) -> Result<(), &'static str> {
    let sig_header = headers
        .get("stripe-signature")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing Stripe-Signature header.")?;

    let mut timestamp: Option<&str> = None;
    let mut signatures: Vec<&str> = Vec::new();
    for part in sig_header.split(',') {
        if let Some((k, v)) = part.trim().split_once('=') {
            match k.trim() {
                "t" => timestamp = Some(v.trim()),
                "v1" => signatures.push(v.trim()),
                _ => {}
            }
        }
    }

    let ts_str = timestamp.ok_or("Missing timestamp in Stripe-Signature.")?;
    let ts: i64 = ts_str.parse().map_err(|_| "Invalid Stripe-Signature timestamp.")?;
    if (now_unix - ts).abs() > REPLAY_TOLERANCE_SECS {
        return Err("Stale Stripe-Signature timestamp.");
    }

    let mut signed_payload = Vec::with_capacity(ts_str.len() + 1 + body.len());
    signed_payload.extend_from_slice(ts_str.as_bytes());
    signed_payload.push(b'.');
    signed_payload.extend_from_slice(body);

    let expected = hex::encode(hmac_sha256(secret.as_bytes(), &signed_payload));
    if signatures.iter().any(|sig| ct_eq_str(sig, &expected)) {
        Ok(())
    } else {
        Err("Invalid Stripe webhook signature.")
    }
}

fn verify_github(secret: &str, headers: &HeaderMap, body: &[u8]) -> Result<(), &'static str> {
    let sig_header = headers
        .get("x-hub-signature-256")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing X-Hub-Signature-256 header.")?;
    let provided = sig_header
        .trim()
        .strip_prefix("sha256=")
        .ok_or("Malformed X-Hub-Signature-256 header.")?;

    let expected = hex::encode(hmac_sha256(secret.as_bytes(), body));
    if ct_eq_str(provided, &expected) {
        Ok(())
    } else {
        Err("Invalid GitHub webhook signature.")
    }
}

fn verify_slack(secret: &str, headers: &HeaderMap, body: &[u8], now_unix: i64) -> Result<(), &'static str> {
    let ts_str = headers
        .get("x-slack-request-timestamp")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .ok_or("Missing X-Slack-Request-Timestamp header.")?;
    let sig_header = headers
        .get("x-slack-signature")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .ok_or("Missing X-Slack-Signature header.")?;

    let ts: i64 = ts_str.parse().map_err(|_| "Invalid Slack timestamp.")?;
    if (now_unix - ts).abs() > REPLAY_TOLERANCE_SECS {
        return Err("Stale Slack webhook timestamp.");
    }

    let provided = sig_header
        .strip_prefix("v0=")
        .ok_or("Malformed X-Slack-Signature header.")?;

    let mut base = Vec::with_capacity(4 + ts_str.len() + body.len());
    base.extend_from_slice(b"v0:");
    base.extend_from_slice(ts_str.as_bytes());
    base.push(b':');
    base.extend_from_slice(body);

    let expected = hex::encode(hmac_sha256(secret.as_bytes(), &base));
    if ct_eq_str(provided, &expected) {
        Ok(())
    } else {
        Err("Invalid Slack webhook signature.")
    }
}

fn verify_shopify(secret: &str, headers: &HeaderMap, body: &[u8]) -> Result<(), &'static str> {
    let provided = headers
        .get("x-shopify-hmac-sha256")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .ok_or("Missing X-Shopify-Hmac-Sha256 header.")?;

    let expected = base64_encode(&hmac_sha256(secret.as_bytes(), body));
    if ct_eq_str(provided, &expected) {
        Ok(())
    } else {
        Err("Invalid Shopify webhook signature.")
    }
}

fn verify_paddle(secret: &str, headers: &HeaderMap, body: &[u8], now_unix: i64) -> Result<(), &'static str> {
    let sig_header = headers
        .get("paddle-signature")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing Paddle-Signature header.")?;

    let mut ts_str: Option<&str> = None;
    let mut signatures: Vec<&str> = Vec::new();
    for part in sig_header.split(';') {
        if let Some((k, v)) = part.trim().split_once('=') {
            match k.trim() {
                "ts" => ts_str = Some(v.trim()),
                "h1" => signatures.push(v.trim()),
                _ => {}
            }
        }
    }

    let ts_str = ts_str.ok_or("Missing ts in Paddle-Signature.")?;
    if signatures.is_empty() {
        return Err("Missing h1 in Paddle-Signature.");
    }
    let ts: i64 = ts_str.parse().map_err(|_| "Invalid Paddle timestamp.")?;
    if (now_unix - ts).abs() > REPLAY_TOLERANCE_SECS {
        return Err("Stale Paddle webhook timestamp.");
    }

    let mut payload = Vec::with_capacity(ts_str.len() + 1 + body.len());
    payload.extend_from_slice(ts_str.as_bytes());
    payload.push(b':');
    payload.extend_from_slice(body);

    let expected = hex::encode(hmac_sha256(secret.as_bytes(), &payload));
    if signatures.iter().any(|sig| ct_eq_str(sig, &expected)) {
        Ok(())
    } else {
        Err("Invalid Paddle webhook signature.")
    }
}

pub fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut key_block = [0_u8; 64];
    if key.len() > 64 {
        let hashed = Sha256::digest(key);
        key_block[..32].copy_from_slice(&hashed);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36_u8; 64];
    let mut opad = [0x5c_u8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(message);
    let inner_digest = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_digest);
    let out = outer.finalize();
    let mut result = [0_u8; 32];
    result.copy_from_slice(&out);
    result
}

fn ct_eq_str(a: &str, b: &str) -> bool {
    a.len() == b.len() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

pub fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 { u32::from(chunk[1]) } else { 0 };
        let b2 = if chunk.len() > 2 { u32::from(chunk[2]) } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use axum::http::HeaderValue;

    use super::*;

    #[test]
    fn verifies_all_five_webhook_providers_and_rejects_bad_or_stale() {
        let secret = "whsec_test_secret";
        let body = br#"{"event":"payment.succeeded"}"#;
        let now = 1_700_000_000_i64;

        // 1. Stripe
        let mut stripe_headers = HeaderMap::new();
        let stripe_sig = hex::encode(hmac_sha256(
            secret.as_bytes(),
            format!("{now}.{}", String::from_utf8_lossy(body)).as_bytes(),
        ));
        stripe_headers.insert(
            "stripe-signature",
            HeaderValue::from_str(&format!("t={now},v1={stripe_sig}")).unwrap(),
        );
        let stripe_cfg = WebhookHmacConfig {
            provider: "stripe".into(),
            secret: secret.into(),
        };
        assert!(verify_webhook_signature_at(&stripe_cfg, &stripe_headers, body, now).is_ok());
        assert!(verify_webhook_signature_at(&stripe_cfg, &stripe_headers, body, now + 600).is_err());

        // 2. GitHub
        let mut gh_headers = HeaderMap::new();
        let gh_sig = hex::encode(hmac_sha256(secret.as_bytes(), body));
        gh_headers.insert(
            "x-hub-signature-256",
            HeaderValue::from_str(&format!("sha256={gh_sig}")).unwrap(),
        );
        let gh_cfg = WebhookHmacConfig {
            provider: "github".into(),
            secret: secret.into(),
        };
        assert!(verify_webhook_signature_at(&gh_cfg, &gh_headers, body, now).is_ok());
        assert!(verify_webhook_signature_at(&gh_cfg, &gh_headers, b"tampered", now).is_err());

        // 3. Slack
        let mut slack_headers = HeaderMap::new();
        let slack_sig = hex::encode(hmac_sha256(
            secret.as_bytes(),
            format!("v0:{now}:{}", String::from_utf8_lossy(body)).as_bytes(),
        ));
        slack_headers.insert(
            "x-slack-request-timestamp",
            HeaderValue::from_str(&now.to_string()).unwrap(),
        );
        slack_headers.insert(
            "x-slack-signature",
            HeaderValue::from_str(&format!("v0={slack_sig}")).unwrap(),
        );
        let slack_cfg = WebhookHmacConfig {
            provider: "slack".into(),
            secret: secret.into(),
        };
        assert!(verify_webhook_signature_at(&slack_cfg, &slack_headers, body, now).is_ok());
        assert!(verify_webhook_signature_at(&slack_cfg, &slack_headers, body, now + 600).is_err());

        // 4. Shopify
        let mut shop_headers = HeaderMap::new();
        let shop_sig = base64_encode(&hmac_sha256(secret.as_bytes(), body));
        shop_headers.insert("x-shopify-hmac-sha256", HeaderValue::from_str(&shop_sig).unwrap());
        let shop_cfg = WebhookHmacConfig {
            provider: "shopify".into(),
            secret: secret.into(),
        };
        assert!(verify_webhook_signature_at(&shop_cfg, &shop_headers, body, now).is_ok());

        // 5. Paddle (including multiple h1= rotation & stale timestamp rejection)
        let mut paddle_headers = HeaderMap::new();
        let paddle_sig = hex::encode(hmac_sha256(
            secret.as_bytes(),
            format!("{now}:{}", String::from_utf8_lossy(body)).as_bytes(),
        ));
        paddle_headers.insert(
            "paddle-signature",
            HeaderValue::from_str(&format!("ts={now};h1=deadbeef;h1={paddle_sig};h1=00000000")).unwrap(),
        );
        let paddle_cfg = WebhookHmacConfig {
            provider: "paddle".into(),
            secret: secret.into(),
        };
        assert!(verify_webhook_signature_at(&paddle_cfg, &paddle_headers, body, now).is_ok());
        assert!(verify_webhook_signature_at(&paddle_cfg, &paddle_headers, body, now + 600).is_err());
    }
}
