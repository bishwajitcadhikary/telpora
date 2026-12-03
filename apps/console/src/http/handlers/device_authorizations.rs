use laravel::auth::Authenticated;
use laravel::crypt;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::actions::{audit, tokens, workspaces};
use crate::models::{DeviceCode, User, VALID_SCOPES};

#[laravel::query]
pub struct DeviceQuery {
    pub code: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct DeviceDecisionInput {
    #[validate(required, max_length(16))]
    pub user_code: String,
    #[validate(required)]
    pub decision: String,
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
    Query(query): Query<DeviceQuery>,
) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    Ok(inertia::render(
        "auth/device-authorize",
        props! {
            prefilledCode => query.code.unwrap_or_default().to_uppercase(),
            workspace,
            plan,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
    Valid(form): Valid<DeviceDecisionInput>,
) -> laravel::Result<Redirect> {
    let normalized_code = form.user_code.trim().to_uppercase();
    let Some(mut device) = DeviceCode::query()
        .filter(DeviceCode::user_code.eq(&normalized_code))
        .first()
        .await?
    else {
        return Err(InvalidInput::new()
            .with("user_code", "No pending CLI login matches that code.")
            .into());
    };

    if device.is_expired() || device.is_consumed() || device.is_approved() || device.is_denied() {
        return Err(InvalidInput::new()
            .with("user_code", "This CLI login code has expired or was already used.")
            .into());
    }

    let (workspace, _plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    if form.decision == "deny" {
        update!(device {
            workspace_id: Some(workspace.id),
            user_id: Some(user.id),
            denied_at: Some(laravel::now()),
        })
        .await?;

        audit::record(
            Some(user.id),
            None,
            Some(workspace.id),
            "device.denied",
            Some("device_code"),
            Some(device.id.to_string()),
            serde_json::json!({ "client_name": device.client_name }),
            None,
        )
        .await?;

        return Ok(redirect!(show).with("status", "CLI login request denied."));
    }

    let scopes: Vec<String> = VALID_SCOPES.iter().map(|s| (*s).to_owned()).collect();
    let token_name = format!("CLI ({})", device.client_name);
    let issued = tokens::issue(&workspace, &user, &token_name, &scopes, None, None).await?;
    let encrypted = crypt::encrypt_string(&issued.plaintext)?;

    update!(device {
        workspace_id: Some(workspace.id),
        user_id: Some(user.id),
        issued_token_plain_encrypted: Some(encrypted),
        approved_at: Some(laravel::now()),
    })
    .await?;

    audit::record(
        Some(user.id),
        None,
        Some(workspace.id),
        "device.approved",
        Some("device_code"),
        Some(device.id.to_string()),
        serde_json::json!({
            "client_name": device.client_name,
            "token_prefix": issued.record.token_prefix,
        }),
        None,
    )
    .await?;

    Ok(redirect!(show).with("status", "CLI device authorized. You can return to your terminal."))
}
