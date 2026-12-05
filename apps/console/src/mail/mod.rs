use telpora_edge::http_util::escape_html;

pub mod alert_notification;
pub mod edge_otp_code;
pub mod smtp_transport;
pub mod support_inquiry;
pub mod workspace_invitation;

fn email_brand_base_url() -> Option<String> {
    if let Ok(app_url) = std::env::var("APP_URL") {
        let trimmed = app_url.trim().trim_end_matches('/');
        if !trimmed.is_empty() && !trimmed.contains("localhost") && !trimmed.contains("127.0.0.1") {
            return Some(trimmed.to_owned());
        }
    }

    if let Ok(host) = std::env::var("TELPORA_APP_HOST") {
        let trimmed = host.trim().trim_end_matches('/');
        if !trimmed.is_empty() && !trimmed.contains("localhost") && !trimmed.starts_with("127.0.0.1") {
            return Some(format!("https://{trimmed}"));
        }
    }

    None
}

/// Wraps an email body fragment with the official Telpora header and clean card layout.
pub fn render_branded_email(body_html: &str) -> String {
    let header_html = match email_brand_base_url() {
        Some(base_url) => {
            let src = escape_html(&format!("{base_url}/brand/lockup-on-light.png"));
            format!(r#"<img src="{src}" alt="telpora" height="28" style="display:block;border:0;height:28px;width:auto;" />"#)
        }
        None => {
            r#"<span style="display:inline-block;font-size:16px;font-weight:700;letter-spacing:-0.02em;color:#18181b;"><span style="display:inline-block;width:10px;height:10px;border-radius:9999px;background:#c4e58a;margin-right:8px;vertical-align:middle;"></span>telpora</span>"#.to_owned()
        }
    };

    format!(
        r#"<div style="font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#18181b;">
  <div style="margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid #e4e4e7;">{header_html}</div>
  {body_html}
</div>"#
    )
}
