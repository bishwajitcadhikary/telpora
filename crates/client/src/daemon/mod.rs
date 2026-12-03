pub mod client;
pub mod protocol;
pub mod server;
pub mod service;
pub mod store;

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;
static LOG_WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Returns the platform directory used to store `telporad.sock`, metadata,
/// persisted daemon state, and rotating runtime logs.
pub fn daemon_dir() -> Result<PathBuf, String> {
    if let Ok(override_dir) = std::env::var("TELPORA_DAEMON_DIR")
        && !override_dir.trim().is_empty()
    {
        return Ok(PathBuf::from(override_dir));
    }

    if let Ok(config_dir) = std::env::var("TELPORA_CONFIG_DIR")
        && !config_dir.trim().is_empty()
    {
        return Ok(PathBuf::from(config_dir));
    }

    #[cfg(target_os = "linux")]
    let base = dirs::state_dir()
        .or_else(dirs::data_local_dir)
        .or_else(dirs::config_dir)
        .ok_or_else(|| "Unable to determine local state directory.".to_owned())?;

    #[cfg(not(target_os = "linux"))]
    let base = dirs::data_local_dir()
        .or_else(dirs::config_dir)
        .ok_or_else(|| "Unable to determine local state directory.".to_owned())?;

    Ok(base.join("telpora"))
}

pub fn socket_path() -> Result<PathBuf, String> {
    let dir = daemon_dir()?;
    let candidate = dir.join("telporad.sock");
    #[cfg(unix)]
    {
        // macOS `sockaddr_un.sun_path` is capped at 104 bytes; keep well under it.
        if candidate.as_os_str().len() > 96 {
            use sha2::{Digest, Sha256};
            let hash = hex::encode(Sha256::digest(dir.to_string_lossy().as_bytes()));
            let short = &hash[..12];
            return Ok(PathBuf::from(format!("/tmp/telpora-{short}")).join("telporad.sock"));
        }
    }
    Ok(candidate)
}

pub fn meta_path() -> Result<PathBuf, String> {
    Ok(daemon_dir()?.join("telporad.json"))
}

pub fn state_path() -> Result<PathBuf, String> {
    Ok(daemon_dir()?.join("state.json"))
}

pub fn vite_journal_path() -> Result<PathBuf, String> {
    Ok(daemon_dir()?.join("vite-hot-journal.json"))
}

pub fn log_file_path() -> Result<PathBuf, String> {
    Ok(daemon_dir()?.join("logs").join("telporad.log"))
}

pub fn ensure_private_dir(dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Failed creating {}: {e}", dir.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))
            .map_err(|e| format!("Failed setting permissions on {}: {e}", dir.display()))?;
    }
    Ok(())
}

/// Atomically writes a sensitive file with `0o600` permissions on Unix via
/// create-temp -> write -> `sync_all` -> rename.
pub fn write_private_file_atomic(path: &Path, content: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Path {} has no parent directory.", path.display()))?;
    ensure_private_dir(parent)?;

    let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("telpora-tmp");
    let tmp_name = format!(
        ".{file_name}.{}.{}.tmp",
        std::process::id(),
        uuid::Uuid::new_v4().simple()
    );
    let tmp_path = parent.join(tmp_name);

    let write_res: Result<(), String> = (|| {
        #[cfg(unix)]
        let mut file = {
            use std::os::unix::fs::OpenOptionsExt;
            OpenOptions::new()
                .create_new(true)
                .write(true)
                .mode(0o600)
                .open(&tmp_path)
                .map_err(|e| format!("Failed creating temp file {}: {e}", tmp_path.display()))?
        };
        #[cfg(not(unix))]
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&tmp_path)
            .map_err(|e| format!("Failed creating temp file {}: {e}", tmp_path.display()))?;

        file.write_all(content)
            .map_err(|e| format!("Failed writing {}: {e}", tmp_path.display()))?;
        file.sync_all()
            .map_err(|e| format!("Failed syncing {}: {e}", tmp_path.display()))?;
        drop(file);

        fs::rename(&tmp_path, path).map_err(|e| format!("Failed replacing {}: {e}", path.display()))?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_res
}

/// Appends a single timestamped line to the bounded rotating daemon log file.
pub fn append_daemon_log(level: &str, message: &str) {
    let Ok(path) = log_file_path() else {
        return;
    };
    let Ok(_guard) = LOG_WRITE_LOCK.lock() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = ensure_private_dir(parent);
    }

    if let Ok(meta) = fs::metadata(&path)
        && meta.len() >= MAX_LOG_BYTES
    {
        let backup2 = path.with_extension("log.2");
        let backup1 = path.with_extension("log.1");
        let _ = fs::remove_file(&backup2);
        let _ = fs::rename(&backup1, &backup2);
        let _ = fs::rename(&path, &backup1);
    }

    let ts_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    #[cfg(unix)]
    let file_res = {
        use std::os::unix::fs::OpenOptionsExt;
        OpenOptions::new().create(true).append(true).mode(0o600).open(&path)
    };
    #[cfg(not(unix))]
    let file_res = OpenOptions::new().create(true).append(true).open(&path);

    if let Ok(mut f) = file_res {
        let clean = message.replace('\n', " ");
        let _ = writeln!(f, "[{ts_secs}] [{level}] {clean}");
    }
}

pub fn generate_hex_secret(bytes_len: usize) -> String {
    let mut buf = vec![0u8; bytes_len];
    rand::RngCore::fill_bytes(&mut rand::rng(), &mut buf);
    hex::encode(buf)
}
