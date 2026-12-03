use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, HasMany, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{ApiToken, EffectiveLimits, Plan, User};

#[model]
pub struct Workspace {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub owner_id: i64,
    #[default]
    pub is_personal: bool,
    pub plan_id: i64,
    pub limit_overrides: Option<serde_json::Value>,
    pub cooldown_ends_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to(foreign_key = "owner_id")]
    pub owner: BelongsTo<User>,
    #[belongs_to]
    pub plan: BelongsTo<Plan>,
    #[has_many]
    pub members: HasMany<WorkspaceMember>,
    #[has_many]
    pub api_tokens: HasMany<ApiToken>,
}

impl Workspace {
    pub fn effective_limits(&self, plan: &Plan) -> EffectiveLimits {
        plan.effective_limits(self.limit_overrides.as_ref())
    }

    pub async fn membership_for(&self, user_id: i64) -> laravel::Result<Option<WorkspaceMember>> {
        WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(self.id) & WorkspaceMember::user_id.eq(user_id))
            .first()
            .await
    }
}

#[model]
pub struct WorkspaceMember {
    pub id: i64,
    pub workspace_id: i64,
    pub user_id: i64,
    #[default]
    pub role: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
    #[belongs_to]
    pub user: BelongsTo<User>,
}

impl WorkspaceMember {
    pub fn is_admin_or_owner(&self) -> bool {
        matches!(self.role.as_str(), "owner" | "admin")
    }
}

pub struct WorkspacePolicy;

#[policy]
impl WorkspacePolicy {
    pub async fn view(user: &User, workspace: &Workspace) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        match workspace.membership_for(user.id).await {
            Ok(Some(_)) => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }

    pub async fn manage(user: &User, workspace: &Workspace) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        match workspace.membership_for(user.id).await {
            Ok(Some(member)) if member.is_admin_or_owner() => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }

    pub async fn manage_members(user: &User, workspace: &Workspace) -> Access {
        Self::manage(user, workspace).await
    }
}

#[factory(Workspace)]
pub struct WorkspaceFactory;

impl WorkspaceFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Workspace> {
        let slug = format!("ws-{}", fake.unique().word().to_lowercase());
        create!(Workspace {
            name: "Personal Workspace",
            slug,
            owner_id: 0_i64,
            is_personal: true,
            plan_id: 0_i64,
        })
    }
}
