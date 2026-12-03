use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{User, Workspace, WorkspaceMember};

#[model(table = "reserved_subdomains")]
pub struct ReservedSubdomain {
    pub id: i64,
    pub workspace_id: i64,
    pub subdomain: String,
    pub custom_domain_id: Option<i64>,
    pub webhook_inbox_enabled: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
}

pub struct ReservedSubdomainPolicy;

#[policy]
impl ReservedSubdomainPolicy {
    pub async fn delete(user: &User, reserved: &ReservedSubdomain) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(reserved.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(member)) if member.is_admin_or_owner() => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }
}

#[factory(ReservedSubdomain)]
pub struct ReservedSubdomainFactory;

impl ReservedSubdomainFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<ReservedSubdomain> {
        let suffix: u32 = fake.unique().number(1000..=999_999);
        create!(ReservedSubdomain {
            workspace_id: 0_i64,
            subdomain: format!("app-{suffix}"),
            custom_domain_id: None,
            webhook_inbox_enabled: false,
        })
    }
}
