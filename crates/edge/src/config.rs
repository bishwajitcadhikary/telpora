use std::net::SocketAddr;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct EdgeConfig {
    pub listen_addr: SocketAddr,
    pub node_id: String,
    pub region: String,
    pub app_host: String,
    pub tunnel_domain: String,
    pub public_scheme: String,
    pub public_port: Option<u16>,
    pub grace_hold_duration: Duration,
    pub heartbeat_timeout: Duration,
    pub redis_url: Option<String>,
    pub internal_secret: String,
    pub interstitial_secret: String,
    pub tcp_bind_host: String,
    pub trusted_proxies: Vec<String>,
}

impl Default for EdgeConfig {
    fn default() -> Self {
        Self {
            listen_addr: SocketAddr::from(([127, 0, 0, 1], 8080)),
            node_id: "local-1".to_owned(),
            region: "default".to_owned(),
            app_host: "telpora.localhost".to_owned(),
            tunnel_domain: "telpora.localhost".to_owned(),
            public_scheme: "http".to_owned(),
            public_port: Some(8080),
            grace_hold_duration: Duration::from_secs(45),
            heartbeat_timeout: Duration::from_secs(45),
            redis_url: None,
            internal_secret: String::new(),
            interstitial_secret: "telpora-local-interstitial-secret".to_owned(),
            tcp_bind_host: "127.0.0.1".to_owned(),
            trusted_proxies: vec!["127.0.0.1/32".to_owned(), "::1/128".to_owned()],
        }
    }
}

impl EdgeConfig {
    /// Builds an `EdgeConfig` from `TELPORA_EDGE_*` / `REDIS_URL` environment variables,
    /// using sensible defaults for standalone (`default_bind_host = "0.0.0.0"`) or embedded (`"127.0.0.1"`) mode.
    pub fn from_env(default_bind_host: &str) -> Result<Self, String> {
        let default_addr = format!("{default_bind_host}:8080");
        let listen_addr: SocketAddr = std::env::var("TELPORA_EDGE_ADDR")
            .unwrap_or(default_addr)
            .parse()
            .map_err(|e| format!("invalid TELPORA_EDGE_ADDR: {e}"))?;

        let internal_secret = std::env::var("TELPORA_EDGE_SECRET").unwrap_or_default();
        let interstitial_secret = std::env::var("TELPORA_INTERSTITIAL_SECRET")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| {
                if internal_secret.trim().is_empty() {
                    None
                } else {
                    Some(internal_secret.clone())
                }
            })
            .unwrap_or_else(|| "telpora-local-interstitial-secret".to_owned());

        let tunnel_domain = std::env::var("TELPORA_TUNNEL_DOMAIN").unwrap_or_else(|_| "telpora.localhost".to_owned());
        let use_https = !tunnel_domain.ends_with(".localhost")
            && tunnel_domain != "localhost"
            && !tunnel_domain.starts_with("127.0.0.1");

        let trusted_proxies = std::env::var("TELPORA_TRUSTED_PROXIES")
            .ok()
            .map(|raw| {
                raw.split(',')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned)
                    .collect()
            })
            .filter(|v: &Vec<String>| !v.is_empty())
            .unwrap_or_else(|| Self::default().trusted_proxies);

        Ok(Self {
            listen_addr,
            node_id: std::env::var("TELPORA_EDGE_NODE_ID").unwrap_or_else(|_| "edge-1".to_owned()),
            region: std::env::var("TELPORA_EDGE_REGION").unwrap_or_else(|_| "default".to_owned()),
            app_host: std::env::var("TELPORA_APP_HOST").unwrap_or_else(|_| "telpora.localhost".to_owned()),
            tunnel_domain,
            public_scheme: if use_https { "https" } else { "http" }.to_owned(),
            public_port: if use_https { None } else { Some(listen_addr.port()) },
            grace_hold_duration: Duration::from_secs(45),
            heartbeat_timeout: Duration::from_secs(45),
            redis_url: std::env::var("REDIS_URL").ok().filter(|v| !v.trim().is_empty()),
            internal_secret,
            interstitial_secret,
            tcp_bind_host: std::env::var("TELPORA_TCP_BIND_HOST")
                .ok()
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| default_bind_host.to_owned()),
            trusted_proxies,
        })
    }

    pub fn public_url_for(&self, subdomain: &str, domain: &str) -> String {
        match self.public_port {
            Some(80) if self.public_scheme == "http" => format!("http://{subdomain}.{domain}"),
            Some(443) if self.public_scheme == "https" => format!("https://{subdomain}.{domain}"),
            Some(port) => format!("{}://{subdomain}.{domain}:{port}", self.public_scheme),
            None => format!("{}://{subdomain}.{domain}", self.public_scheme),
        }
    }
}
