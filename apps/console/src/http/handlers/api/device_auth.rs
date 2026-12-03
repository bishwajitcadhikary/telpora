use laravel::crypt;
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::ToSpan;
use serde_json::json;

use crate::actions::tokens;
use crate::models::DeviceCode;

const DEVICE_TTL_SECONDS: i64 = 600;
const POLL_INTERVAL_SECONDS: u64 = 5;

#[laravel::input]
#[validate(anyone)]
pub struct CreateDeviceCodeInput {
    #[validate(max_length(120))]
    pub client_name: Option<String>,
}

#[laravel::input]
#[validate(anyone)]
pub struct PollDeviceCodeInput {
    #[validate(required, max_length(128))]
    pub device_code: String,
}

pub async fn create_code(Valid(form): Valid<CreateDeviceCodeInput>) -> laravel::Result<Json<serde_json::Value>> {
    let raw_device_code = tokens::generate_device_code();
    let device_code_hash = tokens::hash_secret(&raw_device_code);
    let user_code = tokens::generate_user_code();
    let client_name = form
        .client_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("telpora-cli")
        .to_owned();

    let expires_at = laravel::now() + DEVICE_TTL_SECONDS.seconds();

    create!(DeviceCode {
        device_code_hash,
        user_code: &user_code,
        client_name,
        expires_at,
    })
    .await?;

    let app_url = laravel::config().app.url.clone();
    let base_url = app_url.trim_end_matches('/');
    let verification_uri = format!("{base_url}/device");
    let verification_uri_complete = format!("{verification_uri}?code={user_code}");

    Ok(Json(json!({
        "device_code": raw_device_code,
        "user_code": user_code,
        "verification_uri": verification_uri,
        "verification_uri_complete": verification_uri_complete,
        "expires_in": DEVICE_TTL_SECONDS,
        "interval": POLL_INTERVAL_SECONDS,
    })))
}

pub async fn poll(Valid(form): Valid<PollDeviceCodeInput>) -> laravel::Result<Response> {
    let hash = tokens::hash_secret(form.device_code.trim());
    let Some(device) = DeviceCode::query()
        .filter(DeviceCode::device_code_hash.eq(&hash))
        .first()
        .await?
    else {
        return Ok((StatusCode::BAD_REQUEST, Json(json!({ "error": "expired_token" }))).into_response());
    };

    if device.is_expired() || device.is_consumed() {
        return Ok((StatusCode::BAD_REQUEST, Json(json!({ "error": "expired_token" }))).into_response());
    }

    if device.is_denied() {
        return Ok((StatusCode::BAD_REQUEST, Json(json!({ "error": "access_denied" }))).into_response());
    }

    if !device.is_approved() {
        return Ok((StatusCode::ACCEPTED, Json(json!({ "status": "authorization_pending" }))).into_response());
    }

    let Some(encrypted) = device.issued_token_plain_encrypted.clone() else {
        return Ok((StatusCode::BAD_REQUEST, Json(json!({ "error": "expired_token" }))).into_response());
    };

    // Atomically claim the device code so concurrent polls cannot both receive the plaintext token.
    let claimed = laravel::db::default_connection()?
        .query(
            "UPDATE device_codes SET issued_token_plain_encrypted = NULL, consumed_at = $1 WHERE id = $2 AND consumed_at IS NULL",
        )
        .bind(laravel::now())
        .bind(device.id)
        .update()
        .await?;
    if claimed == 0 {
        return Ok((StatusCode::BAD_REQUEST, Json(json!({ "error": "expired_token" }))).into_response());
    }

    let access_token = crypt::decrypt_string(&encrypted)?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "status": "approved",
            "access_token": access_token,
            "token_type": "Bearer",
        })),
    )
        .into_response())
}
