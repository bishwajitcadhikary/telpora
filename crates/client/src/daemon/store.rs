use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::daemon::{append_daemon_log, state_path, vite_journal_path, write_private_file_atomic};
use crate::inspector::breakpoints::BreakpointRule;
use crate::inspector::mocks::MockRule;
use crate::inspector::store::{InspectorStore, TrafficEntry, now_millis};

const STATE_SCHEMA_VERSION: u32 = 1;
const MAX_PERSISTED_TRAFFIC: usize = 100;

static VITE_JOURNAL_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedDaemonState {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub breakpoints: Vec<BreakpointRule>,
    #[serde(default)]
    pub mocks: Vec<MockRule>,
    #[serde(default)]
    pub recent_traffic: Vec<TrafficEntry>,
}

fn default_version() -> u32 {
    STATE_SCHEMA_VERSION
}

impl Default for PersistedDaemonState {
    fn default() -> Self {
        Self {
            version: STATE_SCHEMA_VERSION,
            breakpoints: Vec::new(),
            mocks: Vec::new(),
            recent_traffic: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViteHotJournalEntry {
    pub hot_file: String,
    pub original_content: String,
    pub recorded_at_ms: u64,
}

pub struct DaemonStateStore {
    path: PathBuf,
    state: Mutex<PersistedDaemonState>,
}

impl DaemonStateStore {
    pub fn load_default() -> Result<Self, String> {
        let path = state_path()?;
        Ok(Self::load_from(path))
    }

    pub fn load_from(path: PathBuf) -> Self {
        let loaded = if path.exists() {
            fs::read_to_string(&path)
                .ok()
                .and_then(|raw| serde_json::from_str::<PersistedDaemonState>(&raw).ok())
                .unwrap_or_default()
        } else {
            PersistedDaemonState::default()
        };

        Self {
            path,
            state: Mutex::new(loaded),
        }
    }

    pub fn hydrate_inspector(&self, inspector: &InspectorStore) {
        let snapshot = self.state.lock().expect("daemon state lock").clone();
        if !snapshot.breakpoints.is_empty() {
            inspector.breakpoints.replace_rules(snapshot.breakpoints);
        }
        if !snapshot.mocks.is_empty() {
            inspector.mocks.replace_rules(snapshot.mocks);
        }
        if !snapshot.recent_traffic.is_empty() {
            inspector.hydrate_entries(snapshot.recent_traffic);
        }
    }

    pub fn persist_rules(&self, inspector: &InspectorStore) -> Result<(), String> {
        let mut guard = self.state.lock().expect("daemon state lock");
        guard.version = STATE_SCHEMA_VERSION;
        guard.breakpoints = inspector.breakpoints.list_rules();
        guard.mocks = inspector.mocks.list();
        let bytes = serde_json::to_vec_pretty(&*guard).map_err(|e| format!("Failed serializing daemon state: {e}"))?;
        drop(guard);
        write_private_file_atomic(&self.path, &bytes)
    }

    pub fn persist_full_snapshot(&self, inspector: &InspectorStore) -> Result<(), String> {
        let mut guard = self.state.lock().expect("daemon state lock");
        guard.version = STATE_SCHEMA_VERSION;
        guard.breakpoints = inspector.breakpoints.list_rules();
        guard.mocks = inspector.mocks.list();
        guard.recent_traffic = inspector.export_recent_entries(MAX_PERSISTED_TRAFFIC);
        let bytes = serde_json::to_vec_pretty(&*guard).map_err(|e| format!("Failed serializing daemon state: {e}"))?;
        drop(guard);
        write_private_file_atomic(&self.path, &bytes)
    }
}

/// Records the original contents of a Laravel/Vite `public/hot` file before
/// `telporad` overwrites it, so even a `SIGKILL` or power loss auto-restores it
/// on the next daemon startup.
pub fn record_vite_hot_journal(hot_file: &Path, original_content: &str) -> Result<(), String> {
    let path = vite_journal_path()?;
    let _guard = VITE_JOURNAL_LOCK.lock().expect("vite journal lock");
    let mut entries = read_vite_journal(&path);
    let key = hot_file.to_string_lossy().to_string();
    if !entries.iter().any(|e| e.hot_file == key) {
        entries.push(ViteHotJournalEntry {
            hot_file: key,
            original_content: original_content.to_owned(),
            recorded_at_ms: now_millis(),
        });
        let bytes = serde_json::to_vec_pretty(&entries).map_err(|e| e.to_string())?;
        write_private_file_atomic(&path, &bytes)?;
    }
    Ok(())
}

/// Removes a `public/hot` entry from the crash recovery journal once restored normally.
pub fn clear_vite_hot_journal(hot_file: &Path) -> Result<(), String> {
    let path = vite_journal_path()?;
    let _guard = VITE_JOURNAL_LOCK.lock().expect("vite journal lock");
    if !path.exists() {
        return Ok(());
    }
    let mut entries = read_vite_journal(&path);
    let key = hot_file.to_string_lossy().to_string();
    let before = entries.len();
    entries.retain(|e| e.hot_file != key);
    if entries.len() != before {
        if entries.is_empty() {
            let _ = fs::remove_file(&path);
        } else {
            let bytes = serde_json::to_vec_pretty(&entries).map_err(|e| e.to_string())?;
            write_private_file_atomic(&path, &bytes)?;
        }
    }
    Ok(())
}

/// Restores any leftover `public/hot` files from an ungraceful previous daemon crash.
pub fn recover_vite_hot_journal() -> usize {
    let Ok(path) = vite_journal_path() else {
        return 0;
    };
    let _guard = VITE_JOURNAL_LOCK.lock().expect("vite journal lock");
    if !path.exists() {
        return 0;
    }
    let entries = read_vite_journal(&path);
    let mut recovered = 0usize;
    for entry in entries {
        let target = PathBuf::from(&entry.hot_file);
        if target.exists() && fs::write(&target, &entry.original_content).is_ok() {
            recovered += 1;
            append_daemon_log(
                "INFO",
                &format!("Recovered Vite hot file {} after ungraceful shutdown", entry.hot_file),
            );
        }
    }
    let _ = fs::remove_file(&path);
    recovered
}

fn read_vite_journal(path: &Path) -> Vec<ViteHotJournalEntry> {
    if !path.exists() {
        return Vec::new();
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Vec<ViteHotJournalEntry>>(&raw).ok())
        .unwrap_or_default()
}
