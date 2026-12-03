use std::collections::HashSet;

use laravel::model::update;
use laravel::time::ToSpan;

use crate::models::{AppSetting, ReservedTcpPort, TunnelSession, Workspace, WorkspaceUsageMonthly};

const BUILTIN_BLOCKED_SUBDOMAINS: &[&str] = &[
    "www",
    "api",
    "app",
    "admin",
    "edge",
    "auth",
    "mail",
    "smtp",
    "imap",
    "status",
    "telpora",
    "billing",
    "docs",
    "cdn",
    "static",
    "assets",
    "dashboard",
    "portal",
    "login",
    "signup",
    "register",
    "support",
    "help",
    "security",
    "ns1",
    "ns2",
    "localhost",
];

pub fn current_period_ym() -> String {
    let now = laravel::now();
    format!("{:04}-{:02}", now.year(), now.month())
}

pub fn validate_dns_label(raw: &str) -> Result<String, String> {
    let candidate = raw.trim().to_ascii_lowercase();
    if candidate.is_empty() || candidate.len() > 63 {
        return Err("Subdomain must be between 1 and 63 characters.".to_owned());
    }
    if candidate.starts_with('-') || candidate.ends_with('-') {
        return Err("Subdomain cannot start or end with a hyphen.".to_owned());
    }
    if !candidate
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err("Subdomain may only contain lowercase letters, digits, and hyphens.".to_owned());
    }
    Ok(candidate)
}

pub async fn is_subdomain_blocked(subdomain: &str) -> laravel::Result<bool> {
    let normalized = subdomain.trim().to_ascii_lowercase();
    if BUILTIN_BLOCKED_SUBDOMAINS.contains(&normalized.as_str()) {
        return Ok(true);
    }

    if let Some(setting) = AppSetting::find("blocked_subdomain_patterns".to_owned()).await?
        && let Some(patterns) = setting.value.as_array()
    {
        for pattern in patterns.iter().filter_map(|v| v.as_str()) {
            if wildcard_matches(pattern, &normalized) {
                return Ok(true);
            }
        }
    }

    Ok(false)
}

pub fn wildcard_matches(pattern: &str, value: &str) -> bool {
    let pattern = pattern.trim().to_ascii_lowercase();
    if pattern.is_empty() {
        return false;
    }
    if pattern == "*" {
        return true;
    }
    if let Some(inner) = pattern.strip_prefix('*').and_then(|s| s.strip_suffix('*')) {
        return value.contains(inner);
    }
    if let Some(prefix) = pattern.strip_suffix('*') {
        return value.starts_with(prefix);
    }
    if let Some(suffix) = pattern.strip_prefix('*') {
        return value.ends_with(suffix);
    }
    pattern == value
}

pub async fn monthly_usage_for(workspace_id: i64) -> laravel::Result<Option<WorkspaceUsageMonthly>> {
    let period = current_period_ym();
    WorkspaceUsageMonthly::query()
        .filter(WorkspaceUsageMonthly::workspace_id.eq(workspace_id) & WorkspaceUsageMonthly::period_ym.eq(period))
        .first()
        .await
}

pub async fn record_usage_delta(
    workspace_id: i64,
    bytes_in: i64,
    bytes_out: i64,
    request_count: i64,
) -> laravel::Result<WorkspaceUsageMonthly> {
    let period = current_period_ym();
    let now = laravel::now();

    laravel::db::default_connection()?
        .query(
            r#"
        INSERT INTO workspace_usage_monthly
            (workspace_id, period_ym, bytes_in, bytes_out, request_count, cooldown_count, updated_at)
        VALUES ($1, $2, $3, $4, $5, 0, $6)
        ON CONFLICT (workspace_id, period_ym) DO UPDATE SET
            bytes_in = workspace_usage_monthly.bytes_in + EXCLUDED.bytes_in,
            bytes_out = workspace_usage_monthly.bytes_out + EXCLUDED.bytes_out,
            request_count = workspace_usage_monthly.request_count + EXCLUDED.request_count,
            updated_at = EXCLUDED.updated_at
        "#,
        )
        .bind(workspace_id)
        .bind(&period)
        .bind(bytes_in.max(0))
        .bind(bytes_out.max(0))
        .bind(request_count.max(0))
        .bind(now)
        .statement()
        .await?;

    WorkspaceUsageMonthly::query()
        .filter(WorkspaceUsageMonthly::workspace_id.eq(workspace_id) & WorkspaceUsageMonthly::period_ym.eq(&period))
        .first()
        .await?
        .ok_or_else(|| laravel::Error::msg("failed to load upserted workspace_usage_monthly row"))
}

pub async fn record_cooldown(workspace_id: i64, cooldown_minutes: i32) -> laravel::Result<()> {
    if cooldown_minutes <= 0 {
        return Ok(());
    }

    if let Some(mut workspace) = Workspace::find(workspace_id).await? {
        let ends_at = laravel::now() + (cooldown_minutes as i64).minutes();
        update!(workspace {
            cooldown_ends_at: Some(ends_at),
        })
        .await?;
    }

    let period = current_period_ym();
    let now = laravel::now();
    laravel::db::default_connection()?
        .query(
            r#"
        INSERT INTO workspace_usage_monthly
            (workspace_id, period_ym, bytes_in, bytes_out, request_count, cooldown_count, updated_at)
        VALUES ($1, $2, 0, 0, 0, 1, $3)
        ON CONFLICT (workspace_id, period_ym) DO UPDATE SET
            cooldown_count = workspace_usage_monthly.cooldown_count + 1,
            updated_at = EXCLUDED.updated_at
        "#,
        )
        .bind(workspace_id)
        .bind(&period)
        .bind(now)
        .statement()
        .await?;

    Ok(())
}

pub async fn tcp_port_range() -> laravel::Result<(u16, u16)> {
    const DEFAULT_MIN: u16 = 20_000;
    const DEFAULT_MAX: u16 = 29_999;

    if let Some(setting) = AppSetting::find("tcp_port_range".to_owned()).await? {
        let min = setting
            .value
            .get("min")
            .and_then(|v| v.as_u64())
            .and_then(|v| u16::try_from(v).ok())
            .unwrap_or(DEFAULT_MIN);
        let max = setting
            .value
            .get("max")
            .and_then(|v| v.as_u64())
            .and_then(|v| u16::try_from(v).ok())
            .unwrap_or(DEFAULT_MAX);
        if min >= 1024 && max >= min {
            return Ok((min, max));
        }
    }

    Ok((DEFAULT_MIN, DEFAULT_MAX))
}

pub async fn allocate_free_tcp_port(region: &str) -> laravel::Result<Option<u16>> {
    let (min_port, max_port) = tcp_port_range().await?;

    let reserved = ReservedTcpPort::query()
        .filter(ReservedTcpPort::region.eq(region))
        .get()
        .await?;
    let active = TunnelSession::query()
        .filter(
            TunnelSession::region.eq(region)
                & TunnelSession::protocol.eq("tcp")
                & TunnelSession::disconnected_at.is_null(),
        )
        .get()
        .await?;

    let mut used = HashSet::with_capacity(reserved.len() + active.len());
    for row in reserved {
        if let Ok(port) = u16::try_from(row.port) {
            used.insert(port);
        }
    }
    for row in active {
        if let Some(port) = row.tcp_port.and_then(|p| u16::try_from(p).ok()) {
            used.insert(port);
        }
    }

    // Randomize start offset within the range to minimize collisions under concurrent allocations.
    let span = usize::from(max_port - min_port) + 1;
    let offset = rand::Rng::random_range(&mut rand::rng(), 0..span);
    for i in 0..span {
        let candidate = min_port + ((offset + i) % span) as u16;
        if !used.contains(&candidate) {
            return Ok(Some(candidate));
        }
    }

    Ok(None)
}
