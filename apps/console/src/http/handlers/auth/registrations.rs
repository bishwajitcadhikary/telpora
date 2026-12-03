use laravel::auth::{Auth, EmailVerification};
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::actions::{audit, workspaces};
use crate::config::OAuthConfig;
use crate::http::handlers::dashboard;
use crate::models::{AppSetting, User};

#[laravel::input]
#[validate(anyone)]
pub struct RegisterInput {
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(required, email, max_length(255))]
    pub email: String,
    #[validate(required, min_length(8), confirmed)]
    pub password: Password,
}

pub async fn create() -> Page {
    let oauth_cfg = OAuthConfig::current();
    inertia::render(
        "auth/register",
        props! {
            oauthGithub => oauth_cfg.github_enabled(),
            oauthGoogle => oauth_cfg.google_enabled(),
        },
    )
}

pub async fn store(
    auth: Auth<User>,
    verification: EmailVerification<User>,
    Valid(form): Valid<RegisterInput>,
) -> laravel::Result<Redirect> {
    if let Some(setting) = AppSetting::query()
        .filter(AppSetting::key.eq("registration_enabled"))
        .first()
        .await?
        && setting.value.as_bool() == Some(false)
    {
        return Err(InvalidInput::new()
            .with("email", "New account registrations are currently paused.")
            .into());
    }

    let email = form.email.trim().to_lowercase();
    if User::query().filter(User::email.eq(&email)).first().await?.is_some() {
        return Err(InvalidInput::new()
            .with("email", "An account with this email already exists.")
            .into());
    }

    let user = create!(User {
        name: form.name.trim(),
        email: &email,
        password: &form.password,
        role: "user",
    })
    .await?;

    let workspace = workspaces::create_personal_workspace(&user).await?;

    audit::record(
        Some(user.id),
        None,
        Some(workspace.id),
        "user.registered",
        Some("user"),
        Some(user.id.to_string()),
        serde_json::json!({ "workspace_slug": workspace.slug }),
        None,
    )
    .await?;

    auth.login(&user).await?;
    verification.send_link(&user).await?;

    Ok(redirect!(dashboard::index))
}
