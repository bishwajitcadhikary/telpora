use laravel::auth::{Auth, Authenticated};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::actions::two_factor;
use crate::http::handlers::dashboard;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct TwoFactorChallengeInput {
    #[validate(required, max_length(32))]
    pub code: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ConfirmTwoFactorInput {
    #[validate(required, max_length(16))]
    pub code: String,
}

pub async fn challenge_show() -> Page {
    inertia::render("auth/two-factor-challenge", props! {})
}

fn reject_if_impersonating(session: &Session, action: &str) -> laravel::Result<()> {
    if session.get::<i64>("impersonator_user_id").is_some() {
        return Err(laravel::Error::new(
            laravel::http::StatusCode::FORBIDDEN,
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                format!("Cannot {action} while impersonating a user."),
            ),
        ));
    }
    Ok(())
}

pub async fn challenge_verify(
    auth: Auth<User>,
    session: Session,
    Valid(input): Valid<TwoFactorChallengeInput>,
) -> laravel::Result<Redirect> {
    let Some(user_id) = session.get::<i64>("pending_2fa_user_id") else {
        return Ok(Redirect::to("/login"));
    };
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    if let Some(expires_at) = session.get::<i64>("pending_2fa_expires_at")
        && now_secs > expires_at
    {
        session.forget("pending_2fa_user_id");
        session.forget("pending_2fa_remember");
        session.forget("pending_2fa_expires_at");
        return Ok(Redirect::to("/login").with("status", "Two-factor challenge expired. Please sign in again."));
    }
    let remember = session.get::<bool>("pending_2fa_remember").unwrap_or(false);

    let Some(user) = User::find(user_id).await? else {
        return Ok(Redirect::to("/login"));
    };
    if user.is_suspended() {
        session.forget("pending_2fa_user_id");
        session.forget("pending_2fa_remember");
        session.forget("pending_2fa_expires_at");
        return Ok(Redirect::to("/login").with("status", "This account has been suspended."));
    }

    if !two_factor::verify_challenge(user.clone(), &input.code).await? {
        return Err(InvalidInput::new()
            .with("code", "The authentication code or recovery code is invalid.")
            .into());
    }

    session.forget("pending_2fa_user_id");
    session.forget("pending_2fa_remember");
    session.forget("pending_2fa_expires_at");
    auth.login(&user).remember(remember).await?;

    Ok(Redirect::intended(dashboard::index, ()))
}

pub async fn provision(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Redirect> {
    reject_if_impersonating(&session, "modify 2FA")?;
    let prov = two_factor::begin_provisioning(&user)?;
    session.put("pending_totp_secret", prov.secret_base32);
    session.put("pending_totp_otpauth", prov.otpauth_url);
    Ok(Redirect::to("/settings/security").with("status", "Scan the QR code and enter a 6-digit code to confirm 2FA."))
}

pub async fn confirm(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<ConfirmTwoFactorInput>,
) -> laravel::Result<Redirect> {
    reject_if_impersonating(&session, "confirm 2FA")?;
    let Some(secret) = session.get::<String>("pending_totp_secret") else {
        return Err(InvalidInput::new()
            .with("code", "Start 2FA setup first before confirming.")
            .into());
    };

    match two_factor::confirm_enrollment(user, &secret, &input.code).await? {
        Ok(recovery_codes) => {
            session.forget("pending_totp_secret");
            session.forget("pending_totp_otpauth");
            session.put("fresh_recovery_codes", recovery_codes);
            Ok(Redirect::to("/settings/security")
                .with("status", "Two-factor authentication enabled. Save your recovery codes."))
        }
        Err(msg) => Err(InvalidInput::new().with("code", msg).into()),
    }
}

pub async fn regenerate_codes(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Redirect> {
    reject_if_impersonating(&session, "regenerate 2FA recovery codes")?;
    let codes = two_factor::regenerate_recovery_codes(user).await?;
    session.put("fresh_recovery_codes", codes);
    Ok(Redirect::to("/settings/security").with("status", "Generated 8 new single-use recovery codes."))
}

pub async fn disable(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Redirect> {
    reject_if_impersonating(&session, "disable 2FA")?;
    two_factor::disable_two_factor(user).await?;
    session.forget("pending_totp_secret");
    session.forget("pending_totp_otpauth");
    session.forget("fresh_recovery_codes");
    Ok(Redirect::to("/settings/security").with("status", "Two-factor authentication disabled."))
}
