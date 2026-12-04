use std::collections::BTreeMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use laravel::prelude::*;
use serde::Serialize;

use crate::config::Telpora;

static REGIONS_CACHE: LazyLock<Mutex<Option<(Instant, RegionsResponse)>>> = LazyLock::new(|| Mutex::new(None));
const REGIONS_CACHE_TTL: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize)]
pub struct RegionInfo {
    pub id: String,
    pub label: String,
    pub edge_url: String,
    pub ping_url: String,
    pub healthy_nodes: usize,
    pub active_tunnels: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct RegionsResponse {
    pub default_region: String,
    pub regions: Vec<RegionInfo>,
}

async fn scan_edge_node_keys(conn: &mut redis::aio::MultiplexedConnection) -> Vec<String> {
    let mut keys = Vec::new();
    let mut cursor: u64 = 0;
    for _ in 0..32 {
        let Ok((next_cursor, batch)) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg("telpora:edge:node:*")
            .arg("COUNT")
            .arg(100)
            .query_async::<(u64, Vec<String>)>(conn)
            .await
        else {
            break;
        };
        keys.extend(batch);
        cursor = next_cursor;
        if cursor == 0 {
            break;
        }
    }
    keys
}

pub async fn current_regions() -> RegionsResponse {
    if let Ok(guard) = REGIONS_CACHE.lock()
        && let Some((ts, cached)) = guard.as_ref()
        && ts.elapsed() < REGIONS_CACHE_TTL
    {
        return cached.clone();
    }

    let telpora = Telpora::current();
    let mut regions_map: BTreeMap<String, RegionInfo> = BTreeMap::new();

    if let Ok(redis_url) = std::env::var("REDIS_URL")
        && !redis_url.trim().is_empty()
        && let Ok(client) = redis::Client::open(redis_url.trim())
        && let Ok(mut conn) = client.get_multiplexed_async_connection().await
    {
        let keys = scan_edge_node_keys(&mut conn).await;
        for key in keys {
            let Ok(fields) = redis::cmd("HGETALL")
                .arg(&key)
                .query_async::<std::collections::HashMap<String, String>>(&mut conn)
                .await
            else {
                continue;
            };
            let Some(region) = fields.get("region").filter(|r| !r.trim().is_empty()) else {
                continue;
            };
            let raw_host = fields
                .get("public_host")
                .or_else(|| fields.get("tunnel_domain"))
                .cloned()
                .unwrap_or_else(|| telpora.tunnel_domain.clone());
            let host =
                if (raw_host.contains("localhost") || raw_host.starts_with("127.0.0.1")) && !raw_host.contains(':') {
                    let edge_port = telpora.edge_addr.rsplit(':').next().unwrap_or("8080");
                    format!("{raw_host}:{edge_port}")
                } else {
                    raw_host
                };
            let active = fields
                .get("active_tunnels")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(0);

            let entry = regions_map.entry(region.clone()).or_insert_with(|| {
                let scheme = if host.contains("localhost") || host.starts_with("127.0.0.1") {
                    ("ws", "http")
                } else {
                    ("wss", "https")
                };
                RegionInfo {
                    id: region.clone(),
                    label: region.to_uppercase(),
                    edge_url: format!("{}://{}{}", scheme.0, host, telpora_protocol::CONTROL_PATH),
                    ping_url: format!("{}://{}/_telpora/ping", scheme.1, host),
                    healthy_nodes: 0,
                    active_tunnels: 0,
                }
            });
            entry.healthy_nodes += 1;
            entry.active_tunnels += active;
        }
    }

    if regions_map.is_empty() {
        let edge_port = telpora.edge_addr.rsplit(':').next().unwrap_or("8080");
        let host = if telpora.tunnel_domain.contains("localhost") || telpora.tunnel_domain.starts_with("127.0.0.1") {
            format!("{}:{edge_port}", telpora.tunnel_domain)
        } else {
            telpora.tunnel_domain.clone()
        };
        let (ws_scheme, http_scheme) = if host.contains("localhost") || host.starts_with("127.0.0.1") {
            ("ws", "http")
        } else {
            ("wss", "https")
        };
        regions_map.insert(
            telpora.edge_region.clone(),
            RegionInfo {
                id: telpora.edge_region.clone(),
                label: telpora.edge_region.to_uppercase(),
                edge_url: format!("{ws_scheme}://{host}{}", telpora_protocol::CONTROL_PATH),
                ping_url: format!("{http_scheme}://{host}/_telpora/ping"),
                healthy_nodes: 1,
                active_tunnels: 0,
            },
        );
    }

    let response = RegionsResponse {
        default_region: telpora.edge_region,
        regions: regions_map.into_values().collect(),
    };
    if let Ok(mut guard) = REGIONS_CACHE.lock() {
        *guard = Some((Instant::now(), response.clone()));
    }
    response
}

pub async fn index() -> laravel::Result<Json<RegionsResponse>> {
    Ok(Json(current_regions().await))
}
