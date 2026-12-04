use std::collections::HashMap;
use std::path::Path;

const ALLOWLIST: &[(&str, &str)] = &[
    ("TELPORA_CONSOLE_URL", "https://telpora.frolax.agency"),
    ("TELPORA_TUNNEL_DOMAIN", "telpora.qzz.io"),
    ("TELPORA_DEFAULT_REGION", "auto"),
    ("TELPORA_INSPECTOR_PORT", "4040"),
    ("TELPORA_MAX_LOGGED_REQUESTS", "500"),
    ("TELPORA_APP_NAME", "Telpora"),
    ("TELPORA_APP_IDENTIFIER", "agency.frolax.telpora.desktop"),
    ("TELPORA_GITHUB_REPO", "bishwajitcadhikary/telpora"),
    ("TELPORA_SUPPORT_EMAIL", "ops@frolax.agency"),
];

fn parse_env_file(path: &Path, out: &mut HashMap<String, String>) {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return;
    };
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let line = trimmed.strip_prefix("export ").map(str::trim_start).unwrap_or(trimmed);
        let Some((key, val)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        if !ALLOWLIST.iter().any(|(k, _)| *k == key) {
            continue;
        }
        let val = val.trim();
        let unquoted = if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
            || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
        {
            &val[1..val.len() - 1]
        } else {
            val
        };
        out.insert(key.to_owned(), unquoted.to_owned());
    }
}

fn main() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".to_owned());
    let repo_root = Path::new(&manifest_dir).join("..").join("..");
    let example_path = repo_root.join(".env.example");
    let env_path = repo_root.join(".env");

    println!("cargo::rerun-if-changed={}", example_path.display());
    println!("cargo::rerun-if-changed={}", env_path.display());

    let mut values: HashMap<String, String> = HashMap::new();
    parse_env_file(&example_path, &mut values);
    parse_env_file(&env_path, &mut values);

    for (key, fallback) in ALLOWLIST {
        println!("cargo::rerun-if-env-changed={key}");
        let resolved = std::env::var(key)
            .ok()
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty())
            .or_else(|| values.get(*key).cloned().filter(|v| !v.is_empty()))
            .unwrap_or_else(|| (*fallback).to_owned());
        println!("cargo::rustc-env=TELPORA_EMBED_{key}={resolved}");
    }
}
