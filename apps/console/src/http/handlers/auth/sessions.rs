use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::http::handlers::dashboard;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct LoginInput {
    #[validate(required, email)]
    pub email: String,
    #[validate(required)]
    pub password: Password,
    pub remember: Option<bool>,
}

#[laravel::auth::page(login)]
pub async fn create() -> Page {
    let oauth = crate::config::OAuthConfig::current();
    inertia::render(
        "auth/login",
        props! {
            oauthGithub => oauth.github_enabled(),
            oauthGoogle => oauth.google_enabled(),
        },
    )
}

pub async fn store(auth: Auth<User>, session: Session, Valid(form): Valid<LoginInput>) -> laravel::Result<Redirect> {
    let email = form.email.trim().to_lowercase();
    let remember = form.remember.unwrap_or(false);
    let user = auth.attempt(&email, &form.password).remember(remember).await?;

    if user.is_suspended() {
        auth.logout().await?;
        return Err(InvalidInput::new()
            .with("email", "This account has been suspended.")
            .into());
    }

    if user.has_two_factor_enabled() {
        auth.logout().await?;
        let expires_at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64
            + 300;
        session.put("pending_2fa_user_id", user.id);
        session.put("pending_2fa_remember", remember);
        session.put("pending_2fa_expires_at", expires_at);
        return Ok(Redirect::to("/two-factor-challenge"));
    }

    Ok(Redirect::intended(dashboard::index, ()))
}

pub async fn destroy(auth: Auth<User>) -> laravel::Result<Redirect> {
    auth.logout().await?;

    Ok(Redirect::to("/"))
}
