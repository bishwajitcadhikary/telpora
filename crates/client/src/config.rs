use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedStaticFolder {
    pub path: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub subdomain: Option<String>,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub region: Option<String>,
    #[serde(default = "default_true")]
    pub spa: bool,
    #[serde(default)]
    pub dir_listing: bool,
    #[serde(default)]
    pub basic_auth: Option<String>,
    #[serde(default)]
    pub email_auth: Vec<String>,
    #[serde(default)]
    pub last_shared_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DesktopPreferences {
    #[serde(default = "default_true")]
    pub auto_install_cli: bool,
    #[serde(default)]
    pub launch_at_login: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default = "default_true")]
    pub notify_on_5xx: bool,
    #[serde(default = "default_true")]
    pub notify_on_disconnect: bool,
    #[serde(default = "default_true")]
    pub notify_on_inbox_replay: bool,
    #[serde(default = "default_true")]
    pub os_notifications: bool,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default)]
    pub recent_stack_paths: Vec<String>,
    #[serde(default)]
    pub recent_static_folders: Vec<SavedStaticFolder>,
}

impl DesktopPreferences {
    pub fn upsert_static_folder(&mut self, folder: SavedStaticFolder) {
        self.recent_static_folders.retain(|item| item.path != folder.path);
        self.recent_static_folders.insert(0, folder);
        self.recent_static_folders.truncate(16);
    }
}

fn default_true() -> bool {
    true
}

fn default_theme() -> String {
    "system".to_owned()
}

impl Default for DesktopPreferences {
    fn default() -> Self {
        Self {
            auto_install_cli: true,
            launch_at_login: false,
            close_to_tray: true,
            notify_on_5xx: true,
            notify_on_disconnect: true,
            notify_on_inbox_replay: true,
            os_notifications: true,
            theme: default_theme(),
            onboarding_completed: false,
            recent_stack_paths: Vec::new(),
            recent_static_folders: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GlobalConfig {
    #[serde(default = "default_control_url")]
    pub control_url: String,
    #[serde(default = "default_region")]
    pub default_region: String,
    #[serde(default)]
    pub auth_token: String,
    #[serde(default)]
    pub default_domain: String,
    #[serde(default = "default_inspector_port")]
    pub inspector_port: u16,
    #[serde(default = "default_max_logged_requests")]
    pub max_logged_requests: usize,
    #[serde(default)]
    pub skip_body_log: GlobalSkipBodyLogConfig,
    #[serde(default)]
    pub desktop: DesktopPreferences,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GlobalSkipBodyLogConfig {
    #[serde(default = "default_skip_extensions")]
    pub extensions: Vec<String>,
    #[serde(default = "default_skip_max_size")]
    pub max_size: String,
    #[serde(default = "default_skip_content_types")]
    pub content_types: Vec<String>,
    #[serde(default)]
    pub statuses: Vec<u16>,
}

impl Default for GlobalSkipBodyLogConfig {
    fn default() -> Self {
        Self {
            extensions: default_skip_extensions(),
            max_size: default_skip_max_size(),
            content_types: default_skip_content_types(),
            statuses: Vec::new(),
        }
    }
}

impl GlobalSkipBodyLogConfig {
    pub fn to_inspector_config(&self) -> crate::inspector::store::SkipBodyLogConfig {
        crate::inspector::store::SkipBodyLogConfig {
            extensions: self.extensions.clone(),
            max_size_bytes: parse_byte_size(&self.max_size).unwrap_or(2 * 1024 * 1024),
            content_types: self.content_types.clone(),
            statuses: self.statuses.clone(),
        }
    }
}

fn default_skip_extensions() -> Vec<String> {
    vec![
        ".js.map".into(),
        ".css.map".into(),
        ".woff2".into(),
        ".png".into(),
        ".jpg".into(),
    ]
}

fn default_skip_max_size() -> String {
    "2MB".to_owned()
}

fn default_skip_content_types() -> Vec<String> {
    vec!["image/".into(), "video/".into(), "audio/".into(), "font/".into()]
}

pub fn parse_byte_size(raw: &str) -> Option<usize> {
    let s = raw.trim().to_ascii_uppercase();
    if let Some(num) = s.strip_suffix("GB") {
        num.trim().parse::<usize>().ok()?.checked_mul(1024 * 1024 * 1024)
    } else if let Some(num) = s.strip_suffix("MB") {
        num.trim().parse::<usize>().ok()?.checked_mul(1024 * 1024)
    } else if let Some(num) = s.strip_suffix("KB") {
        num.trim().parse::<usize>().ok()?.checked_mul(1024)
    } else if let Some(num) = s.strip_suffix('B') {
        num.trim().parse::<usize>().ok()
    } else {
        s.parse::<usize>().ok()
    }
}

impl Default for GlobalConfig {
    fn default() -> Self {
        Self {
            control_url: default_control_url(),
            default_region: default_region(),
            auth_token: String::new(),
            default_domain: String::new(),
            inspector_port: default_inspector_port(),
            max_logged_requests: default_max_logged_requests(),
            skip_body_log: GlobalSkipBodyLogConfig::default(),
            desktop: DesktopPreferences::default(),
        }
    }
}

fn default_control_url() -> String {
    telpora_protocol::platform_config().console_url.clone()
}

fn default_region() -> String {
    telpora_protocol::platform_config().default_region.clone()
}

fn default_inspector_port() -> u16 {
    telpora_protocol::platform_config().inspector_port
}

fn default_max_logged_requests() -> usize {
    telpora_protocol::platform_config().max_logged_requests
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("unable to determine config directory")]
    NoConfigDir,
    #[error("failed reading config file: {0}")]
    Io(#[from] std::io::Error),
    #[error("failed parsing config TOML: {0}")]
    Parse(#[from] toml::de::Error),
    #[error("failed serializing config TOML: {0}")]
    Serialize(#[from] toml::ser::Error),
}

impl GlobalConfig {
    pub fn default_path() -> Result<PathBuf, ConfigError> {
        if let Ok(override_dir) = std::env::var("TELPORA_CONFIG_DIR")
            && !override_dir.trim().is_empty()
        {
            return Ok(PathBuf::from(override_dir).join("config.toml"));
        }

        let base = dirs::config_dir().ok_or(ConfigError::NoConfigDir)?;
        Ok(base.join("telpora").join("config.toml"))
    }

    pub fn load_from(path: &Path) -> Result<Self, ConfigError> {
        if !path.exists() {
            return Ok(Self::default());
        }

        let raw = fs::read_to_string(path)?;
        Ok(toml::from_str(&raw)?)
    }

    pub fn load() -> Result<Self, ConfigError> {
        let path = Self::default_path()?;
        Self::load_from(&path)
    }

    pub fn save_to(&self, path: &Path) -> Result<(), ConfigError> {
        let body = toml::to_string_pretty(self)?;
        crate::daemon::write_private_file_atomic(path, body.as_bytes()).map_err(std::io::Error::other)?;
        Ok(())
    }

    pub fn save(&self) -> Result<(), ConfigError> {
        let path = Self::default_path()?;
        self.save_to(&path)
    }

    /// Saves the API token securely: stores in OS Keychain in release builds
    /// (with atomic `0o600` file fallback for headless Linux CI or `TELPORA_DISABLE_KEYCHAIN=1`).
    pub fn store_token(&mut self, token: &str) -> Result<bool, ConfigError> {
        let trimmed = token.trim();
        let stored_in_keychain = if keychain_enabled() {
            keychain_entry().and_then(|e| e.set_password(trimmed)).is_ok()
        } else {
            false
        };

        if stored_in_keychain && !cfg!(debug_assertions) && std::env::var("TELPORA_INSECURE_TOKEN_FILE").is_err() {
            self.auth_token.clear();
        } else {
            self.auth_token = trimmed.to_owned();
        }
        self.save()?;
        Ok(stored_in_keychain)
    }

    /// Clears the API token from both OS Keychain and `config.toml`.
    pub fn clear_token(&mut self) -> Result<(), ConfigError> {
        if keychain_enabled()
            && let Ok(entry) = keychain_entry()
        {
            let _ = entry.delete_credential();
        }
        self.auth_token.clear();
        self.save()
    }

    pub fn resolved_token(&self) -> Option<String> {
        if let Ok(env_token) = std::env::var("TELPORA_TOKEN")
            && !env_token.trim().is_empty()
        {
            return Some(env_token.trim().to_owned());
        }

        let trimmed = self.auth_token.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_owned());
        }

        if keychain_enabled()
            && let Ok(entry) = keychain_entry()
            && let Ok(secret) = entry.get_password()
            && !secret.trim().is_empty()
        {
            return Some(secret.trim().to_owned());
        }

        None
    }

    pub fn resolved_control_url(&self, cli_override: Option<&str>) -> String {
        if let Some(url) = cli_override
            && !url.trim().is_empty()
        {
            return url.trim().trim_end_matches('/').to_owned();
        }

        if let Ok(env_url) = std::env::var("TELPORA_CONSOLE_URL")
            && !env_url.trim().is_empty()
        {
            return env_url.trim().trim_end_matches('/').to_owned();
        }

        if let Ok(env_url) = std::env::var("TELPORA_CONTROL_URL")
            && !env_url.trim().is_empty()
        {
            return env_url.trim().trim_end_matches('/').to_owned();
        }

        self.control_url.trim().trim_end_matches('/').to_owned()
    }
}

fn keychain_enabled() -> bool {
    if std::env::var("TELPORA_DISABLE_KEYCHAIN")
        .ok()
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
    {
        return false;
    }
    // Isolated config dirs (e.g., tests or custom CI profiles) should not touch the global OS Keychain.
    if std::env::var("TELPORA_CONFIG_DIR")
        .ok()
        .is_some_and(|v| !v.trim().is_empty())
    {
        return false;
    }
    true
}

fn keychain_entry() -> Result<keyring::Entry, keyring::Error> {
    keyring::Entry::new("agency.frolax.telpora.cli", "auth_token")
}

pub fn mask_token(token: &str) -> String {
    let prefix: String = token.chars().take(13).collect();
    if token.len() <= 13 {
        return "****".to_owned();
    }
    format!("{prefix}…")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectConfig {
    pub version: u32,
    #[serde(default = "default_region", deserialize_with = "deserialize_region_or_default")]
    pub region: String,
    #[serde(default)]
    pub inspector_port: Option<u16>,
    #[serde(default)]
    pub tunnels: BTreeMap<String, ProjectTunnelConfig>,
}

fn deserialize_region_or_default<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<String>::deserialize(deserializer)?;
    Ok(opt.filter(|s| !s.trim().is_empty()).unwrap_or_else(default_region))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectTunnelConfig {
    #[serde(default = "default_tunnel_kind")]
    pub kind: String,
    pub target: String,
    #[serde(default)]
    pub subdomain: Option<String>,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub host_header: Option<String>,
    #[serde(default)]
    pub prevent_cors: bool,
    #[serde(default)]
    pub spa: bool,
    #[serde(default)]
    pub dir_listing: bool,
    #[serde(default)]
    pub replay_inbox: bool,
    #[serde(default)]
    pub vite: bool,
    #[serde(default)]
    pub routes: Vec<ProjectRouteConfig>,
    #[serde(default)]
    pub headers: ProjectHeadersConfig,
    #[serde(default)]
    pub policy: ProjectPolicyConfig,
}

fn default_tunnel_kind() -> String {
    "http".to_owned()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectRouteConfig {
    pub prefix: String,
    pub target: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectHeadersConfig {
    #[serde(default)]
    pub request_set: BTreeMap<String, String>,
    #[serde(default)]
    pub response_set: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectPolicyConfig {
    #[serde(default)]
    pub allow_cidrs: Vec<String>,
    #[serde(default)]
    pub deny_cidrs: Vec<String>,
    #[serde(default)]
    pub allow_presets: Vec<String>,
    #[serde(default)]
    pub rate_limit_rpm: Option<u32>,
    #[serde(default)]
    pub max_payload_bytes: Option<u64>,
    #[serde(default)]
    pub verify_webhook: Option<String>,
    #[serde(default)]
    pub basic_auth: Option<String>,
    #[serde(default)]
    pub bearer_token: Option<String>,
    #[serde(default)]
    pub email_auth: Vec<String>,
}

#[derive(Debug, Error)]
pub enum ProjectConfigError {
    #[error("failed reading `{path}`: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("invalid TOML in `{path}`: {source}")]
    Parse {
        path: String,
        #[source]
        source: toml::de::Error,
    },
    #[error("invalid telpora.toml: {0}")]
    Validation(String),
}

impl ProjectConfig {
    pub fn load_from(path: &Path) -> Result<Self, ProjectConfigError> {
        let raw = fs::read_to_string(path).map_err(|source| ProjectConfigError::Io {
            path: path.display().to_string(),
            source,
        })?;
        let expanded = interpolate_env_vars(&raw);
        let parsed: Self = toml::from_str(&expanded).map_err(|source| ProjectConfigError::Parse {
            path: path.display().to_string(),
            source,
        })?;
        parsed.validate()?;
        Ok(parsed)
    }

    pub fn to_toml_string(&self) -> Result<String, String> {
        toml::to_string_pretty(self).map_err(|e| format!("Failed serializing telpora.toml: {e}"))
    }

    pub fn save_to_path(&self, path: &Path) -> Result<(), String> {
        self.validate().map_err(|e| e.to_string())?;
        let rendered = self.to_toml_string()?;
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            fs::create_dir_all(parent).map_err(|e| format!("Failed creating {}: {e}", parent.display()))?;
        }
        fs::write(path, rendered).map_err(|e| format!("Failed writing {}: {e}", path.display()))
    }

    pub fn validate(&self) -> Result<(), ProjectConfigError> {
        if self.version != 1 {
            return Err(ProjectConfigError::Validation(format!(
                "unsupported version `{}` (expected `version = 1`)",
                self.version
            )));
        }
        if self.tunnels.is_empty() {
            return Err(ProjectConfigError::Validation(
                "at least one `[tunnels.<name>]` entry is required".to_owned(),
            ));
        }

        for (key, tunnel) in &self.tunnels {
            if key.trim().is_empty() {
                return Err(ProjectConfigError::Validation("tunnel key cannot be empty".to_owned()));
            }
            if tunnel.target.trim().is_empty() {
                return Err(ProjectConfigError::Validation(format!(
                    "tunnels.{key}.target cannot be empty"
                )));
            }
            match tunnel.kind.trim().to_ascii_lowercase().as_str() {
                "http" => {
                    for (idx, route) in tunnel.routes.iter().enumerate() {
                        if !route.prefix.trim().starts_with('/') {
                            return Err(ProjectConfigError::Validation(format!(
                                "tunnels.{key}.routes[{idx}].prefix (`{}`) must start with `/`",
                                route.prefix
                            )));
                        }
                        if route.target.trim().is_empty() {
                            return Err(ProjectConfigError::Validation(format!(
                                "tunnels.{key}.routes[{idx}].target cannot be empty"
                            )));
                        }
                    }
                    if let Some(ref wh) = tunnel.policy.verify_webhook {
                        match wh.split_once(':') {
                            Some((p, s)) if !p.trim().is_empty() && !s.trim().is_empty() => {}
                            _ => {
                                return Err(ProjectConfigError::Validation(format!(
                                    "tunnels.{key}.policy.verify_webhook must be `<provider>:<secret>`"
                                )));
                            }
                        }
                    }
                }
                "tcp" => {
                    if !tunnel.routes.is_empty() {
                        return Err(ProjectConfigError::Validation(format!(
                            "tunnels.{key} is kind = \"tcp\" and cannot define HTTP path routes"
                        )));
                    }
                }
                other => {
                    return Err(ProjectConfigError::Validation(format!(
                        "tunnels.{key}.kind `{other}` is unsupported (expected `http` or `tcp`)"
                    )));
                }
            }
        }

        Ok(())
    }
}

fn interpolate_env_vars(raw: &str) -> String {
    let re = regex::Regex::new(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}").expect("valid env var regex");
    re.replace_all(raw, |caps: &regex::Captures<'_>| {
        let var_name = &caps[1];
        std::env::var(var_name).unwrap_or_else(|_| caps[0].to_owned())
    })
    .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_config_with_restrictive_permissions() {
        let dir = std::env::temp_dir().join(format!("telpora-cli-test-{}", std::process::id()));
        let path = dir.join("config.toml");

        let config = GlobalConfig {
            control_url: "http://127.0.0.1:8000".to_owned(),
            auth_token: "tlp_live_abcdefghijklmnopqrstuvwxyz123456".to_owned(),
            ..GlobalConfig::default()
        };

        config.save_to(&path).expect("config should save");
        let loaded = GlobalConfig::load_from(&path).expect("config should load");
        assert_eq!(loaded, config);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path).expect("metadata").permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn masks_tokens_preserving_prefix() {
        assert_eq!(mask_token("tlp_live_1234567890abcdefghijklmnop"), "tlp_live_1234…");
        assert_eq!(mask_token("short"), "****");
    }

    #[test]
    fn parses_and_validates_multi_tunnel_telpora_toml() {
        let dir = std::env::temp_dir().join(format!("telpora-proj-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("telpora.toml");

        let toml_body = r#"
version = 1
region = "auto"

[tunnels.web]
kind = "http"
target = "http://127.0.0.1:3000"
subdomain = "my-app"
host_header = "rewrite"
replay_inbox = true

[[tunnels.web.routes]]
prefix = "/api"
target = "http://127.0.0.1:8000"

[tunnels.web.headers]
request_set = { "X-Env" = "tunnel" }
response_set = { "X-Frame-Options" = "SAMEORIGIN" }

[tunnels.web.policy]
email_auth = ["@mycompany.com"]
allow_presets = ["stripe"]
rate_limit_rpm = 120

[tunnels.db]
kind = "tcp"
target = "127.0.0.1:5432"
port = 51000
"#;
        fs::write(&path, toml_body).unwrap();
        let loaded = ProjectConfig::load_from(&path).expect("valid telpora.toml should load");
        assert_eq!(loaded.version, 1);
        assert_eq!(loaded.tunnels.len(), 2);
        assert_eq!(loaded.tunnels["web"].routes.len(), 1);
        assert_eq!(loaded.tunnels["web"].routes[0].prefix, "/api");
        assert_eq!(loaded.tunnels["web"].headers.request_set["X-Env"], "tunnel");
        assert_eq!(loaded.tunnels["db"].kind, "tcp");
        assert_eq!(loaded.tunnels["db"].port, Some(51000));

        // Invalid version rejected
        let bad_path = dir.join("bad.toml");
        fs::write(&bad_path, "version = 2\n[tunnels.web]\ntarget = \"3000\"\n").unwrap();
        assert!(ProjectConfig::load_from(&bad_path).is_err());

        // Route prefix missing leading slash rejected
        let bad_route = dir.join("bad_route.toml");
        fs::write(
            &bad_route,
            "version = 1\n[tunnels.web]\ntarget = \"3000\"\n[[tunnels.web.routes]]\nprefix = \"api\"\ntarget = \"8000\"\n",
        )
        .unwrap();
        assert!(ProjectConfig::load_from(&bad_route).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_skip_body_log_and_byte_sizes() {
        assert_eq!(parse_byte_size("2MB"), Some(2 * 1024 * 1024));
        assert_eq!(parse_byte_size("512KB"), Some(512 * 1024));
        assert_eq!(parse_byte_size("1024B"), Some(1024));
        assert_eq!(parse_byte_size("4096"), Some(4096));

        let raw = r#"
inspector_port = 4045
max_logged_requests = 100

[skip_body_log]
extensions = [".js.map", ".woff2"]
max_size = "512KB"
statuses = [304]
"#;
        let cfg: GlobalConfig = toml::from_str(raw).expect("should parse global config");
        assert_eq!(cfg.inspector_port, 4045);
        assert_eq!(cfg.max_logged_requests, 100);
        let skip = cfg.skip_body_log.to_inspector_config();
        assert_eq!(skip.max_size_bytes, 512 * 1024);
        assert_eq!(skip.extensions, vec![".js.map", ".woff2"]);
        assert_eq!(skip.statuses, vec![304]);
    }

    #[test]
    fn interpolates_env_vars_in_telpora_toml() {
        let key = "TELPORA_TEST_SUBDOMAIN_VAR";
        // SAFETY: unique env var used exclusively by this test.
        unsafe {
            std::env::set_var(key, "billing-prod");
        }
        let expanded = interpolate_env_vars("subdomain = \"${TELPORA_TEST_SUBDOMAIN_VAR}\"\nkeep = \"${UNSET_VAR}\"");
        assert!(expanded.contains("subdomain = \"billing-prod\""));
        assert!(expanded.contains("keep = \"${UNSET_VAR}\""));
        unsafe {
            std::env::remove_var(key);
        }
    }
}
