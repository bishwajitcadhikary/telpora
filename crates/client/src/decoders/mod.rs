use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const BUILTIN_DECODERS: &[(&str, &str)] = &[
    ("stripe.toml", include_str!("builtin/stripe.toml")),
    ("github.toml", include_str!("builtin/github.toml")),
    ("paddle.toml", include_str!("builtin/paddle.toml")),
    ("shopify.toml", include_str!("builtin/shopify.toml")),
    ("slack.toml", include_str!("builtin/slack.toml")),
    ("twilio.toml", include_str!("builtin/twilio.toml")),
    ("linear.toml", include_str!("builtin/linear.toml")),
    // Resend before Clerk so `/webhooks/resend` with Svix headers matches Resend first.
    ("resend.toml", include_str!("builtin/resend.toml")),
    ("clerk.toml", include_str!("builtin/clerk.toml")),
    // AI & Agent Protocol Decoders
    ("mcp.toml", include_str!("builtin/mcp.toml")),
    ("openai.toml", include_str!("builtin/openai.toml")),
    ("anthropic.toml", include_str!("builtin/anthropic.toml")),
    ("gemini.toml", include_str!("builtin/gemini.toml")),
    ("a2a.toml", include_str!("builtin/a2a.toml")),
];

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct WebhookDecoderSpec {
    pub id: String,
    pub title: String,
    #[serde(default = "default_badge_color")]
    pub badge_color: String,
    #[serde(rename = "match")]
    pub match_rules: MatchRules,
    #[serde(default)]
    pub extract: ExtractRules,
}

fn default_badge_color() -> String {
    "#10b981".to_owned()
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct MatchRules {
    #[serde(default)]
    pub headers_present: Vec<String>,
    #[serde(default)]
    pub header_regex: BTreeMap<String, String>,
    #[serde(default)]
    pub user_agent_prefix: Option<String>,
    #[serde(default)]
    pub path_prefix: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct ExtractRules {
    #[serde(default)]
    pub event_label_json_path: Option<String>,
    #[serde(default)]
    pub id_json_path: Option<String>,
    #[serde(default)]
    pub summary_fields: Vec<SummaryFieldSpec>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SummaryFieldSpec {
    pub label: String,
    pub json_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DecodedWebhook {
    pub provider_id: String,
    pub title: String,
    pub badge_color: String,
    pub event_label: Option<String>,
    pub event_id: Option<String>,
    pub summary: Vec<(String, String)>,
}

#[derive(Debug, Clone)]
pub struct LoadedDecoder {
    pub spec: WebhookDecoderSpec,
    pub source: String,
    compiled_header_regexes: Vec<(String, Regex)>,
}

#[derive(Debug, Clone, Default)]
pub struct DecoderRegistry {
    decoders: Vec<LoadedDecoder>,
}

impl DecoderRegistry {
    pub fn load_default() -> Self {
        let mut decoders = Vec::new();

        // Load user custom decoders first so user overrides take precedence.
        if let Some(dir) = user_decoders_dir()
            && dir.is_dir()
            && let Ok(entries) = fs::read_dir(&dir)
        {
            let mut paths: Vec<PathBuf> = entries
                .filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|ext| ext == "toml"))
                .collect();
            paths.sort();

            for path in paths {
                match load_decoder_from_path(&path) {
                    Ok(loaded) => decoders.push(loaded),
                    Err(err) => {
                        eprintln!("warning: ignoring invalid custom decoder `{}`: {err}", path.display());
                    }
                }
            }
        }

        for (name, content) in BUILTIN_DECODERS {
            match parse_and_compile_decoder(content, format!("builtin:{name}")) {
                Ok(loaded) => decoders.push(loaded),
                Err(err) => {
                    tracing::error!(decoder = name, error = %err, "invalid built-in decoder");
                }
            }
        }

        Self { decoders }
    }

    pub fn list(&self) -> &[LoadedDecoder] {
        &self.decoders
    }

    pub fn decode(&self, path: &str, headers: &[(String, String)], body: Option<&str>) -> Option<DecodedWebhook> {
        let matched = self.decoders.iter().find(|d| d.matches(path, headers))?;
        let parsed_body = body.and_then(parse_body_as_json);

        let event_label = matched
            .spec
            .extract
            .event_label_json_path
            .as_deref()
            .and_then(|jp| parsed_body.as_ref().and_then(|v| eval_json_path(v, jp)));

        let event_id = matched
            .spec
            .extract
            .id_json_path
            .as_deref()
            .and_then(|jp| parsed_body.as_ref().and_then(|v| eval_json_path(v, jp)));

        let mut summary = Vec::new();
        for field in &matched.spec.extract.summary_fields {
            if let Some(val) = parsed_body.as_ref().and_then(|v| eval_json_path(v, &field.json_path)) {
                summary.push((field.label.clone(), val));
            }
        }

        Some(DecodedWebhook {
            provider_id: matched.spec.id.clone(),
            title: matched.spec.title.clone(),
            badge_color: matched.spec.badge_color.clone(),
            event_label,
            event_id,
            summary,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecoderSummary {
    pub id: String,
    pub title: String,
    pub badge_color: String,
    pub source: String,
    pub is_builtin: bool,
    pub raw_toml: String,
}

pub fn list_decoder_summaries() -> Vec<DecoderSummary> {
    let mut out = Vec::new();
    if let Some(dir) = user_decoders_dir()
        && let Ok(entries) = fs::read_dir(&dir)
    {
        let mut paths: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("toml"))
            .collect();
        paths.sort();
        for path in paths {
            if let Ok(raw) = fs::read_to_string(&path)
                && let Ok(loaded) = parse_and_compile_decoder(&raw, path.display().to_string())
            {
                out.push(DecoderSummary {
                    id: loaded.spec.id,
                    title: loaded.spec.title,
                    badge_color: loaded.spec.badge_color,
                    source: loaded.source,
                    is_builtin: false,
                    raw_toml: raw,
                });
            }
        }
    }

    for (name, content) in BUILTIN_DECODERS {
        if let Ok(loaded) = parse_and_compile_decoder(content, format!("builtin:{name}")) {
            out.push(DecoderSummary {
                id: loaded.spec.id,
                title: loaded.spec.title,
                badge_color: loaded.spec.badge_color,
                source: loaded.source,
                is_builtin: true,
                raw_toml: (*content).to_owned(),
            });
        }
    }
    out
}

pub fn save_custom_decoder(file_stem: &str, raw_toml: &str) -> Result<DecoderSummary, String> {
    let clean: String = file_stem
        .trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() {
        return Err("Decoder filename cannot be empty.".to_owned());
    }
    let loaded = parse_and_compile_decoder(raw_toml, format!("{clean}.toml"))?;
    let dir = user_decoders_dir().ok_or_else(|| "Could not determine config directory.".to_owned())?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed creating decoders directory: {e}"))?;
    let path = dir.join(format!("{clean}.toml"));
    fs::write(&path, raw_toml).map_err(|e| format!("Failed writing {}: {e}", path.display()))?;

    Ok(DecoderSummary {
        id: loaded.spec.id,
        title: loaded.spec.title,
        badge_color: loaded.spec.badge_color,
        source: path.display().to_string(),
        is_builtin: false,
        raw_toml: raw_toml.to_owned(),
    })
}

pub fn delete_custom_decoder(id: &str) -> Result<bool, String> {
    let Some(dir) = user_decoders_dir() else {
        return Ok(false);
    };
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(false);
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("toml") {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&path)
            && let Ok(loaded) = parse_and_compile_decoder(&raw, path.display().to_string())
            && loaded.spec.id == id
        {
            fs::remove_file(&path).map_err(|e| format!("Failed removing {}: {e}", path.display()))?;
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn test_decoder_toml(
    raw_toml: &str,
    path: &str,
    headers: &[(String, String)],
    body: Option<&str>,
) -> Result<Option<DecodedWebhook>, String> {
    let loaded = parse_and_compile_decoder(raw_toml, "preview.toml".to_owned())?;
    let reg = DecoderRegistry { decoders: vec![loaded] };
    Ok(reg.decode(path, headers, body))
}

impl LoadedDecoder {
    fn matches(&self, path: &str, headers: &[(String, String)]) -> bool {
        let rules = &self.spec.match_rules;
        if rules.headers_present.is_empty()
            && self.compiled_header_regexes.is_empty()
            && rules.user_agent_prefix.is_none()
            && rules.path_prefix.is_none()
        {
            return false;
        }

        if let Some(ref prefix) = rules.path_prefix
            && !path.starts_with(prefix)
        {
            return false;
        }

        for required_header in &rules.headers_present {
            let found = headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(required_header));
            if !found {
                return false;
            }
        }

        if let Some(ref ua_prefix) = rules.user_agent_prefix {
            let ua = headers
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case("user-agent"))
                .map(|(_, v)| v.as_str())
                .unwrap_or("");
            if !ua.starts_with(ua_prefix) {
                return false;
            }
        }

        for (header_name, regex) in &self.compiled_header_regexes {
            let val = headers
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(header_name))
                .map(|(_, v)| v.as_str())
                .unwrap_or("");
            if !regex.is_match(val) {
                return false;
            }
        }

        true
    }
}

pub fn user_decoders_dir() -> Option<PathBuf> {
    if let Ok(override_dir) = std::env::var("TELPORA_CONFIG_DIR")
        && !override_dir.trim().is_empty()
    {
        return Some(PathBuf::from(override_dir).join("decoders"));
    }
    dirs::config_dir().map(|base| base.join("telpora").join("decoders"))
}

pub fn load_decoder_from_path(path: &Path) -> Result<LoadedDecoder, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("read error: {e}"))?;
    parse_and_compile_decoder(&raw, path.display().to_string())
}

pub fn parse_and_compile_decoder(raw: &str, source: String) -> Result<LoadedDecoder, String> {
    let spec: WebhookDecoderSpec = toml::from_str(raw).map_err(|e| format!("TOML parse error: {e}"))?;
    if spec.id.trim().is_empty() {
        return Err("`id` cannot be empty".to_owned());
    }
    if spec.title.trim().is_empty() {
        return Err("`title` cannot be empty".to_owned());
    }
    if spec.match_rules.headers_present.is_empty()
        && spec.match_rules.header_regex.is_empty()
        && spec.match_rules.user_agent_prefix.is_none()
        && spec.match_rules.path_prefix.is_none()
    {
        return Err("`[match]` must specify at least one rule".to_owned());
    }

    let mut compiled_header_regexes = Vec::new();
    for (header_name, pattern) in &spec.match_rules.header_regex {
        let re = Regex::new(pattern).map_err(|e| format!("invalid regex for header `{header_name}`: {e}"))?;
        compiled_header_regexes.push((header_name.clone(), re));
    }

    Ok(LoadedDecoder {
        spec,
        source,
        compiled_header_regexes,
    })
}

fn parse_body_as_json(body: &str) -> Option<Value> {
    if let Ok(val) = serde_json::from_str::<Value>(body) {
        return Some(val);
    }

    // Fallback: parse `application/x-www-form-urlencoded` (e.g. Twilio webhooks) into a JSON object.
    if body.contains('=') && !body.trim_start().starts_with('<') {
        let mut map = serde_json::Map::new();
        for (k, v) in url::form_urlencoded::parse(body.as_bytes()) {
            map.insert(k.into_owned(), Value::String(v.into_owned()));
        }
        if !map.is_empty() {
            return Some(Value::Object(map));
        }
    }

    None
}

/// Evaluates simple dot/bracket JSONPath expressions such as `$.type`, `$.data.object.amount`,
/// or `$.events[0].id`.
pub fn eval_json_path(root: &Value, path: &str) -> Option<String> {
    let trimmed = path.trim();
    let rest = trimmed.strip_prefix("$.")?;
    let mut current = root;

    for segment in rest.split('.') {
        if let Some((key, idx_part)) = segment.split_once('[') {
            if !key.is_empty() {
                current = current.get(key)?;
            }
            let idx_str = idx_part.strip_suffix(']')?;
            let idx: usize = idx_str.parse().ok()?;
            current = current.get(idx)?;
        } else {
            current = current.get(segment)?;
        }
    }

    match current {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        Value::Bool(b) => Some(b.to_string()),
        Value::Number(n) => Some(n.to_string()),
        other => Some(other.to_string()),
    }
}

pub fn run_decoders_list() -> ExitCode {
    let registry = DecoderRegistry::load_default();
    println!("{:<12} {:<14} {:<10} SOURCE", "ID", "TITLE", "COLOR");
    for d in registry.list() {
        println!(
            "{:<12} {:<14} {:<10} {}",
            d.spec.id, d.spec.title, d.spec.badge_color, d.source
        );
    }
    ExitCode::SUCCESS
}

pub fn run_decoders_validate(path: Option<&str>) -> ExitCode {
    if let Some(file_path) = path {
        match load_decoder_from_path(Path::new(file_path)) {
            Ok(loaded) => {
                println!("OK: `{}` ({}) is valid.", loaded.spec.id, file_path);
                return ExitCode::SUCCESS;
            }
            Err(err) => {
                eprintln!("error: `{file_path}` failed validation: {err}");
                return ExitCode::from(2);
            }
        }
    }

    let Some(dir) = user_decoders_dir() else {
        println!("No user decoders directory found.");
        return ExitCode::SUCCESS;
    };
    if !dir.is_dir() {
        println!(
            "No custom decoders in `{}` (9 built-in decoders active).",
            dir.display()
        );
        return ExitCode::SUCCESS;
    }

    let mut failed = 0usize;
    let mut checked = 0usize;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.filter_map(Result::ok) {
            let p = entry.path();
            if p.extension().is_some_and(|e| e == "toml") {
                checked += 1;
                match load_decoder_from_path(&p) {
                    Ok(loaded) => println!("OK: {} ({})", loaded.spec.id, p.display()),
                    Err(err) => {
                        failed += 1;
                        eprintln!("FAIL: {}: {err}", p.display());
                    }
                }
            }
        }
    }

    if failed > 0 {
        eprintln!("{failed}/{checked} custom decoder file(s) failed validation.");
        ExitCode::from(2)
    } else {
        println!("All {checked} custom decoder file(s) valid.");
        ExitCode::SUCCESS
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_all_nine_builtin_webhook_providers() {
        let registry = DecoderRegistry::load_default();
        assert!(registry.list().len() >= 9);

        // 1. Stripe
        let stripe = registry
            .decode(
                "/webhooks/stripe",
                &[
                    ("stripe-signature".into(), "t=123,v1=abc".into()),
                    ("user-agent".into(), "Stripe/1.0".into()),
                ],
                Some(r#"{"id":"evt_1","type":"invoice.paid","data":{"object":{"object":"invoice","amount":4900,"currency":"usd"}}}"#),
            )
            .expect("stripe");
        assert_eq!(stripe.provider_id, "stripe");
        assert_eq!(stripe.event_label.as_deref(), Some("invoice.paid"));
        assert_eq!(stripe.event_id.as_deref(), Some("evt_1"));
        assert!(stripe.summary.contains(&("Amount".into(), "4900".into())));

        // 2. GitHub
        let github = registry
            .decode(
                "/webhooks/github",
                &[
                    ("x-github-event".into(), "pull_request".into()),
                    ("user-agent".into(), "GitHub-Hookshot/1234".into()),
                ],
                Some(r#"{"action":"opened","repository":{"id":42,"full_name":"frolax/telpora"},"sender":{"login":"bishwajit"}}"#),
            )
            .expect("github");
        assert_eq!(github.provider_id, "github");
        assert_eq!(github.event_label.as_deref(), Some("opened"));

        // 3. Paddle
        let paddle = registry
            .decode(
                "/webhooks/paddle",
                &[("paddle-signature".into(), "ts=123;h1=abc".into())],
                Some(r#"{"event_id":"evt_pad_1","event_type":"transaction.completed","data":{"status":"completed","customer_id":"ctm_1"}}"#),
            )
            .expect("paddle");
        assert_eq!(paddle.provider_id, "paddle");
        assert_eq!(paddle.event_label.as_deref(), Some("transaction.completed"));

        // 4. Shopify
        let shopify = registry
            .decode(
                "/webhooks/shopify",
                &[("x-shopify-hmac-sha256".into(), "abc==".into())],
                Some(r##"{"id":1001,"topic":"orders/create","name":"#1001","total_price":"99.00"}"##),
            )
            .expect("shopify");
        assert_eq!(shopify.provider_id, "shopify");
        assert_eq!(shopify.event_id.as_deref(), Some("1001"));

        // 5. Slack
        let slack = registry
            .decode(
                "/webhooks/slack",
                &[("x-slack-signature".into(), "v0=abc".into())],
                Some(r#"{"event_id":"Ev123","team_id":"T123","event":{"type":"app_mention","channel":"C999"}}"#),
            )
            .expect("slack");
        assert_eq!(slack.provider_id, "slack");
        assert_eq!(slack.event_label.as_deref(), Some("app_mention"));

        // 6. Twilio (form-urlencoded payload!)
        let twilio = registry
            .decode(
                "/webhooks/twilio",
                &[("x-twilio-signature".into(), "sig123".into())],
                Some("MessageSid=SM123&MessageStatus=delivered&From=%2B1555111&To=%2B1555222"),
            )
            .expect("twilio");
        assert_eq!(twilio.provider_id, "twilio");
        assert_eq!(twilio.event_label.as_deref(), Some("delivered"));
        assert_eq!(twilio.event_id.as_deref(), Some("SM123"));

        // 7. Linear
        let linear = registry
            .decode(
                "/webhooks/linear",
                &[("linear-signature".into(), "sig".into())],
                Some(r#"{"type":"Issue","action":"create","data":{"id":"iss_1","title":"Fix bug"}}"#),
            )
            .expect("linear");
        assert_eq!(linear.provider_id, "linear");
        assert_eq!(linear.event_label.as_deref(), Some("Issue"));

        // 8. Resend
        let resend = registry
            .decode(
                "/webhooks/resend",
                &[
                    ("svix-id".into(), "msg_1".into()),
                    ("svix-signature".into(), "v1,abc".into()),
                ],
                Some(r#"{"type":"email.delivered","data":{"email_id":"em_1","from":"hi@telpora.io","subject":"Welcome"}}"#),
            )
            .expect("resend");
        assert_eq!(resend.provider_id, "resend");
        assert_eq!(resend.event_label.as_deref(), Some("email.delivered"));

        // 9. Clerk
        let clerk = registry
            .decode(
                "/webhooks/clerk",
                &[("svix-signature".into(), "v1,abc".into())],
                Some(r#"{"object":"event","type":"user.created","data":{"id":"user_1","username":"alice"}}"#),
            )
            .expect("clerk");
        assert_eq!(clerk.provider_id, "clerk");
        assert_eq!(clerk.event_label.as_deref(), Some("user.created"));
    }

    #[test]
    fn rejects_invalid_custom_decoder_toml() {
        assert!(parse_and_compile_decoder("id = \"\"\ntitle = \"Bad\"\n[match]\n", "bad.toml".into()).is_err());
        assert!(
            parse_and_compile_decoder(
                "id = \"x\"\ntitle = \"X\"\n[match]\nheader_regex = { \"x-a\" = \"[invalid\" }\n",
                "bad.toml".into()
            )
            .is_err()
        );
    }
}
