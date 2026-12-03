use laravel::model::{create, update};
use laravel::time::ToSpan;

use crate::config::Telpora;
use crate::models::{CustomDomain, Plan, ReservedSubdomain, WebhookInboxDelivery, Workspace};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CaptureOutcome {
    Queued { delivery_id: String },
    NotEnabled,
    PayloadTooLarge { max_bytes: u64 },
}

pub async fn resolve_reserved_subdomain_by_host(host: &str) -> laravel::Result<Option<(ReservedSubdomain, String)>> {
    let normalized = host.split(':').next().unwrap_or(host).trim().to_ascii_lowercase();
    let telpora = Telpora::current();
    let base_domain = telpora.tunnel_domain.trim().to_ascii_lowercase();

    let suffix = format!(".{base_domain}");
    if let Some(sub) = normalized.strip_suffix(&suffix)
        && !sub.is_empty()
        && !sub.contains('.')
        && let Some(reserved) = ReservedSubdomain::query()
            .filter(ReservedSubdomain::subdomain.eq(sub) & ReservedSubdomain::custom_domain_id.is_null())
            .first()
            .await?
    {
        return Ok(Some((reserved, normalized)));
    }

    // Check verified custom domains (`<sub.custom.domain>`).
    if let Some((sub, custom_host)) = normalized.split_once('.')
        && !sub.is_empty()
        && let Some(custom_domain) = CustomDomain::query()
            .filter(CustomDomain::domain.eq(custom_host) & CustomDomain::dns_status.eq("verified"))
            .first()
            .await?
        && let Some(reserved) = ReservedSubdomain::query()
            .filter(ReservedSubdomain::subdomain.eq(sub) & ReservedSubdomain::custom_domain_id.eq(custom_domain.id))
            .first()
            .await?
    {
        return Ok(Some((reserved, normalized)));
    }

    Ok(None)
}

#[allow(clippy::too_many_arguments)]
pub async fn capture_offline_webhook(
    host: &str,
    method: &str,
    path: &str,
    query_string: Option<&str>,
    headers: &[(String, String)],
    body: Vec<u8>,
    source_ip: &str,
) -> laravel::Result<CaptureOutcome> {
    let Some((reserved, _resolved_host)) = resolve_reserved_subdomain_by_host(host).await? else {
        return Ok(CaptureOutcome::NotEnabled);
    };

    if !reserved.webhook_inbox_enabled {
        return Ok(CaptureOutcome::NotEnabled);
    }

    let Some(workspace) = Workspace::find(reserved.workspace_id).await? else {
        return Ok(CaptureOutcome::NotEnabled);
    };
    let Some(plan) = Plan::find(workspace.plan_id).await? else {
        return Ok(CaptureOutcome::NotEnabled);
    };
    let limits = workspace.effective_limits(&plan);
    if !limits.allow_webhook_inbox {
        return Ok(CaptureOutcome::NotEnabled);
    }

    let max_bytes = limits.max_payload_bytes.max(0) as u64;
    if max_bytes > 0 && (body.len() as u64) > max_bytes {
        return Ok(CaptureOutcome::PayloadTooLarge { max_bytes });
    }

    // Enforce per-workspace stored inbox cap (max 1,000 active deliveries) to prevent Postgres disk exhaustion.
    let existing_count = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::workspace_id.eq(workspace.id))
        .count()
        .await?;
    if existing_count >= 1000 {
        return Ok(CaptureOutcome::NotEnabled);
    }

    let retention_hours = i64::from(limits.inbox_retention_hours.max(1));
    let delivery_id = laravel::str::uuid();
    let body_size = i32::try_from(body.len()).unwrap_or(i32::MAX);

    create!(WebhookInboxDelivery {
        id: delivery_id,
        workspace_id: workspace.id,
        reserved_subdomain_id: reserved.id,
        method: method.trim().to_ascii_uppercase(),
        path: path.to_owned(),
        query_string: query_string.filter(|q| !q.is_empty()).map(ToOwned::to_owned),
        headers: serde_json::json!(headers),
        body,
        body_size,
        source_ip: source_ip.to_owned(),
        status: "queued".to_owned(),
        replay_attempts: 0_i32,
        last_replayed_at: None,
        last_response_status: None,
        received_at: laravel::now(),
        expires_at: laravel::now() + retention_hours.hours(),
    })
    .await?;

    tracing::info!(
        workspace_id = workspace.id,
        reserved_subdomain_id = reserved.id,
        delivery_id = %delivery_id,
        "inbox.delivery_received"
    );

    Ok(CaptureOutcome::Queued {
        delivery_id: delivery_id.to_string(),
    })
}

pub async fn count_queued_for_subdomain(reserved_subdomain_id: i64) -> laravel::Result<u32> {
    let count = WebhookInboxDelivery::query()
        .filter(
            WebhookInboxDelivery::reserved_subdomain_id.eq(reserved_subdomain_id)
                & WebhookInboxDelivery::status.eq("queued"),
        )
        .count()
        .await?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

pub async fn public_host_for_reserved(reserved: &ReservedSubdomain) -> laravel::Result<String> {
    let telpora = Telpora::current();
    let domain = if let Some(custom_id) = reserved.custom_domain_id
        && let Some(custom) = CustomDomain::find(custom_id).await?
    {
        custom.domain
    } else {
        telpora.tunnel_domain
    };
    Ok(format!("{}.{}", reserved.subdomain, domain))
}

async fn resolve_edge_base_url_for_host(host: &str) -> String {
    let telpora = Telpora::current();
    if let Ok(explicit) = std::env::var("TELPORA_INTERNAL_EDGE_URL")
        && !explicit.trim().is_empty()
    {
        return explicit.trim().trim_end_matches('/').to_owned();
    }

    if let Ok(redis_url) = std::env::var("REDIS_URL")
        && !redis_url.trim().is_empty()
        && let Ok(client) = redis::Client::open(redis_url.trim())
        && let Ok(mut conn) = client.get_multiplexed_async_connection().await
        && let Ok(Some(node_id)) = redis::cmd("GET")
            .arg(format!("telpora:route:http:{}", host.to_ascii_lowercase()))
            .query_async::<Option<String>>(&mut conn)
            .await
        && let Ok(fields) = redis::cmd("HGETALL")
            .arg(format!("telpora:edge:node:{node_id}"))
            .query_async::<std::collections::HashMap<String, String>>(&mut conn)
            .await
        && let Some(addr) = fields.get("internal_url").or_else(|| fields.get("listen_addr"))
        && !addr.trim().is_empty()
    {
        let trimmed = addr.trim().trim_end_matches('/');
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            return trimmed.to_owned();
        }
        return format!("http://{trimmed}");
    }

    if !telpora.embedded_edge {
        return "http://edge:8080".to_owned();
    }
    format!("http://{}", telpora.edge_addr)
}

pub async fn replay_delivery(
    mut delivery: WebhookInboxDelivery,
    edge_base_url: Option<&str>,
) -> laravel::Result<WebhookInboxDelivery> {
    let Some(reserved) = ReservedSubdomain::find(delivery.reserved_subdomain_id).await? else {
        return Ok(delivery);
    };
    let host = public_host_for_reserved(&reserved).await?;

    // Atomically mark as "replaying" when currently queued so concurrent workers cannot double-deliver.
    if delivery.status == "queued" {
        let claimed = laravel::db::default_connection()?
            .query("UPDATE webhook_inbox_deliveries SET status = 'replaying' WHERE id = $1 AND status = 'queued'")
            .bind(delivery.id)
            .update()
            .await?;
        if claimed == 0 {
            return Ok(delivery);
        }
    }

    let telpora = Telpora::current();
    let edge_url = match edge_base_url {
        Some(explicit) => explicit.trim_end_matches('/').to_owned(),
        None => resolve_edge_base_url_for_host(&host).await,
    };

    let path = if delivery.path.starts_with('/') {
        delivery.path.clone()
    } else {
        format!("/{}", delivery.path)
    };
    let target_url = match delivery.query_string.as_deref().filter(|q| !q.is_empty()) {
        Some(q) => format!("{edge_url}{path}?{q}"),
        None => format!("{edge_url}{path}"),
    };

    let method = reqwest::Method::from_bytes(delivery.method.as_bytes()).unwrap_or(reqwest::Method::POST);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .connect_timeout(std::time::Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| laravel::Error::msg(format!("failed building replay client: {e}")))?;
    let mut req = client
        .request(method, &target_url)
        .header("host", &host)
        .header("x-telpora-inbox-replay", "1")
        .header("x-telpora-delivery-id", delivery.id.to_string())
        .header("x-telpora-skip-warning", "1");
    if !telpora.edge_secret.trim().is_empty() {
        req = req.header("x-telpora-internal-secret", telpora.edge_secret.trim());
    }

    for (k, v) in delivery.header_pairs() {
        if k.eq_ignore_ascii_case("host")
            || k.eq_ignore_ascii_case("content-length")
            || k.eq_ignore_ascii_case("connection")
            || k.eq_ignore_ascii_case("transfer-encoding")
            || k.eq_ignore_ascii_case("keep-alive")
            || k.eq_ignore_ascii_case("x-forwarded-for")
            || k.eq_ignore_ascii_case("x-telpora-inbox-replay")
            || k.eq_ignore_ascii_case("x-telpora-delivery-id")
            || k.eq_ignore_ascii_case("x-telpora-skip-warning")
        {
            continue;
        }
        req = req.header(k, v);
    }

    let result = req.body(delivery.body.clone()).send().await;
    let next_attempts = delivery.replay_attempts.saturating_add(1);
    let (new_status, resp_status) = match result {
        Ok(resp) => {
            let code = i32::from(resp.status().as_u16());
            let st = if (200..400).contains(&code) {
                "replayed"
            } else {
                "failed"
            };
            (st.to_owned(), Some(code))
        }
        Err(_) => ("failed".to_owned(), None),
    };

    update!(delivery {
        status: new_status,
        replay_attempts: next_attempts,
        last_replayed_at: Some(laravel::now()),
        last_response_status: resp_status,
    })
    .await?;

    Ok(delivery)
}

pub async fn replay_all_queued_for_subdomain(
    reserved_subdomain_id: i64,
    edge_base_url: Option<&str>,
) -> laravel::Result<Vec<WebhookInboxDelivery>> {
    let queued = WebhookInboxDelivery::query()
        .filter(
            WebhookInboxDelivery::reserved_subdomain_id.eq(reserved_subdomain_id)
                & WebhookInboxDelivery::status.eq("queued"),
        )
        .order_by(WebhookInboxDelivery::received_at.asc())
        .get()
        .await?;

    let mut replayed = Vec::with_capacity(queued.len());
    for delivery in queued {
        let updated = replay_delivery(delivery, edge_base_url).await?;
        replayed.push(updated);
    }

    Ok(replayed)
}

pub async fn prune_expired_deliveries() -> laravel::Result<u64> {
    let deleted = laravel::db::default_connection()?
        .query("DELETE FROM webhook_inbox_deliveries WHERE expires_at < $1")
        .bind(laravel::now())
        .delete()
        .await?;
    Ok(deleted)
}
