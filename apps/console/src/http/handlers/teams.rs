use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::{audit, workspaces};
use crate::models::{
    User, Workspace, WorkspaceInvitation, WorkspaceInvitationPolicy, WorkspaceMember, WorkspacePolicy,
};

#[derive(Debug, Serialize)]
pub struct TeamMemberView {
    pub id: i64,
    pub user_id: i64,
    pub name: String,
    pub email: String,
    pub role: String,
    pub is_owner: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CreateTeamInput {
    #[validate(required, max_length(120))]
    pub name: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct InviteMemberInput {
    #[validate(required, email, max_length(255))]
    pub email: String,
    #[validate(required, max_length(32))]
    pub role: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateMemberRoleInput {
    #[validate(required, max_length(32))]
    pub role: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SwitchWorkspaceInput {
    pub workspace_id: i64,
}

pub async fn settings(Authenticated(user): Authenticated<User>, request: Request) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_request(&user, &request).await?;
    let current_member = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(user.id))
        .first()
        .await?;
    let can_manage = user.is_admin() || current_member.as_ref().is_some_and(|m| m.is_admin_or_owner());

    let raw_members = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace.id))
        .order_by(WorkspaceMember::created_at.asc())
        .get()
        .await?;

    let mut members = Vec::with_capacity(raw_members.len());
    for m in raw_members {
        if let Some(u) = User::find(m.user_id).await? {
            members.push(TeamMemberView {
                id: m.id,
                user_id: u.id,
                name: u.name,
                email: u.email,
                role: m.role,
                is_owner: u.id == workspace.owner_id,
            });
        }
    }

    let invitations = WorkspaceInvitation::query()
        .filter(WorkspaceInvitation::workspace_id.eq(workspace.id) & WorkspaceInvitation::accepted_at.is_null())
        .order_by(WorkspaceInvitation::created_at.desc())
        .get()
        .await?;

    Ok(inertia::render(
        "teams/settings",
        props! {
            workspace,
            plan,
            members,
            invitations,
            canManage => can_manage,
        },
    ))
}

pub async fn create_team(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<CreateTeamInput>,
) -> laravel::Result<Redirect> {
    let ws = workspaces::create_team_workspace(&user, &input.name).await?;
    session.put(workspaces::ACTIVE_WORKSPACE_SESSION_KEY, ws.id);

    audit::record(
        Some(user.id),
        None,
        Some(ws.id),
        "workspace.created",
        Some("workspace"),
        Some(ws.id.to_string()),
        serde_json::json!({ "name": ws.name }),
        None,
    )
    .await?;

    Ok(Redirect::to("/teams/settings").with("status", format!("Created team workspace `{}`.", ws.name)))
}

pub async fn switch_workspace(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<SwitchWorkspaceInput>,
) -> laravel::Result<Redirect> {
    let ws = Workspace::find_or_fail(input.workspace_id).await?;

    user.authorize(WorkspacePolicy::view, &ws).await?;

    session.put(workspaces::ACTIVE_WORKSPACE_SESSION_KEY, ws.id);

    Ok(Redirect::to("/dashboard").with("status", format!("Switched to workspace `{}`.", ws.name)))
}

pub async fn invite(
    Authenticated(user): Authenticated<User>,
    workspace: Workspace,
    Valid(input): Valid<InviteMemberInput>,
) -> laravel::Result<Redirect> {
    user.authorize(WorkspacePolicy::manage_members, &workspace).await?;

    match workspaces::invite_member(&workspace, &user, &input.email, &input.role).await? {
        Ok((inv, _)) => {
            Ok(Redirect::to("/teams/settings").with("status", format!("Invitation sent to {}.", inv.email)))
        }
        Err(msg) => Err(InvalidInput::new().with("email", msg).into()),
    }
}

pub async fn revoke_invitation(
    Authenticated(user): Authenticated<User>,
    workspace_invitation: WorkspaceInvitation,
) -> laravel::Result<Redirect> {
    user.authorize(WorkspaceInvitationPolicy::delete, &workspace_invitation)
        .await?;
    workspace_invitation.delete().await?;
    Ok(Redirect::to("/teams/settings").with("status", "Invitation revoked."))
}

pub async fn show_invitation(Authenticated(_user): Authenticated<User>, request: Request) -> laravel::Result<Page> {
    let token = request.route_as::<String>("token").unwrap_or_default();
    let pending = workspaces::find_pending_invitation(&token).await?;
    let workspace_name = if let Some(ref inv) = pending {
        Workspace::find(inv.workspace_id).await?.map(|w| w.name)
    } else {
        None
    };

    Ok(inertia::render(
        "teams/invitation",
        props! {
            token,
            valid => pending.is_some(),
            workspaceName => workspace_name,
            role => pending.as_ref().map(|i| i.role.clone()),
            email => pending.as_ref().map(|i| i.email.clone()),
        },
    ))
}

pub async fn accept_invitation(
    Authenticated(user): Authenticated<User>,
    session: Session,
    request: Request,
) -> laravel::Result<Redirect> {
    let token = request.route_as::<String>("token").unwrap_or_default();
    match workspaces::accept_invitation(&token, &user).await? {
        Ok(ws) => {
            session.put(workspaces::ACTIVE_WORKSPACE_SESSION_KEY, ws.id);
            Ok(Redirect::to("/dashboard").with("status", format!("Joined workspace `{}`.", ws.name)))
        }
        Err(msg) => Ok(Redirect::to("/dashboard").with("status", msg)),
    }
}

pub async fn update_member_role(
    Authenticated(user): Authenticated<User>,
    workspace: Workspace,
    mut workspace_member: WorkspaceMember,
    Valid(input): Valid<UpdateMemberRoleInput>,
) -> laravel::Result<Redirect> {
    user.authorize(WorkspacePolicy::manage_members, &workspace).await?;
    if workspace_member.workspace_id != workspace.id {
        return Err(laravel::Error::new(
            laravel::http::StatusCode::NOT_FOUND,
            std::io::Error::new(std::io::ErrorKind::NotFound, "Not found."),
        ));
    }
    if workspace_member.user_id == workspace.owner_id {
        return Err(InvalidInput::new()
            .with("role", "Cannot change the workspace owner's role.")
            .into());
    }
    let next_role = input.role.trim().to_ascii_lowercase();
    if !matches!(next_role.as_str(), "admin" | "member") {
        return Err(InvalidInput::new()
            .with("role", "Role must be `admin` or `member`.")
            .into());
    }

    update!(workspace_member { role: next_role }).await?;
    Ok(Redirect::to("/teams/settings").with("status", "Member role updated."))
}

pub async fn remove_member(
    Authenticated(user): Authenticated<User>,
    workspace: Workspace,
    workspace_member: WorkspaceMember,
) -> laravel::Result<Redirect> {
    user.authorize(WorkspacePolicy::manage_members, &workspace).await?;
    if workspace_member.workspace_id != workspace.id {
        return Err(laravel::Error::new(
            laravel::http::StatusCode::NOT_FOUND,
            std::io::Error::new(std::io::ErrorKind::NotFound, "Not found."),
        ));
    }
    if workspace_member.user_id == workspace.owner_id {
        return Err(InvalidInput::new()
            .with("member", "Cannot remove the workspace owner.")
            .into());
    }
    let removed_user_id = workspace_member.user_id;
    let workspace_id = workspace.id;
    workspace_member.delete().await?;

    // Revoke all API tokens issued to the removed member in this workspace and disconnect their active tunnels.
    let member_tokens = crate::models::ApiToken::query()
        .filter(
            crate::models::ApiToken::workspace_id.eq(workspace_id)
                & crate::models::ApiToken::user_id.eq(removed_user_id)
                & crate::models::ApiToken::revoked_at.is_null(),
        )
        .get()
        .await?;
    for mut tok in member_tokens {
        let _ = update!(tok {
            revoked_at: Some(laravel::now()),
        })
        .await;
    }

    let active_sessions = crate::models::TunnelSession::query()
        .filter(
            crate::models::TunnelSession::workspace_id.eq(workspace_id)
                & crate::models::TunnelSession::user_id.eq(Some(removed_user_id))
                & crate::models::TunnelSession::disconnected_at.is_null(),
        )
        .get()
        .await?;
    for mut sess in active_sessions {
        let _ = crate::actions::edge_commands::publish_force_disconnect(
            &sess.edge_node_id,
            &sess.id.to_string(),
            "Removed from workspace.",
        )
        .await;
        let _ = update!(sess {
            disconnected_at: Some(laravel::now()),
            disconnect_reason: Some("member_removed".to_owned()),
        })
        .await;
    }

    Ok(Redirect::to("/teams/settings").with("status", "Member removed from workspace."))
}
