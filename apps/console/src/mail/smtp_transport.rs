use std::time::Duration;

use laravel::container::Container;
use laravel::mail::{Email, MailerDefinition, SentMessage, Transport};
use lettre::address::Envelope;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{Address as LettreAddress, AsyncSmtpTransport, AsyncTransport, Tokio1Executor};

#[derive(Debug, Clone)]
pub struct SmtpTransport {
    mailer: AsyncSmtpTransport<Tokio1Executor>,
}

impl SmtpTransport {
    pub fn from_env() -> laravel::Result<Self> {
        let host = std::env::var("MAIL_HOST")
            .ok()
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "127.0.0.1".to_owned());

        let encryption = std::env::var("MAIL_ENCRYPTION")
            .unwrap_or_else(|_| "starttls".to_owned())
            .trim()
            .to_ascii_lowercase();

        let default_port: u16 = match encryption.as_str() {
            "tls" | "ssl" | "smtps" => 465,
            "none" | "plain" => 1025,
            _ => 587,
        };

        let port: u16 = std::env::var("MAIL_PORT")
            .ok()
            .and_then(|v| v.trim().parse::<u16>().ok())
            .unwrap_or(default_port);

        let mut builder = match encryption.as_str() {
            "tls" | "ssl" | "smtps" => AsyncSmtpTransport::<Tokio1Executor>::relay(&host)
                .map_err(|err| laravel::Error::new(500, err).context(format!("invalid SMTP relay host `{host}`")))?,
            "none" | "plain" => AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&host),
            _ => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&host)
                .map_err(|err| laravel::Error::new(500, err).context(format!("invalid SMTP STARTTLS host `{host}`")))?,
        };

        builder = builder.port(port).timeout(Some(Duration::from_secs(15)));

        let username = std::env::var("MAIL_USERNAME")
            .ok()
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty());
        let password = std::env::var("MAIL_PASSWORD").ok().unwrap_or_default();

        if let Some(user) = username {
            builder = builder.credentials(Credentials::new(user, password));
        }

        Ok(Self {
            mailer: builder.build(),
        })
    }
}

pub async fn factory(_app: Container, _definition: MailerDefinition) -> laravel::Result<SmtpTransport> {
    SmtpTransport::from_env()
}

fn parse_lettre_address(raw: &str) -> laravel::Result<LettreAddress> {
    raw.parse::<LettreAddress>()
        .map_err(|err| laravel::Error::new(422, err).context(format!("invalid SMTP address `{raw}`")))
}

impl Transport for SmtpTransport {
    async fn send(&self, email: &Email) -> laravel::Result<SentMessage> {
        let from = parse_lettre_address(email.from().email())?;
        let mut recipients = Vec::with_capacity(email.to().len() + email.cc().len() + email.bcc().len());
        for addr in email.to().iter().chain(email.cc()).chain(email.bcc()) {
            recipients.push(parse_lettre_address(addr.email())?);
        }

        let envelope = Envelope::new(Some(from), recipients)
            .map_err(|err| laravel::Error::new(422, err).context("invalid SMTP envelope"))?;

        let raw = email.to_mime().await?;
        let response = self
            .mailer
            .send_raw(&envelope, &raw)
            .await
            .map_err(|err| laravel::Error::new(500, err).context("SMTP delivery failed"))?;

        let provider_id = response
            .first_line()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| email.id());

        Ok(SentMessage::new(provider_id))
    }
}
