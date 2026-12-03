use laravel::prelude::*;
use serde::Serialize;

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

    let latest_version =
        std::env::var("TELPORA_LATEST_CLI_VERSION").unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_owned());
    let release_url = std::env::var("TELPORA_CLI_RELEASE_URL")
        .unwrap_or_else(|_| "https://github.com/telpora/telpora/releases/latest".to_owned());

    Ok(Json(ClientLatestResponse {
        version: latest_version.clone(),
        latest_version,
        min_client_version,
        block_below_min_version: block_below,
        release_url,
        assets: Vec::new(),
    }))
}
