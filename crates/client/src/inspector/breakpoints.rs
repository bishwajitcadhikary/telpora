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

    pub fn match_rule(&self, tunnel_key: &str, method: &str, path: &str) -> Option<BreakpointRule> {
        let rules = self.rules.read().expect("breakpoint rules read lock");
        rules
            .iter()
            .find(|rule| rule_matches(rule, tunnel_key, method, path))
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
        let snapshot = PausedRequest {
            id: id.clone(),
            rule_id: rule.id.clone(),
            rule_name: rule.name.clone(),
            tunnel_key: tunnel_key.to_owned(),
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

fn rule_matches(rule: &BreakpointRule, tunnel_key: &str, method: &str, path: &str) -> bool {
    crate::inspector::matches_request_rule(
        rule.enabled,
        rule.tunnel_key.as_deref(),
        rule.method.as_deref(),
        &rule.path_pattern,
        tunnel_key,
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
        let rule = reg.upsert_rule(BreakpointRule {
            id: String::new(),
            name: "Stripe Hook".into(),
            enabled: true,
            method: Some("POST".into()),
            path_pattern: "/webhooks/stripe*".into(),
            tunnel_key: None,
        });

        assert!(reg.match_rule("web", "GET", "/webhooks/stripe").is_none());
        let matched = reg.match_rule("web", "POST", "/webhooks/stripe").expect("should match");
        assert_eq!(matched.id, rule.id);

        let (paused, rx) = reg.register_pause(
            &matched,
            "web",
            "https://demo.telpora.test",
            "POST",
            "/webhooks/stripe",
            None,
            vec![("content-type".into(), "application/json".into())],
            r#"{"ok":false}"#.into(),
        );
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
