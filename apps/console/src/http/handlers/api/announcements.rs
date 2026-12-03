use laravel::http::HeaderMap;
use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::api::auth::authenticate_bearer;
use crate::models::{Announcement, AppSetting};

pub async fn index(headers: HeaderMap) -> laravel::Result<Response> {
    let plan_id = if headers.contains_key(laravel::http::header::AUTHORIZATION) {
        match authenticate_bearer(&headers).await? {
            Ok(ctx) => Some(ctx.plan.id),
            Err(_) => None,
        }
    } else {
        None
    };

    let now_ts: laravel::time::Timestamp = laravel::now().into();
    let active = Announcement::query()
        .filter(Announcement::is_active.eq(true))
        .order_by(Announcement::created_at.desc())
        .get()
        .await?;

    let mut items = Vec::new();
    for ann in active {
        if let Some(target) = ann.target_plan_id
            && Some(target) != plan_id
        {
            continue;
        }
        if let Some(starts_at) = ann.starts_at
            && now_ts < starts_at
        {
            continue;
        }
        if let Some(ends_at) = ann.ends_at
            && now_ts > ends_at
        {
            continue;
        }
        items.push(json!({
            "id": ann.id,
            "title": ann.title,
            "message": ann.message,
            "min_client_version": ann.min_client_version,
            "block_below_min_version": ann.block_below_min_version,
            "starts_at": ann.starts_at,
            "ends_at": ann.ends_at,
            "created_at": ann.created_at,
        }));
    }

    let default_motd = AppSetting::find("default_motd".to_owned())
        .await?
        .and_then(|s| s.value.as_str().map(|v| v.trim().to_owned()))
        .filter(|v| !v.is_empty());

    Ok((
        StatusCode::OK,
        Json(json!({
            "announcements": items,
            "default_motd": default_motd,
        })),
    )
        .into_response())
}
