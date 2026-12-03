use laravel::http::{Response, StatusCode};
use laravel::prelude::*;
use serde::Deserialize;
use serde_json::Value;
use telpora_edge::control_client::{AuthSessionRequest, SessionDisconnectReport, SessionUsageDelta};

use crate::actions::tunnels;

#[derive(Debug, Deserialize)]
pub struct UsageFlushPayload {
    pub deltas: Vec<SessionUsageDelta>,
}

pub async fn authenticate(Json(raw): Json<Value>) -> laravel::Result<Response> {
    let payload: AuthSessionRequest =
        serde_json::from_value(raw).map_err(|err| laravel::Error::msg(format!("invalid auth payload: {err}")))?;

    match tunnels::authenticate_session(payload).await {
        Ok(grant) => Ok((StatusCode::OK, Json(grant)).into_response()),
        Err(reject) => Ok((StatusCode::FORBIDDEN, Json(reject)).into_response()),
    }
}

pub async fn disconnect(Json(raw): Json<Value>) -> laravel::Result<Response> {
    let report: SessionDisconnectReport =
        serde_json::from_value(raw).map_err(|err| laravel::Error::msg(format!("invalid disconnect payload: {err}")))?;

    tunnels::report_session_closed(report).await?;

    Ok(StatusCode::NO_CONTENT.into_response())
}

pub async fn flush_usage(Json(raw): Json<Value>) -> laravel::Result<Response> {
    let payload: UsageFlushPayload =
        serde_json::from_value(raw).map_err(|err| laravel::Error::msg(format!("invalid usage payload: {err}")))?;

    let exceeded_workspace_ids = tunnels::report_usage_batch(payload.deltas).await?;

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "exceeded_workspace_ids": exceeded_workspace_ids })),
    )
        .into_response())
}
