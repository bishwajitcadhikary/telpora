use std::path::{Path, PathBuf};

use serde::Deserialize;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedHerdSite {
    pub site_name: String,
    pub host: String,
    pub tld: String,
    pub has_tls_cert: bool,
    pub target_url: String,
}

#[derive(Debug, Deserialize)]
struct ValetConfig {
    #[serde(default = "default_tld")]
    tld: String,
    #[serde(default)]
    paths: Vec<String>,
}

fn default_tld() -> String {
    "test".to_owned()
}

pub fn detect_herd_or_valet(cwd: &Path) -> Option<DetectedHerdSite> {
    let home = dirs::home_dir()?;
    let candidates = [
        (
            home.join("Library/Application Support/Herd/config/valet/config.json"),
            home.join("Library/Application Support/Herd/config/valet/Certificates"),
        ),
        (
            home.join(".config/herd/config/valet/config.json"),
            home.join(".config/herd/config/valet/Certificates"),
        ),
        (
            home.join(".config/valet/config.json"),
            home.join(".config/valet/Certificates"),
        ),
        (home.join(".valet/config.json"), home.join(".valet/Certificates")),
    ];

    for (config_path, certs_dir) in candidates {
        if let Some(site) = detect_from_config(cwd, &config_path, &certs_dir) {
            return Some(site);
        }
    }

    None
}

pub fn read_valet_tld(config_path: &Path) -> String {
    std::fs::read_to_string(config_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<ValetConfig>(&raw).ok())
        .map(|cfg| cfg.tld.trim_start_matches('.').to_ascii_lowercase())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(default_tld)
}

pub fn read_valet_config(config_path: &Path) -> Option<(String, Vec<PathBuf>)> {
    let raw = std::fs::read_to_string(config_path).ok()?;
    let cfg: ValetConfig = serde_json::from_str(&raw).ok()?;
    let tld = cfg.tld.trim_start_matches('.').to_ascii_lowercase();
    let tld = if tld.is_empty() { default_tld() } else { tld };
    let paths = cfg.paths.into_iter().map(PathBuf::from).collect();
    Some((tld, paths))
}

pub fn detect_from_config(cwd: &Path, config_path: &Path, certs_dir: &Path) -> Option<DetectedHerdSite> {
    let raw = std::fs::read_to_string(config_path).ok()?;
    let cfg: ValetConfig = serde_json::from_str(&raw).ok()?;
    let canonical_cwd = std::fs::canonicalize(cwd).unwrap_or_else(|_| cwd.to_path_buf());
    let parent = canonical_cwd.parent()?;
    let site_name = canonical_cwd.file_name()?.to_string_lossy().to_ascii_lowercase();

    let is_parked = cfg.paths.iter().any(|parked| {
        let p = PathBuf::from(parked);
        let canonical_parked = std::fs::canonicalize(&p).unwrap_or(p);
        canonical_parked == parent
    });

    if !is_parked {
        return None;
    }

    let tld = cfg.tld.trim_start_matches('.').to_ascii_lowercase();
    let host = format!("{site_name}.{tld}");
    let cert_file = certs_dir.join(format!("{host}.crt"));
    let has_tls_cert = cert_file.is_file();
    let scheme = if has_tls_cert { "https" } else { "http" };
    let target_url = format!("{scheme}://{host}");

    Some(DetectedHerdSite {
        site_name,
        host,
        tld,
        has_tls_cert,
        target_url,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_parked_herd_site_and_tls_cert_status() {
        let base = std::env::temp_dir().join(format!("telpora-herd-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let parked = base.join("Herd");
        let project = parked.join("my-shop");
        let certs = base.join("Certificates");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::create_dir_all(&certs).unwrap();
        std::fs::write(certs.join("my-shop.test.crt"), "dummy-cert").unwrap();

        let cfg_path = base.join("config.json");
        let cfg_json = serde_json::json!({
            "tld": "test",
            "paths": [parked.to_string_lossy()]
        });
        std::fs::write(&cfg_path, serde_json::to_string(&cfg_json).unwrap()).unwrap();

        let detected = detect_from_config(&project, &cfg_path, &certs).expect("site should detect");
        assert_eq!(detected.site_name, "my-shop");
        assert_eq!(detected.host, "my-shop.test");
        assert_eq!(detected.tld, "test");
        assert!(detected.has_tls_cert);
        assert_eq!(detected.target_url, "https://my-shop.test");

        let _ = std::fs::remove_dir_all(&base);
    }
}
