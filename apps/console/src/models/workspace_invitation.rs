use laravel::auth::{Access, policy};
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::{Timestamp, ToSpan};

use crate::models::{User, WorkspaceMember};

#[model(table = "workspace_invitations")]
pub struct WorkspaceInvitation {
    pub id: i64,
    pub workspace_id: i64,
    pub invited_by_user_id: Option<i64>,
    pub email: String,
    pub role: String,
    #[serde(skip)]
    pub token_hash: String,
    pub expires_at: Timestamp,
    pub accepted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct WorkspaceInvitationPolicy;

#[policy]
impl WorkspaceInvitationPolicy {
    pub async fn delete(user: &User, invitation: &WorkspaceInvitation) -> Access {
        if user.is_admin() {
            return Access::allow();
        }
        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(invitation.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(m)) if m.is_admin_or_owner() => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }
}

#[factory(WorkspaceInvitation)]
pub struct WorkspaceInvitationFactory;

impl WorkspaceInvitationFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<WorkspaceInvitation> {
        let suffix: u32 = fake.unique().number(10_000..=999_999);
        create!(WorkspaceInvitation {
            workspace_id: 0_i64,
            invited_by_user_id: None,
            email: format!("invitee{suffix}@example.com"),
            role: "member".to_owned(),
            token_hash: format!("hash-{suffix}"),
            expires_at: laravel::now() + 7.days(),
            accepted_at: None,
        })
    }
}
