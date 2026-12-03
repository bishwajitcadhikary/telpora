use laravel::auth::{Auth, Authenticated};
use laravel::prelude::*;
use subtle::ConstantTimeEq;

use crate::actions::audit;
use crate::actions::oauth::{self, LiveOAuthExchange, OAuthExchange};
use crate::models::{SocialAccount, SocialAccountPolicy, User};

pub async fn redirect(session: Session, request: Request) -> laravel::Result<Redirect> {
    let provider = request
        .route_as::<String>("provider")
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let pkce = oauth::generate_pkce();
    let callback_url = format!(
        "{}/auth/oauth/{provider}/callback",
        laravel::config().app.url.trim_end_matches('/')
    );

    let authorize_url = match oauth::build_authorize_url(&provider, &pkce, &callback_url) {
        Ok(url) => url,
        Err(msg) => return Ok(Redirect::to("/login").with("status", msg)),
    };

    session.put("oauth_state", pkce.state);
    session.put("oauth_verifier", pkce.code_verifier);
    session.put("oauth_provider", provider);

    Ok(Redirect::to(authorize_url))
}

pub async fn callback(auth: Auth<User>, session: Session, request: Request) -> laravel::Result<Redirect> {
    let provider = request
        .route_as::<String>("provider")
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();

    let query_pairs: std::collections::HashMap<String, String> =
        url::form_urlencoded::parse(request.uri().query().unwrap_or("").as_bytes())
            .into_owned()
            .collect();

    let Some(code) = query_pairs.get("code").filter(|s| !s.is_empty()) else {
        return Ok(Redirect::to("/login").with("status", "OAuth authorization was cancelled or missing code."));
    };
    let Some(returned_state) = query_pairs.get("state").filter(|s| !s.is_empty()) else {
        return Ok(Redirect::to("/login").with("status", "OAuth callback missing CSRF state."));
    };

    let expected_state = session.get::<String>("oauth_state").unwrap_or_default();
    let code_verifier = session.get::<String>("oauth_verifier").unwrap_or_default();
    let expected_provider = session.get::<String>("oauth_provider").unwrap_or_default();
    session.forget("oauth_state");
    session.forget("oauth_verifier");
    session.forget("oauth_provider");

    let state_matches = !expected_state.is_empty()
        && expected_state.len() == returned_state.len()
        && bool::from(expected_state.as_bytes().ct_eq(returned_state.as_bytes()));

    if !state_matches || expected_provider != provider {
        return Ok(Redirect::to("/login").with("status", "Invalid OAuth state. Please try again."));
    }

    let callback_url = format!(
        "{}/auth/oauth/{provider}/callback",
        laravel::config().app.url.trim_end_matches('/')
    );
    let exchange = LiveOAuthExchange;
    let profile = match exchange
        .exchange_code(&provider, code, &code_verifier, &callback_url)
        .await
    {
        Ok(p) => p,
        Err(err) => return Ok(Redirect::to("/login").with("status", err)),
    };

    let current_uid = request.user::<User>().await?.map(|u| u.id);
    match oauth::complete_oauth_profile(profile, current_uid).await? {
        Ok(user) => {
            if current_uid.is_some() {
                Ok(Redirect::to("/settings/security").with("status", format!("Linked {provider} account.")))
            } else if user.has_two_factor_enabled() {
                let expires_at = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs() as i64
                    + 300;
                session.put("pending_2fa_user_id", user.id);
                session.put("pending_2fa_remember", false);
                session.put("pending_2fa_expires_at", expires_at);
                Ok(Redirect::to("/two-factor-challenge"))
            } else {
                auth.login(&user).await?;
                Ok(Redirect::to("/dashboard"))
            }
        }
        Err(err) => {
            let dest = if current_uid.is_some() {
                "/settings/security"
            } else {
                "/login"
            };
            Ok(Redirect::to(dest).with("status", err))
        }
    }
}

pub async fn unlink(
    Authenticated(user): Authenticated<User>,
    session: Session,
    social_account: SocialAccount,
) -> laravel::Result<Redirect> {
    if session.get::<i64>("impersonator_user_id").is_some() {
        return Err(laravel::Error::new(
            laravel::http::StatusCode::FORBIDDEN,
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "Cannot unlink OAuth accounts while impersonating a user.",
            ),
        ));
    }
    user.authorize(SocialAccountPolicy::delete, &social_account).await?;

    if !oauth::can_unlink_social_account(&user, social_account.id).await? {
        return Ok(Redirect::to("/settings/security").with(
            "status",
            "Cannot unlink your only sign-in method. Set a password or add a passkey first.",
        ));
    }

    let provider = social_account.provider.clone();
    let account_id = social_account.id;
    social_account.delete().await?;
    audit::record(
        Some(user.id),
        None,
        None,
        "oauth.unlinked",
        Some("social_account"),
        Some(account_id.to_string()),
        serde_json::json!({ "provider": provider }),
        None,
    )
    .await?;
    Ok(Redirect::to("/settings/security").with("status", format!("Unlinked {provider} account.")))
}
