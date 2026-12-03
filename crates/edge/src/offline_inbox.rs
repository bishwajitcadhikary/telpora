use std::sync::Arc;

use axum::body::Body;
use axum::http::header::HeaderValue;
use axum::http::{Request, Response, StatusCode};
use axum::response::IntoResponse;

use crate::control_client::{OfflineCaptureResult, OfflineWebhookPayload};
use crate::hub::SessionHub;

const MAX_OFFLINE_CAPTURE_BYTES: usize = 10 * 1024 * 1024;

#[allow(clippy::result_large_err)]
pub async fn try_capture_offline_request(
    hub: &Arc<SessionHub>,
    host: &str,
    req: Request<Body>,
    source_ip: &str,
) -> Result<Response<Body>, Request<Body>> {
    // Never re-capture an inbox replay request (prevents infinite duplicate queue loops if tunnel drops mid-replay).
    if req
        .headers()
        .get("x-telpora-inbox-replay")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v == "1")
    {
        return Err(req);
    }

    let method = req.method().as_str().to_owned();
    let path = req.uri().path().to_owned();
    let query_string = req.uri().query().map(ToOwned::to_owned);
    let headers: Vec<(String, String)> = req
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_owned(), v.to_str().unwrap_or("").to_owned()))
        .collect();

    let (parts, body) = req.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, MAX_OFFLINE_CAPTURE_BYTES).await else {
        return Ok((StatusCode::PAYLOAD_TOO_LARGE, "Webhook payload exceeds capture limit.").into_response());
    };

    let payload = OfflineWebhookPayload {
        host: host.to_owned(),
        method,
        path,
        query_string,
        headers,
        body: bytes.to_vec(),
        source_ip: source_ip.to_owned(),
    };

    match hub.control_plane.capture_offline_webhook(payload).await {
        Ok(OfflineCaptureResult::Queued { delivery_id }) => {
            let mut resp = (StatusCode::ACCEPTED, "Webhook queued in Telpora Cloud Inbox.").into_response();
            resp.headers_mut()
                .insert("x-telpora-inbox", HeaderValue::from_static("queued"));
            if let Ok(val) = HeaderValue::from_str(&delivery_id) {
                resp.headers_mut().insert("x-telpora-delivery-id", val);
            }
            Ok(resp)
        }
        Ok(OfflineCaptureResult::PayloadTooLarge) => Ok((
            StatusCode::PAYLOAD_TOO_LARGE,
            "Webhook payload exceeds workspace limit.",
        )
            .into_response()),
        Ok(OfflineCaptureResult::NotEnabled) | Err(_) => Err(Request::from_parts(parts, Body::from(bytes))),
    }
}
