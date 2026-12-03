use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const WINDOWS_MARKER_FILE: &str = ".telpora-desktop-managed";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum CliInstallStatus {
    Installed {
        link_path: String,
        target_path: String,
        in_path: bool,
    },
    Outdated {
        link_path: String,
        bundled_path: String,
    },
    StandaloneDetected {
        existing_path: String,
    },
    NotInstalled {
        bundled_path: String,
    },
    BundledMissing,
}

/// Locates the bundled `telpora` CLI binary shipped alongside the desktop executable.
pub fn detect_bundled_cli_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let exe_dir = exe.parent()?;
    detect_bundled_cli_near(exe_dir)
}

pub fn detect_bundled_cli_near(exe_dir: &Path) -> Option<PathBuf> {
    let bin_name = if cfg!(windows) { "telpora.exe" } else { "telpora" };
    let candidates = [
        exe_dir.join(bin_name),
        exe_dir.join("binaries").join(bin_name),
        exe_dir.join("../Resources/bin").join(bin_name),
        exe_dir.join("../Resources").join(bin_name),
    ];

    for candidate in candidates {
        if candidate.is_file() {
            return Some(candidate.canonicalize().unwrap_or(candidate));
        }
    }

    // Fallback: look for target-triple sidecar name (e.g. telpora-aarch64-apple-darwin)
    if let Ok(entries) = fs::read_dir(exe_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("telpora-") && !name.contains("desktop") && entry.path().is_file() {
                return Some(entry.path());
            }
        }
    }

    None
}

pub fn preferred_install_paths() -> Vec<PathBuf> {
    #[cfg(unix)]
    {
        let mut paths = Vec::new();
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        {
            paths.push(PathBuf::from("/opt/homebrew/bin/telpora"));
        }
        paths.push(PathBuf::from("/usr/local/bin/telpora"));
        if let Some(home) = dirs::home_dir() {
            paths.push(home.join(".local/bin/telpora"));
        }
        paths
    }
    #[cfg(windows)]
    {
        let mut paths = Vec::new();
        if let Some(local_data) = dirs::data_local_dir() {
            paths.push(local_data.join("Telpora").join("bin").join("telpora.exe"));
        }
        paths
    }
}

pub fn check_cli_status() -> CliInstallStatus {
    check_cli_status_for(detect_bundled_cli_path().as_deref(), &preferred_install_paths())
}

pub fn check_cli_status_for(bundled: Option<&Path>, install_paths: &[PathBuf]) -> CliInstallStatus {
    let bundled_canon = bundled.map(|b| b.canonicalize().unwrap_or_else(|_| b.to_path_buf()));

    for path in install_paths {
        if !path.exists() && path.symlink_metadata().is_err() {
            continue;
        }

        if let Some(ref b) = bundled_canon {
            // Unix symlink pointing directly at the bundled binary (or stale telpora desktop bundle).
            #[cfg(unix)]
            if let Ok(target) = fs::read_link(path) {
                let target_canon = target.canonicalize().unwrap_or_else(|_| target.clone());
                if &target_canon == b {
                    return CliInstallStatus::Installed {
                        link_path: path.display().to_string(),
                        target_path: b.display().to_string(),
                        in_path: is_dir_in_path(path.parent().unwrap_or(Path::new("/"))),
                    };
                }
                let target_str = target.display().to_string();
                if target_str.contains("Telpora") || target_str.contains("telpora") {
                    return CliInstallStatus::Outdated {
                        link_path: path.display().to_string(),
                        bundled_path: b.display().to_string(),
                    };
                }
            }

            // Copy-based installs (Windows or copied binary with managed marker): verify SHA-256 hash.
            if is_managed_copy(path) {
                if files_have_same_sha256(path, b) {
                    return CliInstallStatus::Installed {
                        link_path: path.display().to_string(),
                        target_path: b.display().to_string(),
                        in_path: is_dir_in_path(path.parent().unwrap_or(Path::new("/"))),
                    };
                }
                return CliInstallStatus::Outdated {
                    link_path: path.display().to_string(),
                    bundled_path: b.display().to_string(),
                };
            }
        }

        return CliInstallStatus::StandaloneDetected {
            existing_path: path.display().to_string(),
        };
    }

    match bundled_canon {
        Some(b) => CliInstallStatus::NotInstalled {
            bundled_path: b.display().to_string(),
        },
        None => CliInstallStatus::BundledMissing,
    }
}

pub fn install_bundled_cli() -> Result<PathBuf, String> {
    let bundled = detect_bundled_cli_path()
        .ok_or_else(|| "Bundled `telpora` CLI binary was not found inside the desktop app package.".to_owned())?;
    install_cli_from_to_candidates(&bundled, &preferred_install_paths())
}

pub fn install_cli_from_to_candidates(bundled: &Path, candidates: &[PathBuf]) -> Result<PathBuf, String> {
    let mut last_err = String::from("No writable install path available.");

    for dest in candidates {
        if let Some(parent) = dest.parent()
            && !parent.exists()
            && let Err(err) = fs::create_dir_all(parent)
        {
            last_err = format!("Failed creating {}: {err}", parent.display());
            continue;
        }

        match install_single_link(bundled, dest) {
            Ok(()) => {
                #[cfg(windows)]
                if let Some(parent) = dest.parent() {
                    let _ = ensure_windows_user_path(parent);
                }
                return Ok(dest.clone());
            }
            Err(err) => {
                last_err = format!("Could not install at {}: {err}", dest.display());
            }
        }
    }

    Err(last_err)
}

pub fn uninstall_bundled_cli() -> Result<Option<PathBuf>, String> {
    let Some(bundled) = detect_bundled_cli_path() else {
        return Ok(None);
    };
    uninstall_cli_from_candidates(&bundled, &preferred_install_paths())
}

pub fn uninstall_cli_from_candidates(bundled: &Path, candidates: &[PathBuf]) -> Result<Option<PathBuf>, String> {
    let bundled_canon = bundled.canonicalize().unwrap_or_else(|_| bundled.to_path_buf());

    for dest in candidates {
        if dest.symlink_metadata().is_err() {
            continue;
        }
        #[cfg(unix)]
        {
            if let Ok(target) = fs::read_link(dest) {
                let target_canon = target.canonicalize().unwrap_or(target);
                if target_canon == bundled_canon {
                    fs::remove_file(dest).map_err(|e| format!("Failed removing {}: {e}", dest.display()))?;
                    return Ok(Some(dest.clone()));
                }
            }
        }
        if is_managed_copy(dest) {
            fs::remove_file(dest).map_err(|e| format!("Failed removing {}: {e}", dest.display()))?;
            let _ = fs::remove_file(marker_path_for(dest));
            return Ok(Some(dest.clone()));
        }
    }

    Ok(None)
}

#[cfg(unix)]
fn install_single_link(bundled: &Path, dest: &Path) -> Result<(), std::io::Error> {
    use std::os::unix::fs::symlink;

    if let Ok(meta) = dest.symlink_metadata() {
        // Never overwrite an independently installed standalone binary (e.g., Homebrew / cargo install).
        if !meta.file_type().is_symlink() && !is_managed_copy(dest) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::AlreadyExists,
                format!(
                    "Standalone binary already exists at {}; refusing to overwrite.",
                    dest.display()
                ),
            ));
        }
        fs::remove_file(dest)?;
    }
    symlink(bundled, dest)
}

#[cfg(windows)]
fn install_single_link(bundled: &Path, dest: &Path) -> Result<(), std::io::Error> {
    fs::copy(bundled, dest)?;
    fs::write(marker_path_for(dest), bundled.display().to_string())?;
    Ok(())
}

#[cfg(windows)]
fn ensure_windows_user_path(bin_dir: &Path) -> Result<(), String> {
    use std::process::Command;

    let dir_str = bin_dir.display().to_string().replace('\'', "''");
    let script = format!(
        "$dir = '{dir_str}'; \
         $cur = [Environment]::GetEnvironmentVariable('Path', 'User'); \
         if (-not $cur) {{ $cur = '' }}; \
         $parts = $cur.Split(';') | Where-Object {{ $_ -ne '' }}; \
         if ($parts -notcontains $dir) {{ \
             $next = if ($cur) {{ \"$cur;$dir\" }} else {{ $dir }}; \
             [Environment]::SetEnvironmentVariable('Path', $next, 'User'); \
         }}"
    );
    let output = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output()
        .map_err(|e| format!("Failed invoking PowerShell to update User PATH: {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(())
}

fn marker_path_for(dest: &Path) -> PathBuf {
    dest.parent()
        .unwrap_or_else(|| Path::new("."))
        .join(WINDOWS_MARKER_FILE)
}

fn is_managed_copy(dest: &Path) -> bool {
    dest.is_file() && marker_path_for(dest).is_file()
}

fn file_sha256(path: &Path) -> Option<String> {
    let data = fs::read(path).ok()?;
    let digest = Sha256::digest(&data);
    Some(hex::encode(digest))
}

fn files_have_same_sha256(a: &Path, b: &Path) -> bool {
    match (file_sha256(a), file_sha256(b)) {
        (Some(ha), Some(hb)) => ha == hb,
        _ => false,
    }
}

fn is_dir_in_path(dir: &Path) -> bool {
    std::env::var_os("PATH")
        .map(|paths| std::env::split_paths(&paths).any(|p| p == dir))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_and_uninstalls_bundled_cli_symlink_cleanly() {
        let tmp = std::env::temp_dir().join(format!("telpora-cli-inst-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let bundled = tmp.join("telpora");
        fs::write(&bundled, b"#!/bin/sh\necho telpora\n").unwrap();

        let dest = tmp.join("bin/telpora");
        let installed = install_cli_from_to_candidates(&bundled, std::slice::from_ref(&dest)).unwrap();
        assert_eq!(installed, dest);
        assert!(dest.exists());
        assert!(matches!(
            check_cli_status_for(Some(&bundled), std::slice::from_ref(&dest)),
            CliInstallStatus::Installed { .. }
        ));

        let removed = uninstall_cli_from_candidates(&bundled, std::slice::from_ref(&dest)).unwrap();
        assert_eq!(removed, Some(dest.clone()));
        assert!(!dest.exists());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn uninstall_preserves_standalone_homebrew_or_user_binary_and_detects_outdated_copy() {
        let tmp = std::env::temp_dir().join(format!("telpora-cli-keep-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(tmp.join("bin")).unwrap();
        let bundled = tmp.join("bundled-telpora");
        fs::write(&bundled, b"new-telpora-v2").unwrap();

        // 1. Standalone user binary without symlink or marker must never be removed.
        let standalone = tmp.join("bin/telpora");
        fs::write(&standalone, b"homebrew-telpora-v1").unwrap();
        assert!(matches!(
            check_cli_status_for(Some(&bundled), std::slice::from_ref(&standalone)),
            CliInstallStatus::StandaloneDetected { .. }
        ));
        let removed = uninstall_cli_from_candidates(&bundled, std::slice::from_ref(&standalone)).unwrap();
        assert_eq!(removed, None);
        assert!(standalone.exists());

        // 2. Managed copy with older bytes reports Outdated, and matching bytes report Installed.
        fs::write(marker_path_for(&standalone), bundled.display().to_string()).unwrap();
        assert!(matches!(
            check_cli_status_for(Some(&bundled), std::slice::from_ref(&standalone)),
            CliInstallStatus::Outdated { .. }
        ));
        fs::write(&standalone, b"new-telpora-v2").unwrap();
        assert!(matches!(
            check_cli_status_for(Some(&bundled), std::slice::from_ref(&standalone)),
            CliInstallStatus::Installed { .. }
        ));
        let removed_managed = uninstall_cli_from_candidates(&bundled, std::slice::from_ref(&standalone)).unwrap();
        assert_eq!(removed_managed, Some(standalone.clone()));
        assert!(!standalone.exists());

        let _ = fs::remove_dir_all(&tmp);
    }
}
