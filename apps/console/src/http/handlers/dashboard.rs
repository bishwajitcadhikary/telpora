use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::session::Session;

use crate::actions::{resources, workspaces};
use crate::models::{ApiToken, User};

#[laravel::auth::page(home)]
pub async fn index(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let limits = workspace.effective_limits(&plan);
    let active_token_count = ApiToken::query()
        .filter(ApiToken::workspace_id.eq(workspace.id) & ApiToken::revoked_at.is_null())
        .count()
        .await?;
    let summary = resources::workspace_usage_summary(&workspace).await?;

    Ok(inertia::render(
        "dashboard/index",
        props! {
            workspace,
            plan,
            limits,
            activeTokenCount => active_token_count,
            activeTunnelCount => summary.active_tunnel_count,
            reservedSubdomainCount => summary.reserved_subdomain_count,
            monthlyBandwidthUsed => summary.monthly_bandwidth_used,
            monthlyRequestCount => summary.monthly_request_count,
            cooldownEndsAt => workspace.cooldown_ends_at,
        },
    ))
}
