use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct Plan {
    pub id: i64,
    pub slug: String,
    pub name: String,
    pub description: Option<String>,
    #[default]
    pub is_default: bool,
    #[default]
    pub max_concurrent_tunnels: i32,
    #[default]
    pub max_reserved_subdomains: i32,
    #[default]
    pub max_custom_domains: i32,
    #[default]
    pub max_static_tcp_ports: i32,
    #[default]
    pub monthly_bandwidth_bytes: i64,
    #[default]
    pub max_session_minutes: i32,
    #[default]
    pub cooldown_minutes: i32,
    #[default]
    pub requests_per_minute: i32,
    #[default]
    pub max_payload_bytes: i64,
    #[default]
    pub allow_custom_subdomains: bool,
    #[default]
    pub allow_tcp: bool,
    #[default]
    pub allow_webhook_inbox: bool,
    #[default]
    pub inbox_retention_hours: i32,
    #[default]
    pub skip_interstitial: bool,
    pub external_price_id: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LimitOverrides {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_concurrent_tunnels: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_reserved_subdomains: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_custom_domains: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_static_tcp_ports: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monthly_bandwidth_bytes: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_session_minutes: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cooldown_minutes: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requests_per_minute: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_payload_bytes: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allow_custom_subdomains: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allow_tcp: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allow_webhook_inbox: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inbox_retention_hours: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skip_interstitial: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EffectiveLimits {
    pub max_concurrent_tunnels: i32,
    pub max_reserved_subdomains: i32,
    pub max_custom_domains: i32,
    pub max_static_tcp_ports: i32,
    pub monthly_bandwidth_bytes: i64,
    pub max_session_minutes: i32,
    pub cooldown_minutes: i32,
    pub requests_per_minute: i32,
    pub max_payload_bytes: i64,
    pub allow_custom_subdomains: bool,
    pub allow_tcp: bool,
    pub allow_webhook_inbox: bool,
    pub inbox_retention_hours: i32,
    pub skip_interstitial: bool,
}

impl Plan {
    pub fn effective_limits(&self, overrides: Option<&serde_json::Value>) -> EffectiveLimits {
        let parsed = overrides
            .and_then(|value| serde_json::from_value::<LimitOverrides>(value.clone()).ok())
            .unwrap_or_default();

        EffectiveLimits {
            max_concurrent_tunnels: parsed.max_concurrent_tunnels.unwrap_or(self.max_concurrent_tunnels),
            max_reserved_subdomains: parsed.max_reserved_subdomains.unwrap_or(self.max_reserved_subdomains),
            max_custom_domains: parsed.max_custom_domains.unwrap_or(self.max_custom_domains),
            max_static_tcp_ports: parsed.max_static_tcp_ports.unwrap_or(self.max_static_tcp_ports),
            monthly_bandwidth_bytes: parsed.monthly_bandwidth_bytes.unwrap_or(self.monthly_bandwidth_bytes),
            max_session_minutes: parsed.max_session_minutes.unwrap_or(self.max_session_minutes),
            cooldown_minutes: parsed.cooldown_minutes.unwrap_or(self.cooldown_minutes),
            requests_per_minute: parsed.requests_per_minute.unwrap_or(self.requests_per_minute),
            max_payload_bytes: parsed.max_payload_bytes.unwrap_or(self.max_payload_bytes),
            allow_custom_subdomains: parsed.allow_custom_subdomains.unwrap_or(self.allow_custom_subdomains),
            allow_tcp: parsed.allow_tcp.unwrap_or(self.allow_tcp),
            allow_webhook_inbox: parsed.allow_webhook_inbox.unwrap_or(self.allow_webhook_inbox),
            inbox_retention_hours: parsed.inbox_retention_hours.unwrap_or(self.inbox_retention_hours),
            skip_interstitial: parsed.skip_interstitial.unwrap_or(self.skip_interstitial),
        }
    }

    pub async fn default_plan() -> laravel::Result<Self> {
        if let Some(plan) = Self::query().filter(Self::is_default.eq(true)).first().await? {
            return Ok(plan);
        }

        if let Some(plan) = Self::query().filter(Self::slug.eq("free")).first().await? {
            return Ok(plan);
        }

        create!(Plan {
            slug: "free",
            name: "Free",
            description: Some("Default free tier for personal local development."),
            is_default: true,
        })
        .await
    }
}

#[factory(Plan)]
pub struct PlanFactory;

impl PlanFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Plan> {
        let slug = format!("plan-{}", fake.unique().word().to_lowercase());
        create!(Plan {
            slug,
            name: "Free",
            is_default: false,
        })
    }

    pub fn pro(self) -> Self {
        self.state(|plan, _| {
            plan.name("Pro")
                .max_concurrent_tunnels(10)
                .max_reserved_subdomains(10)
                .max_custom_domains(3)
                .max_static_tcp_ports(2)
                .monthly_bandwidth_bytes(53_687_091_200_i64)
                .max_session_minutes(0)
                .cooldown_minutes(0)
                .requests_per_minute(1_200)
                .max_payload_bytes(104_857_600_i64)
                .allow_custom_subdomains(true)
                .allow_tcp(true)
                .allow_webhook_inbox(true)
                .inbox_retention_hours(168)
                .skip_interstitial(true)
        })
    }
}
