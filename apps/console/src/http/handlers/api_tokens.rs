use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::ToSpan;

use crate::actions::{audit, tokens, workspaces};
use crate::models::{ApiToken, ApiTokenPolicy, User, VALID_SCOPES};

#[laravel::input]
#[validate(authenticated)]
pub struct StoreApiTokenInput {
    #[validate(required, max_length(120))]
    pub name: String,
    pub scopes: Option<Vec<String>>,
    pub expires_in_days: Option<i64>,
    pub allowed_subdomains: Option<String>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let api_tokens = ApiToken::query()
        .filter(ApiToken::workspace_id.eq(workspace.id))
        .order_by(ApiToken::created_at.desc())
        .order_by(ApiToken::id.desc())
        .get()
        .await?;

    Ok(inertia::render(
        "tokens/index",
        props! {
            workspace,
            plan,
            tokens => api_tokens,
            validScopes => VALID_SCOPES,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
    Valid(form): Valid<StoreApiTokenInput>,
) -> laravel::Result<Redirect> {
    let (workspace, _plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let expires_at = form
        .expires_in_days
        .filter(|days| *days > 0)
        .map(|days| (laravel::now() + days.days()).into());

    let allowed_subdomains = form.allowed_subdomains.map(|raw| {
        raw.split(',')
            .map(|item| item.trim().to_lowercase())
            .filter(|item| !item.is_empty())
            .collect::<Vec<_>>()
    });

    let scopes = form.scopes.unwrap_or_default();
    let issued = tokens::issue(
        &workspace,
        &user,
        form.name.trim(),
        &scopes,
        allowed_subdomains,
        expires_at,
    )
    .await?;

    audit::record(
        Some(user.id),
        None,
        Some(workspace.id),
        "token.created",
        Some("api_token"),
        Some(issued.record.id.to_string()),
        serde_json::json!({
            "name": issued.record.name,
            "prefix": issued.record.token_prefix,
            "scopes": issued.record.scopes,
        }),
        None,
    )
    .await?;

    inertia::flash("newToken", issued.plaintext)?;

    Ok(redirect!(index).with("status", "API token created. Copy it now — it will not be shown again."))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, mut token: ApiToken) -> laravel::Result<Redirect> {
    user.authorize(ApiTokenPolicy::delete, &token).await?;

    if !token.is_revoked() {
        update!(token {
            revoked_at: Some(laravel::now()),
        })
        .await?;

        audit::record(
            Some(user.id),
            None,
            Some(token.workspace_id),
            "token.revoked",
            Some("api_token"),
            Some(token.id.to_string()),
            serde_json::json!({ "name": token.name, "prefix": token.token_prefix }),
            None,
        )
        .await?;
    }

    Ok(redirect!(index).with("status", "API token revoked."))
}
