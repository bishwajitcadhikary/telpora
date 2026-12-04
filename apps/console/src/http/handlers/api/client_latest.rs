use std::sync::{OnceLock, RwLock};
use std::time::{Duration, Instant};

use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::models::Announcement;

#[derive(Debug, Serialize)]
pub struct ClientLatestResponse {
    pub version: String,
    pub latest_version: String,
    pub min_client_version: Option<String>,
    pub block_below_min_version: bool,
    pub release_url: String,
    pub assets: Vec<serde_json::Value>,
}

#[derive(Debug, Clone)]
struct CachedRelease {
    fetched_at: Instant,
    version: Option<String>,
    release_url: Option<String>,
    assets: Vec<serde_json::Value>,
}

static RELEASE_CACHE: OnceLock<RwLock<Option<CachedRelease>>> = OnceLock::new();

#[derive(Debug, Deserialize)]
struct UpstreamReleasePayload {
    #[serde(alias = "tag_name", alias = "latest_version")]
    version: Option<String>,
    #[serde(alias = "html_url")]
    release_url: Option<String>,
    #[serde(default)]
    assets: Vec<UpstreamAsset>,
}

#[derive(Debug, Deserialize)]
struct UpstreamAsset {
    name: String,
    #[serde(alias = "browser_download_url")]
    download_url: String,
    #[serde(default)]
    size: Option<u64>,
}

async fn load_cached_upstream_release() -> Option<CachedRelease> {
    let manifest_url = std::env::var("TELPORA_RELEASE_MANIFEST_URL")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())?;

    let lock = RELEASE_CACHE.get_or_init(|| RwLock::new(None));
    if let Ok(guard) = lock.read()
        && let Some(ref cached) = *guard
        && cached.fetched_at.elapsed() < Duration::from_secs(300)
    {
        return Some(cached.clone());
    }

    let client = reqwest::Client::builder()
        .user_agent(format!("telpora-console/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(5))
        .build()
        .ok()?;

    let resp = client.get(&manifest_url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let parsed: UpstreamReleasePayload = resp.json().await.ok()?;
    let assets: Vec<serde_json::Value> = parsed
        .assets
        .into_iter()
        .map(|a| {
            serde_json::json!({
                "name": a.name,
                "download_url": a.download_url,
                "size": a.size,
            })
        })
        .collect();

    let entry = CachedRelease {
        fetched_at: Instant::now(),
        version: parsed
            .version
            .map(|v| v.trim().trim_start_matches('v').to_owned())
            .filter(|v| !v.is_empty()),
        release_url: parsed.release_url,
        assets,
    };

    if let Ok(mut guard) = lock.write() {
        *guard = Some(entry.clone());
    }
    Some(entry)
}

pub async fn show() -> laravel::Result<Json<ClientLatestResponse>> {
    let blocking = Announcement::query()
        .filter(Announcement::is_active.eq(true))
        .order_by(Announcement::created_at.desc())
        .get()
        .await?;

    let mut min_client_version: Option<String> = None;
    let mut block_below = false;
    for ann in blocking {
        if let Some(ref min_ver) = ann.min_client_version
            && !min_ver.trim().is_empty()
        {
            min_client_version = Some(min_ver.trim().to_owned());
            block_below = ann.block_below_min_version;
            break;
        }
    }

    let upstream = load_cached_upstream_release().await;

    let latest_version = std::env::var("TELPORA_LATEST_CLI_VERSION")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| upstream.as_ref().and_then(|u| u.version.clone()))
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned());

    let release_url = std::env::var("TELPORA_CLI_RELEASE_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| upstream.as_ref().and_then(|u| u.release_url.clone()))
        .unwrap_or_else(|| telpora_protocol::platform_config().github_latest_release_url());

    let assets = upstream.map(|u| u.assets).unwrap_or_default();

    Ok(Json(ClientLatestResponse {
        version: latest_version.clone(),
        latest_version,
        min_client_version,
        block_below_min_version: block_below,
        release_url,
        assets,
    }))
}
