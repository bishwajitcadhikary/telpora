use base64::Engine as _;
use laravel::http::{HeaderMap, Response, StatusCode};
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::ToSpan;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::{alerts, audit, domains, edge_commands, resources, tokens, webhook_inbox};
use crate::config::Telpora;
use crate::http::handlers::api::auth::{authenticate_bearer, require_scope};
use crate::models::{
    AlertChannel, ApiToken, ApiTokenPolicy, CustomDomain, ReservedSubdomain, ReservedTcpPort, TunnelSession,
    VALID_ALERT_CHANNEL_TYPES, VALID_ALERT_EVENTS, VALID_SCOPES, WebhookInboxDelivery,
};

fn not_found_response() -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "error": "not_found", "message": "Not found." })),
    )
        .into_response()
}

fn forbidden_response(message: impl Into<String>) -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({ "error": "forbidden", "message": message.into() })),
    )
        .into_response()
}

async fn is_workspace_manager(
    user: &crate::models::User,
    workspace: &crate::models::Workspace,
) -> laravel::Result<bool> {
    if user.is_admin() || workspace.owner_id == user.id {
        return Ok(true);
    }
    let member = crate::models::WorkspaceMember::query()
        .filter(
            crate::models::WorkspaceMember::workspace_id.eq(workspace.id)
                & crate::models::WorkspaceMember::user_id.eq(user.id),
        )
        .first()
        .await?;
    Ok(member.is_some_and(|m| m.role == "owner" || m.role == "admin"))
}

fn unprocessable(message: impl Into<String>) -> Response {
    (
        StatusCode::UNPROCESSABLE_ENTITY,
        Json(json!({ "error": "validation_error", "message": message.into() })),
    )
        .into_response()
}

// ---------------------------------------------------------------------------
// Usage & Quota Summary
// ---------------------------------------------------------------------------

pub async fn usage(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };

    let limits = ctx.workspace.effective_limits(&ctx.plan);
    let summary = resources::workspace_usage_summary(&ctx.workspace).await?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "workspace": ctx.workspace,
            "plan": ctx.plan,
            "limits": limits,
            "monthly_bandwidth_used": summary.monthly_bandwidth_used,
            "monthly_request_count": summary.monthly_request_count,
            "active_tunnel_count": summary.active_tunnel_count,
            "reserved_subdomain_count": summary.reserved_subdomain_count,
            "custom_domain_count": summary.custom_domain_count,
            "static_tcp_port_count": summary.static_tcp_port_count,
        })),
    )
        .into_response())
}

// ---------------------------------------------------------------------------
// Reserved Subdomains
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct CreateSubdomainPayload {
    subdomain: String,
}

#[derive(Debug, Deserialize)]
struct ToggleInboxPayload {
    inbox_enabled: bool,
}

pub async fn list_subdomains(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };

    let subdomains = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(ctx.workspace.id))
        .order_by(ReservedSubdomain::created_at.desc())
        .get()
        .await?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "subdomains": subdomains,
            "tunnel_domain": Telpora::current().tunnel_domain,
            "limits": ctx.workspace.effective_limits(&ctx.plan),
        })),
    )
        .into_response())
}

pub async fn create_subdomain(headers: HeaderMap, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:http") {
        return Ok(resp);
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can reserve subdomains.",
        ));
    }
    let payload: CreateSubdomainPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };

    match resources::reserve_subdomain(
        &ctx.workspace,
        &ctx.plan,
        ctx.user.id,
        &payload.subdomain,
        "desktop_api",
    )
    .await?
    {
        Ok(created) => Ok((StatusCode::CREATED, Json(json!({ "subdomain": created }))).into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

pub async fn toggle_subdomain_inbox(
    headers: HeaderMap,
    reserved_subdomain: ReservedSubdomain,
    Json(raw): Json<Value>,
) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "inbox:replay") {
        return Ok(resp);
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can configure webhook inbox.",
        ));
    }
    let payload: ToggleInboxPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };

    match resources::toggle_subdomain_inbox(
        &ctx.workspace,
        &ctx.plan,
        ctx.user.id,
        reserved_subdomain,
        payload.inbox_enabled,
        "desktop_api",
    )
    .await?
    {
        Ok(updated) => Ok((StatusCode::OK, Json(json!({ "subdomain": updated }))).into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

pub async fn delete_subdomain(headers: HeaderMap, reserved_subdomain: ReservedSubdomain) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:http") {
        return Ok(resp);
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can release subdomains.",
        ));
    }

    match resources::delete_subdomain(ctx.workspace.id, ctx.user.id, reserved_subdomain, "desktop_api").await? {
        Ok(_) => Ok(StatusCode::NO_CONTENT.into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

// ---------------------------------------------------------------------------
// Custom Domains
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct CreateDomainPayload {
    domain: String,
}

#[derive(Debug, Deserialize)]
struct UpdateDomainPayload {
    error_page_html: Option<String>,
}

pub async fn list_domains(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    let list = CustomDomain::query()
        .filter(CustomDomain::workspace_id.eq(ctx.workspace.id))
        .order_by(CustomDomain::created_at.desc())
        .get()
        .await?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "domains": list,
            "tunnel_domain": Telpora::current().tunnel_domain,
            "limits": ctx.workspace.effective_limits(&ctx.plan),
        })),
    )
        .into_response())
}

pub async fn create_domain(headers: HeaderMap, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:http") {
        return Ok(resp);
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can add custom domains.",
        ));
    }
    let payload: CreateDomainPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };

    match resources::create_custom_domain(&ctx.workspace, &ctx.plan, ctx.user.id, &payload.domain, "desktop_api")
        .await?
    {
        Ok(created) => Ok((StatusCode::CREATED, Json(json!({ "domain": created }))).into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

pub async fn update_domain(
    headers: HeaderMap,
    custom_domain: CustomDomain,
    Json(raw): Json<Value>,
) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:http") {
        return Ok(resp);
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can update custom domains.",
        ));
    }
    let payload: UpdateDomainPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };

    match resources::update_custom_domain_error_page(
        ctx.workspace.id,
        ctx.user.id,
        custom_domain,
        payload.error_page_html,
        "desktop_api",
    )
    .await?
    {
        Ok(updated) => Ok((StatusCode::OK, Json(json!({ "domain": updated }))).into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

pub async fn verify_domain(headers: HeaderMap, custom_domain: CustomDomain) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if custom_domain.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    let updated = domains::verify_domain_dns(custom_domain).await?;
    Ok((StatusCode::OK, Json(json!({ "domain": updated }))).into_response())
}

pub async fn delete_domain(headers: HeaderMap, custom_domain: CustomDomain) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:http") {
        return Ok(resp);
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can remove custom domains.",
        ));
    }
    if custom_domain.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    custom_domain.delete().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

// ---------------------------------------------------------------------------
// Static TCP Ports
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct AllocateTcpPortPayload {
    region: Option<String>,
    label: Option<String>,
}

pub async fn list_tcp_ports(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    let ports = ReservedTcpPort::query()
        .filter(ReservedTcpPort::workspace_id.eq(ctx.workspace.id))
        .order_by(ReservedTcpPort::created_at.desc())
        .get()
        .await?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "ports": ports,
            "tunnel_domain": Telpora::current().tunnel_domain,
            "default_region": Telpora::current().edge_region,
            "limits": ctx.workspace.effective_limits(&ctx.plan),
        })),
    )
        .into_response())
}

pub async fn allocate_tcp_port(headers: HeaderMap, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:tcp") {
        return Ok(resp);
    }
    let payload: AllocateTcpPortPayload = serde_json::from_value(raw).unwrap_or(AllocateTcpPortPayload {
        region: None,
        label: None,
    });

    match resources::allocate_tcp_port(
        &ctx.workspace,
        &ctx.plan,
        ctx.user.id,
        payload.region,
        payload.label,
        "desktop_api",
    )
    .await?
    {
        Ok(created) => Ok((StatusCode::CREATED, Json(json!({ "port": created }))).into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

pub async fn delete_tcp_port(headers: HeaderMap, reserved_tcp_port: ReservedTcpPort) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "tunnel:tcp") {
        return Ok(resp);
    }
    if reserved_tcp_port.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    reserved_tcp_port.delete().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

// ---------------------------------------------------------------------------
// Cloud Webhook Inbox
// ---------------------------------------------------------------------------

#[laravel::query]
pub struct InboxListQuery {
    pub subdomain_id: Option<i64>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ReplayAllInboxPayload {
    reserved_subdomain_id: i64,
}

pub async fn list_inbox(headers: HeaderMap, Query(query): Query<InboxListQuery>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "inbox:read") {
        return Ok(resp);
    }

    let subdomains = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(ctx.workspace.id))
        .order_by(ReservedSubdomain::subdomain.asc())
        .get()
        .await?;
    let sub_map: std::collections::HashMap<i64, String> =
        subdomains.iter().map(|s| (s.id, s.subdomain.clone())).collect();

    let all = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::workspace_id.eq(ctx.workspace.id))
        .order_by(WebhookInboxDelivery::received_at.desc())
        .limit(200)
        .get()
        .await?;

    let items: Vec<Value> = all
        .into_iter()
        .filter(|d| query.subdomain_id.is_none_or(|sid| d.reserved_subdomain_id == sid))
        .filter(|d| {
            query
                .status
                .as_deref()
                .filter(|s| !s.is_empty())
                .is_none_or(|st| d.status == st)
        })
        .map(|d| {
            json!({
                "id": d.id.to_string(),
                "reserved_subdomain_id": d.reserved_subdomain_id,
                "subdomain": sub_map.get(&d.reserved_subdomain_id).cloned().unwrap_or_default(),
                "method": d.method,
                "path": d.path,
                "query_string": d.query_string,
                "body_size": d.body_size,
                "source_ip": d.source_ip,
                "status": d.status,
                "replay_attempts": d.replay_attempts,
                "last_response_status": d.last_response_status,
                "received_at": d.received_at.to_string(),
                "expires_at": d.expires_at.to_string(),
            })
        })
        .collect();

    Ok((
        StatusCode::OK,
        Json(json!({
            "deliveries": items,
            "subdomains": subdomains,
            "inbox_allowed": ctx.workspace.effective_limits(&ctx.plan).allow_webhook_inbox,
        })),
    )
        .into_response())
}

pub async fn get_inbox_delivery(
    headers: HeaderMap,
    webhook_inbox_delivery: WebhookInboxDelivery,
) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "inbox:read") {
        return Ok(resp);
    }
    if webhook_inbox_delivery.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    let sub_name = ReservedSubdomain::find(webhook_inbox_delivery.reserved_subdomain_id)
        .await?
        .map(|s| s.subdomain)
        .unwrap_or_default();
    let body_utf8 = webhook_inbox_delivery.body_utf8();
    let body_base64 = base64::engine::general_purpose::STANDARD.encode(&webhook_inbox_delivery.body);
    let header_pairs = webhook_inbox_delivery.header_pairs();

    Ok((
        StatusCode::OK,
        Json(json!({
            "delivery": {
                "id": webhook_inbox_delivery.id.to_string(),
                "reserved_subdomain_id": webhook_inbox_delivery.reserved_subdomain_id,
                "subdomain": sub_name,
                "method": webhook_inbox_delivery.method,
                "path": webhook_inbox_delivery.path,
                "query_string": webhook_inbox_delivery.query_string,
                "headers": header_pairs,
                "body_utf8": body_utf8,
                "body_base64": body_base64,
                "body_size": webhook_inbox_delivery.body_size,
                "source_ip": webhook_inbox_delivery.source_ip,
                "status": webhook_inbox_delivery.status,
                "replay_attempts": webhook_inbox_delivery.replay_attempts,
                "last_response_status": webhook_inbox_delivery.last_response_status,
                "last_replayed_at": webhook_inbox_delivery.last_replayed_at.map(|t| t.to_string()),
                "received_at": webhook_inbox_delivery.received_at.to_string(),
                "expires_at": webhook_inbox_delivery.expires_at.to_string(),
            }
        })),
    )
        .into_response())
}

pub async fn replay_inbox_delivery(
    headers: HeaderMap,
    webhook_inbox_delivery: WebhookInboxDelivery,
) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "inbox:replay") {
        return Ok(resp);
    }
    if webhook_inbox_delivery.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    let outcome = webhook_inbox::replay_delivery(webhook_inbox_delivery, None).await?;
    Ok((StatusCode::OK, Json(json!({ "outcome": outcome }))).into_response())
}

pub async fn replay_all_inbox(headers: HeaderMap, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "inbox:replay") {
        return Ok(resp);
    }
    let payload: ReplayAllInboxPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };
    let Some(sub) = ReservedSubdomain::find(payload.reserved_subdomain_id).await? else {
        return Ok(not_found_response());
    };
    if sub.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    let outcomes = webhook_inbox::replay_all_queued_for_subdomain(sub.id, None).await?;
    Ok((
        StatusCode::OK,
        Json(json!({ "replayed_count": outcomes.len(), "outcomes": outcomes })),
    )
        .into_response())
}

pub async fn delete_inbox_delivery(
    headers: HeaderMap,
    webhook_inbox_delivery: WebhookInboxDelivery,
) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if let Some(resp) = require_scope(&ctx.token, "inbox:replay") {
        return Ok(resp);
    }
    if webhook_inbox_delivery.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    webhook_inbox_delivery.delete().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

// ---------------------------------------------------------------------------
// Scoped API Tokens
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct CreateTokenPayload {
    name: String,
    scopes: Option<Vec<String>>,
    expires_in_days: Option<i64>,
    allowed_subdomains: Option<String>,
}

pub async fn list_tokens(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    let list = ApiToken::query()
        .filter(ApiToken::workspace_id.eq(ctx.workspace.id))
        .order_by(ApiToken::created_at.desc())
        .get()
        .await?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "tokens": list,
            "valid_scopes": VALID_SCOPES,
        })),
    )
        .into_response())
}

pub async fn create_token(headers: HeaderMap, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    let payload: CreateTokenPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };
    let clean_name = payload.name.trim();
    if clean_name.is_empty() {
        return Ok(unprocessable("Token name is required."));
    }
    let expires_at = payload
        .expires_in_days
        .filter(|d| *d > 0)
        .map(|d| (laravel::now() + d.days()).into());
    let allowed_subdomains = payload.allowed_subdomains.map(|raw| {
        raw.split(',')
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
    });
    let caller_scopes = ctx.token.scope_list();
    let requested_scopes: Vec<String> = payload
        .scopes
        .unwrap_or_else(|| caller_scopes.clone())
        .into_iter()
        .filter(|s| VALID_SCOPES.contains(&s.as_str()))
        .collect();
    if requested_scopes.is_empty() {
        return Ok(unprocessable("Select at least one valid token scope."));
    }
    // Prevent privilege escalation: a token may only mint child tokens with a subset of its own scopes.
    for req_scope in &requested_scopes {
        if !caller_scopes.iter().any(|s| s == req_scope) {
            return Ok((
                StatusCode::FORBIDDEN,
                Json(json!({
                    "error": "scope_escalation_denied",
                    "message": format!("Cannot grant scope `{req_scope}` not held by the authenticating token."),
                })),
            )
                .into_response());
        }
    }
    // Prevent subdomain restriction escape: if caller token is locked to specific subdomains,
    // child tokens MUST remain within that exact subset.
    let caller_allowed = ctx.token.allowed_subdomains_list().unwrap_or_default();
    let effective_allowed_subdomains = if !caller_allowed.is_empty() {
        match allowed_subdomains {
            None => Some(caller_allowed),
            Some(ref list) if list.is_empty() => Some(caller_allowed),
            Some(list) => {
                for sub in &list {
                    if !caller_allowed.iter().any(|a| a.eq_ignore_ascii_case(sub)) {
                        return Ok(forbidden_response(format!(
                            "Cannot grant access to subdomain `{sub}` outside the authenticating token's allowed_subdomains."
                        )));
                    }
                }
                Some(list)
            }
        }
    } else {
        allowed_subdomains
    };

    let minted = tokens::issue(
        &ctx.workspace,
        &ctx.user,
        clean_name,
        &requested_scopes,
        effective_allowed_subdomains,
        expires_at,
    )
    .await?;

    audit::record(
        Some(ctx.user.id),
        None,
        Some(ctx.workspace.id),
        "token.created",
        Some("api_token"),
        Some(minted.record.id.to_string()),
        json!({ "name": minted.record.name, "via": "desktop_api" }),
        None,
    )
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "token": minted.record,
            "plain_token": minted.plaintext,
        })),
    )
        .into_response())
}

pub async fn delete_token(headers: HeaderMap, mut api_token: ApiToken) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if api_token.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    if !ApiTokenPolicy::delete(&ctx.user, &api_token).await.allowed() {
        return Ok(not_found_response());
    }
    let token_id = api_token.id;
    let token_name = api_token.name.clone();
    update!(api_token {
        revoked_at: Some(laravel::now()),
    })
    .await?;

    audit::record(
        Some(ctx.user.id),
        None,
        Some(ctx.workspace.id),
        "token.revoked",
        Some("api_token"),
        Some(token_id.to_string()),
        json!({ "name": token_name, "via": "desktop_api" }),
        None,
    )
    .await?;

    Ok(StatusCode::NO_CONTENT.into_response())
}

// ---------------------------------------------------------------------------
// Alert Channels
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct CreateAlertPayload {
    name: String,
    channel_type: String,
    email: Option<String>,
    webhook_url: Option<String>,
    secret: Option<String>,
    events: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct ToggleAlertPayload {
    is_enabled: bool,
}

pub async fn list_alerts(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    let channels = AlertChannel::query()
        .filter(AlertChannel::workspace_id.eq(ctx.workspace.id))
        .order_by(AlertChannel::created_at.desc())
        .get()
        .await?;

    let rows: Vec<Value> = channels
        .iter()
        .map(|c| {
            json!({
                "id": c.id,
                "name": c.name,
                "channel_type": c.channel_type,
                "events": c.events,
                "is_enabled": c.is_enabled,
                "destination_preview": alerts::mask_destination(c),
                "last_triggered_at": c.last_triggered_at.map(|t| t.to_string()),
                "last_error": c.last_error,
            })
        })
        .collect();

    Ok((
        StatusCode::OK,
        Json(json!({
            "channels": rows,
            "valid_types": VALID_ALERT_CHANNEL_TYPES,
            "valid_events": VALID_ALERT_EVENTS,
        })),
    )
        .into_response())
}

pub async fn create_alert(headers: HeaderMap, Json(raw): Json<Value>) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can manage alert channels.",
        ));
    }
    let payload: CreateAlertPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };
    if let Some(ref url) = payload.webhook_url
        && !url.trim().is_empty()
        && let Err(msg) = alerts::validate_and_resolve_webhook_url(url).await
    {
        return Ok(unprocessable(msg));
    }

    match resources::create_alert_channel(
        &ctx.workspace,
        ctx.user.id,
        None,
        &payload.name,
        &payload.channel_type,
        payload.email,
        payload.webhook_url,
        payload.secret,
        payload.events,
        "desktop_api",
    )
    .await?
    {
        Ok(created) => Ok((StatusCode::CREATED, Json(json!({ "channel": created }))).into_response()),
        Err(err) => Ok(err.into_api_response()),
    }
}

pub async fn toggle_alert(
    headers: HeaderMap,
    mut alert_channel: AlertChannel,
    Json(raw): Json<Value>,
) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if alert_channel.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can manage alert channels.",
        ));
    }
    let payload: ToggleAlertPayload = match serde_json::from_value(raw) {
        Ok(p) => p,
        Err(e) => return Ok(unprocessable(format!("Invalid payload: {e}"))),
    };
    update!(alert_channel {
        is_enabled: payload.is_enabled,
    })
    .await?;
    Ok((StatusCode::OK, Json(json!({ "channel": alert_channel }))).into_response())
}

pub async fn test_alert(headers: HeaderMap, alert_channel: AlertChannel) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if alert_channel.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    let name = alert_channel.name.clone();
    match alerts::deliver_alert(
        alert_channel,
        "alert.test",
        &format!("Test ping from Telpora Desktop for channel `{name}`."),
        r#"{"test":true}"#,
    )
    .await?
    {
        Ok(()) => Ok((
            StatusCode::OK,
            Json(json!({ "ok": true, "message": format!("Test alert delivered to `{name}`.") })),
        )
            .into_response()),
        Err(err) => Ok((StatusCode::BAD_GATEWAY, Json(json!({ "ok": false, "message": err }))).into_response()),
    }
}

pub async fn delete_alert(headers: HeaderMap, alert_channel: AlertChannel) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if alert_channel.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }
    if !is_workspace_manager(&ctx.user, &ctx.workspace).await? {
        return Ok(forbidden_response(
            "Only workspace owners or admins can delete alert channels.",
        ));
    }
    alert_channel.delete().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

// ---------------------------------------------------------------------------
// Active Tunnel Sessions (CLI & Cloud Sync)
// ---------------------------------------------------------------------------

pub async fn list_tunnels(headers: HeaderMap) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };

    let sessions = TunnelSession::query()
        .filter(TunnelSession::workspace_id.eq(ctx.workspace.id) & TunnelSession::disconnected_at.is_null())
        .order_by(TunnelSession::connected_at.desc())
        .limit(50)
        .get()
        .await?;

    let telpora = Telpora::current();
    let use_https = !telpora.tunnel_domain.ends_with(".localhost")
        && telpora.tunnel_domain != "localhost"
        && !telpora.tunnel_domain.starts_with("127.0.0.1");
    let scheme = if use_https { "https" } else { "http" };
    let port_suffix = if use_https {
        String::new()
    } else {
        format!(":{}", telpora.edge_addr.rsplit(':').next().unwrap_or("8080"))
    };

    let items: Vec<Value> = sessions
        .into_iter()
        .map(|s| {
            let public_url = if s.protocol == "tcp" {
                s.tcp_port
                    .map(|p| format!("tcp://{}:{p}", telpora.tunnel_domain))
                    .unwrap_or_default()
            } else if let Some(sub) = &s.subdomain {
                format!("{scheme}://{sub}.{}{port_suffix}", telpora.tunnel_domain)
            } else {
                String::new()
            };
            json!({
                "id": s.id.to_string(),
                "protocol": s.protocol,
                "region": s.region,
                "edge_node_id": s.edge_node_id,
                "subdomain": s.subdomain,
                "tcp_port": s.tcp_port,
                "public_url": public_url,
                "local_target": s.local_target,
                "client_version": s.client_version,
                "request_count": s.request_count,
                "bytes_in": s.bytes_in,
                "bytes_out": s.bytes_out,
                "connected_at": s.connected_at,
            })
        })
        .collect();

    Ok((StatusCode::OK, Json(json!({ "tunnels": items }))).into_response())
}

pub async fn disconnect_tunnel(headers: HeaderMap, mut tunnel_session: TunnelSession) -> laravel::Result<Response> {
    let ctx = match authenticate_bearer(&headers).await? {
        Ok(c) => c,
        Err(resp) => return Ok(resp),
    };
    if tunnel_session.workspace_id != ctx.workspace.id {
        return Ok(not_found_response());
    }

    let reason = "Disconnected from Telpora Desktop";
    edge_commands::publish_force_disconnect(&tunnel_session.edge_node_id, &tunnel_session.id.to_string(), reason)
        .await?;

    if tunnel_session.is_active() {
        update!(tunnel_session {
            disconnected_at: Some(laravel::now()),
            disconnect_reason: Some(reason.to_owned()),
        })
        .await?;
    }

    Ok(StatusCode::NO_CONTENT.into_response())
}
