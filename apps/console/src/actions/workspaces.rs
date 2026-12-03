use laravel::model::{create, update};
use laravel::prelude::Request;
use laravel::session::Session;
use laravel::time::ToSpan;
use rand::Rng;
use serde::Serialize;

use crate::actions::tokens;
use crate::mail::workspace_invitation::WorkspaceInvitationEmail;
use crate::models::{Plan, User, Workspace, WorkspaceInvitation, WorkspaceMember};

pub const ACTIVE_WORKSPACE_SESSION_KEY: &str = "active_workspace_id";

#[derive(Debug, Clone, Serialize)]
pub struct UserWorkspaceSummary {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub is_personal: bool,
    pub role: String,
}

pub async fn create_personal_workspace(user: &User) -> laravel::Result<Workspace> {
    let plan = Plan::default_plan().await?;
    let slug = unique_slug_for(&user.name, user.id);

    let workspace = create!(Workspace {
        name: format!("{}'s Workspace", user.name),
        slug,
        owner_id: user.id,
        is_personal: true,
        plan_id: plan.id,
    })
    .await?;

    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "owner",
    })
    .await?;

    Ok(workspace)
}

pub async fn create_team_workspace(owner: &User, name: &str) -> laravel::Result<Workspace> {
    let plan = Plan::default_plan().await?;
    let clean_name = name.trim();
    let slug = unique_slug_for(clean_name, owner.id);

    let workspace = create!(Workspace {
        name: clean_name.to_owned(),
        slug,
        owner_id: owner.id,
        is_personal: false,
        plan_id: plan.id,
    })
    .await?;

    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: owner.id,
        role: "owner",
    })
    .await?;

    Ok(workspace)
}

pub async fn active_workspace_for(user: &User) -> laravel::Result<(Workspace, Plan)> {
    let workspace = if let Some(existing) = Workspace::query()
        .filter(Workspace::owner_id.eq(user.id) & Workspace::is_personal.eq(true))
        .first()
        .await?
    {
        existing
    } else if let Some(membership) = WorkspaceMember::query()
        .filter(WorkspaceMember::user_id.eq(user.id))
        .first()
        .await?
    {
        Workspace::find_or_fail(membership.workspace_id).await?
    } else {
        create_personal_workspace(user).await?
    };

    let plan = Plan::find_or_fail(workspace.plan_id).await?;
    Ok((workspace, plan))
}

pub async fn active_workspace_for_session(user: &User, session: &Session) -> laravel::Result<(Workspace, Plan)> {
    if let Some(selected_id) = session.get::<i64>(ACTIVE_WORKSPACE_SESSION_KEY)
        && WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(selected_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await?
            .is_some()
        && let Some(workspace) = Workspace::find(selected_id).await?
    {
        let plan = Plan::find_or_fail(workspace.plan_id).await?;
        return Ok((workspace, plan));
    }

    active_workspace_for(user).await
}

pub async fn active_workspace_for_request(user: &User, request: &Request) -> laravel::Result<(Workspace, Plan)> {
    if let Ok(session) = request.session() {
        return active_workspace_for_session(user, session).await;
    }

    active_workspace_for(user).await
}

pub async fn list_user_workspaces(user: &User) -> laravel::Result<Vec<UserWorkspaceSummary>> {
    let memberships = WorkspaceMember::query()
        .filter(WorkspaceMember::user_id.eq(user.id))
        .order_by(WorkspaceMember::created_at.asc())
        .get()
        .await?;

    let mut result = Vec::with_capacity(memberships.len());
    for m in memberships {
        if let Some(ws) = Workspace::find(m.workspace_id).await? {
            result.push(UserWorkspaceSummary {
                id: ws.id,
                name: ws.name,
                slug: ws.slug,
                is_personal: ws.is_personal,
                role: m.role,
            });
        }
    }

    if result.is_empty() {
        let (ws, _) = active_workspace_for(user).await?;
        result.push(UserWorkspaceSummary {
            id: ws.id,
            name: ws.name,
            slug: ws.slug,
            is_personal: ws.is_personal,
            role: "owner".to_owned(),
        });
    }

    Ok(result)
}

pub async fn invite_member(
    workspace: &Workspace,
    inviter: &User,
    email: &str,
    role: &str,
) -> laravel::Result<Result<(WorkspaceInvitation, String), String>> {
    let normalized_email = email.trim().to_ascii_lowercase();
    if !normalized_email.contains('@') || normalized_email.len() > 254 {
        return Ok(Err("Please enter a valid email address.".to_owned()));
    }

    let normalized_role = role.trim().to_ascii_lowercase();
    if !matches!(normalized_role.as_str(), "admin" | "member") {
        return Ok(Err("Role must be either `admin` or `member`.".to_owned()));
    }

    if let Some(existing_user) = User::query().filter(User::email.eq(&normalized_email)).first().await?
        && WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(existing_user.id))
            .first()
            .await?
            .is_some()
    {
        return Ok(Err("This user is already a member of the workspace.".to_owned()));
    }

    let mut raw_bytes = [0_u8; 32];
    rand::rng().fill(&mut raw_bytes);
    let raw_token = hex::encode(raw_bytes);
    let token_hash = tokens::hash_secret(&raw_token);

    let invitation = create!(WorkspaceInvitation {
        workspace_id: workspace.id,
        invited_by_user_id: Some(inviter.id),
        email: &normalized_email,
        role: &normalized_role,
        token_hash,
        expires_at: laravel::now() + 7.days(),
        accepted_at: None,
    })
    .await?;

    let app_cfg = laravel::config();
    let base_url = app_cfg.app.url.trim_end_matches('/');
    let accept_url = format!("{base_url}/teams/invitations/{raw_token}");

    laravel::mail::to(&normalized_email)
        .queue(WorkspaceInvitationEmail {
            workspace_name: workspace.name.clone(),
            inviter_name: inviter.name.clone(),
            role: normalized_role,
            accept_url,
        })
        .await?;

    Ok(Ok((invitation, raw_token)))
}

pub async fn find_pending_invitation(raw_token: &str) -> laravel::Result<Option<WorkspaceInvitation>> {
    let token_hash = tokens::hash_secret(raw_token.trim());
    let Some(inv) = WorkspaceInvitation::query()
        .filter(WorkspaceInvitation::token_hash.eq(&token_hash))
        .first()
        .await?
    else {
        return Ok(None);
    };

    let now_ts: laravel::time::Timestamp = laravel::now().into();
    if inv.accepted_at.is_some() || inv.expires_at <= now_ts {
        return Ok(None);
    }

    Ok(Some(inv))
}

pub async fn accept_invitation(raw_token: &str, user: &User) -> laravel::Result<Result<Workspace, String>> {
    let Some(mut invitation) = find_pending_invitation(raw_token).await? else {
        return Ok(Err("Invitation is invalid, expired, or already accepted.".to_owned()));
    };

    if !user.email.trim().eq_ignore_ascii_case(invitation.email.trim()) {
        return Ok(Err(
            "This invitation was sent to a different email address. Sign in with the invited account to accept."
                .to_owned(),
        ));
    }

    let existing = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(invitation.workspace_id) & WorkspaceMember::user_id.eq(user.id))
        .first()
        .await?;

    if existing.is_none() {
        create!(WorkspaceMember {
            workspace_id: invitation.workspace_id,
            user_id: user.id,
            role: &invitation.role,
        })
        .await?;
    }

    update!(invitation {
        accepted_at: Some(laravel::now()),
    })
    .await?;

    let workspace = Workspace::find_or_fail(invitation.workspace_id).await?;
    Ok(Ok(workspace))
}

fn unique_slug_for(name: &str, user_id: i64) -> String {
    let base: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let trimmed = base.trim_matches('-');
    let prefix = if trimmed.is_empty() {
        format!("team-{user_id}")
    } else {
        trimmed.chars().take(40).collect()
    };
    let suffix: u32 = rand::rng().random_range(1000..=9999);

    format!("{prefix}-{user_id}-{suffix}")
}
