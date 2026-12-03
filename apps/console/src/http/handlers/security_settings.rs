use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::config::OAuthConfig;
use crate::models::{Passkey, SocialAccount, User};

pub async fn index(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Page> {
    let social_accounts = SocialAccount::query()
        .filter(SocialAccount::user_id.eq(user.id))
        .order_by(SocialAccount::created_at.asc())
        .get()
        .await?;

    let passkeys = Passkey::query()
        .filter(Passkey::user_id.eq(user.id))
        .order_by(Passkey::created_at.desc())
        .get()
        .await?;

    let pending_otpauth = session.get::<String>("pending_totp_otpauth");
    let fresh_recovery_codes = session.get::<Vec<String>>("fresh_recovery_codes");
    if fresh_recovery_codes.is_some() {
        session.forget("fresh_recovery_codes");
    }

    let oauth = OAuthConfig::current();

    Ok(inertia::render(
        "settings/security",
        props! {
            twoFactorEnabled => user.has_two_factor_enabled(),
            pendingOtpauth => pending_otpauth,
            freshRecoveryCodes => fresh_recovery_codes,
            socialAccounts => social_accounts,
            passkeys,
            oauthGithub => oauth.github_enabled(),
            oauthGoogle => oauth.google_enabled(),
            hasPassword => user.password.is_some(),
        },
    ))
}
