use laravel::config::Section;

#[derive(Debug, Clone, PartialEq, Eq, Section)]
pub struct OAuthConfig {
    #[env("GITHUB_CLIENT_ID", default = "")]
    pub github_client_id: String,
    #[env("GITHUB_CLIENT_SECRET", default = "")]
    pub github_client_secret: String,
    #[env("GOOGLE_CLIENT_ID", default = "")]
    pub google_client_id: String,
    #[env("GOOGLE_CLIENT_SECRET", default = "")]
    pub google_client_secret: String,
}

impl OAuthConfig {
    pub fn current() -> Self {
        laravel::config()
            .get::<Self>()
            .cloned()
            .unwrap_or_else(|| Self::from_env(&laravel::config::Env::from_process()))
    }

    pub fn github_enabled(&self) -> bool {
        !self.github_client_id.trim().is_empty() && !self.github_client_secret.trim().is_empty()
    }

    pub fn google_enabled(&self) -> bool {
        !self.google_client_id.trim().is_empty() && !self.google_client_secret.trim().is_empty()
    }
}
