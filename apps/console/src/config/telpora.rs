use laravel::config::Section;

#[derive(Debug, Clone, PartialEq, Eq, Section)]
pub struct Telpora {
    #[env("TELPORA_APP_HOST", default = "telpora.localhost")]
    pub app_host: String,
    #[env("TELPORA_TUNNEL_DOMAIN", default = "telpora.localhost")]
    pub tunnel_domain: String,
    #[env("TELPORA_EMBEDDED_EDGE", default = true)]
    pub embedded_edge: bool,
    #[env("TELPORA_EDGE_ADDR", default = "127.0.0.1:8080")]
    pub edge_addr: String,
    #[env("TELPORA_EDGE_NODE_ID", default = "local-1")]
    pub edge_node_id: String,
    #[env("TELPORA_EDGE_REGION", default = "default")]
    pub edge_region: String,
    #[env("TELPORA_EDGE_SECRET", default = "")]
    pub edge_secret: String,
}

impl Telpora {
    pub fn current() -> Self {
        laravel::config()
            .get::<Self>()
            .cloned()
            .unwrap_or_else(|| Self::from_env(&laravel::config::Env::from_process()))
    }
}
