use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MockRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub method: Option<String>,
    pub path_pattern: String,
    pub tunnel_key: Option<String>,
    pub status: u16,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
    pub body: String,
    #[serde(default)]
    pub delay_ms: u64,
}

#[derive(Default)]
pub struct MockRuleRegistry {
    rules: RwLock<Vec<MockRule>>,
}

impl MockRuleRegistry {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn list(&self) -> Vec<MockRule> {
        self.rules.read().expect("mock rules read lock").clone()
    }

    pub fn replace_rules(&self, new_rules: Vec<MockRule>) {
        let mut rules = self.rules.write().expect("mock rules write lock");
        *rules = new_rules;
    }

    pub fn upsert(&self, mut rule: MockRule) -> MockRule {
        if rule.id.trim().is_empty() {
            rule.id = Uuid::new_v4().to_string();
        }
        if rule.status < 100 || rule.status > 599 {
            rule.status = 200;
        }
        let mut rules = self.rules.write().expect("mock rules write lock");
        if let Some(existing) = rules.iter_mut().find(|r| r.id == rule.id) {
            *existing = rule.clone();
        } else {
            rules.push(rule.clone());
        }
        rule
    }

    pub fn delete(&self, id: &str) -> bool {
        let mut rules = self.rules.write().expect("mock rules write lock");
        let before = rules.len();
        rules.retain(|r| r.id != id);
        rules.len() != before
    }

    pub fn match_request(&self, tunnel_key: &str, scope_key: &str, method: &str, path: &str) -> Option<MockRule> {
        let rules = self.rules.read().expect("mock rules read lock");
        // Prioritize tunnel-scoped rules over global (unscoped) rules.
        rules
            .iter()
            .find(|rule| {
                rule.tunnel_key.as_deref().is_some_and(|tk| !tk.trim().is_empty())
                    && mock_matches(rule, tunnel_key, scope_key, method, path)
            })
            .or_else(|| {
                rules.iter().find(|rule| {
                    rule.tunnel_key.as_deref().is_none_or(|tk| tk.trim().is_empty())
                        && mock_matches(rule, tunnel_key, scope_key, method, path)
                })
            })
            .cloned()
    }
}

fn mock_matches(rule: &MockRule, tunnel_key: &str, scope_key: &str, method: &str, path: &str) -> bool {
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

    #[test]
    fn mock_rule_matches_and_updates() {
        let reg = MockRuleRegistry::new();
        let saved = reg.upsert(MockRule {
            id: String::new(),
            name: "Payment Stub".into(),
            enabled: true,
            method: Some("POST".into()),
            path_pattern: "/api/mock-payment".into(),
            tunnel_key: None,
            status: 201,
            headers: vec![("content-type".into(), "application/json".into())],
            body: r#"{"ok":true}"#.into(),
            delay_ms: 0,
        });

        let found = reg
            .match_request("web", "web", "POST", "/api/mock-payment")
            .expect("mock should match");
        assert_eq!(found.status, 201);
        assert!(reg.match_request("web", "web", "GET", "/api/mock-payment").is_none());
        assert!(reg.delete(&saved.id));
        assert!(reg.list().is_empty());
    }
}
