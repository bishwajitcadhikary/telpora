use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BreakpointRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub method: Option<String>,
    pub path_pattern: String,
    pub tunnel_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PausedRequest {
    pub id: String,
    pub rule_id: String,
    pub rule_name: String,
    pub tunnel_key: String,
    #[serde(default)]
    pub scope_key: String,
    pub public_url: String,
    pub method: String,
    pub path: String,
    pub query: Option<String>,
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub paused_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum BreakpointResolution {
    Forward {
        method: String,
        path: String,
        query: Option<String>,
        headers: Vec<(String, String)>,
        body: String,
    },
    MockResponse {
        status: u16,
        headers: Vec<(String, String)>,
        body: String,
    },
    Abort {
        status: u16,
        message: String,
    },
}

struct PendingBreakpoint {
    snapshot: PausedRequest,
    tx: oneshot::Sender<BreakpointResolution>,
}

#[derive(Default)]
pub struct BreakpointRegistry {
    rules: RwLock<Vec<BreakpointRule>>,
    pending: Mutex<HashMap<String, PendingBreakpoint>>,
}

impl BreakpointRegistry {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn list_rules(&self) -> Vec<BreakpointRule> {
        self.rules.read().expect("breakpoint rules read lock").clone()
    }

    pub fn replace_rules(&self, new_rules: Vec<BreakpointRule>) {
        let mut rules = self.rules.write().expect("breakpoint rules write lock");
        *rules = new_rules;
    }

    pub fn upsert_rule(&self, mut rule: BreakpointRule) -> BreakpointRule {
        if rule.id.trim().is_empty() {
            rule.id = Uuid::new_v4().to_string();
        }
        let mut rules = self.rules.write().expect("breakpoint rules write lock");
        if let Some(existing) = rules.iter_mut().find(|r| r.id == rule.id) {
            *existing = rule.clone();
        } else {
            rules.push(rule.clone());
        }
        rule
    }

    pub fn delete_rule(&self, id: &str) -> bool {
        let mut rules = self.rules.write().expect("breakpoint rules write lock");
        let before = rules.len();
        rules.retain(|r| r.id != id);
        rules.len() != before
    }

    pub fn match_rule(&self, tunnel_key: &str, scope_key: &str, method: &str, path: &str) -> Option<BreakpointRule> {
        let rules = self.rules.read().expect("breakpoint rules read lock");
        // Prioritize tunnel-scoped rules over global (unscoped) rules.
        rules
            .iter()
            .find(|rule| {
                rule.tunnel_key.as_deref().is_some_and(|tk| !tk.trim().is_empty())
                    && rule_matches(rule, tunnel_key, scope_key, method, path)
            })
            .or_else(|| {
                rules.iter().find(|rule| {
                    rule.tunnel_key.as_deref().is_none_or(|tk| tk.trim().is_empty())
                        && rule_matches(rule, tunnel_key, scope_key, method, path)
                })
            })
            .cloned()
    }

    pub fn list_paused(&self) -> Vec<PausedRequest> {
        let mut items: Vec<PausedRequest> = self
            .pending
            .lock()
            .expect("pending breakpoints lock")
            .values()
            .map(|p| p.snapshot.clone())
            .collect();
        items.sort_by_key(|p| p.paused_at_ms);
        items
    }

    #[allow(clippy::too_many_arguments)]
    pub fn register_pause(
        &self,
        rule: &BreakpointRule,
        tunnel_key: &str,
        scope_key: &str,
        public_url: &str,
        method: &str,
        path: &str,
        query: Option<String>,
        headers: Vec<(String, String)>,
        body: String,
    ) -> (PausedRequest, oneshot::Receiver<BreakpointResolution>) {
        let id = Uuid::new_v4().to_string();
        let paused_at_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let effective_scope = if scope_key.trim().is_empty() {
            tunnel_key.to_owned()
        } else {
            scope_key.to_owned()
        };
        let snapshot = PausedRequest {
            id: id.clone(),
            rule_id: rule.id.clone(),
            rule_name: rule.name.clone(),
            tunnel_key: tunnel_key.to_owned(),
            scope_key: effective_scope,
            public_url: public_url.to_owned(),
            method: method.to_owned(),
            path: path.to_owned(),
            query,
            headers,
            body,
            paused_at_ms,
        };
        let (tx, rx) = oneshot::channel();
        self.pending.lock().expect("pending breakpoints lock").insert(
            id,
            PendingBreakpoint {
                snapshot: snapshot.clone(),
                tx,
            },
        );
        (snapshot, rx)
    }

    pub fn resolve(&self, pause_id: &str, resolution: BreakpointResolution) -> bool {
        let maybe = self.pending.lock().expect("pending breakpoints lock").remove(pause_id);
        match maybe {
            Some(item) => item.tx.send(resolution).is_ok(),
            None => false,
        }
    }

    pub fn remove_pending(&self, pause_id: &str) {
        self.pending.lock().expect("pending breakpoints lock").remove(pause_id);
    }

    pub async fn wait_for_resolution(
        &self,
        pause_id: &str,
        rx: oneshot::Receiver<BreakpointResolution>,
        timeout: Duration,
    ) -> Option<BreakpointResolution> {
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => Some(res),
            _ => {
                self.remove_pending(pause_id);
                None
            }
        }
    }
}

fn rule_matches(rule: &BreakpointRule, tunnel_key: &str, scope_key: &str, method: &str, path: &str) -> bool {
    crate::inspector::matches_request_rule(
        rule.enabled,
        rule.tunnel_key.as_deref(),
        rule.method.as_deref(),
        &rule.path_pattern,
        tunnel_key,
        scope_key,
        method,
        path,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn breakpoint_matches_pauses_and_resolves() {
        let reg = BreakpointRegistry::new();
        let global_rule = reg.upsert_rule(BreakpointRule {
            id: String::new(),
            name: "Global Stripe Hook".into(),
            enabled: true,
            method: Some("POST".into()),
            path_pattern: "/webhooks/stripe*".into(),
            tunnel_key: None,
        });
        let scoped_rule = reg.upsert_rule(BreakpointRule {
            id: String::new(),
            name: "Kitchen Scoped Hook".into(),
            enabled: true,
            method: Some("POST".into()),
            path_pattern: "/webhooks/stripe*".into(),
            tunnel_key: Some("http:kitchen.test".into()),
        });

        assert!(
            reg.match_rule("http-web-111111", "http:web.test", "GET", "/webhooks/stripe")
                .is_none()
        );
        // Unscoped tunnel falls back to global rule.
        let matched_global = reg
            .match_rule("http-web-111111", "http:web.test", "POST", "/webhooks/stripe")
            .expect("should match global");
        assert_eq!(matched_global.id, global_rule.id);

        // Scoped tunnel prioritizes tunnel-scoped rule even when ephemeral wire tunnel_key changes.
        let matched_scoped = reg
            .match_rule("http-kitchen-new999", "http:kitchen.test", "POST", "/webhooks/stripe")
            .expect("should match scoped rule by stable scope_key");
        assert_eq!(matched_scoped.id, scoped_rule.id);

        let (paused, rx) = reg.register_pause(
            &matched_scoped,
            "http-kitchen-new999",
            "http:kitchen.test",
            "https://demo.telpora.test",
            "POST",
            "/webhooks/stripe",
            None,
            vec![("content-type".into(), "application/json".into())],
            r#"{"ok":false}"#.into(),
        );
        assert_eq!(paused.scope_key, "http:kitchen.test");
        assert_eq!(reg.list_paused().len(), 1);

        assert!(reg.resolve(
            &paused.id,
            BreakpointResolution::Forward {
                method: "POST".into(),
                path: "/webhooks/stripe".into(),
                query: None,
                headers: vec![("x-edited".into(), "1".into())],
                body: r#"{"ok":true}"#.into(),
            }
        ));

        let res = reg
            .wait_for_resolution(&paused.id, rx, Duration::from_secs(1))
            .await
            .expect("should receive resolution");
        match res {
            BreakpointResolution::Forward { body, .. } => assert_eq!(body, r#"{"ok":true}"#),
            other => panic!("unexpected resolution: {other:?}"),
        }
        assert!(reg.list_paused().is_empty());
    }
}
