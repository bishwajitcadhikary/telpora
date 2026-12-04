use std::path::PathBuf;
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::daemon::log_file_path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceStatus {
    pub platform: String,
    pub installed: bool,
    pub unit_path: String,
}

fn resolve_telpora_binary() -> Result<PathBuf, String> {
    if let Ok(exe) = std::env::current_exe()
        && let Some(stem) = exe.file_stem().and_then(|s| s.to_str())
        && stem.eq_ignore_ascii_case("telpora")
    {
        return Ok(exe);
    }

    if let Some(bundled) = crate::cli_installer::detect_bundled_cli_path()
        && bundled.exists()
    {
        return Ok(bundled);
    }

    Ok(PathBuf::from("telpora"))
}

#[cfg(target_os = "macos")]
fn launchd_plist_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Unable to determine home directory.".to_owned())?;
    Ok(home
        .join("Library")
        .join("LaunchAgents")
        .join("agency.frolax.telpora.daemon.plist"))
}

#[cfg(target_os = "linux")]
fn systemd_unit_path() -> Result<PathBuf, String> {
    let config_dir = dirs::config_dir().ok_or_else(|| "Unable to determine config directory.".to_owned())?;
    Ok(config_dir.join("systemd").join("user").join("telporad.service"))
}

pub fn service_status() -> Result<ServiceStatus, String> {
    #[cfg(target_os = "macos")]
    {
        let path = launchd_plist_path()?;
        Ok(ServiceStatus {
            platform: "macos-launchd".to_owned(),
            installed: path.exists(),
            unit_path: path.display().to_string(),
        })
    }

    #[cfg(target_os = "linux")]
    {
        let path = systemd_unit_path()?;
        Ok(ServiceStatus {
            platform: "linux-systemd-user".to_owned(),
            installed: path.exists(),
            unit_path: path.display().to_string(),
        })
    }

    #[cfg(target_os = "windows")]
    {
        let output = Command::new("schtasks")
            .args(["/Query", "/TN", "TelporaDaemon"])
            .output();
        let installed = output.map(|o| o.status.success()).unwrap_or(false);
        Ok(ServiceStatus {
            platform: "windows-task-scheduler".to_owned(),
            installed,
            unit_path: "Task Scheduler: TelporaDaemon".to_owned(),
        })
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        Ok(ServiceStatus {
            platform: std::env::consts::OS.to_owned(),
            installed: false,
            unit_path: String::new(),
        })
    }
}

pub fn install_service() -> Result<ServiceStatus, String> {
    let bin = resolve_telpora_binary()?;
    let log_path = log_file_path()?;
    if let Some(parent) = log_path.parent() {
        let _ = crate::daemon::ensure_private_dir(parent);
    }

    #[cfg(target_os = "macos")]
    {
        let plist_path = launchd_plist_path()?;
        if let Some(parent) = plist_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating LaunchAgents dir: {e}"))?;
        }
        let plist = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>agency.frolax.telpora.daemon</string>
    <key>ProgramArguments</key>
    <array>
        <string>{bin}</string>
        <string>daemon</string>
        <string>run</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>{log}</string>
    <key>StandardErrorPath</key>
    <string>{log}</string>
</dict>
</plist>
"#,
            bin = xml_escape(&bin.display().to_string()),
            log = xml_escape(&log_path.display().to_string()),
        );
        std::fs::write(&plist_path, plist).map_err(|e| format!("Failed writing {}: {e}", plist_path.display()))?;

        let uid = unsafe_current_uid();
        let target = format!("gui/{uid}");
        let _ = Command::new("launchctl")
            .args(["bootout", &target, &plist_path.display().to_string()])
            .output();
        let out = Command::new("launchctl")
            .args(["bootstrap", &target, &plist_path.display().to_string()])
            .output()
            .map_err(|e| format!("Failed invoking launchctl: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            return Err(format!("launchctl bootstrap failed: {}", stderr.trim()));
        }
        service_status()
    }

    #[cfg(target_os = "linux")]
    {
        let unit_path = systemd_unit_path()?;
        if let Some(parent) = unit_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating systemd user dir: {e}"))?;
        }
        let unit = format!(
            "[Unit]\nDescription=Telpora Unified Local Tunnel & Inspector Daemon\nAfter=network-online.target\n\n[Service]\nType=simple\nExecStart=\"{bin}\" daemon run\nRestart=on-failure\nRestartSec=2\n\n[Install]\nWantedBy=default.target\n",
            bin = bin.display(),
        );
        std::fs::write(&unit_path, unit).map_err(|e| format!("Failed writing {}: {e}", unit_path.display()))?;

        let _ = Command::new("systemctl").args(["--user", "daemon-reload"]).output();
        let out = Command::new("systemctl")
            .args(["--user", "enable", "--now", "telporad.service"])
            .output()
            .map_err(|e| format!("Failed invoking systemctl: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            return Err(format!("systemctl enable --now failed: {}", stderr.trim()));
        }
        service_status()
    }

    #[cfg(target_os = "windows")]
    {
        let cmd = format!("\"{}\" daemon run", bin.display());
        let out = Command::new("schtasks")
            .args(["/Create", "/F", "/SC", "ONLOGON", "/TN", "TelporaDaemon", "/TR", &cmd])
            .output()
            .map_err(|e| format!("Failed invoking schtasks: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            return Err(format!("schtasks /Create failed: {}", stderr.trim()));
        }
        service_status()
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        Err("OS background service installation is not supported on this platform.".to_owned())
    }
}

pub fn uninstall_service() -> Result<ServiceStatus, String> {
    #[cfg(target_os = "macos")]
    {
        let plist_path = launchd_plist_path()?;
        let uid = unsafe_current_uid();
        let target = format!("gui/{uid}");
        let _ = Command::new("launchctl")
            .args(["bootout", &target, &plist_path.display().to_string()])
            .output();
        if plist_path.exists() {
            std::fs::remove_file(&plist_path).map_err(|e| format!("Failed removing {}: {e}", plist_path.display()))?;
        }
        service_status()
    }

    #[cfg(target_os = "linux")]
    {
        let unit_path = systemd_unit_path()?;
        let _ = Command::new("systemctl")
            .args(["--user", "disable", "--now", "telporad.service"])
            .output();
        if unit_path.exists() {
            std::fs::remove_file(&unit_path).map_err(|e| format!("Failed removing {}: {e}", unit_path.display()))?;
        }
        let _ = Command::new("systemctl").args(["--user", "daemon-reload"]).output();
        service_status()
    }

    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("schtasks")
            .args(["/Delete", "/F", "/TN", "TelporaDaemon"])
            .output();
        service_status()
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        Err("OS background service removal is not supported on this platform.".to_owned())
    }
}

#[cfg(target_os = "macos")]
fn xml_escape(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(target_os = "macos")]
fn unsafe_current_uid() -> String {
    Command::new("id")
        .arg("-u")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "501".to_owned())
}
