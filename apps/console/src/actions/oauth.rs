use async_trait::async_trait;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use laravel::model::create;
use rand::Rng;
use sha2::{Digest, Sha256};

use crate::actions::{audit, workspaces};
use crate::config::OAuthConfig;
use crate::models::{Passkey, SocialAccount, User};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OAuthProfile {
    pub provider: String,
    pub provider_user_id: String,
    pub email: String,
    pub email_verified: bool,
    pub name: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PkceChallenge {
    pub state: String,
    pub code_verifier: String,
    pub code_challenge: String,
}

pub fn generate_pkce() -> PkceChallenge {
    let mut state_bytes = [0_u8; 24];
    let mut verifier_bytes = [0_u8; 32];
    rand::rng().fill(&mut state_bytes);
    rand::rng().fill(&mut verifier_bytes);

    let state = URL_SAFE_NO_PAD.encode(state_bytes);
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let digest = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(digest);

    PkceChallenge {
        state,
        code_verifier,
        code_challenge,
    }
}

pub fn build_authorize_url(provider: &str, pkce: &PkceChallenge, callback_url: &str) -> Result<String, String> {
    let cfg = OAuthConfig::current();
    match provider {
        "github" => {
            if !cfg.github_enabled() {
                return Err("GitHub OAuth is not configured on this server.".to_owned());
            }
            let mut url = url::Url::parse("https://github.com/login/oauth/authorize").expect("static url");
            url.query_pairs_mut()
                .append_pair("client_id", &cfg.github_client_id)
                .append_pair("redirect_uri", callback_url)
                .append_pair("scope", "read:user user:email")
                .append_pair("state", &pkce.state)
                .append_pair("code_challenge", &pkce.code_challenge)
                .append_pair("code_challenge_method", "S256");
            Ok(url.into())
        }
        "google" => {
            if !cfg.google_enabled() {
                return Err("Google OAuth is not configured on this server.".to_owned());
            }
            let mut url = url::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").expect("static url");
            url.query_pairs_mut()
                .append_pair("client_id", &cfg.google_client_id)
                .append_pair("redirect_uri", callback_url)
                .append_pair("response_type", "code")
                .append_pair("scope", "openid email profile")
                .append_pair("state", &pkce.state)
                .append_pair("code_challenge", &pkce.code_challenge)
                .append_pair("code_challenge_method", "S256");
            Ok(url.into())
        }
        _ => Err(format!("Unsupported OAuth provider `{provider}`.")),
    }
}

#[async_trait]
pub trait OAuthExchange: Send + Sync {
    async fn exchange_code(
        &self,
        provider: &str,
        code: &str,
        code_verifier: &str,
        callback_url: &str,
    ) -> Result<OAuthProfile, String>;
}

pub struct LiveOAuthExchange;

#[async_trait]
impl OAuthExchange for LiveOAuthExchange {
    async fn exchange_code(
        &self,
        provider: &str,
        code: &str,
        code_verifier: &str,
        callback_url: &str,
    ) -> Result<OAuthProfile, String> {
        let cfg = OAuthConfig::current();
        let client = reqwest::Client::builder()
            .user_agent("telpora-server/0.1")
            .timeout(std::time::Duration::from_secs(10))
            .connect_timeout(std::time::Duration::from_secs(5))
            .build()
            .map_err(|e| e.to_string())?;

        match provider {
            "github" => {
                let token_resp: serde_json::Value = client
                    .post("https://github.com/login/oauth/access_token")
                    .header("accept", "application/json")
                    .form(&[
                        ("client_id", cfg.github_client_id.as_str()),
                        ("client_secret", cfg.github_client_secret.as_str()),
                        ("code", code),
                        ("redirect_uri", callback_url),
                        ("code_verifier", code_verifier),
                    ])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .json()
                    .await
                    .map_err(|e| e.to_string())?;

                let access_token = token_resp["access_token"]
                    .as_str()
                    .ok_or_else(|| "GitHub OAuth token exchange failed.".to_owned())?;

                let user_json: serde_json::Value = client
                    .get("https://api.github.com/user")
                    .bearer_auth(access_token)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .json()
                    .await
                    .map_err(|e| e.to_string())?;

                let provider_user_id = user_json["id"]
                    .as_i64()
                    .map(|id| id.to_string())
                    .ok_or_else(|| "GitHub user profile missing ID.".to_owned())?;
                let name = user_json["name"]
                    .as_str()
                    .or_else(|| user_json["login"].as_str())
                    .unwrap_or("GitHub User")
                    .to_owned();
                let avatar_url = user_json["avatar_url"].as_str().map(ToOwned::to_owned);

                let emails: Vec<serde_json::Value> = client
                    .get("https://api.github.com/user/emails")
                    .bearer_auth(access_token)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .json()
                    .await
                    .unwrap_or_default();
                let email = emails
                    .iter()
                    .find(|e| e["primary"].as_bool() == Some(true) && e["verified"].as_bool() == Some(true))
                    .or_else(|| emails.iter().find(|e| e["verified"].as_bool() == Some(true)))
                    .and_then(|e| e["email"].as_str())
                    .map(|s| s.to_ascii_lowercase())
                    .ok_or_else(|| "No verified email found on GitHub account.".to_owned())?;

                Ok(OAuthProfile {
                    provider: "github".to_owned(),
                    provider_user_id,
                    email,
                    email_verified: true,
                    name,
                    avatar_url,
                })
            }
            "google" => {
                let token_resp: serde_json::Value = client
                    .post("https://oauth2.googleapis.com/token")
                    .form(&[
                        ("client_id", cfg.google_client_id.as_str()),
                        ("client_secret", cfg.google_client_secret.as_str()),
                        ("code", code),
                        ("redirect_uri", callback_url),
                        ("code_verifier", code_verifier),
                        ("grant_type", "authorization_code"),
                    ])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .json()
                    .await
                    .map_err(|e| e.to_string())?;

                let access_token = token_resp["access_token"]
                    .as_str()
                    .ok_or_else(|| "Google OAuth token exchange failed.".to_owned())?;

                let user_json: serde_json::Value = client
                    .get("https://openidconnect.googleapis.com/v1/userinfo")
                    .bearer_auth(access_token)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .json()
                    .await
                    .map_err(|e| e.to_string())?;

                let provider_user_id = user_json["sub"]
                    .as_str()
                    .ok_or_else(|| "Google userinfo missing subject.".to_owned())?
                    .to_owned();
                let email = user_json["email"]
                    .as_str()
                    .map(|s| s.to_ascii_lowercase())
                    .ok_or_else(|| "Google userinfo missing email.".to_owned())?;
                let email_verified = user_json["email_verified"].as_bool().unwrap_or(false);
                if !email_verified {
                    return Err("Google account email is not verified.".to_owned());
                }
                let name = user_json["name"].as_str().unwrap_or(&email).to_owned();
                let avatar_url = user_json["picture"].as_str().map(ToOwned::to_owned);

                Ok(OAuthProfile {
                    provider: "google".to_owned(),
                    provider_user_id,
                    email,
                    email_verified,
                    name,
                    avatar_url,
                })
            }
            _ => Err(format!("Unsupported OAuth provider `{provider}`.")),
        }
    }
}

pub async fn complete_oauth_profile(
    profile: OAuthProfile,
    current_user_id: Option<i64>,
) -> laravel::Result<Result<User, String>> {
    let existing_link = SocialAccount::query()
        .filter(
            SocialAccount::provider.eq(&profile.provider)
                & SocialAccount::provider_user_id.eq(&profile.provider_user_id),
        )
        .first()
        .await?;

    if let Some(current_uid) = current_user_id {
        if let Some(link) = existing_link {
            if link.user_id != current_uid {
                return Ok(Err(format!(
                    "This {} account is already linked to another user.",
                    profile.provider
                )));
            }
            let user = User::find_or_fail(current_uid).await?;
            return Ok(Ok(user));
        }

        create!(SocialAccount {
            user_id: current_uid,
            provider: &profile.provider,
            provider_user_id: &profile.provider_user_id,
            email: Some(profile.email.clone()),
            avatar_url: profile.avatar_url.clone(),
        })
        .await?;

        let user = User::find_or_fail(current_uid).await?;
        audit::record(
            Some(user.id),
            None,
            None,
            "oauth.linked",
            Some("social_account"),
            None,
            serde_json::json!({ "provider": profile.provider }),
            None,
        )
        .await?;
        return Ok(Ok(user));
    }

    if let Some(link) = existing_link {
        let user = User::find_or_fail(link.user_id).await?;
        if user.is_suspended() {
            return Ok(Err("Your account is suspended.".to_owned()));
        }
        return Ok(Ok(user));
    }

    let normalized_email = profile.email.trim().to_ascii_lowercase();
    let user = if let Some(existing_user) = User::query().filter(User::email.eq(&normalized_email)).first().await? {
        if existing_user.is_suspended() {
            return Ok(Err("Your account is suspended.".to_owned()));
        }
        if !profile.email_verified || existing_user.email_verified_at.is_none() {
            return Ok(Err(
                "An account with this email already exists and must be verified before linking OAuth.".to_owned(),
            ));
        }
        existing_user
    } else {
        let registration_enabled = crate::models::AppSetting::find("registration_enabled".to_owned())
            .await?
            .and_then(|s| s.value.as_bool())
            .unwrap_or(true);
        if !registration_enabled {
            return Ok(Err("New user registrations are currently disabled.".to_owned()));
        }

        let created = create!(User {
            name: &profile.name,
            email: &normalized_email,
            email_verified_at: if profile.email_verified {
                Some(laravel::now())
            } else {
                None
            },
            role: "user",
        })
        .await?;
        workspaces::create_personal_workspace(&created).await?;
        created
    };

    create!(SocialAccount {
        user_id: user.id,
        provider: &profile.provider,
        provider_user_id: &profile.provider_user_id,
        email: Some(normalized_email),
        avatar_url: profile.avatar_url,
    })
    .await?;

    Ok(Ok(user))
}

pub async fn can_unlink_social_account(user: &User, account_id: i64) -> laravel::Result<bool> {
    if user.password.is_some() {
        return Ok(true);
    }
    let other_social = SocialAccount::query()
        .filter(SocialAccount::user_id.eq(user.id) & SocialAccount::id.ne(account_id))
        .count()
        .await?;
    if other_social > 0 {
        return Ok(true);
    }
    let passkeys = Passkey::query().filter(Passkey::user_id.eq(user.id)).count().await?;
    Ok(passkeys > 0)
}
