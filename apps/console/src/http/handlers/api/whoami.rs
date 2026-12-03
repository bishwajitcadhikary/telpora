use laravel::http::HeaderMap;
use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::api::auth::authenticate_bearer;

pub async fn show(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };

    let limits = ctx.workspace.effective_limits(&ctx.plan);

    Ok((
        StatusCode::OK,
        Json(json!({
            "user": {
                "id": ctx.user.id,
                "name": ctx.user.name,
                "email": ctx.user.email,
                "role": ctx.user.role,
                "email_verified": ctx.user.email_verified_at.is_some(),
            },
            "workspace": {
                "id": ctx.workspace.id,
                "name": ctx.workspace.name,
                "slug": ctx.workspace.slug,
                "is_personal": ctx.workspace.is_personal,
            },
            "plan": {
                "slug": ctx.plan.slug,
                "name": ctx.plan.name,
            },
            "limits": limits,
            "token": {
                "id": ctx.token.id,
                "name": ctx.token.name,
                "prefix": ctx.token.token_prefix,
                "scopes": ctx.token.scope_list(),
                "expires_at": ctx.token.expires_at,
                "last_used_at": ctx.token.last_used_at,
            },
        })),
    )
        .into_response())
}
