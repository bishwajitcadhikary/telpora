use axum::body::Body;
use axum::http::header::{COOKIE, LOCATION, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue, Response, StatusCode};
use axum::response::IntoResponse;

use crate::http_util::{escape_html, now_unix_secs, percent_decode, sign_expiring_cookie, verify_expiring_cookie};
use crate::interstitial::{BRAND_FAVICON_LINK, BRAND_MARK_SVG, sanitize_relative_redirect};

pub const EDGE_AUTH_COOKIE_NAME: &str = "__telpora_edge_auth";
pub const EDGE_AUTH_PREFIX: &str = "/__telpora_auth";
const AUTH_COOKIE_TTL_SECS: u64 = 7 * 24 * 60 * 60;

pub fn email_matches_allowlist(email: &str, allowlist: &[String]) -> bool {
    let normalized = email.trim().to_ascii_lowercase();
    let Some((local, domain)) = normalized.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.is_empty() || domain.contains('@') {
        return false;
    }

    allowlist.iter().any(|entry| {
        let rule = entry.trim().to_ascii_lowercase();
        if rule.is_empty() {
            return false;
        }
        if rule == "*" {
            return true;
        }
        if let Some(allowed_domain) = rule.strip_prefix('@') {
            !allowed_domain.is_empty() && domain == allowed_domain
        } else {
            normalized == rule
        }
    })
}

pub fn has_valid_auth_cookie(headers: &HeaderMap, session_id: &str, host: &str, secret: &str) -> bool {
    let Some(cookie_header) = headers.get(COOKIE).and_then(|v| v.to_str().ok()) else {
        return false;
    };

    let now = now_unix_secs();
    for pair in cookie_header.split(';') {
        let mut parts = pair.trim().splitn(2, '=');
        let Some(name) = parts.next() else { continue };
        let Some(value) = parts.next() else { continue };
        if name.trim() != EDGE_AUTH_COOKIE_NAME {
            continue;
        }
        if verify_cookie_value(value.trim(), session_id, host, secret, now) {
            return true;
        }
    }
    false
}

pub fn build_verified_redirect(
    session_id: &str,
    host: &str,
    redirect_to: &str,
    secret: &str,
    is_https: bool,
) -> Response<Body> {
    let safe_path = sanitize_relative_redirect(redirect_to);
    let exp = now_unix_secs().saturating_add(AUTH_COOKIE_TTL_SECS);
    let token = sign_cookie_value(session_id, host, exp, secret);
    let secure_attr = if is_https { "; Secure" } else { "" };
    let cookie = format!(
        "{EDGE_AUTH_COOKIE_NAME}={token}; Path=/; Max-Age={AUTH_COOKIE_TTL_SECS}; HttpOnly; SameSite=Lax{secure_attr}"
    );

    let mut resp = Response::builder()
        .status(StatusCode::SEE_OTHER)
        .body(Body::empty())
        .expect("static redirect");

    if let Ok(loc) = HeaderValue::from_str(&safe_path) {
        resp.headers_mut().insert(LOCATION, loc);
    }
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(SET_COOKIE, val);
    }
    resp
}

pub fn render_email_login_page(
    host: &str,
    redirect_to: &str,
    notice: Option<&str>,
    error: Option<&str>,
) -> Response<Body> {
    let escaped_host = escape_html(host);
    let safe_redirect = escape_html(&sanitize_relative_redirect(redirect_to));
    let notice_html = notice
        .map(|m| format!(r#"<div class="msg ok">{}</div>"#, escape_html(m)))
        .unwrap_or_default();
    let error_html = error
        .map(|m| format!(r#"<div class="msg err">{}</div>"#, escape_html(m)))
        .unwrap_or_default();

    let html = format!(
        r#"<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  {BRAND_FAVICON_LINK}
  <title>Email Verification — {escaped_host}</title>
  <style>
    * {{ box-sizing: border-box; }}
    body {{ margin:0; min-height:100vh; display:grid; place-items:center; padding:24px; background:#fafafa; color:#09090b; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }}
    .card {{ width:100%; max-width:440px; background:#fff; border:1px solid #e4e4e7; border-radius:14px; padding:28px; }}
    .brand {{ display:inline-flex; align-items:center; gap:8px; font-weight:600; font-size:15px; letter-spacing:-0.02em; color:#18181b; margin-bottom:16px; }}
    h1 {{ margin:0 0 8px; font-size:20px; }}
    p {{ margin:0 0 16px; color:#52525b; font-size:14px; line-height:1.5; }}
    input {{ width:100%; padding:10px 12px; border:1px solid #d4d4d8; border-radius:8px; font-size:14px; margin-bottom:12px; }}
    button {{ width:100%; border:0; border-radius:8px; background:#18181b; color:#fafafa; font-size:14px; font-weight:500; padding:10px 16px; cursor:pointer; }}
    .msg {{ padding:10px 12px; border-radius:8px; font-size:13px; margin-bottom:14px; }}
    .ok {{ background:#ecfdf5; color:#065f46; border:1px solid #a7f3d0; }}
    .err {{ background:#fef2f2; color:#991b1b; border:1px solid #fecaca; }}
    hr {{ border:0; border-top:1px solid #e4e4e7; margin:20px 0; }}
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">{BRAND_MARK_SVG}<span>telpora</span></div>
    <h1>Verify your email</h1>
    <p>Access to <code>{escaped_host}</code> is protected by Telpora Email OTP.</p>
    {notice_html}
    {error_html}
    <form method="POST" action="{EDGE_AUTH_PREFIX}/send">
      <input type="hidden" name="redirect" value="{safe_redirect}" />
      <input type="email" name="email" placeholder="you@company.com" required />
      <button type="submit">Send 6-digit code</button>
    </form>
    <hr />
    <form method="POST" action="{EDGE_AUTH_PREFIX}/verify">
      <input type="hidden" name="redirect" value="{safe_redirect}" />
      <input type="email" name="email" placeholder="you@company.com" required />
      <input type="text" name="code" placeholder="6-digit verification code" pattern="[0-9]{{6}}" required />
      <button type="submit">Verify &amp; Continue</button>
    </form>
  </main>
</body>
</html>"#
    );

    (
        StatusCode::UNAUTHORIZED,
        [("content-type", "text/html; charset=utf-8")],
        html,
    )
        .into_response()
}

pub fn parse_form_fields(body: &[u8]) -> std::collections::HashMap<String, String> {
    let raw = String::from_utf8_lossy(body);
    let mut map = std::collections::HashMap::new();
    for pair in raw.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(percent_decode(k), percent_decode(v));
        }
    }
    map
}

fn sign_cookie_value(session_id: &str, host: &str, exp: u64, secret: &str) -> String {
    let scope = format!("{session_id}:{}", host.to_ascii_lowercase());
    sign_expiring_cookie(&scope, exp, secret)
}

fn verify_cookie_value(value: &str, session_id: &str, host: &str, secret: &str, now: u64) -> bool {
    let scope = format!("{session_id}:{}", host.to_ascii_lowercase());
    verify_expiring_cookie(value, &scope, secret, now)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_allowlist_rejects_empty_local_part_and_malformed_addresses() {
        let allowlist = vec!["@acme.dev".to_owned(), "ceo@partner.io".to_owned()];
        assert!(email_matches_allowlist("alice@acme.dev", &allowlist));
        assert!(email_matches_allowlist("CEO@Partner.io", &allowlist));
        assert!(!email_matches_allowlist("@acme.dev", &allowlist));
        assert!(!email_matches_allowlist("a@b@acme.dev", &allowlist));
        assert!(!email_matches_allowlist("evil@notacme.dev", &allowlist));
    }
}
