use std::collections::HashSet;

use laravel::model::{create, update};
use laravel::str::Uuid;
use rand::Rng;
use subtle::ConstantTimeEq;
use telpora_edge::control_client::{
    AuthSessionRequest, RejectPayload, SessionDisconnectReport, SessionGrant, SessionUsageDelta,
};
use telpora_protocol::control::{AssignedTunnel, RejectCode, TunnelSpec};

use crate::actions::{alerts, announcements, quotas, tokens};
use crate::config::Telpora;
use crate::models::{AppSetting, CustomDomain, Plan, ReservedSubdomain, ReservedTcpPort, TunnelSession, Workspace};

const SUBDOMAIN_ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";

pub fn verify_internal_secret(provided: Option<&str>) -> bool {
    let expected = Telpora::current().edge_secret;
    if expected.is_empty() {
        return false;
    }

    let Some(provided) = provided else {
        return false;
    };

    if provided.len() != expected.len() {
        return false;
    }

    provided.as_bytes().ct_eq(expected.as_bytes()).into()
}

pub async fn authenticate_session(request: AuthSessionRequest) -> Result<SessionGrant, RejectPayload> {
    let auth = tokens::authenticate_bearer(&request.bearer_token, Some(&request.client_ip))
        .await
        .map_err(|err| internal_reject(format!("Authentication lookup failed: {err}")))?;

    let Some((token, user, workspace, plan)) = auth else {
        return Err(RejectPayload {
            code: RejectCode::InvalidToken,
            message: "Invalid, expired, or revoked API token.".to_owned(),
            retry_after_seconds: None,
            upgrade_url: None,
        });
    };

    if user.is_suspended() {
        return Err(RejectPayload {
            code: RejectCode::AccountSuspended,
            message: "This account has been suspended.".to_owned(),
            retry_after_seconds: None,
            upgrade_url: None,
        });
    }

    if request.tunnels.is_empty() {
        return Err(RejectPayload {
            code: RejectCode::InternalError,
            message: "At least one tunnel specification is required.".to_owned(),
            retry_after_seconds: None,
            upgrade_url: None,
        });
    }

    let now_ts: laravel::time::Timestamp = laravel::now().into();
    if let Some(cooldown_ends) = workspace.cooldown_ends_at
        && cooldown_ends > now_ts
    {
        let remaining_secs = (cooldown_ends.as_second() - now_ts.as_second()).max(1) as u64;
        return Err(RejectPayload {
            code: RejectCode::CooldownActive,
            message: format!(
                "Workspace is in a session cooldown period. Try again in {remaining_secs}s or upgrade your plan."
            ),
            retry_after_seconds: Some(remaining_secs),
            upgrade_url: Some(format!("{}/dashboard", laravel::config().app.url.trim_end_matches('/'))),
        });
    }

    let effective = workspace.effective_limits(&plan);

    let motd = match announcements::evaluate_for_handshake(plan.id, &request.client_version)
        .await
        .map_err(|err| internal_reject(format!("Failed evaluating announcements: {err}")))?
    {
        announcements::HandshakeAnnouncementOutcome::Allowed { motd } => motd,
        announcements::HandshakeAnnouncementOutcome::ClientVersionTooOld { message, .. } => {
            return Err(RejectPayload {
                code: RejectCode::ClientVersionTooOld,
                message,
                retry_after_seconds: None,
                upgrade_url: Some(format!("{}/dashboard", laravel::config().app.url.trim_end_matches('/'))),
            });
        }
    };

    if effective.monthly_bandwidth_bytes > 0 {
        let used = quotas::monthly_usage_for(workspace.id)
            .await
            .map_err(|err| internal_reject(format!("Failed checking bandwidth quota: {err}")))?
            .map_or(0, |u| u.total_bytes());

        if used >= effective.monthly_bandwidth_bytes {
            return Err(RejectPayload {
                code: RejectCode::BandwidthQuotaExceeded,
                message: "Monthly bandwidth quota exceeded for this workspace.".to_owned(),
                retry_after_seconds: None,
                upgrade_url: Some(format!("{}/dashboard", laravel::config().app.url.trim_end_matches('/'))),
            });
        }
    }

    let resumed_existing_id = if let Some(ref raw_id) = request.resume_session_id
        && let Ok(parsed_id) = Uuid::parse_str(raw_id)
        && let Ok(Some(existing)) = TunnelSession::find(parsed_id).await
        && existing.workspace_id == workspace.id
        && existing.is_active()
    {
        Some(parsed_id)
    } else {
        None
    };

    if resumed_existing_id.is_none() && effective.max_concurrent_tunnels > 0 {
        let active_count = TunnelSession::query()
            .filter(TunnelSession::workspace_id.eq(workspace.id) & TunnelSession::disconnected_at.is_null())
            .count()
            .await
            .map_err(|err| internal_reject(format!("Failed counting active tunnels: {err}")))?
            as i32;

        let requested_count = request.tunnels.len() as i32;
        if active_count.saturating_add(requested_count) > effective.max_concurrent_tunnels {
            return Err(RejectPayload {
                code: RejectCode::PlanLimitExceeded,
                message: format!(
                    "Concurrent tunnel limit reached ({active_count}/{}). Disconnect an existing tunnel or upgrade your plan.",
                    effective.max_concurrent_tunnels
                ),
                retry_after_seconds: None,
                upgrade_url: Some(format!("{}/dashboard", laravel::config().app.url.trim_end_matches('/'))),
            });
        }
    }

    let telpora = Telpora::current();
    let tunnel_domain = telpora.tunnel_domain.trim().to_ascii_lowercase();
    let use_https = !tunnel_domain.ends_with(".localhost")
        && tunnel_domain != "localhost"
        && !tunnel_domain.starts_with("127.0.0.1");
    let scheme = if use_https { "https" } else { "http" };
    let public_port = if use_https {
        None
    } else {
        telpora
            .edge_addr
            .parse::<std::net::SocketAddr>()
            .ok()
            .map(|addr| addr.port())
    };

    let allowed_subdomains = token.allowed_subdomains_list();
    let mut assigned = Vec::with_capacity(request.tunnels.len());
    let mut inbox_replays: Vec<(String, u32)> = Vec::new();
    let mut primary_session_id = resumed_existing_id.map(|id| id.to_string());
    let mut created_session_ids: Vec<Uuid> = Vec::new();

    for spec in &request.tunnels {
        match spec {
            TunnelSpec::Http {
                tunnel_key,
                subdomain: requested_subdomain,
                custom_domain,
                local_target,
                policy,
                replay_inbox,
                ..
            } => {
                if !token.has_scope("tunnel:http") {
                    return Err(RejectPayload {
                        code: RejectCode::InsufficientScope,
                        message: "API token lacks the `tunnel:http` scope.".to_owned(),
                        retry_after_seconds: None,
                        upgrade_url: None,
                    });
                }

                let subdomain = match requested_subdomain.as_deref() {
                    Some(raw) if !raw.trim().is_empty() => {
                        if !effective.allow_custom_subdomains {
                            return Err(RejectPayload {
                                code: RejectCode::CustomSubdomainForbidden,
                                message: "Custom subdomains require an upgraded plan.".to_owned(),
                                retry_after_seconds: None,
                                upgrade_url: Some(format!(
                                    "{}/subdomains",
                                    laravel::config().app.url.trim_end_matches('/')
                                )),
                            });
                        }

                        let label = quotas::validate_dns_label(raw).map_err(|msg| RejectPayload {
                            code: RejectCode::SubdomainBlocked,
                            message: msg,
                            retry_after_seconds: None,
                            upgrade_url: None,
                        })?;

                        if quotas::is_subdomain_blocked(&label)
                            .await
                            .map_err(|err| internal_reject(format!("Blocklist check failed: {err}")))?
                        {
                            return Err(RejectPayload {
                                code: RejectCode::SubdomainBlocked,
                                message: format!("The subdomain `{label}` is blocked or reserved by the platform."),
                                retry_after_seconds: None,
                                upgrade_url: None,
                            });
                        }

                        if let Some(owner_record) = ReservedSubdomain::query()
                            .filter(
                                ReservedSubdomain::subdomain.eq(&label) & ReservedSubdomain::custom_domain_id.is_null(),
                            )
                            .first()
                            .await
                            .map_err(|err| internal_reject(format!("Reserved subdomain lookup failed: {err}")))?
                            && owner_record.workspace_id != workspace.id
                        {
                            return Err(RejectPayload {
                                code: RejectCode::SubdomainReserved,
                                message: format!("The subdomain `{label}` is reserved by another workspace."),
                                retry_after_seconds: None,
                                upgrade_url: None,
                            });
                        }

                        if resumed_existing_id.is_none()
                            && TunnelSession::query()
                                .filter(
                                    TunnelSession::subdomain.eq(&label)
                                        & TunnelSession::custom_domain_id.is_null()
                                        & TunnelSession::disconnected_at.is_null(),
                                )
                                .first()
                                .await
                                .map_err(|err| internal_reject(format!("Active subdomain lookup failed: {err}")))?
                                .is_some()
                        {
                            return Err(RejectPayload {
                                code: RejectCode::SubdomainTaken,
                                message: format!("The subdomain `{label}` is currently in use."),
                                retry_after_seconds: None,
                                upgrade_url: None,
                            });
                        }

                        label
                    }
                    _ => random_subdomain(),
                };

                if let Some(ref allowlist) = allowed_subdomains
                    && !allowlist
                        .iter()
                        .any(|pattern| quotas::wildcard_matches(pattern, &subdomain))
                {
                    return Err(RejectPayload {
                        code: RejectCode::InsufficientScope,
                        message: format!("API token is not permitted to bind subdomain `{subdomain}`."),
                        retry_after_seconds: None,
                        upgrade_url: None,
                    });
                }

                let (domain, custom_domain_id) = match custom_domain.as_deref() {
                    Some(d) if !d.trim().is_empty() => {
                        let normalized_domain = d.trim().trim_end_matches('.').to_ascii_lowercase();
                        let found = CustomDomain::query()
                            .filter(
                                CustomDomain::workspace_id.eq(workspace.id)
                                    & CustomDomain::domain.eq(&normalized_domain),
                            )
                            .first()
                            .await
                            .map_err(|err| internal_reject(format!("Custom domain lookup failed: {err}")))?;

                        match found {
                            Some(record) if record.is_verified() => (record.domain, Some(record.id)),
                            _ => {
                                return Err(RejectPayload {
                                    code: RejectCode::CustomDomainUnverified,
                                    message: format!(
                                        "Custom domain `{normalized_domain}` is not verified for this workspace."
                                    ),
                                    retry_after_seconds: None,
                                    upgrade_url: Some(format!(
                                        "{}/domains",
                                        laravel::config().app.url.trim_end_matches('/')
                                    )),
                                });
                            }
                        }
                    }
                    _ => (tunnel_domain.clone(), None),
                };

                let public_url = match public_port {
                    Some(80) if scheme == "http" => format!("http://{subdomain}.{domain}"),
                    Some(443) if scheme == "https" => format!("https://{subdomain}.{domain}"),
                    Some(port) => format!("{scheme}://{subdomain}.{domain}:{port}"),
                    None => format!("{scheme}://{subdomain}.{domain}"),
                };

                if resumed_existing_id.is_none() {
                    let session_uuid = laravel::str::uuid();
                    let policy_summary = summarize_edge_policy(policy);

                    create!(TunnelSession {
                        id: session_uuid,
                        workspace_id: workspace.id,
                        user_id: Some(user.id),
                        api_token_id: Some(token.id),
                        edge_node_id: request.edge_node_id.clone(),
                        region: request.region.clone(),
                        protocol: "http".to_owned(),
                        subdomain: Some(subdomain.clone()),
                        custom_domain_id,
                        tcp_port: None,
                        local_target: local_target.clone(),
                        client_version: request.client_version.clone(),
                        client_ip: request.client_ip.clone(),
                        policy_summary,
                        bytes_in: 0,
                        bytes_out: 0,
                        request_count: 0,
                        connected_at: laravel::now(),
                        disconnected_at: None,
                        disconnect_reason: None,
                    })
                    .await
                    .map_err(|err| internal_reject(format!("Failed to record tunnel session: {err}")))?;

                    created_session_ids.push(session_uuid);
                    if primary_session_id.is_none() {
                        primary_session_id = Some(session_uuid.to_string());
                    }
                }

                assigned.push(AssignedTunnel::Http {
                    tunnel_key: tunnel_key.clone(),
                    subdomain: subdomain.clone(),
                    domain,
                    public_url,
                    local_target: local_target.clone(),
                });

                if *replay_inbox && effective.allow_webhook_inbox {
                    let reserved_match = match custom_domain_id {
                        Some(cid) => ReservedSubdomain::query()
                            .filter(
                                ReservedSubdomain::workspace_id.eq(workspace.id)
                                    & ReservedSubdomain::subdomain.eq(&subdomain)
                                    & ReservedSubdomain::custom_domain_id.eq(cid),
                            )
                            .first()
                            .await
                            .ok()
                            .flatten(),
                        None => ReservedSubdomain::query()
                            .filter(
                                ReservedSubdomain::workspace_id.eq(workspace.id)
                                    & ReservedSubdomain::subdomain.eq(&subdomain)
                                    & ReservedSubdomain::custom_domain_id.is_null(),
                            )
                            .first()
                            .await
                            .ok()
                            .flatten(),
                    };

                    if let Some(reserved) = reserved_match
                        && reserved.webhook_inbox_enabled
                        && let Ok(queued_count) =
                            crate::actions::webhook_inbox::count_queued_for_subdomain(reserved.id).await
                        && queued_count > 0
                    {
                        inbox_replays.push((tunnel_key.clone(), queued_count));
                        let _ = crate::jobs::replay_inbox_webhooks::ReplayInboxWebhooks {
                            reserved_subdomain_id: reserved.id,
                        }
                        .dispatch()
                        .await;
                    }
                }
            }
            TunnelSpec::Tcp {
                tunnel_key,
                requested_port,
                local_target,
                policy,
            } => {
                if !effective.allow_tcp {
                    return Err(RejectPayload {
                        code: RejectCode::TcpForbidden,
                        message: "TCP port sharing requires an upgraded plan.".to_owned(),
                        retry_after_seconds: None,
                        upgrade_url: Some(format!("{}/tcp-ports", laravel::config().app.url.trim_end_matches('/'))),
                    });
                }

                if !token.has_scope("tunnel:tcp") {
                    return Err(RejectPayload {
                        code: RejectCode::InsufficientScope,
                        message: "API token lacks the `tunnel:tcp` scope.".to_owned(),
                        retry_after_seconds: None,
                        upgrade_url: None,
                    });
                }

                let port = match requested_port {
                    Some(req_port) => {
                        let owned = ReservedTcpPort::query()
                            .filter(
                                ReservedTcpPort::region.eq(&request.region)
                                    & ReservedTcpPort::port.eq(i32::from(*req_port)),
                            )
                            .first()
                            .await
                            .map_err(|err| internal_reject(format!("Reserved TCP port lookup failed: {err}")))?;

                        match owned {
                            Some(row) if row.workspace_id == workspace.id => *req_port,
                            _ => {
                                return Err(RejectPayload {
                                    code: RejectCode::StaticPortNotOwned,
                                    message: format!(
                                        "Static TCP port {req_port} in region `{}` is not reserved by this workspace.",
                                        request.region
                                    ),
                                    retry_after_seconds: None,
                                    upgrade_url: Some(format!(
                                        "{}/tcp-ports",
                                        laravel::config().app.url.trim_end_matches('/')
                                    )),
                                });
                            }
                        }
                    }
                    None => quotas::allocate_free_tcp_port(&request.region)
                        .await
                        .map_err(|err| internal_reject(format!("TCP port allocation failed: {err}")))?
                        .ok_or_else(|| RejectPayload {
                            code: RejectCode::NoFreeTcpPort,
                            message: format!(
                                "No free TCP ports are currently available in region `{}`.",
                                request.region
                            ),
                            retry_after_seconds: Some(30),
                            upgrade_url: None,
                        })?,
                };

                if resumed_existing_id.is_none()
                    && TunnelSession::query()
                        .filter(
                            TunnelSession::region.eq(&request.region)
                                & TunnelSession::protocol.eq("tcp")
                                & TunnelSession::tcp_port.eq(i32::from(port))
                                & TunnelSession::disconnected_at.is_null(),
                        )
                        .first()
                        .await
                        .map_err(|err| internal_reject(format!("Active TCP port lookup failed: {err}")))?
                        .is_some()
                {
                    return Err(RejectPayload {
                        code: RejectCode::NoFreeTcpPort,
                        message: format!("TCP port {port} is already bound by an active session."),
                        retry_after_seconds: None,
                        upgrade_url: None,
                    });
                }

                if resumed_existing_id.is_none() {
                    let session_uuid = laravel::str::uuid();
                    let policy_summary = serde_json::to_value(policy).unwrap_or_default();

                    create!(TunnelSession {
                        id: session_uuid,
                        workspace_id: workspace.id,
                        user_id: Some(user.id),
                        api_token_id: Some(token.id),
                        edge_node_id: request.edge_node_id.clone(),
                        region: request.region.clone(),
                        protocol: "tcp".to_owned(),
                        subdomain: None,
                        custom_domain_id: None,
                        tcp_port: Some(i32::from(port)),
                        local_target: local_target.clone(),
                        client_version: request.client_version.clone(),
                        client_ip: request.client_ip.clone(),
                        policy_summary,
                        bytes_in: 0,
                        bytes_out: 0,
                        request_count: 0,
                        connected_at: laravel::now(),
                        disconnected_at: None,
                        disconnect_reason: None,
                    })
                    .await
                    .map_err(|err| internal_reject(format!("Failed to record TCP tunnel session: {err}")))?;

                    created_session_ids.push(session_uuid);
                    if primary_session_id.is_none() {
                        primary_session_id = Some(session_uuid.to_string());
                    }
                }

                assigned.push(AssignedTunnel::Tcp {
                    tunnel_key: tunnel_key.clone(),
                    port,
                    public_addr: format!("{tunnel_domain}:{port}"),
                    local_target: local_target.clone(),
                });
            }
        }
    }

    let session_id =
        primary_session_id.ok_or_else(|| internal_reject("No tunnel session could be created.".to_owned()))?;

    // Link sibling session IDs onto the primary session so multi-tunnel disconnect closes all N rows cleanly.
    if created_session_ids.len() > 1
        && let Ok(primary_uuid) = Uuid::parse_str(&session_id)
        && let Ok(Some(mut primary_row)) = TunnelSession::find(primary_uuid).await
    {
        let siblings: Vec<String> = created_session_ids
            .iter()
            .filter(|id| **id != primary_uuid)
            .map(ToString::to_string)
            .collect();
        let mut summary = primary_row.policy_summary.clone();
        if let Some(obj) = summary.as_object_mut() {
            obj.insert("sibling_session_ids".to_owned(), serde_json::json!(siblings));
            let _ = update!(primary_row {
                policy_summary: summary
            })
            .await;
        }
    }

    let grace_hold_seconds = AppSetting::find("grace_hold_seconds".to_owned())
        .await
        .ok()
        .flatten()
        .and_then(|s| s.value.as_u64())
        .unwrap_or(45);

    Ok(SessionGrant {
        session_id,
        workspace_id: workspace.id,
        user_id: user.id,
        tunnels: assigned,
        max_session_seconds: (effective.max_session_minutes > 0).then_some((effective.max_session_minutes as u64) * 60),
        grace_hold_seconds: grace_hold_seconds as u32,
        motd,
        skip_interstitial: effective.skip_interstitial,
        requests_per_minute: (effective.requests_per_minute > 0).then_some(effective.requests_per_minute as u32),
        max_payload_bytes: (effective.max_payload_bytes > 0).then_some(effective.max_payload_bytes as u64),
        inbox_replays,
    })
}

pub async fn report_session_closed(report: SessionDisconnectReport) -> laravel::Result<()> {
    let Ok(session_id) = Uuid::parse_str(&report.session_id) else {
        return Ok(());
    };

    let Some(mut session) = TunnelSession::find(session_id).await? else {
        return Ok(());
    };

    let workspace_id = session.workspace_id;
    let delta_in = report.bytes_in as i64;
    let delta_out = report.bytes_out as i64;
    let delta_reqs = report.request_count as i64;

    let bytes_in = session.bytes_in.saturating_add(delta_in);
    let bytes_out = session.bytes_out.saturating_add(delta_out);
    let request_count = session.request_count.saturating_add(delta_reqs);
    let reason = report.reason.clone();

    let sibling_ids: Vec<Uuid> = session
        .policy_summary
        .get("sibling_session_ids")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str().and_then(|s| Uuid::parse_str(s).ok()))
                .collect()
        })
        .unwrap_or_default();

    update!(session {
        bytes_in,
        bytes_out,
        request_count,
        disconnected_at: Some(laravel::now()),
        disconnect_reason: Some(reason.clone()),
    })
    .await?;

    for sib_id in sibling_ids {
        if let Ok(Some(mut sib)) = TunnelSession::find(sib_id).await
            && sib.is_active()
        {
            let _ = update!(sib {
                disconnected_at: Some(laravel::now()),
                disconnect_reason: Some(reason.clone()),
            })
            .await;
        }
    }

    if delta_in > 0 || delta_out > 0 || delta_reqs > 0 {
        let _ = quotas::record_usage_delta(workspace_id, delta_in, delta_out, delta_reqs).await?;
    }

    if reason == "session_timeout"
        && let Some(workspace) = Workspace::find(workspace_id).await?
        && let Some(plan) = Plan::find(workspace.plan_id).await?
    {
        let limits = workspace.effective_limits(&plan);
        if limits.cooldown_minutes > 0 {
            quotas::record_cooldown(workspace_id, limits.cooldown_minutes).await?;
        }
    }

    let is_expected_close = matches!(
        reason.as_str(),
        "client_graceful_close" | "client_shutdown" | "client_closed" | "edge_draining"
    );
    if !is_expected_close {
        let _ = alerts::trigger_workspace_event(
            workspace_id,
            "tunnel.disconnected",
            &format!("Tunnel session {session_id} disconnected unexpectedly ({reason})."),
            serde_json::json!({
                "session_id": session_id.to_string(),
                "reason": reason,
                "bytes_in": bytes_in,
                "bytes_out": bytes_out,
                "request_count": request_count,
            }),
        )
        .await;
    }

    Ok(())
}

/// Closes active DB `tunnel_sessions` rows whose `edge_node_id` is no longer heartbeating in Redis
/// (e.g. after an ungraceful `SIGKILL` / host crash on an edge node).
pub async fn reap_stale_sessions() -> laravel::Result<u64> {
    let Ok(redis_url) = std::env::var("REDIS_URL") else {
        return Ok(0);
    };
    if redis_url.trim().is_empty() {
        return Ok(0);
    }
    let Ok(client) = redis::Client::open(redis_url.trim()) else {
        return Ok(0);
    };
    let Ok(mut conn) = client.get_multiplexed_async_connection().await else {
        return Ok(0);
    };

    let mut live_nodes = std::collections::HashSet::<String>::new();
    let mut cursor: u64 = 0;
    for _ in 0..64 {
        let Ok((next_cursor, batch)) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg("telpora:edge:node:*")
            .arg("COUNT")
            .arg(100)
            .query_async::<(u64, Vec<String>)>(&mut conn)
            .await
        else {
            return Ok(0);
        };
        for key in batch {
            if let Some(node_id) = key.strip_prefix("telpora:edge:node:") {
                live_nodes.insert(node_id.to_owned());
            }
        }
        cursor = next_cursor;
        if cursor == 0 {
            break;
        }
    }

    let cutoff: laravel::time::Timestamp = {
        use laravel::time::ToSpan as _;
        (laravel::now() - 90_i64.seconds()).into()
    };
    let active = TunnelSession::query()
        .filter(TunnelSession::disconnected_at.is_null() & TunnelSession::connected_at.lt(cutoff))
        .get()
        .await?;

    let mut reaped = 0_u64;
    for mut sess in active {
        if !live_nodes.contains(&sess.edge_node_id) {
            update!(sess {
                disconnected_at: Some(laravel::now()),
                disconnect_reason: Some("edge_node_offline_reaped".to_owned()),
            })
            .await?;
            reaped += 1;
        }
    }

    Ok(reaped)
}

pub async fn report_usage_batch(deltas: Vec<SessionUsageDelta>) -> laravel::Result<Vec<i64>> {
    let mut touched_workspaces = HashSet::new();

    for delta in deltas {
        let Ok(session_id) = Uuid::parse_str(&delta.session_id) else {
            continue;
        };

        let Some(mut session) = TunnelSession::find(session_id).await? else {
            continue;
        };

        let workspace_id = session.workspace_id;
        let delta_in = delta.bytes_in as i64;
        let delta_out = delta.bytes_out as i64;
        let delta_reqs = delta.request_count as i64;

        let bytes_in = session.bytes_in.saturating_add(delta_in);
        let bytes_out = session.bytes_out.saturating_add(delta_out);
        let request_count = session.request_count.saturating_add(delta_reqs);

        update!(session {
            bytes_in,
            bytes_out,
            request_count,
        })
        .await?;

        let _ = quotas::record_usage_delta(workspace_id, delta_in, delta_out, delta_reqs).await?;
        touched_workspaces.insert(workspace_id);
    }

    let mut exceeded = Vec::new();
    for workspace_id in touched_workspaces {
        let Some(workspace) = Workspace::find(workspace_id).await? else {
            continue;
        };
        let Some(plan) = Plan::find(workspace.plan_id).await? else {
            continue;
        };
        let limits = workspace.effective_limits(&plan);
        if limits.monthly_bandwidth_bytes <= 0 {
            continue;
        }
        if let Some(mut usage) = quotas::monthly_usage_for(workspace_id).await? {
            let total = usage.total_bytes();
            let pct80 = limits.monthly_bandwidth_bytes.saturating_mul(80) / 100;

            if total >= pct80 && usage.quota_warned_80_at.is_none() {
                update!(usage {
                    quota_warned_80_at: Some(laravel::now()),
                })
                .await?;
                let _ = alerts::trigger_workspace_event(
                    workspace_id,
                    "quota.warning_80",
                    &format!(
                        "Workspace `{}` has reached 80% of its monthly bandwidth quota.",
                        workspace.name
                    ),
                    serde_json::json!({
                        "workspace_id": workspace_id,
                        "used_bytes": total,
                        "limit_bytes": limits.monthly_bandwidth_bytes,
                    }),
                )
                .await;
            }

            if total >= limits.monthly_bandwidth_bytes {
                if usage.quota_warned_100_at.is_none() {
                    update!(usage {
                        quota_warned_100_at: Some(laravel::now()),
                    })
                    .await?;
                    let _ = alerts::trigger_workspace_event(
                        workspace_id,
                        "quota.exceeded",
                        &format!(
                            "Workspace `{}` has exceeded its monthly bandwidth quota.",
                            workspace.name
                        ),
                        serde_json::json!({
                            "workspace_id": workspace_id,
                            "used_bytes": total,
                            "limit_bytes": limits.monthly_bandwidth_bytes,
                        }),
                    )
                    .await;
                }
                exceeded.push(workspace_id);
            }
        }
    }

    Ok(exceeded)
}

fn random_subdomain() -> String {
    let mut rng = rand::rng();
    let suffix: String = (0..8)
        .map(|_| SUBDOMAIN_ALPHABET[rng.random_range(0..SUBDOMAIN_ALPHABET.len())] as char)
        .collect();
    format!("t-{suffix}")
}

/// Produces a safe, non-secret summary of `EdgePolicyConfig` for persistence in `tunnel_sessions.policy_summary`.
/// Never serializes `basic_auth`, `bearer_token`, or `webhook_hmac.secret`.
pub fn summarize_edge_policy(policy: &telpora_protocol::policy::EdgePolicyConfig) -> serde_json::Value {
    serde_json::json!({
        "allow_cidrs": policy.allow_cidrs,
        "deny_cidrs": policy.deny_cidrs,
        "allow_presets": policy.allow_presets,
        "rate_limit_rpm": policy.rate_limit_rpm,
        "max_payload_bytes": policy.max_payload_bytes,
        "webhook_hmac_provider": policy.webhook_hmac.as_ref().map(|cfg| cfg.provider.as_str()),
        "basic_auth_enabled": policy.basic_auth.as_deref().is_some_and(|v| !v.is_empty()),
        "bearer_token_enabled": policy.bearer_token.as_deref().is_some_and(|v| !v.is_empty()),
        "email_auth_allowlist": policy.email_auth_allowlist,
    })
}

fn internal_reject(message: String) -> RejectPayload {
    RejectPayload {
        code: RejectCode::InternalError,
        message,
        retry_after_seconds: Some(5),
        upgrade_url: None,
    }
}
