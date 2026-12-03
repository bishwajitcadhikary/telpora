use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

use crate::decoders::{DecodedWebhook, DecoderRegistry};
use crate::inspector::breakpoints::{BreakpointRegistry, PausedRequest};
use crate::inspector::mocks::MockRuleRegistry;

const MAX_FRAMES_PER_ENTRY: usize = 500;
const MAX_SSE_EVENTS_PER_ENTRY: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkipBodyLogConfig {
    pub extensions: Vec<String>,
    pub max_size_bytes: usize,
    pub content_types: Vec<String>,
    pub statuses: Vec<u16>,
}

impl Default for SkipBodyLogConfig {
    fn default() -> Self {
        Self {
            extensions: vec![
                ".js.map".into(),
                ".css.map".into(),
                ".woff2".into(),
                ".png".into(),
                ".jpg".into(),
            ],
            max_size_bytes: 2 * 1024 * 1024,
            content_types: vec!["image/".into(), "video/".into(), "audio/".into(), "font/".into()],
            statuses: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrafficKind {
    Http,
    Ws,
    Sse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WsFrameRecord {
    pub direction: String,
    pub opcode: String,
    pub preview: String,
    pub size_bytes: usize,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SseEventRecord {
    pub id: Option<String>,
    pub event: Option<String>,
    pub data: String,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrafficEntry {
    pub id: String,
    pub parent_entry_id: Option<String>,
    pub tunnel_key: String,
    #[serde(default)]
    pub scope_key: String,
    pub public_url: String,
    pub local_target: String,
    pub kind: TrafficKind,
    pub method: String,
    pub path: String,
    pub query: Option<String>,
    pub status: Option<u16>,
    pub duration_ms: Option<u64>,
    pub started_at_ms: u64,
    pub request_headers: Vec<(String, String)>,
    pub request_body: Option<String>,
    pub request_body_skipped: Option<String>,
    pub response_headers: Vec<(String, String)>,
    pub response_body: Option<String>,
    pub response_body_skipped: Option<String>,
    pub webhook: Option<DecodedWebhook>,
    pub ws_frames: Vec<WsFrameRecord>,
    pub sse_events: Vec<SseEventRecord>,
}

impl TrafficEntry {
    pub fn effective_scope(&self) -> &str {
        if self.scope_key.trim().is_empty() {
            &self.tunnel_key
        } else {
            &self.scope_key
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveTunnelStatus {
    pub tunnel_key: String,
    #[serde(default)]
    pub scope_key: String,
    pub kind: String,
    pub public_url: String,
    pub local_target: String,
    pub status: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TunnelTrafficStats {
    pub scope_key: String,
    pub total: usize,
    pub ok_2xx: usize,
    pub redirect_3xx: usize,
    pub client_4xx: usize,
    pub server_5xx: usize,
    pub ws_count: usize,
    pub sse_count: usize,
    pub avg_latency_ms: Option<u64>,
    pub paused_count: usize,
    pub capture_paused: bool,
    pub last_request_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum InspectorEvent {
    EntryCreated { entry: Box<TrafficEntry> },
    EntryUpdated { entry: Box<TrafficEntry> },
    WsFrameAdded { entry_id: String, frame: WsFrameRecord },
    SseEventAdded { entry_id: String, event: SseEventRecord },
    EntriesCleared,
    TunnelEntriesCleared { tunnel_key: String },
    CaptureStateChanged { scope_key: String, paused: bool },
    TunnelsUpdated { tunnels: Vec<ActiveTunnelStatus> },
    BreakpointHit { paused: Box<PausedRequest> },
    BreakpointResolved { pause_id: String },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EntryFilter {
    pub q: Option<String>,
    pub method: Option<String>,
    pub status: Option<String>,
    pub kind: Option<String>,
    pub tunnel: Option<String>,
}

pub struct InspectorStore {
    max_entries: usize,
    skip_body: SkipBodyLogConfig,
    decoders: RwLock<DecoderRegistry>,
    entries: RwLock<VecDeque<TrafficEntry>>,
    tunnels: RwLock<Vec<ActiveTunnelStatus>>,
    paused_capture_scopes: RwLock<HashSet<String>>,
    events_tx: broadcast::Sender<InspectorEvent>,
    pub breakpoints: Arc<BreakpointRegistry>,
    pub mocks: Arc<MockRuleRegistry>,
}

impl InspectorStore {
    pub fn new(max_entries: usize, skip_body: SkipBodyLogConfig, decoders: DecoderRegistry) -> Arc<Self> {
        let (events_tx, _) = broadcast::channel(512);
        Arc::new(Self {
            max_entries: max_entries.max(10),
            skip_body,
            decoders: RwLock::new(decoders),
            entries: RwLock::new(VecDeque::with_capacity(max_entries.min(512))),
            tunnels: RwLock::new(Vec::new()),
            paused_capture_scopes: RwLock::new(HashSet::new()),
            events_tx,
            breakpoints: BreakpointRegistry::new(),
            mocks: MockRuleRegistry::new(),
        })
    }

    pub fn set_capture_paused(&self, scope_key: &str, paused: bool) -> Vec<String> {
        let trimmed = scope_key.trim().to_owned();
        if trimmed.is_empty() {
            return self.list_paused_capture_scopes();
        }
        let scopes = if let Ok(mut guard) = self.paused_capture_scopes.write() {
            if paused {
                guard.insert(trimmed.clone());
            } else {
                guard.remove(&trimmed);
            }
            let mut list: Vec<String> = guard.iter().cloned().collect();
            list.sort();
            list
        } else {
            Vec::new()
        };
        let _ = self.events_tx.send(InspectorEvent::CaptureStateChanged {
            scope_key: trimmed,
            paused,
        });
        scopes
    }

    pub fn is_capture_paused(&self, tunnel_key: &str, scope_key: &str) -> bool {
        let Ok(guard) = self.paused_capture_scopes.read() else {
            return false;
        };
        if guard.is_empty() {
            return false;
        }
        guard.contains(tunnel_key) || (!scope_key.is_empty() && guard.contains(scope_key))
    }

    pub fn list_paused_capture_scopes(&self) -> Vec<String> {
        self.paused_capture_scopes
            .read()
            .map(|g| {
                let mut v: Vec<String> = g.iter().cloned().collect();
                v.sort();
                v
            })
            .unwrap_or_default()
    }

    pub fn emit_breakpoint_hit(&self, paused: PausedRequest) {
        let _ = self.events_tx.send(InspectorEvent::BreakpointHit {
            paused: Box::new(paused),
        });
    }

    pub fn emit_breakpoint_resolved(&self, pause_id: String) {
        let _ = self.events_tx.send(InspectorEvent::BreakpointResolved { pause_id });
    }

    pub fn reload_decoders(&self, decoders: DecoderRegistry) {
        if let Ok(mut guard) = self.decoders.write() {
            *guard = decoders;
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<InspectorEvent> {
        self.events_tx.subscribe()
    }

    pub fn max_body_bytes(&self) -> usize {
        self.skip_body.max_size_bytes
    }

    pub fn set_tunnels(&self, tunnels: Vec<ActiveTunnelStatus>) {
        if let Ok(mut guard) = self.tunnels.write() {
            *guard = tunnels.clone();
        }
        let _ = self.events_tx.send(InspectorEvent::TunnelsUpdated { tunnels });
    }

    pub fn tunnels(&self) -> Vec<ActiveTunnelStatus> {
        self.tunnels.read().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn hydrate_entries(&self, mut entries: Vec<TrafficEntry>) {
        if let Ok(mut guard) = self.entries.write() {
            entries.truncate(self.max_entries);
            guard.clear();
            for entry in entries {
                guard.push_back(entry);
            }
        }
    }

    pub fn export_recent_entries(&self, limit: usize) -> Vec<TrafficEntry> {
        self.entries
            .read()
            .map(|g| g.iter().take(limit).cloned().collect())
            .unwrap_or_default()
    }

    pub fn decode_webhook(
        &self,
        path: &str,
        headers: &[(String, String)],
        body: Option<&str>,
    ) -> Option<DecodedWebhook> {
        self.decoders
            .read()
            .ok()
            .and_then(|reg| reg.decode(path, headers, body))
    }

    pub fn sanitize_body(
        &self,
        path: &str,
        status: Option<u16>,
        headers: &[(String, String)],
        raw: &[u8],
    ) -> (Option<String>, Option<String>) {
        if raw.is_empty() {
            return (None, None);
        }

        if let Some(code) = status
            && self.skip_body.statuses.contains(&code)
        {
            return (None, Some(format!("Skipped by status rule ({code})")));
        }

        let lower_path = path.to_ascii_lowercase();
        if self
            .skip_body
            .extensions
            .iter()
            .any(|ext| lower_path.ends_with(&ext.to_ascii_lowercase()))
        {
            return (None, Some("Skipped by file extension rule".to_owned()));
        }

        if let Some((_, ct)) = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-type")) {
            let lower_ct = ct.to_ascii_lowercase();
            if self
                .skip_body
                .content_types
                .iter()
                .any(|prefix| lower_ct.starts_with(&prefix.to_ascii_lowercase()))
            {
                return (None, Some(format!("Binary/media content-type ({ct})")));
            }
        }

        if raw.len() > self.skip_body.max_size_bytes {
            return (
                None,
                Some(format!(
                    "Body exceeds {} byte limit ({} bytes)",
                    self.skip_body.max_size_bytes,
                    raw.len()
                )),
            );
        }

        let decoded_cow = match decompress_if_encoded(headers, raw, self.skip_body.max_size_bytes.max(4 * 1024 * 1024))
        {
            Ok(bytes) => bytes,
            Err(reason) => return (None, Some(reason)),
        };

        match std::str::from_utf8(decoded_cow.as_ref()) {
            Ok(text) => (Some(text.to_owned()), None),
            Err(_) => (None, Some(format!("Binary payload ({} bytes)", decoded_cow.len()))),
        }
    }

    pub fn record_entry(&self, mut entry: TrafficEntry) {
        if entry.scope_key.trim().is_empty() {
            entry.scope_key = entry.tunnel_key.clone();
        }
        if let Ok(mut guard) = self.entries.write() {
            guard.push_front(entry.clone());

            // Per-tunnel ring-buffer partitioning: enforce `self.max_entries` per tunnel scope
            // so a noisy frontend tunnel never evicts entries from another tunnel.
            let target_scope = entry.effective_scope().to_owned();
            let mut scope_count = 0_usize;
            let mut idx_to_remove: Option<usize> = None;
            for (idx, item) in guard.iter().enumerate() {
                if item.effective_scope() == target_scope {
                    scope_count += 1;
                    if scope_count > self.max_entries {
                        idx_to_remove = Some(idx);
                    }
                }
            }
            if let Some(idx) = idx_to_remove {
                guard.remove(idx);
            }

            // Global ceiling prevents unbounded memory across many stopped/historical tunnels.
            let global_cap = self.max_entries.saturating_mul(5).min(5_000).max(self.max_entries);
            while guard.len() > global_cap {
                // Evict oldest entry from the largest scope bucket.
                let mut counts: HashMap<String, usize> = HashMap::new();
                for item in guard.iter() {
                    *counts.entry(item.effective_scope().to_owned()).or_insert(0) += 1;
                }
                if let Some((largest_scope, _)) = counts.into_iter().max_by_key(|(_, c)| *c)
                    && let Some(pos) = guard.iter().rposition(|item| item.effective_scope() == largest_scope)
                {
                    guard.remove(pos);
                } else {
                    guard.pop_back();
                }
            }
        }
        let _ = self
            .events_tx
            .send(InspectorEvent::EntryCreated { entry: Box::new(entry) });
    }

    pub fn update_entry<F>(&self, id: &str, mutator: F)
    where
        F: FnOnce(&mut TrafficEntry),
    {
        let updated = if let Ok(mut guard) = self.entries.write() {
            if let Some(entry) = guard.iter_mut().find(|e| e.id == id) {
                mutator(entry);
                Some(entry.clone())
            } else {
                None
            }
        } else {
            None
        };

        if let Some(entry) = updated {
            let _ = self
                .events_tx
                .send(InspectorEvent::EntryUpdated { entry: Box::new(entry) });
        }
    }

    pub fn push_ws_frame(&self, entry_id: &str, frame: WsFrameRecord) {
        let added = if let Ok(mut guard) = self.entries.write() {
            if let Some(entry) = guard.iter_mut().find(|e| e.id == entry_id) {
                if entry.ws_frames.len() < MAX_FRAMES_PER_ENTRY {
                    entry.ws_frames.push(frame.clone());
                    true
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };

        if added {
            let _ = self.events_tx.send(InspectorEvent::WsFrameAdded {
                entry_id: entry_id.to_owned(),
                frame,
            });
        }
    }

    pub fn push_sse_event(&self, entry_id: &str, event: SseEventRecord) {
        let added = if let Ok(mut guard) = self.entries.write() {
            if let Some(entry) = guard.iter_mut().find(|e| e.id == entry_id) {
                entry.kind = TrafficKind::Sse;
                if entry.sse_events.len() < MAX_SSE_EVENTS_PER_ENTRY {
                    entry.sse_events.push(event.clone());
                    true
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };

        if added {
            let _ = self.events_tx.send(InspectorEvent::SseEventAdded {
                entry_id: entry_id.to_owned(),
                event,
            });
        }
    }

    pub fn list_entries(&self, filter: &EntryFilter) -> Vec<TrafficEntry> {
        let Ok(guard) = self.entries.read() else {
            return Vec::new();
        };

        guard
            .iter()
            .filter(|entry| {
                if let Some(ref method) = filter.method
                    && !method.is_empty()
                    && !entry.method.eq_ignore_ascii_case(method)
                {
                    return false;
                }
                if let Some(ref tunnel) = filter.tunnel
                    && !tunnel.is_empty()
                    && entry.tunnel_key != *tunnel
                    && entry.effective_scope() != *tunnel
                {
                    return false;
                }
                if let Some(ref kind) = filter.kind
                    && !kind.is_empty()
                {
                    let entry_kind = match entry.kind {
                        TrafficKind::Http => "http",
                        TrafficKind::Ws => "ws",
                        TrafficKind::Sse => "sse",
                    };
                    if !entry_kind.eq_ignore_ascii_case(kind) {
                        return false;
                    }
                }
                if let Some(ref status_filter) = filter.status
                    && !status_filter.is_empty()
                {
                    let Some(code) = entry.status else {
                        return false;
                    };
                    let matches = match status_filter.to_ascii_lowercase().as_str() {
                        "2xx" => (200..300).contains(&code),
                        "3xx" => (300..400).contains(&code),
                        "4xx" => (400..500).contains(&code),
                        "5xx" => (500..600).contains(&code),
                        exact => exact.parse::<u16>().ok() == Some(code),
                    };
                    if !matches {
                        return false;
                    }
                }
                if let Some(ref q) = filter.q
                    && !q.trim().is_empty()
                {
                    let needle = q.trim().to_ascii_lowercase();
                    let in_path = entry.path.to_ascii_lowercase().contains(&needle);
                    let in_query = entry
                        .query
                        .as_deref()
                        .is_some_and(|s| s.to_ascii_lowercase().contains(&needle));
                    let in_body = entry
                        .request_body
                        .as_deref()
                        .is_some_and(|s| s.to_ascii_lowercase().contains(&needle))
                        || entry
                            .response_body
                            .as_deref()
                            .is_some_and(|s| s.to_ascii_lowercase().contains(&needle));
                    let in_webhook = entry.webhook.as_ref().is_some_and(|w| {
                        w.provider_id.to_ascii_lowercase().contains(&needle)
                            || w.title.to_ascii_lowercase().contains(&needle)
                            || w.event_label
                                .as_deref()
                                .is_some_and(|l| l.to_ascii_lowercase().contains(&needle))
                            || w.event_id
                                .as_deref()
                                .is_some_and(|i| i.to_ascii_lowercase().contains(&needle))
                    });
                    if !(in_path || in_query || in_body || in_webhook) {
                        return false;
                    }
                }
                true
            })
            .cloned()
            .collect()
    }

    pub fn get_entry(&self, id: &str) -> Option<TrafficEntry> {
        self.entries.read().ok()?.iter().find(|e| e.id == id).cloned()
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.entries.write() {
            guard.clear();
        }
        let _ = self.events_tx.send(InspectorEvent::EntriesCleared);
    }

    pub fn clear_tunnel(&self, tunnel_or_scope: &str) {
        let target = tunnel_or_scope.trim();
        if target.is_empty() {
            self.clear();
            return;
        }
        if let Ok(mut guard) = self.entries.write() {
            guard.retain(|e| e.tunnel_key != target && e.effective_scope() != target);
        }
        let _ = self.events_tx.send(InspectorEvent::TunnelEntriesCleared {
            tunnel_key: target.to_owned(),
        });
    }

    pub fn tunnel_stats(&self) -> HashMap<String, TunnelTrafficStats> {
        let mut stats: HashMap<String, TunnelTrafficStats> = HashMap::new();
        let mut latency_acc: HashMap<String, (u64, u64)> = HashMap::new();

        if let Ok(guard) = self.entries.read() {
            for entry in guard.iter() {
                let scope = entry.effective_scope().to_owned();
                let st = stats.entry(scope.clone()).or_insert_with(|| TunnelTrafficStats {
                    scope_key: scope.clone(),
                    ..TunnelTrafficStats::default()
                });
                st.total += 1;
                if st.last_request_at_ms.is_none_or(|prev| entry.started_at_ms > prev) {
                    st.last_request_at_ms = Some(entry.started_at_ms);
                }
                match entry.kind {
                    TrafficKind::Ws => st.ws_count += 1,
                    TrafficKind::Sse => st.sse_count += 1,
                    TrafficKind::Http => {}
                }
                if let Some(code) = entry.status {
                    match code {
                        200..=299 => st.ok_2xx += 1,
                        300..=399 => st.redirect_3xx += 1,
                        400..=499 => st.client_4xx += 1,
                        500..=599 => st.server_5xx += 1,
                        _ => {}
                    }
                }
                if let Some(ms) = entry.duration_ms {
                    let acc = latency_acc.entry(scope).or_insert((0, 0));
                    acc.0 = acc.0.saturating_add(ms);
                    acc.1 += 1;
                }
            }
        }

        for paused in self.breakpoints.list_paused() {
            let scope = if paused.scope_key.trim().is_empty() {
                paused.tunnel_key.clone()
            } else {
                paused.scope_key.clone()
            };
            let st = stats.entry(scope.clone()).or_insert_with(|| TunnelTrafficStats {
                scope_key: scope,
                ..TunnelTrafficStats::default()
            });
            st.paused_count += 1;
        }

        let paused_scopes = self.list_paused_capture_scopes();
        for scope in paused_scopes {
            let st = stats.entry(scope.clone()).or_insert_with(|| TunnelTrafficStats {
                scope_key: scope,
                ..TunnelTrafficStats::default()
            });
            st.capture_paused = true;
        }

        for (scope, (sum, cnt)) in latency_acc {
            if cnt > 0
                && let Some(st) = stats.get_mut(&scope)
            {
                st.avg_latency_ms = Some(sum / cnt);
            }
        }

        stats
    }
}

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn decompress_if_encoded<'a>(
    headers: &[(String, String)],
    raw: &'a [u8],
    max_decompressed_bytes: usize,
) -> Result<std::borrow::Cow<'a, [u8]>, String> {
    use std::io::Read;

    let Some((_, enc_raw)) = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-encoding")) else {
        return Ok(std::borrow::Cow::Borrowed(raw));
    };

    let enc = enc_raw.split(',').next_back().unwrap_or("").trim().to_ascii_lowercase();

    if enc.is_empty() || enc == "identity" {
        return Ok(std::borrow::Cow::Borrowed(raw));
    }

    let limit = (max_decompressed_bytes as u64).saturating_add(1);
    let mut out = Vec::new();
    let decode_res: std::io::Result<usize> = match enc.as_str() {
        "gzip" | "x-gzip" => flate2::read::GzDecoder::new(raw).take(limit).read_to_end(&mut out),
        "deflate" => flate2::read::ZlibDecoder::new(raw).take(limit).read_to_end(&mut out),
        "br" => brotli::Decompressor::new(raw, 4096).take(limit).read_to_end(&mut out),
        "zstd" => match zstd::stream::read::Decoder::new(raw) {
            Ok(dec) => dec.take(limit).read_to_end(&mut out),
            Err(e) => Err(e),
        },
        _ => return Ok(std::borrow::Cow::Borrowed(raw)),
    };

    match decode_res {
        Ok(_) if out.len() > max_decompressed_bytes => Err(format!(
            "Decompressed {enc} payload exceeds {max_decompressed_bytes} byte limit"
        )),
        Ok(_) => Ok(std::borrow::Cow::Owned(out)),
        Err(_) => Ok(std::borrow::Cow::Borrowed(raw)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_entry(id: &str, method: &str, path: &str, status: Option<u16>, kind: TrafficKind) -> TrafficEntry {
        TrafficEntry {
            id: id.into(),
            parent_entry_id: None,
            tunnel_key: "primary".into(),
            scope_key: "primary".into(),
            public_url: "https://demo.telpora.io".into(),
            local_target: "127.0.0.1:3000".into(),
            kind,
            method: method.into(),
            path: path.into(),
            query: None,
            status,
            duration_ms: Some(10),
            started_at_ms: now_millis(),
            request_headers: Vec::new(),
            request_body: None,
            request_body_skipped: None,
            response_headers: Vec::new(),
            response_body: None,
            response_body_skipped: None,
            webhook: None,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        }
    }

    #[test]
    fn enforces_ring_buffer_bound_and_filters() {
        let store = InspectorStore::new(10, SkipBodyLogConfig::default(), DecoderRegistry::load_default());
        for i in 0..15 {
            store.record_entry(make_entry(
                &format!("e-{i}"),
                if i % 2 == 0 { "GET" } else { "POST" },
                &format!("/items/{i}"),
                Some(if i % 3 == 0 { 404 } else { 200 }),
                TrafficKind::Http,
            ));
        }
        let all = store.list_entries(&EntryFilter::default());
        assert_eq!(all.len(), 10);
        assert_eq!(all[0].id, "e-14");
        assert_eq!(all[9].id, "e-5");

        let only_4xx = store.list_entries(&EntryFilter {
            status: Some("4xx".into()),
            ..EntryFilter::default()
        });
        assert!(only_4xx.iter().all(|e| e.status == Some(404)));

        let only_post = store.list_entries(&EntryFilter {
            method: Some("post".into()),
            ..EntryFilter::default()
        });
        assert!(only_post.iter().all(|e| e.method == "POST"));
    }

    #[test]
    fn skip_body_log_respects_status_extension_content_type_size_and_binary() {
        let cfg = SkipBodyLogConfig {
            extensions: vec![".js.map".into()],
            max_size_bytes: 16,
            content_types: vec!["image/".into()],
            statuses: vec![304],
        };
        let store = InspectorStore::new(10, cfg, DecoderRegistry::load_default());

        // Status rule
        let (body, skipped) = store.sanitize_body("/ok", Some(304), &[], b"hello");
        assert!(body.is_none());
        assert!(skipped.unwrap().contains("304"));

        // Extension rule
        let (body, skipped) = store.sanitize_body("/app.js.map", Some(200), &[], b"hello");
        assert!(body.is_none());
        assert!(skipped.unwrap().contains("extension"));

        // Content-type rule
        let (body, skipped) = store.sanitize_body(
            "/logo",
            Some(200),
            &[("Content-Type".into(), "image/png".into())],
            b"hello",
        );
        assert!(body.is_none());
        assert!(skipped.unwrap().contains("image/png"));

        // Max size rule
        let (body, skipped) = store.sanitize_body("/big", Some(200), &[], b"0123456789abcdefX");
        assert!(body.is_none());
        assert!(skipped.unwrap().contains("16 byte limit"));

        // Binary UTF-8 guard
        let (body, skipped) = store.sanitize_body("/bin", Some(200), &[], &[0xff, 0xfe, 0x00]);
        assert!(body.is_none());
        assert!(skipped.unwrap().contains("Binary payload"));

        // Valid UTF-8 within limit
        let (body, skipped) = store.sanitize_body("/api", Some(200), &[], b"{\"ok\":true}");
        assert_eq!(body.as_deref(), Some("{\"ok\":true}"));
        assert!(skipped.is_none());
    }

    #[test]
    fn decompresses_gzip_brotli_and_zstd_bodies_safely() {
        use std::io::Write;
        let store = InspectorStore::new(10, SkipBodyLogConfig::default(), DecoderRegistry::load_default());
        let plain = br#"{"hello":"telpora","items":[1,2,3]}"#;

        // Gzip
        let mut gz_enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        gz_enc.write_all(plain).unwrap();
        let gz_bytes = gz_enc.finish().unwrap();
        let (body, skipped) = store.sanitize_body(
            "/api/gz",
            Some(200),
            &[("Content-Encoding".into(), "gzip".into())],
            &gz_bytes,
        );
        assert!(skipped.is_none());
        assert_eq!(body.as_deref(), Some(std::str::from_utf8(plain).unwrap()));

        // Brotli
        let mut br_bytes = Vec::new();
        {
            let mut writer = brotli::CompressorWriter::new(&mut br_bytes, 4096, 4, 22);
            writer.write_all(plain).unwrap();
        }
        let (body, skipped) = store.sanitize_body(
            "/api/br",
            Some(200),
            &[("Content-Encoding".into(), "br".into())],
            &br_bytes,
        );
        assert!(skipped.is_none());
        assert_eq!(body.as_deref(), Some(std::str::from_utf8(plain).unwrap()));

        // Zstd
        let zstd_bytes = zstd::stream::encode_all(&plain[..], 1).unwrap();
        let (body, skipped) = store.sanitize_body(
            "/api/zstd",
            Some(200),
            &[("Content-Encoding".into(), "zstd".into())],
            &zstd_bytes,
        );
        assert!(skipped.is_none());
        assert_eq!(body.as_deref(), Some(std::str::from_utf8(plain).unwrap()));
    }

    fn make_scoped_entry(id: &str, tunnel_key: &str, scope_key: &str, status: u16, duration_ms: u64) -> TrafficEntry {
        let mut entry = make_entry(id, "GET", &format!("/{id}"), Some(status), TrafficKind::Http);
        entry.tunnel_key = tunnel_key.to_owned();
        entry.scope_key = scope_key.to_owned();
        entry.duration_ms = Some(duration_ms);
        entry
    }

    #[test]
    fn per_tunnel_ring_buffer_isolates_noisy_tunnels_and_clears_scoped() {
        let store = InspectorStore::new(10, SkipBodyLogConfig::default(), DecoderRegistry::load_default());

        // Tunnel B logs 2 entries.
        store.record_entry(make_scoped_entry("b1", "http-b-1", "http:b", 200, 10));
        store.record_entry(make_scoped_entry("b2", "http-b-1", "http:b", 500, 30));

        // Tunnel A floods 15 entries (per-tunnel cap is 10).
        for i in 1..=15 {
            store.record_entry(make_scoped_entry(&format!("a{i}"), "http-a-1", "http:a", 200, 20));
        }

        // Tunnel A kept its newest 10 entries; Tunnel B was completely preserved!
        let a_entries = store.list_entries(&EntryFilter {
            tunnel: Some("http:a".into()),
            ..Default::default()
        });
        assert_eq!(a_entries.len(), 10);
        assert_eq!(a_entries[0].id, "a15");
        assert_eq!(a_entries[9].id, "a6");

        let b_entries = store.list_entries(&EntryFilter {
            tunnel: Some("http:b".into()),
            ..Default::default()
        });
        assert_eq!(b_entries.len(), 2);

        // Per-tunnel clear removes only Tunnel A and preserves Tunnel B.
        store.clear_tunnel("http:a");
        assert!(
            store
                .list_entries(&EntryFilter {
                    tunnel: Some("http:a".into()),
                    ..Default::default()
                })
                .is_empty()
        );
        assert_eq!(
            store
                .list_entries(&EntryFilter {
                    tunnel: Some("http:b".into()),
                    ..Default::default()
                })
                .len(),
            2
        );
    }

    #[test]
    fn capture_pause_and_tunnel_stats_work_per_scope() {
        let store = InspectorStore::new(20, SkipBodyLogConfig::default(), DecoderRegistry::load_default());
        store.record_entry(make_scoped_entry("k1", "http-k-1", "http:kitchen", 200, 10));
        store.record_entry(make_scoped_entry("k2", "http-k-1", "http:kitchen", 404, 30));
        store.record_entry(make_scoped_entry("k3", "http-k-1", "http:kitchen", 502, 50));

        assert!(!store.is_capture_paused("http-k-1", "http:kitchen"));
        store.set_capture_paused("http:kitchen", true);
        assert!(store.is_capture_paused("http-k-1", "http:kitchen"));
        assert!(!store.is_capture_paused("http-other", "http:other"));
        assert_eq!(store.list_paused_capture_scopes(), vec!["http:kitchen".to_owned()]);

        let stats = store.tunnel_stats();
        let k = stats.get("http:kitchen").expect("kitchen stats missing");
        assert_eq!(k.total, 3);
        assert_eq!(k.ok_2xx, 1);
        assert_eq!(k.client_4xx, 1);
        assert_eq!(k.server_5xx, 1);
        assert_eq!(k.avg_latency_ms, Some(30));
        assert!(k.capture_paused);

        store.set_capture_paused("http:kitchen", false);
        assert!(!store.is_capture_paused("http-k-1", "http:kitchen"));
    }
}
