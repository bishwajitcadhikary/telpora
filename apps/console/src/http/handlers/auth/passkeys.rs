use std::time::{SystemTime, UNIX_EPOCH};

use laravel::auth::{Auth, Authenticated};
use laravel::http::{Response, StatusCode};
use laravel::model::update;
use laravel::prelude::*;
use serde::Deserialize;
use serde_json::{Value, json};
use webauthn_rs::prelude::{
    PasskeyAuthentication, PasskeyRegistration, PublicKeyCredential, RegisterPublicKeyCredential,
};

use crate::actions::passkeys;
use crate::models::{Passkey, PasskeyPolicy, User};

const WEBAUTHN_CHALLENGE_TTL_SECS: i64 = 300;

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

#[derive(Debug, Deserialize)]
struct PasskeyFinishRegPayload {
    name: String,
    credential: RegisterPublicKeyCredential,
}

#[derive(Debug, Deserialize)]
struct PasskeyLoginStartPayload {
    email: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RenamePasskeyInput {
    #[validate(required, max_length(120))]
    pub name: String,
}

pub async fn register_start(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Response> {
    if session.get::<i64>("impersonator_user_id").is_some() {
        return Ok((
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Cannot register passkeys while impersonating a user." })),
        )
            .into_response());
    }
    let (ccr, reg_state) = passkeys::start_registration(&user).await?;
    if let Ok(serialized) = serde_json::to_string(&reg_state) {
        session.put("webauthn_reg_state", serialized);
        session.put("webauthn_reg_expires_at", now_unix_secs() + WEBAUTHN_CHALLENGE_TTL_SECS);
    }
    Ok((StatusCode::OK, Json(ccr)).into_response())
}

pub async fn register_finish(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Json(raw): Json<Value>,
) -> laravel::Result<Response> {
    if session.get::<i64>("impersonator_user_id").is_some() {
        return Ok((
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Cannot register passkeys while impersonating a user." })),
        )
            .into_response());
    }
    let payload: PasskeyFinishRegPayload = serde_json::from_value(raw)
        .map_err(|e| laravel::Error::msg(format!("invalid passkey registration payload: {e}")))?;

    let state_json = session.get::<String>("webauthn_reg_state");
    let expires_at = session.get::<i64>("webauthn_reg_expires_at").unwrap_or(0);
    session.forget("webauthn_reg_state");
    session.forget("webauthn_reg_expires_at");

    let Some(state_json) = state_json.filter(|_| now_unix_secs() <= expires_at) else {
        return Ok((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Registration challenge expired." })),
        )
            .into_response());
    };

    let reg_state: PasskeyRegistration = serde_json::from_str(&state_json)
        .map_err(|e| laravel::Error::msg(format!("invalid stored passkey state: {e}")))?;

    match passkeys::finish_registration(&user, &payload.name, &payload.credential, &reg_state).await? {
        Ok(saved) => Ok((StatusCode::OK, Json(json!({ "id": saved.id, "name": saved.name }))).into_response()),
        Err(msg) => Ok((StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": msg }))).into_response()),
    }
}

pub async fn login_start(session: Session, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let payload: PasskeyLoginStartPayload =
        serde_json::from_value(raw).map_err(|e| laravel::Error::msg(format!("invalid passkey login payload: {e}")))?;

    let Some((rcr, auth_state, user_id)) = passkeys::start_authentication_for_email(&payload.email).await? else {
        return Ok((
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "No passkey found for that account." })),
        )
            .into_response());
    };

    if let Ok(serialized) = serde_json::to_string(&auth_state) {
        session.put("webauthn_auth_state", serialized);
        session.put("webauthn_auth_user_id", user_id);
        session.put(
            "webauthn_auth_expires_at",
            now_unix_secs() + WEBAUTHN_CHALLENGE_TTL_SECS,
        );
    }

    Ok((StatusCode::OK, Json(rcr)).into_response())
}

pub async fn login_finish(auth: Auth<User>, session: Session, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let cred_value = raw.get("credential").cloned().unwrap_or(raw);
    let credential: PublicKeyCredential = serde_json::from_value(cred_value)
        .map_err(|e| laravel::Error::msg(format!("invalid passkey assertion payload: {e}")))?;

    let state_json = session.get::<String>("webauthn_auth_state");
    let user_id = session.get::<i64>("webauthn_auth_user_id");
    let expires_at = session.get::<i64>("webauthn_auth_expires_at").unwrap_or(0);
    session.forget("webauthn_auth_state");
    session.forget("webauthn_auth_user_id");
    session.forget("webauthn_auth_expires_at");

    let (Some(state_json), Some(user_id)) = (state_json.filter(|_| now_unix_secs() <= expires_at), user_id) else {
        return Ok((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Authentication challenge expired." })),
        )
            .into_response());
    };

    let auth_state: PasskeyAuthentication = serde_json::from_str(&state_json)
        .map_err(|e| laravel::Error::msg(format!("invalid stored passkey auth state: {e}")))?;

    match passkeys::finish_authentication(user_id, &credential, &auth_state).await? {
        Ok(user) => {
            auth.login(&user).await?;
            Ok((StatusCode::OK, Json(json!({ "redirect": "/dashboard" }))).into_response())
        }
        Err(msg) => Ok((StatusCode::UNAUTHORIZED, Json(json!({ "error": msg }))).into_response()),
    }
}

pub async fn rename(
    Authenticated(user): Authenticated<User>,
    mut passkey: Passkey,
    Valid(input): Valid<RenamePasskeyInput>,
) -> laravel::Result<Redirect> {
    user.authorize(PasskeyPolicy::update, &passkey).await?;
    update!(passkey {
        name: input.name.trim().to_owned(),
    })
    .await?;
    Ok(Redirect::to("/settings/security").with("status", "Passkey renamed."))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    passkey: Passkey,
) -> laravel::Result<Redirect> {
    if session.get::<i64>("impersonator_user_id").is_some() {
        return Err(laravel::Error::new(
            StatusCode::FORBIDDEN,
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "Cannot revoke passkeys while impersonating a user.",
            ),
        ));
    }
    user.authorize(PasskeyPolicy::delete, &passkey).await?;
    passkey.delete().await?;
    Ok(Redirect::to("/settings/security").with("status", "Passkey revoked."))
}
