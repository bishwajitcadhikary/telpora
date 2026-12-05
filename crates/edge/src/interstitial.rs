use axum::body::Body;
use axum::http::header::{ACCEPT, COOKIE, LOCATION, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue, Method, Response, StatusCode};
use axum::response::IntoResponse;

use crate::http_util::{escape_html, now_unix_secs, percent_decode, sign_expiring_cookie, verify_expiring_cookie};

pub const INTERSTITIAL_COOKIE_NAME: &str = "__telpora_interstitial_ok";
pub const INTERSTITIAL_CONTINUE_PATH: &str = "/__telpora/interstitial/continue";
pub const SKIP_WARNING_HEADER: &str = "x-telpora-skip-warning";
const COOKIE_TTL_SECS: u64 = 24 * 60 * 60;

pub(crate) const BRAND_FAVICON_LINK: &str = r##"<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='6.25' y='6.25' width='51.5' height='51.5' rx='11.59' fill='%23101010'/%3E%3Cg transform='translate(8.92 4.60) scale(0.7212)'%3E%3Cpath d='M18 38 A14 14 0 0 0 46 38' fill='none' stroke='%23f4f4f2' stroke-width='5' opacity='0.38' stroke-linecap='round'/%3E%3Cpath d='M18 38 A14 14 0 0 1 46 38 Z' fill='%23c4e58a'/%3E%3Ccircle cx='32' cy='30.5' r='3.4' fill='%23101010'/%3E%3Crect x='6' y='35.2' width='52' height='6.8' rx='3.4' fill='%23f4f4f2'/%3E%3C/g%3E%3C/svg%3E" />"##;

pub(crate) const BRAND_MARK_SVG: &str = r##"<svg viewBox="0 12 64 36" width="34" height="19" fill="none" aria-hidden="true"><path d="M15 36 A17 17 0 0 1 49 36 Z M27.8 27.5 a4.2 4.2 0 1 0 8.4 0 a4.2 4.2 0 1 0 -8.4 0" fill="#c4e58a" fill-rule="evenodd" /><rect x="8" y="33.4" width="48" height="7.6" rx="3.8" fill="#18181b" /></svg>"##;

pub fn is_browser_html_request(method: &Method, headers: &HeaderMap) -> bool {
    if method != Method::GET {
        return false;
    }

    headers
        .get(ACCEPT)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|accept| accept.to_ascii_lowercase().contains("text/html"))
}

pub fn has_skip_warning_header(headers: &HeaderMap) -> bool {
    headers
        .get(SKIP_WARNING_HEADER)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| !v.trim().is_empty())
}

pub fn has_valid_interstitial_cookie(headers: &HeaderMap, host: &str, secret: &str) -> bool {
    let Some(cookie_header) = headers.get(COOKIE).and_then(|v| v.to_str().ok()) else {
        return false;
    };

    let now = now_unix_secs();
    for pair in cookie_header.split(';') {
        let mut parts = pair.trim().splitn(2, '=');
        let Some(name) = parts.next() else { continue };
        let Some(value) = parts.next() else { continue };
        if name.trim() != INTERSTITIAL_COOKIE_NAME {
            continue;
        }
        if verify_cookie_value(value.trim(), host, secret, now) {
            return true;
        }
    }

    false
}

pub fn build_continue_response(host: &str, redirect_to: &str, secret: &str, is_https: bool) -> Response<Body> {
    let safe_path = sanitize_relative_redirect(redirect_to);
    let exp = now_unix_secs().saturating_add(COOKIE_TTL_SECS);
    let token = sign_cookie_value(host, exp, secret);
    let secure_attr = if is_https { "; Secure" } else { "" };
    let cookie = format!(
        "{INTERSTITIAL_COOKIE_NAME}={token}; Path=/; Max-Age={COOKIE_TTL_SECS}; HttpOnly; SameSite=Lax{secure_attr}"
    );

    let mut resp = Response::builder()
        .status(StatusCode::SEE_OTHER)
        .body(Body::empty())
        .expect("static redirect response");

    if let Ok(loc) = HeaderValue::from_str(&safe_path) {
        resp.headers_mut().insert(LOCATION, loc);
    }
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(SET_COOKIE, val);
    }
    resp
}

pub fn render_interstitial_page(host: &str, requested_path_and_query: &str) -> Response<Body> {
    let escaped_host = escape_html(host);
    let safe_target = sanitize_relative_redirect(requested_path_and_query);
    let escaped_target = escape_html(&safe_target);

    let html = format!(
        r#"<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  {BRAND_FAVICON_LINK}
  <title>Visit {escaped_host} — Telpora</title>
  <style>
    :root {{ color-scheme: light; }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #fafafa;
      color: #09090b;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }}
    .card {{
      width: 100%;
      max-width: 460px;
      background: #ffffff;
      border: 1px solid #e4e4e7;
      border-radius: 14px;
      padding: 28px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }}
    .brand {{
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-weight: 600;
      font-size: 14px;
      margin-bottom: 18px;
      color: #18181b;
    }}
    h1 {{
      margin: 0 0 8px;
      font-size: 20px;
      line-height: 1.3;
      letter-spacing: -0.02em;
    }}
    p {{
      margin: 0 0 16px;
      color: #52525b;
      font-size: 14px;
      line-height: 1.55;
    }}
    .host {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      padding: 10px 12px;
      border-radius: 8px;
      background: #f4f4f5;
      border: 1px solid #e4e4e7;
      word-break: break-all;
      margin-bottom: 18px;
    }}
    button {{
      width: 100%;
      appearance: none;
      border: 0;
      border-radius: 8px;
      background: #18181b;
      color: #fafafa;
      font-size: 14px;
      font-weight: 500;
      padding: 11px 16px;
      cursor: pointer;
    }}
    button:hover {{ background: #27272a; }}
    .hint {{
      margin-top: 16px;
      font-size: 12px;
      color: #71717a;
    }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      background: #f4f4f5;
      padding: 2px 5px;
      border-radius: 4px;
    }}
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">{BRAND_MARK_SVG}<span>Telpora Tunnel Warning</span></div>
    <h1>You are about to visit a developer tunnel</h1>
    <p>This URL is served directly from a developer&rsquo;s local machine through a Free-tier Telpora tunnel. Only continue if you trust the sender.</p>
    <div class="host">{escaped_host}</div>
    <form method="POST" action="{INTERSTITIAL_CONTINUE_PATH}">
      <input type="hidden" name="redirect" value="{escaped_target}" />
      <button type="submit">Continue to Site</button>
    </form>
    <p class="hint">API clients and webhooks pass automatically, or send <code>X-Telpora-Skip-Warning: 1</code>. Upgrade to Pro to disable this interstitial.</p>
  </main>
</body>
</html>"#
    );

    (
        StatusCode::OK,
        [
            ("content-type", "text/html; charset=utf-8"),
            ("x-frame-options", "DENY"),
            ("content-security-policy", "frame-ancestors 'none'"),
            ("cache-control", "no-store"),
        ],
        html,
    )
        .into_response()
}

pub fn render_tunnel_not_found(host: &str, headers: &HeaderMap) -> Response<Body> {
    let wants_html = headers
        .get(ACCEPT)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|accept| accept.to_ascii_lowercase().contains("text/html"));

    if !wants_html {
        return (
            StatusCode::NOT_FOUND,
            format!("No active Telpora tunnel found for `{host}`."),
        )
            .into_response();
    }

    let escaped_host = escape_html(host);
    let html = format!(
        r#"<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  {BRAND_FAVICON_LINK}
  <title>Tunnel Offline — Telpora</title>
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #fafafa;
      color: #09090b;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }}
    .card {{
      width: 100%;
      max-width: 460px;
      background: #ffffff;
      border: 1px solid #e4e4e7;
      border-radius: 14px;
      padding: 28px;
    }}
    .brand {{
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 15px;
      letter-spacing: -0.02em;
      color: #18181b;
      margin-bottom: 16px;
    }}
    .badge {{
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 6px;
      background: #f4f4f5;
      color: #52525b;
      margin-bottom: 12px;
    }}
    h1 {{ margin: 0 0 8px; font-size: 20px; letter-spacing: -0.02em; }}
    p {{ margin: 0; color: #52525b; font-size: 14px; line-height: 1.55; }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      background: #f4f4f5;
      padding: 2px 6px;
      border-radius: 4px;
    }}
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">{BRAND_MARK_SVG}<span>telpora</span></div>
    <div class="badge">404 · TUNNEL OFFLINE</div>
    <h1>No active tunnel on this host</h1>
    <p>No Telpora client is currently connected to <code>{escaped_host}</code>. Start your local tunnel with <code>telpora share</code> to bring this endpoint online.</p>
  </main>
</body>
</html>"#
    );

    (
        StatusCode::NOT_FOUND,
        [("content-type", "text/html; charset=utf-8")],
        html,
    )
        .into_response()
}

pub fn extract_redirect_from_form(body: &[u8]) -> String {
    let raw = String::from_utf8_lossy(body);
    for pair in raw.split('&') {
        let mut parts = pair.splitn(2, '=');
        if parts.next() == Some("redirect")
            && let Some(encoded) = parts.next()
        {
            return sanitize_relative_redirect(&percent_decode(encoded));
        }
    }
    "/".to_owned()
}

pub fn sanitize_relative_redirect(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('/')
        && !trimmed.starts_with("//")
        && !trimmed.contains('\\')
        && !trimmed.contains('\r')
        && !trimmed.contains('\n')
    {
        trimmed.to_owned()
    } else {
        "/".to_owned()
    }
}

fn sign_cookie_value(host: &str, exp: u64, secret: &str) -> String {
    sign_expiring_cookie(host, exp, secret)
}

fn verify_cookie_value(value: &str, host: &str, secret: &str, now: u64) -> bool {
    verify_expiring_cookie(value, host, secret, now)
}
