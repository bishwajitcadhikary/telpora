use laravel::http::{Response, StatusCode};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::InvalidInput;
use serde::Serialize;
use serde_json::json;

use crate::actions::alerts::{self, AlertChannelConfig};
use crate::actions::{audit, domains, quotas};
use crate::config::Telpora;
use crate::jobs::verify_domain_dns::VerifyDomainDns;
use crate::models::{
    AlertChannel, CustomDomain, Plan, ReservedSubdomain, ReservedTcpPort, TunnelSession, VALID_ALERT_CHANNEL_TYPES,
    VALID_ALERT_EVENTS, Workspace,
};

#[derive(Debug)]
pub enum ResourceError {
    Validation { field: &'static str, message: String },
    NotFound,
}

impl ResourceError {
    pub fn validation(field: &'static str, message: impl Into<String>) -> Self {
        Self::Validation {
            field,
            message: message.into(),
        }
    }

    pub fn into_invalid_input(self) -> InvalidInput {
        match self {
            Self::Validation { field, message } => InvalidInput::new().with(field, message),
            Self::NotFound => InvalidInput::new().with("resource", "Resource not found."),
        }
    }

    pub fn into_api_response(self) -> Response {
        match self {
            Self::Validation { field, message } => (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(json!({ "error": "validation_error", "field": field, "message": message })),
            )
                .into_response(),
            Self::NotFound => (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "not_found", "message": "Not found." })),
            )
                .into_response(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceUsageSummary {
    pub monthly_bandwidth_used: i64,
    pub monthly_request_count: i64,
    pub active_tunnel_count: i64,
    pub reserved_subdomain_count: i64,
    pub custom_domain_count: i64,
    pub static_tcp_port_count: i64,
}

pub async fn workspace_usage_summary(workspace: &Workspace) -> laravel::Result<WorkspaceUsageSummary> {
    let monthly = quotas::monthly_usage_for(workspace.id).await?;
    let active_tunnels = TunnelSession::query()
        .filter(TunnelSession::workspace_id.eq(workspace.id) & TunnelSession::disconnected_at.is_null())
        .count()
        .await? as i64;
    let reserved_subdomains = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(workspace.id))
        .count()
        .await? as i64;
    let custom_domains = CustomDomain::query()
        .filter(CustomDomain::workspace_id.eq(workspace.id))
        .count()
        .await? as i64;
    let static_tcp_ports = ReservedTcpPort::query()
        .filter(ReservedTcpPort::workspace_id.eq(workspace.id))
        .count()
        .await? as i64;

    Ok(WorkspaceUsageSummary {
        monthly_bandwidth_used: monthly.as_ref().map_or(0, |m| m.total_bytes()),
        monthly_request_count: monthly.as_ref().map_or(0, |m| m.request_count),
        active_tunnel_count: active_tunnels,
        reserved_subdomain_count: reserved_subdomains,
        custom_domain_count: custom_domains,
        static_tcp_port_count: static_tcp_ports,
    })
}

pub async fn reserve_subdomain(
    workspace: &Workspace,
    plan: &Plan,
    actor_user_id: i64,
    raw_subdomain: &str,
    via: &str,
) -> laravel::Result<Result<ReservedSubdomain, ResourceError>> {
    let limits = workspace.effective_limits(plan);
    let subdomain = match quotas::validate_dns_label(raw_subdomain) {
        Ok(label) => label,
        Err(msg) => return Ok(Err(ResourceError::validation("subdomain", msg))),
    };
    if quotas::is_subdomain_blocked(&subdomain).await? {
        return Ok(Err(ResourceError::validation(
            "subdomain",
            format!("The subdomain `{subdomain}` is reserved by the platform."),
        )));
    }
    let current_count = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(workspace.id))
        .count()
        .await? as i32;
    if limits.max_reserved_subdomains >= 0 && current_count >= limits.max_reserved_subdomains {
        let message = if limits.max_reserved_subdomains == 0 {
            "Your current plan does not include reserved subdomains. Upgrade to Pro to reserve static subdomains."
                .to_owned()
        } else {
            format!(
                "Reserved subdomain limit reached ({current_count}/{}).",
                limits.max_reserved_subdomains
            )
        };
        return Ok(Err(ResourceError::validation("subdomain", message)));
    }
    if ReservedSubdomain::query()
        .filter(ReservedSubdomain::subdomain.eq(&subdomain) & ReservedSubdomain::custom_domain_id.is_null())
        .first()
        .await?
        .is_some()
    {
        return Ok(Err(ResourceError::validation(
            "subdomain",
            format!("The subdomain `{subdomain}` is already reserved."),
        )));
    }

    let created = create!(ReservedSubdomain {
        workspace_id: workspace.id,
        subdomain: &subdomain,
        custom_domain_id: None,
        webhook_inbox_enabled: false,
    })
    .await?;

    audit::record(
        Some(actor_user_id),
        None,
        Some(workspace.id),
        "subdomain.reserved",
        Some("reserved_subdomain"),
        Some(created.id.to_string()),
        json!({ "subdomain": created.subdomain, "via": via }),
        None,
    )
    .await?;

    Ok(Ok(created))
}

pub async fn toggle_subdomain_inbox(
    workspace: &Workspace,
    plan: &Plan,
    actor_user_id: i64,
    mut reserved_subdomain: ReservedSubdomain,
    enabled: bool,
    via: &str,
) -> laravel::Result<Result<ReservedSubdomain, ResourceError>> {
    if reserved_subdomain.workspace_id != workspace.id {
        return Ok(Err(ResourceError::NotFound));
    }
    let limits = workspace.effective_limits(plan);
    if enabled && !limits.allow_webhook_inbox {
        return Ok(Err(ResourceError::validation(
            "webhook_inbox_enabled",
            "Your current plan does not include Cloud Webhook Inbox. Upgrade to Pro to enable offline capture.",
        )));
    }

    let label = reserved_subdomain.subdomain.clone();
    update!(reserved_subdomain {
        webhook_inbox_enabled: enabled,
    })
    .await?;

    audit::record(
        Some(actor_user_id),
        None,
        Some(workspace.id),
        if enabled {
            "subdomain.inbox_enabled"
        } else {
            "subdomain.inbox_disabled"
        },
        Some("reserved_subdomain"),
        Some(reserved_subdomain.id.to_string()),
        json!({ "subdomain": label, "webhook_inbox_enabled": enabled, "via": via }),
        None,
    )
    .await?;

    Ok(Ok(reserved_subdomain))
}

pub async fn delete_subdomain(
    workspace_id: i64,
    actor_user_id: i64,
    reserved_subdomain: ReservedSubdomain,
    via: &str,
) -> laravel::Result<Result<String, ResourceError>> {
    if reserved_subdomain.workspace_id != workspace_id {
        return Ok(Err(ResourceError::NotFound));
    }
    let id = reserved_subdomain.id;
    let label = reserved_subdomain.subdomain.clone();
    reserved_subdomain.delete().await?;

    audit::record(
        Some(actor_user_id),
        None,
        Some(workspace_id),
        "subdomain.released",
        Some("reserved_subdomain"),
        Some(id.to_string()),
        json!({ "subdomain": label, "via": via }),
        None,
    )
    .await?;

    Ok(Ok(label))
}

pub async fn create_custom_domain(
    workspace: &Workspace,
    plan: &Plan,
    actor_user_id: i64,
    raw_domain: &str,
    via: &str,
) -> laravel::Result<Result<CustomDomain, ResourceError>> {
    let limits = workspace.effective_limits(plan);
    let normalized = match domains::validate_fqdn(raw_domain) {
        Ok(d) => d,
        Err(msg) => return Ok(Err(ResourceError::validation("domain", msg))),
    };
    let current_count = CustomDomain::query()
        .filter(CustomDomain::workspace_id.eq(workspace.id))
        .count()
        .await? as i32;
    if limits.max_custom_domains >= 0 && current_count >= limits.max_custom_domains {
        let message = if limits.max_custom_domains == 0 {
            "Your current plan does not include custom domains. Upgrade to Pro to connect your own domains.".to_owned()
        } else {
            format!(
                "Custom domain limit reached ({current_count}/{}).",
                limits.max_custom_domains
            )
        };
        return Ok(Err(ResourceError::validation("domain", message)));
    }
    if CustomDomain::query()
        .filter(CustomDomain::domain.eq(&normalized))
        .first()
        .await?
        .is_some()
    {
        return Ok(Err(ResourceError::validation(
            "domain",
            format!("The domain `{normalized}` is already registered."),
        )));
    }

    let token = domains::generate_verification_token();
    let created = create!(CustomDomain {
        workspace_id: workspace.id,
        domain: &normalized,
        verification_token: &token,
        dns_status: "pending",
    })
    .await?;

    let _ = VerifyDomainDns {
        custom_domain_id: created.id,
    }
    .dispatch()
    .await;

    audit::record(
        Some(actor_user_id),
        None,
        Some(workspace.id),
        "domain.created",
        Some("custom_domain"),
        Some(created.id.to_string()),
        json!({ "domain": created.domain, "via": via }),
        None,
    )
    .await?;

    Ok(Ok(created))
}

pub async fn update_custom_domain_error_page(
    workspace_id: i64,
    actor_user_id: i64,
    mut custom_domain: CustomDomain,
    raw_html: Option<String>,
    via: &str,
) -> laravel::Result<Result<CustomDomain, ResourceError>> {
    if custom_domain.workspace_id != workspace_id {
        return Ok(Err(ResourceError::NotFound));
    }
    let sanitized = raw_html
        .as_deref()
        .map(domains::sanitize_error_page_html)
        .filter(|s| !s.is_empty());

    let domain_name = custom_domain.domain.clone();
    let record_id = custom_domain.id;

    update!(custom_domain {
        error_page_html: sanitized,
    })
    .await?;

    audit::record(
        Some(actor_user_id),
        None,
        Some(workspace_id),
        "domain.error_page_updated",
        Some("custom_domain"),
        Some(record_id.to_string()),
        json!({ "domain": domain_name, "via": via }),
        None,
    )
    .await?;

    Ok(Ok(custom_domain))
}

pub async fn allocate_tcp_port(
    workspace: &Workspace,
    plan: &Plan,
    actor_user_id: i64,
    region: Option<String>,
    label: Option<String>,
    via: &str,
) -> laravel::Result<Result<ReservedTcpPort, ResourceError>> {
    let limits = workspace.effective_limits(plan);
    if !limits.allow_tcp || limits.max_static_tcp_ports == 0 {
        return Ok(Err(ResourceError::validation(
            "label",
            "Your current plan does not include static TCP ports. Upgrade to Pro to allocate static ports.",
        )));
    }
    let current_count = ReservedTcpPort::query()
        .filter(ReservedTcpPort::workspace_id.eq(workspace.id))
        .count()
        .await? as i32;
    if limits.max_static_tcp_ports > 0 && current_count >= limits.max_static_tcp_ports {
        return Ok(Err(ResourceError::validation(
            "label",
            format!(
                "Static TCP port limit reached ({current_count}/{}).",
                limits.max_static_tcp_ports
            ),
        )));
    }

    let resolved_region = region
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| Telpora::current().edge_region);
    let Some(allocated_port) = quotas::allocate_free_tcp_port(&resolved_region).await? else {
        return Ok(Err(ResourceError::validation(
            "label",
            format!("No free TCP ports are currently available in region `{resolved_region}`."),
        )));
    };
    let clean_label = label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let created = create!(ReservedTcpPort {
        workspace_id: workspace.id,
        region: &resolved_region,
        port: i32::from(allocated_port),
        label: clean_label,
    })
    .await?;

    audit::record(
        Some(actor_user_id),
        None,
        Some(workspace.id),
        "tcp_port.reserved",
        Some("reserved_tcp_port"),
        Some(created.id.to_string()),
        json!({
            "region": created.region,
            "port": created.port,
            "label": created.label,
            "via": via,
        }),
        None,
    )
    .await?;

    Ok(Ok(created))
}

#[allow(clippy::too_many_arguments)]
pub async fn create_alert_channel(
    workspace: &Workspace,
    actor_user_id: i64,
    impersonator_user_id: Option<i64>,
    name: &str,
    channel_type: &str,
    email: Option<String>,
    webhook_url: Option<String>,
    secret: Option<String>,
    events: Vec<String>,
    via: &str,
) -> laravel::Result<Result<AlertChannel, ResourceError>> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Ok(Err(ResourceError::validation(
            "name",
            "Alert channel name is required.",
        )));
    }
    let normalized_type = channel_type.trim().to_ascii_lowercase();
    if !VALID_ALERT_CHANNEL_TYPES.contains(&normalized_type.as_str()) {
        return Ok(Err(ResourceError::validation(
            "channel_type",
            "Channel type must be email, slack, discord, or webhook.",
        )));
    }

    let clean_email = email.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    let clean_url = webhook_url.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    let clean_secret = secret.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());

    if normalized_type == "email" {
        if !clean_email.as_deref().is_some_and(|e| e.contains('@')) {
            return Ok(Err(ResourceError::validation(
                "email",
                "A valid destination email address is required.",
            )));
        }
    } else {
        let Some(ref target_url) = clean_url else {
            return Ok(Err(ResourceError::validation(
                "webhook_url",
                "A valid http(s):// webhook URL is required.",
            )));
        };
        if let Err(msg) = alerts::validate_and_resolve_webhook_url(target_url).await {
            return Ok(Err(ResourceError::validation("webhook_url", msg)));
        }
    }

    let valid_events: Vec<String> = events
        .into_iter()
        .filter(|e| VALID_ALERT_EVENTS.contains(&e.as_str()))
        .collect();
    if valid_events.is_empty() {
        return Ok(Err(ResourceError::validation(
            "events",
            "Select at least one alert event.",
        )));
    }

    let encrypted = alerts::encrypt_channel_config(&AlertChannelConfig {
        email: clean_email,
        webhook_url: clean_url,
        secret: clean_secret,
    })?;

    let created = create!(AlertChannel {
        workspace_id: workspace.id,
        name: clean_name.to_owned(),
        channel_type: normalized_type.clone(),
        config_encrypted: encrypted,
        events: json!(valid_events),
        is_enabled: true,
    })
    .await?;

    audit::record(
        Some(actor_user_id),
        impersonator_user_id,
        Some(workspace.id),
        "alert_channel.created",
        Some("alert_channel"),
        Some(created.id.to_string()),
        json!({ "name": created.name, "channel_type": normalized_type, "events": valid_events, "via": via }),
        None,
    )
    .await?;

    Ok(Ok(created))
}
