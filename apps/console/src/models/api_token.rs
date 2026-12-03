use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{User, Workspace, WorkspaceMember};

pub const VALID_SCOPES: &[&str] = &[
    "tunnel:http",
    "tunnel:tcp",
    "inbox:read",
    "inbox:replay",
    "mcp:read",
    "mcp:write",
];

#[model]
pub struct ApiToken {
    pub id: i64,
    pub workspace_id: i64,
    pub user_id: i64,
    pub name: String,
    pub token_prefix: String,
    #[serde(skip)]
    pub token_hash: String,
    pub scopes: serde_json::Value,
    pub allowed_subdomains: Option<serde_json::Value>,
    pub expires_at: Option<Timestamp>,
    pub last_used_at: Option<Timestamp>,
    pub last_used_ip: Option<String>,
    pub revoked_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
    #[belongs_to]
    pub user: BelongsTo<User>,
}

impl ApiToken {
    pub fn is_revoked(&self) -> bool {
        self.revoked_at.is_some()
    }

    pub fn is_expired(&self) -> bool {
        self.expires_at.is_some_and(|expires| expires <= laravel::now().into())
    }

    pub fn is_active(&self) -> bool {
        !self.is_revoked() && !self.is_expired()
    }

    pub fn scope_list(&self) -> Vec<String> {
        self.scopes
            .as_array()
            .map(|items| items.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect())
            .unwrap_or_default()
    }

    pub fn has_scope(&self, required: &str) -> bool {
        self.scope_list().iter().any(|scope| scope == required)
    }

    pub fn allowed_subdomains_list(&self) -> Option<Vec<String>> {
        self.allowed_subdomains.as_ref().and_then(|value| {
            let items: Vec<String> = value
                .as_array()?
                .iter()
                .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                .collect();
            if items.is_empty() { None } else { Some(items) }
        })
    }
}

pub struct ApiTokenPolicy;

#[policy]
impl ApiTokenPolicy {
    pub async fn delete(user: &User, token: &ApiToken) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(token.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(member)) if member.is_admin_or_owner() || token.user_id == user.id => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }
}

#[factory(ApiToken)]
pub struct ApiTokenFactory;

impl ApiTokenFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<ApiToken> {
        create!(ApiToken {
            workspace_id: 0_i64,
            user_id: 0_i64,
            name: "Local CLI",
            token_prefix: "tlp_live_test",
            token_hash: format!("{:064x}", fake.unique().number::<u64>(1..=u64::MAX)),
            scopes: serde_json::json!(["tunnel:http", "tunnel:tcp"]),
        })
    }
}
