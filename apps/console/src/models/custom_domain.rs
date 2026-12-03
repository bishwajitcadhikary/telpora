use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{User, Workspace, WorkspaceMember};

#[model(table = "custom_domains")]
pub struct CustomDomain {
    pub id: i64,
    pub workspace_id: i64,
    pub domain: String,
    pub verification_token: String,
    pub dns_status: String,
    pub dns_failure_reason: Option<String>,
    pub verified_at: Option<Timestamp>,
    pub last_checked_at: Option<Timestamp>,
    pub error_page_html: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
}

impl CustomDomain {
    pub fn is_verified(&self) -> bool {
        self.dns_status == "verified"
    }
}

pub struct CustomDomainPolicy;

#[policy]
impl CustomDomainPolicy {
    pub async fn update(user: &User, domain: &CustomDomain) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(domain.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(member)) if member.is_admin_or_owner() => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }

    pub async fn delete(user: &User, domain: &CustomDomain) -> Access {
        Self::update(user, domain).await
    }
}

#[factory(CustomDomain)]
pub struct CustomDomainFactory;

impl CustomDomainFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<CustomDomain> {
        let suffix: u32 = fake.unique().number(1000..=999_999);
        create!(CustomDomain {
            workspace_id: 0_i64,
            domain: format!("tunnels-{suffix}.example.com"),
            verification_token: format!("tlp-verify-{suffix:016x}"),
            dns_status: "pending",
        })
    }
}
