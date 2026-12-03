use axum::body::Body;
use axum::http::header::{AUTHORIZATION, WWW_AUTHENTICATE};
use axum::http::{HeaderMap, HeaderValue, Response, StatusCode};
use axum::response::IntoResponse;
use subtle::ConstantTimeEq;
use telpora_protocol::policy::EdgePolicyConfig;

use crate::policy::hmac::base64_encode;

#[allow(clippy::result_large_err)]
pub fn check_basic_or_bearer(policy: &EdgePolicyConfig, headers: &HeaderMap) -> Result<(), Response<Body>> {
    if let Some(expected_basic) = policy.basic_auth.as_deref().filter(|s| !s.is_empty()) {
        let expected_header = format!("Basic {}", base64_encode(expected_basic.as_bytes()));
        let provided = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or("");

        if !ct_eq_str(provided, &expected_header) {
            let mut resp = (StatusCode::UNAUTHORIZED, "Authentication required.").into_response();
            resp.headers_mut()
                .insert(WWW_AUTHENTICATE, HeaderValue::from_static("Basic realm=\"Telpora\""));
            return Err(resp);
        }
    }

    if let Some(expected_bearer) = policy.bearer_token.as_deref().filter(|s| !s.is_empty()) {
        let expected_header = format!("Bearer {expected_bearer}");
        let provided = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or("");

        if !ct_eq_str(provided, &expected_header) {
            return Err((StatusCode::UNAUTHORIZED, "Invalid or missing Bearer token.").into_response());
        }
    }

    Ok(())
}

fn ct_eq_str(a: &str, b: &str) -> bool {
    a.len() == b.len() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}
