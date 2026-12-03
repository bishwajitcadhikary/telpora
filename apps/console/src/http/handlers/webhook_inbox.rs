use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::{audit, webhook_inbox, workspaces};
use crate::models::{
    ReservedSubdomain, ReservedSubdomainPolicy, User, WebhookInboxDelivery, WebhookInboxDeliveryPolicy,
};

#[derive(Debug, Serialize)]
pub struct DeliverySummary {
    pub id: String,
    pub reserved_subdomain_id: i64,
    pub subdomain: String,
    pub method: String,
    pub path: String,
    pub query_string: Option<String>,
    pub body_size: i32,
    pub source_ip: String,
    pub status: String,
    pub replay_attempts: i32,
    pub last_response_status: Option<i32>,
    pub received_at: String,
    pub expires_at: String,
}

#[derive(Debug, Serialize)]
pub struct DeliveryDetail {
    pub id: String,
    pub reserved_subdomain_id: i64,
    pub subdomain: String,
    pub method: String,
    pub path: String,
    pub query_string: Option<String>,
    pub headers: Vec<(String, String)>,
    pub body_utf8: Option<String>,
    pub body_size: i32,
    pub source_ip: String,
    pub status: String,
    pub replay_attempts: i32,
    pub last_response_status: Option<i32>,
    pub last_replayed_at: Option<String>,
    pub received_at: String,
    pub expires_at: String,
}

pub async fn index(Authenticated(user): Authenticated<User>, request: Request) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_request(&user, &request).await?;
    let limits = workspace.effective_limits(&plan);

    let subdomains = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(workspace.id))
        .order_by(ReservedSubdomain::subdomain.asc())
        .get()
        .await?;

    let subdomain_map: std::collections::HashMap<i64, String> =
        subdomains.iter().map(|s| (s.id, s.subdomain.clone())).collect();

    let query_pairs: std::collections::HashMap<String, String> = request
        .uri()
        .query()
        .unwrap_or("")
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect();
    let filter_status = query_pairs
        .get("status")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let filter_subdomain_id = query_pairs.get("subdomain_id").and_then(|s| s.parse::<i64>().ok());

    let mut query = WebhookInboxDelivery::query().filter(WebhookInboxDelivery::workspace_id.eq(workspace.id));
    if let Some(ref st) = filter_status {
        query = query.filter(WebhookInboxDelivery::status.eq(st));
    }
    if let Some(sid) = filter_subdomain_id {
        query = query.filter(WebhookInboxDelivery::reserved_subdomain_id.eq(sid));
    }

    let all_deliveries = query
        .order_by(WebhookInboxDelivery::received_at.desc())
        .limit(100)
        .get()
        .await?;

    let deliveries: Vec<DeliverySummary> = all_deliveries
        .into_iter()
        .map(|d| DeliverySummary {
            id: d.id.to_string(),
            reserved_subdomain_id: d.reserved_subdomain_id,
            subdomain: subdomain_map
                .get(&d.reserved_subdomain_id)
                .cloned()
                .unwrap_or_else(|| "unknown".to_owned()),
            method: d.method,
            path: d.path,
            query_string: d.query_string,
            body_size: d.body_size,
            source_ip: d.source_ip,
            status: d.status,
            replay_attempts: d.replay_attempts,
            last_response_status: d.last_response_status,
            received_at: d.received_at.to_string(),
            expires_at: d.expires_at.to_string(),
        })
        .collect();

    Ok(inertia::render(
        "webhook-inbox/index",
        props! {
            workspace,
            plan,
            limits,
            subdomains,
            deliveries,
            filterStatus => filter_status,
            filterSubdomainId => filter_subdomain_id,
        },
    ))
}

pub async fn show(Authenticated(user): Authenticated<User>, delivery: WebhookInboxDelivery) -> laravel::Result<Page> {
    user.authorize(WebhookInboxDeliveryPolicy::view, &delivery).await?;

    let subdomain = ReservedSubdomain::find(delivery.reserved_subdomain_id)
        .await?
        .map(|s| s.subdomain)
        .unwrap_or_else(|| "unknown".to_owned());

    let detail = DeliveryDetail {
        id: delivery.id.to_string(),
        reserved_subdomain_id: delivery.reserved_subdomain_id,
        subdomain,
        method: delivery.method.clone(),
        path: delivery.path.clone(),
        query_string: delivery.query_string.clone(),
        headers: delivery.header_pairs(),
        body_utf8: delivery.body_utf8(),
        body_size: delivery.body_size,
        source_ip: delivery.source_ip.clone(),
        status: delivery.status.clone(),
        replay_attempts: delivery.replay_attempts,
        last_response_status: delivery.last_response_status,
        last_replayed_at: delivery.last_replayed_at.map(|ts| ts.to_string()),
        received_at: delivery.received_at.to_string(),
        expires_at: delivery.expires_at.to_string(),
    };

    Ok(inertia::render("webhook-inbox/show", props! { delivery => detail }))
}

pub async fn replay(
    Authenticated(user): Authenticated<User>,
    delivery: WebhookInboxDelivery,
) -> laravel::Result<Redirect> {
    user.authorize(WebhookInboxDeliveryPolicy::replay, &delivery).await?;

    let updated = webhook_inbox::replay_delivery(delivery, None).await?;
    let status_msg = match updated.last_response_status {
        Some(code) => format!("Replayed delivery (HTTP {code})."),
        None => "Replay attempted; tunnel may be offline.".to_owned(),
    };

    Ok(redirect!(index).with("status", status_msg))
}

pub async fn replay_all(
    Authenticated(user): Authenticated<User>,
    reserved_subdomain: ReservedSubdomain,
) -> laravel::Result<Redirect> {
    user.authorize(ReservedSubdomainPolicy::delete, &reserved_subdomain)
        .await?;

    let replayed = webhook_inbox::replay_all_queued_for_subdomain(reserved_subdomain.id, None).await?;
    Ok(redirect!(index).with(
        "status",
        format!(
            "Replayed {} queued delivery(s) for `{}`.",
            replayed.len(),
            reserved_subdomain.subdomain
        ),
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    delivery: WebhookInboxDelivery,
) -> laravel::Result<Redirect> {
    user.authorize(WebhookInboxDeliveryPolicy::delete, &delivery).await?;

    let workspace_id = delivery.workspace_id;
    let delivery_id = delivery.id.to_string();
    delivery.delete().await?;

    audit::record(
        Some(user.id),
        None,
        Some(workspace_id),
        "webhook_inbox.deleted",
        Some("webhook_inbox_delivery"),
        Some(delivery_id),
        serde_json::json!({}),
        None,
    )
    .await?;

    Ok(redirect!(index).with("status", "Deleted webhook delivery."))
}
