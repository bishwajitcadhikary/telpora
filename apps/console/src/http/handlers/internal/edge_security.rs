use laravel::http::{Response, StatusCode};
use laravel::prelude::*;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::edge_security::{self, OtpError};

#[derive(Debug, Deserialize)]
pub struct SendOtpPayload {
    pub tunnel_session_id: String,
    pub host: String,
    pub email: String,
    #[serde(default = "default_https")]
    pub scheme: String,
    #[serde(default = "default_root")]
    pub redirect_path: String,
}

fn default_https() -> String {
    "https".to_owned()
}

fn default_root() -> String {
    "/".to_owned()
}

#[derive(Debug, Deserialize)]
pub struct VerifyOtpPayload {
    pub tunnel_session_id: String,
    pub email: Option<String>,
    pub code: Option<String>,
    pub magic_token: Option<String>,
}

pub async fn send_otp(Json(raw): Json<Value>) -> laravel::Result<Response> {
    let payload: SendOtpPayload =
        serde_json::from_value(raw).map_err(|err| laravel::Error::msg(format!("invalid otp send payload: {err}")))?;

    match edge_security::send_otp_challenge(
        &payload.tunnel_session_id,
        &payload.host,
        &payload.email,
        &payload.scheme,
        &payload.redirect_path,
    )
    .await?
    {
        Ok(()) => Ok((StatusCode::OK, Json(json!({ "ok": true }))).into_response()),
        Err(OtpError::RateLimited(msg)) => {
            Ok((StatusCode::TOO_MANY_REQUESTS, Json(json!({ "error": msg }))).into_response())
        }
        Err(err) => Ok((StatusCode::BAD_REQUEST, Json(json!({ "error": err.message() }))).into_response()),
    }
}

pub async fn verify_otp(Json(raw): Json<Value>) -> laravel::Result<Response> {
    let payload: VerifyOtpPayload =
        serde_json::from_value(raw).map_err(|err| laravel::Error::msg(format!("invalid otp verify payload: {err}")))?;

    match edge_security::verify_otp_challenge(
        &payload.tunnel_session_id,
        payload.email.as_deref(),
        payload.code.as_deref(),
        payload.magic_token.as_deref(),
    )
    .await?
    {
        Ok(verified_email) => Ok((StatusCode::OK, Json(json!({ "email": verified_email }))).into_response()),
        Err(OtpError::LockedOut(msg)) => {
            Ok((StatusCode::TOO_MANY_REQUESTS, Json(json!({ "error": msg }))).into_response())
        }
        Err(err) => Ok((StatusCode::UNAUTHORIZED, Json(json!({ "error": err.message() }))).into_response()),
    }
}

pub async fn show_ip_preset(request: Request) -> laravel::Result<Response> {
    let slug = request.uri().path().rsplit('/').next().unwrap_or("").to_owned();
    let cidrs = edge_security::lookup_ip_preset(&slug).await?;
    Ok((StatusCode::OK, Json(json!({ "slug": slug, "cidrs": cidrs }))).into_response())
}
