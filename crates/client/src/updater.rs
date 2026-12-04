use std::fs;
use std::path::Path;
use std::process::ExitCode;

use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::config::GlobalConfig;

#[derive(Debug, Deserialize)]
struct ReleaseManifest {
    #[serde(alias = "tag_name", alias = "latest_version")]
    version: String,
    #[serde(default)]
    assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct ReleaseAsset {
    name: String,
    #[serde(alias = "browser_download_url")]
    download_url: String,
}

pub async fn run_update(control_url_override: Option<&str>, check_only: bool) -> ExitCode {
    let current_version = env!("CARGO_PKG_VERSION");
    let config = GlobalConfig::load().unwrap_or_default();
    let manifest_url = resolve_manifest_url(control_url_override, &config);

    let client = match reqwest::Client::builder()
        .user_agent(format!("telpora-cli/{current_version}"))
        .timeout(std::time::Duration::from_secs(30))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            eprintln!("error: failed initializing HTTP client: {err}");
            return ExitCode::from(1);
        }
    };

    let mut manifest = match fetch_release_manifest(&client, &manifest_url).await {
        Ok(m) => m,
        Err(err) => {
            eprintln!("error: failed checking for updates at `{manifest_url}`: {err}");
            return ExitCode::from(1);
        }
    };

    // If the Control Plane returned version info without mirrored assets, fall back to GitHub Releases for binaries.
    let default_github_latest = telpora_protocol::platform_config().github_releases_api_url();
    if manifest.assets.is_empty()
        && manifest_url != default_github_latest
        && let Ok(gh) = fetch_release_manifest(&client, &default_github_latest).await
        && !gh.assets.is_empty()
    {
        manifest = gh;
    }

    let latest = manifest.version.trim().trim_start_matches('v');
    if !is_newer_version(current_version, latest) {
        println!("telpora {current_version} is already up to date (latest: {latest}).");
        return ExitCode::SUCCESS;
    }

    println!("Update available: {current_version} -> {latest}");
    if check_only {
        println!("Run `telpora update` to download and install v{latest}.");
        return ExitCode::SUCCESS;
    }

    let current_exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(err) => {
            eprintln!("error: unable to locate current executable: {err}");
            return ExitCode::from(1);
        }
    };

    // Protect macOS code-signed `.app` bundles from being mutated in place (which breaks Gatekeeper).
    if is_inside_macos_app_bundle(&current_exe) {
        eprintln!(
            "This `telpora` CLI is bundled inside Telpora.app ({}). Update via Telpora Desktop's built-in updater so macOS code signing remains valid.",
            current_exe.display()
        );
        return ExitCode::from(1);
    }

    let asset_name = expected_asset_name();
    let Some(binary_asset) = manifest.assets.iter().find(|a| a.name == asset_name) else {
        eprintln!("error: no release binary found for platform asset `{asset_name}`");
        return ExitCode::from(1);
    };
    let Some(sums_asset) = manifest
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt"))
    else {
        eprintln!("error: release is missing SHA256SUMS.txt; refusing unverified binary update.");
        return ExitCode::from(1);
    };

    let sums_text = match client.get(&sums_asset.download_url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.text().await {
            Ok(t) => t,
            Err(err) => {
                eprintln!("error: failed reading SHA256SUMS.txt: {err}");
                return ExitCode::from(1);
            }
        },
        Ok(resp) => {
            eprintln!("error: failed fetching SHA256SUMS.txt (HTTP {})", resp.status());
            return ExitCode::from(1);
        }
        Err(err) => {
            eprintln!("error: failed fetching SHA256SUMS.txt: {err}");
            return ExitCode::from(1);
        }
    };

    // Verify Ed25519 signature of SHA256SUMS.txt when a release public key is configured.
    if let Ok(pubkey_hex) = std::env::var("TELPORA_RELEASE_PUBKEY_HEX")
        && !pubkey_hex.trim().is_empty()
    {
        let Some(sig_asset) = manifest
            .assets
            .iter()
            .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt.sig"))
        else {
            eprintln!("error: TELPORA_RELEASE_PUBKEY_HEX is set, but release is missing SHA256SUMS.txt.sig.");
            return ExitCode::from(1);
        };
        let sig_hex = match client.get(&sig_asset.download_url).send().await {
            Ok(resp) if resp.status().is_success() => resp.text().await.unwrap_or_default(),
            _ => {
                eprintln!("error: failed downloading SHA256SUMS.txt.sig");
                return ExitCode::from(1);
            }
        };
        if !verify_ed25519_hex(sums_text.as_bytes(), sig_hex.trim(), pubkey_hex.trim()) {
            eprintln!("error: Ed25519 signature verification failed for SHA256SUMS.txt! Aborting update.");
            return ExitCode::from(1);
        }
    }

    let Some(expected_hash) = parse_sha256sums(&sums_text, &asset_name) else {
        eprintln!("error: `{asset_name}` not listed in SHA256SUMS.txt; aborting update.");
        return ExitCode::from(1);
    };

    println!("Downloading {asset_name}...");
    let bytes = match client.get(&binary_asset.download_url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.bytes().await {
            Ok(b) => b,
            Err(err) => {
                eprintln!("error: failed downloading binary: {err}");
                return ExitCode::from(1);
            }
        },
        Ok(resp) => {
            eprintln!("error: failed downloading binary (HTTP {})", resp.status());
            return ExitCode::from(1);
        }
        Err(err) => {
            eprintln!("error: failed downloading binary: {err}");
            return ExitCode::from(1);
        }
    };

    if !verify_sha256_bytes(&bytes, &expected_hash) {
        eprintln!("error: SHA-256 checksum mismatch for `{asset_name}`! Aborting update.");
        return ExitCode::from(1);
    }

    if let Err(err) = atomic_replace_binary(&current_exe, &bytes) {
        eprintln!("error: failed replacing binary at `{}`: {err}", current_exe.display());
        return ExitCode::from(1);
    }

    println!("Successfully updated telpora to v{latest} (SHA-256 verified).");
    ExitCode::SUCCESS
}

fn is_inside_macos_app_bundle(exe_path: &Path) -> bool {
    let resolved = fs::canonicalize(exe_path).unwrap_or_else(|_| exe_path.to_path_buf());
    let s = resolved.to_string_lossy();
    s.contains(".app/Contents/")
}

fn resolve_manifest_url(control_url_override: Option<&str>, config: &GlobalConfig) -> String {
    if let Ok(env_url) = std::env::var("TELPORA_UPDATE_URL")
        && !env_url.trim().is_empty()
    {
        return env_url.trim().to_owned();
    }
    let ctrl = config.resolved_control_url(control_url_override);
    if !ctrl.is_empty() {
        return format!("{}/api/v1/client/latest", ctrl.trim_end_matches('/'));
    }
    telpora_protocol::platform_config().github_releases_api_url()
}

async fn fetch_release_manifest(client: &reqwest::Client, url: &str) -> Result<ReleaseManifest, String> {
    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json::<ReleaseManifest>().await.map_err(|e| e.to_string())
}

pub fn expected_asset_name() -> String {
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;
    let ext = if os == "windows" { ".exe" } else { "" };
    format!("telpora-{os}-{arch}{ext}")
}

pub fn parse_sha256sums(contents: &str, asset_name: &str) -> Option<String> {
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let (Some(hash), Some(raw_name)) = (parts.next(), parts.next()) else {
            continue;
        };
        let name = raw_name.trim_start_matches('*');
        if name == asset_name && hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

pub fn verify_sha256_bytes(bytes: &[u8], expected_hex: &str) -> bool {
    let actual_hex = hex::encode(Sha256::digest(bytes));
    let expected = expected_hex.trim().to_ascii_lowercase();
    actual_hex.len() == expected.len() && bool::from(actual_hex.as_bytes().ct_eq(expected.as_bytes()))
}

pub fn verify_ed25519_hex(message: &[u8], signature_hex: &str, pubkey_hex: &str) -> bool {
    let Ok(pk_bytes) = hex::decode(pubkey_hex.trim()) else {
        return false;
    };
    let Ok(pk_arr): Result<[u8; 32], _> = pk_bytes.try_into() else {
        return false;
    };
    let Ok(verifying_key) = VerifyingKey::from_bytes(&pk_arr) else {
        return false;
    };
    let Ok(sig_bytes) = hex::decode(signature_hex.trim()) else {
        return false;
    };
    let Ok(sig_arr): Result<[u8; 64], _> = sig_bytes.try_into() else {
        return false;
    };
    let sig = Signature::from_bytes(&sig_arr);
    verifying_key.verify(message, &sig).is_ok()
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    let parse = |v: &str| -> (u64, u64, u64) {
        let clean = v.trim().trim_start_matches('v').split('-').next().unwrap_or("0.0.0");
        let mut parts = clean.split('.').map(|n| n.parse::<u64>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    };
    parse(candidate) > parse(current)
}

pub fn atomic_replace_binary(target_path: &Path, new_bytes: &[u8]) -> Result<(), std::io::Error> {
    let parent = target_path
        .parent()
        .ok_or_else(|| std::io::Error::other("executable has no parent directory"))?;
    let file_name = target_path.file_name().and_then(|n| n.to_str()).unwrap_or("telpora");
    let staging = parent.join(format!(".{file_name}.update-{}.tmp", std::process::id()));

    if let Err(err) = fs::write(&staging, new_bytes) {
        let _ = fs::remove_file(&staging);
        return Err(err);
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(err) = fs::set_permissions(&staging, fs::Permissions::from_mode(0o755)) {
            let _ = fs::remove_file(&staging);
            return Err(err);
        }
    }

    #[cfg(windows)]
    {
        // Windows refuses replacing a running `.exe`, so rotate `telpora.exe` -> `telpora.exe.old` first.
        let backup = parent.join(format!("{file_name}.old"));
        let _ = fs::remove_file(&backup);
        if target_path.exists() {
            fs::rename(target_path, &backup)?;
        }
        if let Err(err) = fs::rename(&staging, target_path) {
            let _ = fs::rename(&backup, target_path);
            let _ = fs::remove_file(&staging);
            return Err(err);
        }
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        if let Err(err) = fs::rename(&staging, target_path) {
            let _ = fs::remove_file(&staging);
            return Err(err);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_sha256_and_parses_sha256sums() {
        let payload = b"telpora-release-binary-v0.2.0";
        let digest = hex::encode(Sha256::digest(payload));
        let sums = format!(
            "# Telpora release checksums\nmalformed-single-token-line\n{digest}  *telpora-macos-aarch64\n0000000000000000000000000000000000000000000000000000000000000000  telpora-linux-x86_64\n"
        );

        let parsed = parse_sha256sums(&sums, "telpora-macos-aarch64").expect("should find hash");
        assert_eq!(parsed, digest);
        assert!(verify_sha256_bytes(payload, &parsed));
        assert!(!verify_sha256_bytes(b"tampered", &parsed));
        assert!(is_newer_version("0.1.0", "0.2.0"));
        assert!(!is_newer_version("0.2.0", "0.2.0"));
    }

    #[test]
    fn verifies_ed25519_release_signatures() {
        use ed25519_dalek::{Signer, SigningKey};
        let sk = SigningKey::from_bytes(&[7u8; 32]);
        let pk_hex = hex::encode(sk.verifying_key().to_bytes());
        let msg = b"deadbeef  telpora-macos-aarch64\n";
        let sig_hex = hex::encode(sk.sign(msg).to_bytes());

        assert!(verify_ed25519_hex(msg, &sig_hex, &pk_hex));
        assert!(!verify_ed25519_hex(b"tampered", &sig_hex, &pk_hex));
    }

    #[test]
    fn atomic_replace_swaps_binary_cleanly() {
        let dir = std::env::temp_dir().join(format!("telpora-updater-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let bin = dir.join("telpora");
        fs::write(&bin, b"old-binary").unwrap();

        atomic_replace_binary(&bin, b"new-binary-v2").expect("replace should succeed");
        assert_eq!(fs::read(&bin).unwrap(), b"new-binary-v2");
        let _ = fs::remove_dir_all(&dir);
    }
}
