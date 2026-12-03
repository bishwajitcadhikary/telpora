use laravel::mail::{Mailable, Message};
use serde::{Deserialize, Serialize};
use telpora_edge::http_util::escape_html;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceInvitationEmail {
    pub workspace_name: String,
    pub inviter_name: String,
    pub role: String,
    pub accept_url: String,
}

impl Mailable for WorkspaceInvitationEmail {
    fn build(&self) -> laravel::Result<Message> {
        let html = format!(
            r#"<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a">
  <h2 style="margin:0 0 12px;font-size:18px">You're invited to join {ws} on Telpora</h2>
  <p style="margin:0 0 16px;color:#475569;font-size:14px">
    <strong>{inviter}</strong> invited you to collaborate in <strong>{ws}</strong> as a <strong>{role}</strong>.
  </p>
  <p style="margin:0 0 20px">
    <a href="{url}" style="display:inline-block;padding:10px 18px;border-radius:6px;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px">Review &amp; Accept Invitation</a>
  </p>
  <p style="margin:0;color:#64748b;font-size:12px">This invitation expires in 7 days.</p>
</div>"#,
            ws = escape_html(&self.workspace_name),
            inviter = escape_html(&self.inviter_name),
            role = escape_html(&self.role),
            url = escape_html(&self.accept_url),
        );

        let text = format!(
            "{} invited you to join {} on Telpora as a {}.\n\nReview and accept: {}\n\nThis invitation expires in 7 days.",
            self.inviter_name, self.workspace_name, self.role, self.accept_url
        );

        Ok(Message::new()
            .subject(format!("Invitation to join {} on Telpora", self.workspace_name))
            .html(html)
            .text(text))
    }
}
