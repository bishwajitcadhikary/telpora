use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::{audit, edge_commands};
use crate::models::{TunnelSession, User, Workspace};

#[derive(Debug, Serialize)]
pub struct AdminUserRow {
    pub id: i64,
    pub name: String,
    pub email: String,
    pub role: String,
    pub email_verified: bool,
    pub two_factor_enabled: bool,
    pub suspended_at: Option<String>,
    pub suspended_reason: Option<String>,
    pub created_at: String,
}

#[laravel::query]
pub struct UserSearchQuery {
    pub q: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SuspendUserInput {
    #[validate(max_length(240))]
    pub reason: Option<String>,
}

pub async fn index(
    Authenticated(_admin): Authenticated<User>,
    Query(query): Query<UserSearchQuery>,
) -> laravel::Result<Page> {
    let search = query.q.unwrap_or_default().trim().to_ascii_lowercase();
    let users = User::query().order_by(User::created_at.desc()).limit(200).get().await?;

    let rows: Vec<AdminUserRow> = users
        .into_iter()
        .filter(|u| {
            search.is_empty()
                || u.email.to_ascii_lowercase().contains(&search)
                || u.name.to_ascii_lowercase().contains(&search)
        })
        .map(|u| AdminUserRow {
            id: u.id,
            name: u.name.clone(),
            email: u.email.clone(),
            role: u.role.clone(),
            email_verified: u.email_verified_at.is_some(),
            two_factor_enabled: u.has_two_factor_enabled(),
            suspended_at: u.suspended_at.map(|t| t.to_string()),
            suspended_reason: u.suspension_reason.clone(),
            created_at: u.created_at.to_string(),
        })
        .collect();

    Ok(inertia::render(
        "admin/users/index",
        props! {
            users => rows,
            search => search,
        },
    ))
}

pub async fn suspend(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    mut target: User,
    Valid(input): Valid<SuspendUserInput>,
) -> laravel::Result<Redirect> {
    if target.id == admin.id || target.is_super_admin() {
        return Ok(Redirect::to("/admin/users").with("status", "Cannot suspend yourself or a super-admin."));
    }

    let reason = input
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Suspended by administrator.")
        .to_owned();

    let target_id = target.id;
    let target_email = target.email.clone();
    update!(target {
        suspended_at: Some(laravel::now()),
        suspension_reason: Some(reason.clone()),
    })
    .await?;

    // Immediately broadcast SuspendWorkspace for owned workspaces AND disconnect any tunnels
    // opened by this user in team workspaces, plus purge their active web sessions.
    let owned_workspaces = Workspace::query()
        .filter(Workspace::owner_id.eq(target_id))
        .get()
        .await?;
    for ws in owned_workspaces {
        edge_commands::publish_suspend_workspace(ws.id).await?;
        let active_sessions = TunnelSession::query()
            .filter(TunnelSession::workspace_id.eq(ws.id) & TunnelSession::disconnected_at.is_null())
            .get()
            .await?;
        for mut sess in active_sessions {
            update!(sess {
                disconnected_at: Some(laravel::now()),
                disconnect_reason: Some("account_suspended".to_owned()),
            })
            .await?;
        }
    }

    let user_sessions = TunnelSession::query()
        .filter(TunnelSession::user_id.eq(Some(target_id)) & TunnelSession::disconnected_at.is_null())
        .get()
        .await?;
    for mut sess in user_sessions {
        let _ = edge_commands::publish_force_disconnect(
            &sess.edge_node_id,
            &sess.id.to_string(),
            "Account suspended by administrator.",
        )
        .await;
        update!(sess {
            disconnected_at: Some(laravel::now()),
            disconnect_reason: Some("account_suspended".to_owned()),
        })
        .await?;
    }

    if let Ok(conn) = laravel::db::default_connection() {
        let _ = conn
            .query("DELETE FROM sessions WHERE user_id = $1")
            .bind(target_id)
            .delete()
            .await;
    }

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.user.suspended",
        Some("user"),
        Some(target_id.to_string()),
        serde_json::json!({ "email": target_email, "reason": reason }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/users").with("status", format!("Suspended {target_email}.")))
}

pub async fn unsuspend(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    mut target: User,
) -> laravel::Result<Redirect> {
    let target_id = target.id;
    let target_email = target.email.clone();

    update!(target {
        suspended_at: None,
        suspension_reason: None,
    })
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.user.unsuspended",
        Some("user"),
        Some(target_id.to_string()),
        serde_json::json!({ "email": target_email }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/users").with("status", format!("Unsuspended {target_email}.")))
}
