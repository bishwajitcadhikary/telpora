use laravel::http::{Response, StatusCode};
use laravel::prelude::*;
use serde_json::{Value, json};
use telpora_edge::{OfflineCaptureResult, OfflineWebhookPayload};

use crate::actions::webhook_inbox::{self, CaptureOutcome};

pub async fn capture(Json(raw): Json<Value>) -> laravel::Result<Response> {
    let payload: OfflineWebhookPayload = serde_json::from_value(raw)
        .map_err(|err| laravel::Error::msg(format!("invalid offline webhook payload: {err}")))?;

    match webhook_inbox::capture_offline_webhook(
        &payload.host,
        &payload.method,
        &payload.path,
        payload.query_string.as_deref(),
        &payload.headers,
        payload.body,
        &payload.source_ip,
    )
    .await?
    {
        CaptureOutcome::Queued { delivery_id } => {
            Ok((StatusCode::ACCEPTED, Json(OfflineCaptureResult::Queued { delivery_id })).into_response())
        }
        CaptureOutcome::PayloadTooLarge { .. } => Ok((
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(OfflineCaptureResult::PayloadTooLarge),
        )
            .into_response()),
        CaptureOutcome::NotEnabled => {
            Ok((StatusCode::NOT_FOUND, Json(json!({ "status": "not_enabled" }))).into_response())
        }
    }
}
