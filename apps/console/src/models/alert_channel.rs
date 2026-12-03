use laravel::auth::{Access, policy};
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{User, WorkspaceMember};

pub const VALID_ALERT_CHANNEL_TYPES: &[&str] = &["email", "slack", "discord", "webhook"];
pub const VALID_ALERT_EVENTS: &[&str] = &[
    "tunnel.disconnected",
    "quota.warning_80",
    "quota.exceeded",
    "domain.dns_failed",
];

#[model(table = "alert_channels")]
pub struct AlertChannel {
    pub id: i64,
    pub workspace_id: i64,
    pub name: String,
    pub channel_type: String,
    #[serde(skip)]
    pub config_encrypted: String,
    pub events: serde_json::Value,
    pub is_enabled: bool,
    pub last_triggered_at: Option<Timestamp>,
    pub last_error: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl AlertChannel {
    pub fn subscribes_to(&self, event: &str) -> bool {
        self.is_enabled
            && self
                .events
                .as_array()
                .is_some_and(|items| items.iter().any(|v| v.as_str() == Some(event)))
    }
}

pub struct AlertChannelPolicy;

#[policy]
impl AlertChannelPolicy {
    pub async fn view(user: &User, channel: &AlertChannel) -> Access {
        allow_if_member(user, channel.workspace_id).await
    }

    pub async fn update(user: &User, channel: &AlertChannel) -> Access {
        allow_if_member(user, channel.workspace_id).await
    }

    pub async fn delete(user: &User, channel: &AlertChannel) -> Access {
        allow_if_member(user, channel.workspace_id).await
    }
}

async fn allow_if_member(user: &User, workspace_id: i64) -> Access {
    if user.is_admin() {
        return Access::allow();
    }
    let is_member = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace_id) & WorkspaceMember::user_id.eq(user.id))
        .first()
        .await
        .ok()
        .flatten()
        .is_some();
    if is_member {
        Access::allow()
    } else {
        Access::deny_as_not_found()
    }
}

#[factory(AlertChannel)]
pub struct AlertChannelFactory;

impl AlertChannelFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<AlertChannel> {
        let suffix: u32 = fake.unique().number(1000..=99999);
        create!(AlertChannel {
            workspace_id: 1_i64,
            name: format!("Alerts {suffix}"),
            channel_type: "webhook",
            config_encrypted: "encrypted-placeholder",
            events: serde_json::json!(["tunnel.disconnected", "quota.warning_80"]),
            is_enabled: true,
        })
    }
}
