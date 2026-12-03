use laravel::mail::{Mailable, Message};
use serde::{Deserialize, Serialize};
use telpora_edge::http_util::escape_html;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertNotificationEmail {
    pub workspace_name: String,
    pub event: String,
    pub summary: String,
    pub details_json: String,
}

impl Mailable for AlertNotificationEmail {
    fn build(&self) -> laravel::Result<Message> {
        let html = format!(
            r#"<div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">
  <h2 style="margin:0 0 8px;font-size:18px">Telpora Alert: {event}</h2>
  <p style="margin:0 0 12px;color:#475569;font-size:14px">Workspace: <strong>{ws}</strong></p>
  <p style="margin:0 0 16px;font-size:14px">{summary}</p>
  <pre style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px;font-size:12px;overflow:auto">{details}</pre>
</div>"#,
            event = escape_html(&self.event),
            ws = escape_html(&self.workspace_name),
            summary = escape_html(&self.summary),
            details = escape_html(&self.details_json),
        );

        let text = format!(
            "Telpora Alert: {}\nWorkspace: {}\n\n{}\n\n{}",
            self.event, self.workspace_name, self.summary, self.details_json
        );

        Ok(Message::new()
            .subject(format!("[Telpora] {} — {}", self.workspace_name, self.event))
            .html(html)
            .text(text))
    }
}
