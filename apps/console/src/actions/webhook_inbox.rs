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

pub async fn replay_delivery(
    mut delivery: WebhookInboxDelivery,
    edge_base_url: Option<&str>,
) -> laravel::Result<WebhookInboxDelivery> {
    let Some(reserved) = ReservedSubdomain::find(delivery.reserved_subdomain_id).await? else {
        return Ok(delivery);
    };
    let host = public_host_for_reserved(&reserved).await?;

    let telpora = Telpora::current();
    let edge_url = edge_base_url
        .map(|s| s.trim_end_matches('/').to_owned())
        .unwrap_or_else(|| format!("http://{}", telpora.edge_addr));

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
    let client = reqwest::Client::new();
    let mut req = client
        .request(method, &target_url)
        .header("host", &host)
        .header("x-telpora-inbox-replay", "1")
        .header("x-telpora-delivery-id", delivery.id.to_string())
        .header("x-telpora-skip-warning", "1");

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
    let now_ts: laravel::time::Timestamp = laravel::now().into();
    let expired = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::expires_at.lt(now_ts))
        .get()
        .await?;

    let mut count = 0_u64;
    for row in expired {
        row.delete().await?;
        count += 1;
    }

    Ok(count)
}
