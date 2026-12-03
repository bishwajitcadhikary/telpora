use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::session::Session;

use crate::actions::workspaces;
use crate::config::Telpora;
use crate::models::{TunnelSession, User};

pub async fn index(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Page> {
    let (workspace, _plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    let sessions = TunnelSession::query()
        .filter(TunnelSession::workspace_id.eq(workspace.id))
        .order_by(TunnelSession::connected_at.desc())
        .limit(50)
        .get()
        .await?;

    let active_count = sessions.iter().filter(|session| session.is_active()).count();
    let total_requests: i64 = sessions.iter().map(|session| session.request_count).sum();
    let total_bytes: i64 = sessions
        .iter()
        .map(|session| session.bytes_in + session.bytes_out)
        .sum();
    let telpora = Telpora::current();

    Ok(inertia::render(
        "tunnels/index",
        props! {
            workspace,
            sessions,
            activeCount => active_count,
            totalRequests => total_requests,
            totalBytes => total_bytes,
            tunnelDomain => telpora.tunnel_domain,
            edgeAddr => telpora.edge_addr,
        },
    ))
}
