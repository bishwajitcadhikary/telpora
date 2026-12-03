use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{User, Workspace, WorkspaceMember};

#[model(table = "reserved_tcp_ports")]
pub struct ReservedTcpPort {
    pub id: i64,
    pub workspace_id: i64,
    pub region: String,
    pub port: i32,
    pub label: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
}

pub struct ReservedTcpPortPolicy;

#[policy]
impl ReservedTcpPortPolicy {
    pub async fn delete(user: &User, tcp_port: &ReservedTcpPort) -> Access {
        if user.is_admin() {
            return Access::allow();
        }

        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(tcp_port.workspace_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await;

        match membership {
            Ok(Some(member)) if member.is_admin_or_owner() => Access::allow(),
            _ => Access::deny_as_not_found(),
        }
    }
}

#[factory(ReservedTcpPort)]
pub struct ReservedTcpPortFactory;

impl ReservedTcpPortFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<ReservedTcpPort> {
        let port: i32 = fake.unique().number(20_000..=29_999);
        create!(ReservedTcpPort {
            workspace_id: 0_i64,
            region: "default",
            port,
            label: Some("Primary TCP".to_owned()),
        })
    }
}
