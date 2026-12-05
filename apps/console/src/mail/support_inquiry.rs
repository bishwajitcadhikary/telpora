use laravel::mail::{Address, Mailable, Message};
use serde::{Deserialize, Serialize};
use telpora_edge::http_util::escape_html;

use crate::mail::render_branded_email;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportInquiryEmail {
    pub name: String,
    pub email: String,
    pub topic: String,
    pub message: String,
}

impl Mailable for SupportInquiryEmail {
    fn build(&self) -> laravel::Result<Message> {
        let body = format!(
            r#"<h2 style="margin:0 0 12px;font-size:18px;font-weight:600">Telpora Support Inquiry</h2>
  <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px">
    <tr><td style="padding:6px 0;color:#71717a;width:96px">From</td><td style="padding:6px 0">{name} &lt;{email}&gt;</td></tr>
    <tr><td style="padding:6px 0;color:#71717a">Topic</td><td style="padding:6px 0">{topic}</td></tr>
  </table>
  <div style="background:#f9f9f9;border:1px solid #e4e4e7;border-radius:10px;padding:16px;font-size:14px;line-height:1.6;white-space:pre-wrap">{body}</div>"#,
            name = escape_html(&self.name),
            email = escape_html(&self.email),
            topic = escape_html(&self.topic),
            body = escape_html(&self.message),
        );
        let html = render_branded_email(&body);

        let text = format!(
            "Telpora Support Inquiry\nFrom: {} <{}>\nTopic: {}\n\n{}",
            self.name, self.email, self.topic, self.message
        );

        Ok(Message::new()
            .reply_to(Address::new(&self.email).with_name(&self.name))
            .subject(format!("[Telpora Support · {}] from {}", self.topic, self.name))
            .html(html)
            .text(text))
    }
}
