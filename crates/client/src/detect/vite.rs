use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use tokio::sync::mpsc;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ViteHotInfo {
    pub path: PathBuf,
    pub local_url: String,
}

/// Cross-platform RAII guard that guarantees restoring `public/hot` to its original
/// local URL on `Drop` (including normal exit, panic unwind, or explicit `restore()`).
pub struct ViteHotGuard {
    hot_path: PathBuf,
    original_content: String,
    restored: AtomicBool,
}

impl ViteHotGuard {
    pub fn rewrite(hot_path: PathBuf, public_vite_url: &str) -> Result<Self, std::io::Error> {
        let original_content = fs::read_to_string(&hot_path)?;
        fs::write(&hot_path, public_vite_url.trim())?;
        Ok(Self {
            hot_path,
            original_content,
            restored: AtomicBool::new(false),
        })
    }

    pub fn restore(&self) {
        if !self.restored.swap(true, Ordering::SeqCst) {
            let _ = fs::write(&self.hot_path, &self.original_content);
        }
    }
}

impl Drop for ViteHotGuard {
    fn drop(&mut self) {
        self.restore();
    }
}

pub fn detect_vite_hot(cwd: &Path) -> Option<ViteHotInfo> {
    let hot_path = cwd.join("public").join("hot");
    if !hot_path.is_file() {
        return None;
    }
    let content = fs::read_to_string(&hot_path).ok()?;
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(ViteHotInfo {
        path: hot_path,
        local_url: trimmed.to_owned(),
    })
}

/// Watches `<cwd>/public` using `notify` (cross-platform: macOS FSEvents, Linux inotify,
/// Windows ReadDirectoryChangesW) and emits the latest Vite local URL whenever `public/hot`
/// is created or updated.
pub fn watch_vite_hot(cwd: &Path) -> Result<(RecommendedWatcher, mpsc::UnboundedReceiver<ViteHotInfo>), notify::Error> {
    let public_dir = cwd.join("public");
    let hot_path = public_dir.join("hot");
    let (tx, rx) = mpsc::unbounded_channel();

    let watched_hot = hot_path.clone();
    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        if let Ok(event) = res
            && event.paths.iter().any(|p| p == &watched_hot || p.ends_with("hot"))
            && let Ok(content) = fs::read_to_string(&watched_hot)
        {
            let trimmed = content.trim();
            if !trimmed.is_empty() {
                let _ = tx.send(ViteHotInfo {
                    path: watched_hot.clone(),
                    local_url: trimmed.to_owned(),
                });
            }
        }
    })?;

    if public_dir.is_dir() {
        watcher.watch(&public_dir, RecursiveMode::NonRecursive)?;
    }

    Ok((watcher, rx))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vite_hot_guard_always_restores_original_content_on_drop() {
        let dir = std::env::temp_dir().join(format!("telpora-vite-test-{}", std::process::id()));
        let public = dir.join("public");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&public).unwrap();
        let hot = public.join("hot");
        fs::write(&hot, "http://[::1]:5173").unwrap();

        let detected = detect_vite_hot(&dir).expect("should detect public/hot");
        assert_eq!(detected.local_url, "http://[::1]:5173");

        {
            let guard = ViteHotGuard::rewrite(hot.clone(), "https://vite-demo.telpora.io").unwrap();
            assert_eq!(fs::read_to_string(&hot).unwrap(), "https://vite-demo.telpora.io");
            drop(guard);
        }

        assert_eq!(fs::read_to_string(&hot).unwrap(), "http://[::1]:5173");
        let _ = fs::remove_dir_all(&dir);
    }
}
