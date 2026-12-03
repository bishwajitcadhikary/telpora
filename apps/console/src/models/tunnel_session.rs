use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde_json::Value;

use crate::models::{ApiToken, User, Workspace, WorkspaceMember};

#[model(table = "tunnel_sessions")]
pub struct TunnelSession {
    #[key]
    pub id: Uuid,
    pub workspace_id: i64,
    pub user_id: Option<i64>,
    pub api_token_id: Option<i64>,
    pub edge_node_id: String,
    pub region: String,
    pub protocol: String,
    pub subdomain: Option<String>,
    pub custom_domain_id: Option<i64>,
    pub tcp_port: Option<i32>,
    pub local_target: String,
    pub client_version: String,
    pub client_ip: String,
    pub policy_summary: Value,
    pub bytes_in: i64,
    pub bytes_out: i64,
    pub request_count: i64,
    pub connected_at: Timestamp,
    pub disconnected_at: Option<Timestamp>,
    pub disconnect_reason: Option<String>,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
    #[belongs_to]
    pub user: BelongsTo<Option<User>>,
    #[belongs_to]
    pub api_token: BelongsTo<Option<ApiToken>>,
}

impl TunnelSession {
    pub fn is_active(&self) -> bool {
        self.disconnected_at.is_none()
    }
}

pub struct TunnelSessionPolicy;

#[policy]
impl TunnelSessionPolicy {
    pub async fn view(user: &User, session: &TunnelSession) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(session.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(_)) => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }

    pub async fn delete(user: &User, session: &TunnelSession) -> Access {
        Self::view(user, session).await
    }
}

#[factory(TunnelSession)]
pub struct TunnelSessionFactory;

impl TunnelSessionFactory {
    fn definition(_fake: &mut Faker) -> impl IntoCreate<TunnelSession> {
        create!(TunnelSession {
            id: laravel::str::uuid(),
            workspace_id: 0_i64,
            edge_node_id: "local-1",
            region: "default",
            protocol: "http",
            subdomain: Some("demo-app".to_owned()),
            local_target: "http://127.0.0.1:3000",
            client_version: "0.1.0",
            client_ip: "127.0.0.1",
            policy_summary: serde_json::json!({}),
            bytes_in: 0_i64,
            bytes_out: 0_i64,
            request_count: 0_i64,
            connected_at: laravel::now(),
        })
    }
}
