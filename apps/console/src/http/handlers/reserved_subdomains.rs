use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{resources, workspaces};
use crate::config::Telpora;
use crate::models::{Plan, ReservedSubdomain, ReservedSubdomainPolicy, User, Workspace};

#[laravel::input]
#[validate(authenticated)]
pub struct CreateReservedSubdomainInput {
    #[validate(required, max_length(63))]
    pub subdomain: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let limits = workspace.effective_limits(&plan);
    let subdomains = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(workspace.id))
        .order_by(ReservedSubdomain::created_at.desc())
        .get()
        .await?;
    let telpora = Telpora::current();

    Ok(inertia::render(
        "subdomains/index",
        props! {
            workspace,
            plan,
            limits,
            subdomains,
            tunnelDomain => telpora.tunnel_domain,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
    Valid(input): Valid<CreateReservedSubdomainInput>,
) -> laravel::Result<Redirect> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    let created = match resources::reserve_subdomain(&workspace, &plan, user.id, &input.subdomain, "web").await? {
        Ok(created) => created,
        Err(err) => return Err(err.into_invalid_input().into()),
    };

    Ok(redirect!(index).with("status", format!("Reserved subdomain `{}`.", created.subdomain)))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    reserved_subdomain: ReservedSubdomain,
) -> laravel::Result<Redirect> {
    user.authorize(ReservedSubdomainPolicy::delete, &reserved_subdomain)
        .await?;

    let workspace_id = reserved_subdomain.workspace_id;
    let label = match resources::delete_subdomain(workspace_id, user.id, reserved_subdomain, "web").await? {
        Ok(label) => label,
        Err(err) => return Err(err.into_invalid_input().into()),
    };

    Ok(redirect!(index).with("status", format!("Released subdomain `{label}`.")))
}

pub async fn toggle_inbox(
    Authenticated(user): Authenticated<User>,
    reserved_subdomain: ReservedSubdomain,
) -> laravel::Result<Redirect> {
    user.authorize(ReservedSubdomainPolicy::delete, &reserved_subdomain)
        .await?;

    let workspace = Workspace::find(reserved_subdomain.workspace_id)
        .await?
        .ok_or_else(|| laravel::Error::msg("workspace not found"))?;
    let plan = Plan::find(workspace.plan_id)
        .await?
        .ok_or_else(|| laravel::Error::msg("plan not found"))?;
    let next_state = !reserved_subdomain.webhook_inbox_enabled;

    let updated =
        match resources::toggle_subdomain_inbox(&workspace, &plan, user.id, reserved_subdomain, next_state, "web")
            .await?
        {
            Ok(updated) => updated,
            Err(err) => return Err(err.into_invalid_input().into()),
        };

    Ok(redirect!(index).with(
        "status",
        format!(
            "Cloud Webhook Inbox {} for `{}`.",
            if next_state { "enabled" } else { "disabled" },
            updated.subdomain,
        ),
    ))
}
