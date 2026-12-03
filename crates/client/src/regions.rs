use std::process::ExitCode;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::config::GlobalConfig;

const EXIT_NETWORK: u8 = 5;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionInfo {
    pub id: String,
    pub label: String,
    pub edge_url: String,
    pub ping_url: String,
    pub healthy_nodes: usize,
    pub active_tunnels: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionsResponse {
    pub default_region: String,
    pub regions: Vec<RegionInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProbedRegion {
    pub info: RegionInfo,
    pub rtt_ms: Option<u64>,
}

pub async fn fetch_regions(control_url: &str) -> Result<RegionsResponse, String> {
    let url = format!("{}/api/v1/regions", control_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(&url)
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Failed contacting {url}: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Control plane returned HTTP {} for /api/v1/regions",
            resp.status()
        ));
    }

    resp.json::<RegionsResponse>()
        .await
        .map_err(|e| format!("Invalid /api/v1/regions response: {e}"))
}

pub async fn probe_regions_concurrently(regions: Vec<RegionInfo>) -> Vec<ProbedRegion> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut handles = Vec::with_capacity(regions.len());
    for info in regions {
        let client = client.clone();
        handles.push(tokio::spawn(async move {
            let start = Instant::now();
            let rtt_ms = match client.get(&info.ping_url).send().await {
                Ok(resp) if resp.status().is_success() => Some(start.elapsed().as_millis() as u64),
                _ => None,
            };
            ProbedRegion { info, rtt_ms }
        }));
    }

    let mut results = Vec::with_capacity(handles.len());
    for handle in handles {
        if let Ok(probed) = handle.await {
            results.push(probed);
        }
    }

    results.sort_by_key(|r| r.rtt_ms.unwrap_or(u64::MAX));
    results
}

/// Resolves `--region=auto` (lowest-RTT healthy region) or a specific named region to `(region_id, edge_ws_url)`.
pub async fn resolve_region_edge_url(control_url: &str, requested_region: &str) -> Option<(String, String)> {
    let resp = fetch_regions(control_url).await.ok()?;
    if resp.regions.is_empty() {
        return None;
    }

    if requested_region.eq_ignore_ascii_case("auto") {
        let probed = probe_regions_concurrently(resp.regions).await;
        let best = probed.iter().find(|r| r.rtt_ms.is_some()).or_else(|| probed.first())?;
        return Some((best.info.id.clone(), best.info.edge_url.clone()));
    }

    resp.regions
        .into_iter()
        .find(|r| r.id.eq_ignore_ascii_case(requested_region))
        .map(|r| (r.id, r.edge_url))
}

pub async fn run_regions(control_url_override: Option<&str>) -> ExitCode {
    let config = GlobalConfig::load().unwrap_or_default();
    let control_url = config.resolved_control_url(control_url_override);

    let resp = match fetch_regions(&control_url).await {
        Ok(r) => r,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_NETWORK);
        }
    };

    let probed = probe_regions_concurrently(resp.regions).await;
    println!(
        "{:<14} {:<10} {:<8} {:<8} {:<36}",
        "REGION", "LATENCY", "NODES", "TUNNELS", "EDGE URL"
    );
    for item in probed {
        let latency = item.rtt_ms.map_or_else(|| "timeout".to_owned(), |ms| format!("{ms}ms"));
        let default_marker = if item.info.id == resp.default_region { "*" } else { "" };
        let region_name = if item.info.label.is_empty() {
            item.info.id.clone()
        } else {
            item.info.label.to_ascii_lowercase()
        };
        println!(
            "{:<14} {:<10} {:<8} {:<8} {:<36}",
            format!("{region_name}{default_marker}"),
            latency,
            item.info.healthy_nodes,
            item.info.active_tunnels,
            item.info.edge_url
        );
    }

    ExitCode::SUCCESS
}
