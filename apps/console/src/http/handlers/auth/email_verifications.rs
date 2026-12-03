use laravel::auth::{Authenticated, EmailVerification};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::http::handlers::dashboard;
use crate::models::User;

#[laravel::auth::page(verification_notice)]
pub async fn show(Authenticated(user): Authenticated<User>) -> Page {
    inertia::render(
        "auth/verify-email",
        props! {
            email => user.email,
            verified => user.email_verified_at.is_some(),
        },
    )
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    verification: EmailVerification<User>,
) -> laravel::Result<Redirect> {
    if user.email_verified_at.is_some() {
        return Ok(redirect!(dashboard::index));
    }

    verification.send_link(&user).await?;

    Ok(Redirect::back().with(
        "status",
        "A fresh verification link has been sent to your email address.",
    ))
}

#[laravel::auth::page(verify_email)]
pub async fn verify(verification: EmailVerification<User>) -> laravel::Result<Redirect> {
    verification.verify().await?;

    Ok(Redirect::intended(dashboard::index, ()).with("status", "Your email address has been verified."))
}
