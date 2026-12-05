use laravel::mail::{Mailable, Message};
use telpora_edge::http_util::escape_html;

use crate::mail::render_branded_email;

#[derive(Debug, Clone)]
pub struct EdgeOtpCodeEmail {
    pub host: String,
    pub code: String,
    pub magic_url: String,
}

impl Mailable for EdgeOtpCodeEmail {
    fn build(&self) -> laravel::Result<Message> {
        let host = escape_html(&self.host);
        let code = escape_html(&self.code);
        let magic_url = escape_html(&self.magic_url);

        let body = format!(
            r#"<h2 style="margin:0 0 12px;font-size:18px;">Sign in to {host}</h2>
  <p style="margin:0 0 16px;color:#52525b;font-size:14px;">Enter this 6-digit verification code in your browser (expires in 10 minutes):</p>
  <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:0.25em;padding:16px;text-align:center;background:#f4f4f5;border-radius:8px;margin-bottom:20px;">{code}</div>
  <p style="margin:0 0 16px;font-size:14px;color:#52525b;">Or click the magic link below to continue directly:</p>
  <p style="margin:0 0 20px;"><a href="{magic_url}" style="display:inline-block;padding:10px 18px;background:#18181b;color:#fafafa;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500;">Verify &amp; Continue</a></p>
  <p style="margin:0;font-size:12px;color:#71717a;">If you did not request access to {host}, you can safely ignore this email.</p>"#
        );
        let html = render_branded_email(&body);

        let text = format!(
            "Sign in to {}\n\nYour 6-digit verification code (expires in 10 minutes): {}\n\nOr open this magic link:\n{}\n",
            self.host, self.code, self.magic_url
        );

        Ok(Message::new()
            .subject(format!("Your Telpora access code for {}", self.host))
            .html(html)
            .text(text))
    }
}
