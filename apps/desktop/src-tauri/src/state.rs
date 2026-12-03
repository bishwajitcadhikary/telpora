use std::sync::Arc;

use telpora_client::api_client::ControlPlaneApi;
use telpora_client::config::GlobalConfig;
use telpora_client::decoders::DecoderRegistry;
use telpora_client::inspector::store::InspectorStore;
use telpora_client::tunnel::manager::TunnelManager;

pub struct AppState {
    pub inspector: Arc<InspectorStore>,
    pub tunnels: Arc<TunnelManager>,
}

impl AppState {
    pub fn new() -> Self {
        let cfg = GlobalConfig::load().unwrap_or_default();
        let skip_cfg = cfg.skip_body_log.to_inspector_config();
        let decoders = DecoderRegistry::load_default();
        let inspector = InspectorStore::new(cfg.max_logged_requests, skip_cfg, decoders);
        let tunnels = TunnelManager::new(Arc::clone(&inspector));
        Self { inspector, tunnels }
    }

    pub fn load_config(&self) -> Result<GlobalConfig, String> {
        GlobalConfig::load().map_err(|e| e.to_string())
    }

    pub fn api_client(&self) -> Result<ControlPlaneApi, String> {
        let cfg = self.load_config()?;
        let token = cfg
            .resolved_token()
            .filter(|t| !t.trim().is_empty())
            .ok_or_else(|| "Not signed in. Connect your account in Settings first.".to_owned())?;
        Ok(ControlPlaneApi::new(cfg.resolved_control_url(None), token))
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}
