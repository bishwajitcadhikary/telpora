use laravel::auth::Passwords;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::http::handlers::auth::sessions;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct ForgotPasswordInput {
    #[validate(required, email)]
    pub email: String,
}

#[laravel::query]
pub struct ResetPasswordQuery {
    pub email: Option<String>,
}

#[laravel::input]
#[validate(anyone)]
pub struct ResetPasswordInput {
    #[validate(required)]
    pub token: String,
    #[validate(required, email)]
    pub email: String,
    #[validate(required, min_length(8), confirmed)]
    pub password: Password,
}

pub async fn create() -> Page {
    inertia::render("auth/forgot-password", props! {})
}

pub async fn store(passwords: Passwords<User>, Valid(form): Valid<ForgotPasswordInput>) -> laravel::Result<Redirect> {
    let email = form.email.trim().to_lowercase();
    passwords.send_reset_link(&email).await?;

    Ok(Redirect::back().with(
        "status",
        "If an account exists for that email, we have sent a password reset link.",
    ))
}

#[laravel::auth::page(reset_password)]
pub async fn edit(Params(token): Params<String>, Query(query): Query<ResetPasswordQuery>) -> Page {
    inertia::render(
        "auth/reset-password",
        props! {
            token,
            email => query.email.unwrap_or_default(),
        },
    )
}

pub async fn update(passwords: Passwords<User>, Valid(form): Valid<ResetPasswordInput>) -> laravel::Result<Redirect> {
    let email = form.email.trim().to_lowercase();
    passwords.reset(&email, &form.token, &form.password).await?;

    Ok(redirect!(sessions::create).with("status", "Your password has been reset. Please sign in."))
}
