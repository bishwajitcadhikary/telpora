use laravel::auth::{Access, policy};
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::str::Uuid;
use laravel::time::{Timestamp, ToSpan};

use crate::models::{User, WorkspaceMember};

#[model(table = "webhook_inbox_deliveries")]
pub struct WebhookInboxDelivery {
    #[key]
    pub id: Uuid,
    pub workspace_id: i64,
    pub reserved_subdomain_id: i64,
    pub method: String,
    pub path: String,
    pub query_string: Option<String>,
    pub headers: serde_json::Value,
    pub body: Vec<u8>,
    pub body_size: i32,
    pub source_ip: String,
    pub status: String,
    pub replay_attempts: i32,
    pub last_replayed_at: Option<Timestamp>,
    pub last_response_status: Option<i32>,
    pub received_at: Timestamp,
    pub expires_at: Timestamp,
}

impl WebhookInboxDelivery {
    pub fn body_utf8(&self) -> Option<String> {
        std::str::from_utf8(&self.body).ok().map(ToOwned::to_owned)
    }

    pub fn header_pairs(&self) -> Vec<(String, String)> {
        serde_json::from_value::<Vec<(String, String)>>(self.headers.clone()).unwrap_or_default()
    }
}

pub struct WebhookInboxDeliveryPolicy;

#[policy]
impl WebhookInboxDeliveryPolicy {
    pub async fn view(user: &User, delivery: &WebhookInboxDelivery) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(delivery.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(_)) => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }

    pub async fn replay(user: &User, delivery: &WebhookInboxDelivery) -> Access {
        Self::view(user, delivery).await
    }

    pub async fn delete(user: &User, delivery: &WebhookInboxDelivery) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(delivery.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(member)) if member.is_admin_or_owner() => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }
}

#[factory(WebhookInboxDelivery)]
pub struct WebhookInboxDeliveryFactory;

impl WebhookInboxDeliveryFactory {
    fn definition(_fake: &mut Faker) -> impl IntoCreate<WebhookInboxDelivery> {
        let body = br#"{"type":"invoice.paid"}"#.to_vec();
        create!(WebhookInboxDelivery {
            id: laravel::str::uuid(),
            workspace_id: 0_i64,
            reserved_subdomain_id: 0_i64,
            method: "POST".to_owned(),
            path: "/webhooks/stripe".to_owned(),
            query_string: None,
            headers: serde_json::json!([["content-type", "application/json"]]),
            body_size: body.len() as i32,
            body,
            source_ip: "127.0.0.1".to_owned(),
            status: "queued".to_owned(),
            replay_attempts: 0_i32,
            last_replayed_at: None,
            last_response_status: None,
            received_at: laravel::now(),
            expires_at: laravel::now() + 72.hours(),
        })
    }
}
