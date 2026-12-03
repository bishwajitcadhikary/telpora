use laravel::http::{HeaderMap, Response, StatusCode};
use laravel::prelude::*;
use serde_json::json;

use crate::actions::tokens;
use crate::models::{ApiToken, Plan, User, Workspace};

pub struct ApiAuthContext {
    pub token: ApiToken,
    pub user: User,
    pub workspace: Workspace,
    pub plan: Plan,
}

pub async fn authenticate_bearer(headers: &HeaderMap) -> laravel::Result<Result<ApiAuthContext, Response>> {
    let bearer = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let Some(token_str) = bearer else {
        return Ok(Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "missing_bearer_token", "message": "Missing Authorization: Bearer token." })),
        )
            .into_response()));
    };

    let client_ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').next().unwrap_or(v).trim().to_owned());

    let Some((token, user, workspace, plan)) = tokens::authenticate_bearer(token_str, client_ip.as_deref()).await?
    else {
        return Ok(Err((
            StatusCode::UNAUTHORIZED,
            Json(
                json!({ "error": "invalid_or_revoked_token", "message": "API token is invalid, expired, or revoked." }),
            ),
        )
            .into_response()));
    };

    Ok(Ok(ApiAuthContext {
        token,
        user,
        workspace,
        plan,
    }))
}

pub fn require_scope(token: &ApiToken, required: &str) -> Option<Response> {
    if token.has_scope(required) {
        None
    } else {
        Some(
            (
                StatusCode::FORBIDDEN,
                Json(json!({
                    "error": "insufficient_scope",
                    "message": format!("This API token requires the `{required}` scope."),
                })),
            )
                .into_response(),
        )
    }
}
