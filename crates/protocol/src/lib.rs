pub mod control;
pub mod error;
pub mod frame;
pub mod mux;
pub mod policy;
pub mod transport;

use std::sync::LazyLock;

pub const PROTOCOL_VERSION: u16 = 1;
pub const CONTROL_PATH: &str = "/_telpora/control";
pub const HEADER_PROTOCOL: &str = "x-telpora-protocol";
pub const HEADER_CLIENT_VERSION: &str = "x-telpora-client-version";
pub const HEADER_REQUEST_ID: &str = "x-telpora-request-id";
pub const MAX_CONTROL_FRAME_BYTES: usize = 256 * 1024;
pub const MAX_STREAM_HEADER_BYTES: usize = 16 * 1024;

/// Platform default configuration compiled from root `.env` / `.env.example` (or process env).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlatformConfig {
    pub console_url: String,
    pub app_host: String,
    pub tunnel_domain: String,
    pub default_region: String,
    pub inspector_port: u16,
    pub max_logged_requests: usize,
    pub app_name: String,
    pub app_identifier: String,
    pub github_repo: String,
    pub support_email: String,
}

impl PlatformConfig {
    pub fn github_url(&self) -> String {
        format!("https://github.com/{}", self.github_repo)
    }

    pub fn github_releases_url(&self) -> String {
        format!("https://github.com/{}/releases", self.github_repo)
    }

    pub fn github_latest_release_url(&self) -> String {
        format!("https://github.com/{}/releases/latest", self.github_repo)
    }

    pub fn github_releases_api_url(&self) -> String {
        format!("https://api.github.com/repos/{}/releases/latest", self.github_repo)
    }
}

fn extract_host(url: &str, fallback: &str) -> String {
    let trimmed = url.trim().trim_end_matches('/');
    let without_scheme = trimmed.split_once("://").map(|(_, rest)| rest).unwrap_or(trimmed);
    let authority = without_scheme.split('/').next().unwrap_or("");
    let host = authority
        .split('@')
        .next_back()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .trim();
    if host.is_empty() {
        fallback.to_owned()
    } else {
        host.to_ascii_lowercase()
    }
}

static PLATFORM_CONFIG: LazyLock<PlatformConfig> = LazyLock::new(|| {
    let console_url = env!("TELPORA_EMBED_TELPORA_CONSOLE_URL")
        .trim()
        .trim_end_matches('/')
        .to_owned();
    let app_host = extract_host(&console_url, "telpora.frolax.agency");
    let inspector_port = env!("TELPORA_EMBED_TELPORA_INSPECTOR_PORT")
        .trim()
        .parse::<u16>()
        .ok()
        .filter(|p| *p > 0)
        .unwrap_or(4040);
    let max_logged_requests = env!("TELPORA_EMBED_TELPORA_MAX_LOGGED_REQUESTS")
        .trim()
        .parse::<usize>()
        .ok()
        .filter(|n| *n > 0)
        .unwrap_or(500);

    PlatformConfig {
        console_url,
        app_host,
        tunnel_domain: env!("TELPORA_EMBED_TELPORA_TUNNEL_DOMAIN").trim().to_owned(),
        default_region: env!("TELPORA_EMBED_TELPORA_DEFAULT_REGION").trim().to_owned(),
        inspector_port,
        max_logged_requests,
        app_name: env!("TELPORA_EMBED_TELPORA_APP_NAME").trim().to_owned(),
        app_identifier: env!("TELPORA_EMBED_TELPORA_APP_IDENTIFIER").trim().to_owned(),
        github_repo: env!("TELPORA_EMBED_TELPORA_GITHUB_REPO").trim().to_owned(),
        support_email: env!("TELPORA_EMBED_TELPORA_SUPPORT_EMAIL").trim().to_owned(),
    }
});

/// Returns the single-source-of-truth platform configuration embedded from `.env` / `.env.example`.
pub fn platform_config() -> &'static PlatformConfig {
    &PLATFORM_CONFIG
}
