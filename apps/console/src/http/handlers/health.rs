use laravel::prelude::*;
use serde_json::json;
use subtle::ConstantTimeEq;

use crate::models::{TunnelSession, User, WebhookInboxDelivery, Workspace};

/// Live readiness probe verifying PostgreSQL (and Redis when configured).
pub async fn readyz() -> Response {
    let db_ok = match laravel::db::default_connection() {
        Ok(conn) => conn.query("SELECT 1").statement().await.is_ok(),
        Err(_) => false,
    };

    let redis_status = match std::env::var("REDIS_URL")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
    {
        None => "disabled",
        Some(url) => match redis::Client::open(url) {
            Ok(client) => match tokio::time::timeout(
                std::time::Duration::from_secs(2),
                client.get_multiplexed_async_connection(),
            )
            .await
            {
                Ok(Ok(mut conn)) => {
                    let ping: Result<String, _> = redis::cmd("PING").query_async(&mut conn).await;
                    if ping.is_ok() { "ok" } else { "error" }
                }
                _ => "error",
            },
            Err(_) => "error",
        },
    };

    let ok = db_ok && redis_status != "error";
    let status = if ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };

    (
        status,
        Json(json!({
            "ok": ok,
            "postgres": if db_ok { "ok" } else { "error" },
            "redis": redis_status,
            "version": env!("CARGO_PKG_VERSION"),
        })),
    )
        .into_response()
}

/// Prometheus metrics endpoint gated by `X-Telpora-Internal-Secret`.
pub async fn metrics(req: Request) -> Response {
    let expected = std::env::var("TELPORA_EDGE_SECRET").unwrap_or_default();
    if !expected.is_empty() {
        let provided = req
            .headers()
            .get("x-telpora-internal-secret")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let valid = provided.len() == expected.len() && bool::from(provided.as_bytes().ct_eq(expected.as_bytes()));
        if !valid {
            return (StatusCode::UNAUTHORIZED, "unauthorized\n").into_response();
        }
    }

    let active_tunnels = TunnelSession::query()
        .filter(TunnelSession::disconnected_at.is_null())
        .count()
        .await
        .unwrap_or(0);
    let total_users = User::query().count().await.unwrap_or(0);
    let total_workspaces = Workspace::query().count().await.unwrap_or(0);
    let queued_inbox = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::status.eq("queued"))
        .count()
        .await
        .unwrap_or(0);

    let body = format!(
        "# HELP telpora_active_tunnel_sessions Currently active tunnel sessions in Control Plane.\n\
         # TYPE telpora_active_tunnel_sessions gauge\n\
         telpora_active_tunnel_sessions {active_tunnels}\n\
         # HELP telpora_total_users Total registered Telpora users.\n\
         # TYPE telpora_total_users gauge\n\
         telpora_total_users {total_users}\n\
         # HELP telpora_total_workspaces Total Telpora workspaces.\n\
         # TYPE telpora_total_workspaces gauge\n\
         telpora_total_workspaces {total_workspaces}\n\
         # HELP telpora_queued_inbox_deliveries Queued offline webhook inbox deliveries.\n\
         # TYPE telpora_queued_inbox_deliveries gauge\n\
         telpora_queued_inbox_deliveries {queued_inbox}\n"
    );

    (
        StatusCode::OK,
        [(
            laravel::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        body,
    )
        .into_response()
}
