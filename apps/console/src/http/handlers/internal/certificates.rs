use laravel::http::{Request, Response, StatusCode};
use laravel::prelude::*;

use crate::actions::{domains, tunnels};

pub async fn can_issue(request: Request) -> laravel::Result<Response> {
    let has_secret = tunnels::verify_internal_secret(request.header("x-telpora-internal-secret"));
    let is_direct_loopback = request.ip().is_loopback() && request.header("x-forwarded-for").is_none();

    if !has_secret && !is_direct_loopback {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }

    let Some(domain) = query_value(&request, "domain") else {
        return Ok(StatusCode::NOT_FOUND.into_response());
    };

    if domains::can_issue_certificate(&domain).await? {
        Ok((StatusCode::OK, "ok").into_response())
    } else {
        Ok(StatusCode::NOT_FOUND.into_response())
    }
}

pub async fn offline_error_page(request: Request) -> laravel::Result<Response> {
    let Some(host) = query_value(&request, "host") else {
        return Ok(StatusCode::NOT_FOUND.into_response());
    };

    match domains::lookup_offline_error_page(&host).await? {
        Some(html) => Ok((StatusCode::OK, Json(serde_json::json!({ "html": html }))).into_response()),
        None => Ok(StatusCode::NOT_FOUND.into_response()),
    }
}

fn query_value(request: &Request, key: &str) -> Option<String> {
    let query = request.uri().query()?;
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == key && !v.is_empty() {
            return Some(v.to_owned());
        }
    }
    None
}
