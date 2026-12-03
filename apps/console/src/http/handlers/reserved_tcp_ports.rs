use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{audit, quotas, resources, workspaces};
use crate::config::Telpora;
use crate::models::{ReservedTcpPort, ReservedTcpPortPolicy, User};

#[laravel::input]
#[validate(authenticated)]
pub struct CreateReservedTcpPortInput {
    #[validate(max_length(32))]
    pub region: Option<String>,
    #[validate(max_length(120))]
    pub label: Option<String>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let limits = workspace.effective_limits(&plan);
    let ports = ReservedTcpPort::query()
        .filter(ReservedTcpPort::workspace_id.eq(workspace.id))
        .order_by(ReservedTcpPort::created_at.desc())
        .get()
        .await?;
    let telpora = Telpora::current();
    let (min_port, max_port) = quotas::tcp_port_range().await?;

    Ok(inertia::render(
        "tcp-ports/index",
        props! {
            workspace,
            plan,
            limits,
            ports,
            tunnelDomain => telpora.tunnel_domain,
            defaultRegion => telpora.edge_region,
            portRange => serde_json::json!({ "min": min_port, "max": max_port }),
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
    Valid(input): Valid<CreateReservedTcpPortInput>,
) -> laravel::Result<Redirect> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    let created =
        match resources::allocate_tcp_port(&workspace, &plan, user.id, input.region, input.label, "web").await? {
            Ok(created) => created,
            Err(err) => return Err(err.into_invalid_input().into()),
        };

    Ok(redirect!(index).with(
        "status",
        format!("Allocated static TCP port {} ({}).", created.port, created.region),
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    reserved_tcp_port: ReservedTcpPort,
) -> laravel::Result<Redirect> {
    user.authorize(ReservedTcpPortPolicy::delete, &reserved_tcp_port)
        .await?;

    let port = reserved_tcp_port.port;
    let region = reserved_tcp_port.region.clone();
    let workspace_id = reserved_tcp_port.workspace_id;
    let record_id = reserved_tcp_port.id;

    reserved_tcp_port.delete().await?;

    audit::record(
        Some(user.id),
        None,
        Some(workspace_id),
        "tcp_port.released",
        Some("reserved_tcp_port"),
        Some(record_id.to_string()),
        serde_json::json!({ "region": region, "port": port }),
        None,
    )
    .await?;

    Ok(redirect!(index).with("status", format!("Released static TCP port {port}.")))
}
