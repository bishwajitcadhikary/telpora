use serde_json::json;

use crate::inspector::store::TrafficEntry;

pub fn export_entry(entry: &TrafficEntry, format: &str) -> Result<(&'static str, String), String> {
    match format.trim().to_ascii_lowercase().as_str() {
        "curl" => Ok(("text/plain; charset=utf-8", to_curl(entry))),
        "httpie" => Ok(("text/plain; charset=utf-8", to_httpie(entry))),
        "fetch" => Ok(("text/javascript; charset=utf-8", to_fetch(entry))),
        "har" => Ok(("application/json; charset=utf-8", to_har(entry))),
        "pest" => Ok(("text/plain; charset=utf-8", to_pest_test(entry))),
        "reqwest" => Ok(("text/plain; charset=utf-8", to_rust_reqwest(entry))),
        "ai" | "ai-markdown" | "markdown" => Ok(("text/markdown; charset=utf-8", to_ai_markdown(entry, false))),
        other => Err(format!(
            "Unsupported export format `{other}` (expected curl, httpie, fetch, har, pest, reqwest, or ai)"
        )),
    }
}

pub fn to_pest_test(entry: &TrafficEntry) -> String {
    let method = entry.method.to_ascii_lowercase();
    let path = match entry.query.as_deref().filter(|q| !q.is_empty()) {
        Some(q) => format!("{}?{q}", entry.path),
        None => entry.path.clone(),
    };
    let mut headers = String::new();
    for (k, v) in &entry.request_headers {
        if k.eq_ignore_ascii_case("host") || k.eq_ignore_ascii_case("content-length") {
            continue;
        }
        headers.push_str(&format!(
            "        '{}' => '{}',\n",
            k.replace('\'', "\\'"),
            v.replace('\'', "\\'")
        ));
    }
    let body_expr = match entry.request_body.as_deref().filter(|b| !b.is_empty()) {
        Some(b) => format!("json_decode('{}', true) ?? []", b.replace('\'', "\\'")),
        None => "[]".to_owned(),
    };
    let expected = entry.status.unwrap_or(200);
    let escaped_path = path.replace('\'', "\\'");
    let call_expr = match method.as_str() {
        "get" | "head" => format!("{method}Json('{escaped_path}')"),
        "post" | "put" | "patch" | "delete" | "options" => format!("{method}Json('{escaped_path}', {body_expr})"),
        _ => format!("json('{}', '{escaped_path}', {body_expr})", entry.method),
    };
    format!(
        "it('handles {} {}', function () {{\n    $response = $this->withHeaders([\n{}    ])->{call_expr};\n\n    $response->assertStatus({expected});\n}});\n",
        entry.method, entry.path, headers
    )
}

pub fn to_rust_reqwest(entry: &TrafficEntry) -> String {
    let method = entry.method.to_ascii_lowercase();
    let url = full_url(entry);
    let mut lines = vec![
        "#[tokio::test]".to_owned(),
        "async fn replays_captured_request() {".to_owned(),
        "    let client = reqwest::Client::new();".to_owned(),
        format!("    let resp = client.{method}({:?})", url),
    ];
    for (k, v) in &entry.request_headers {
        if k.eq_ignore_ascii_case("host") || k.eq_ignore_ascii_case("content-length") {
            continue;
        }
        lines.push(format!("        .header({:?}, {:?})", k, v));
    }
    if let Some(ref body) = entry.request_body
        && !body.is_empty()
    {
        lines.push(format!("        .body({:?})", body));
    }
    lines.push("        .send()".to_owned());
    lines.push("        .await".to_owned());
    lines.push("        .expect(\"request failed\");".to_owned());
    lines.push(format!(
        "    assert_eq!(resp.status().as_u16(), {});",
        entry.status.unwrap_or(200)
    ));
    lines.push("}".to_owned());
    lines.join("\n")
}

fn full_url(entry: &TrafficEntry) -> String {
    let base = entry.public_url.trim_end_matches('/');
    match entry.query.as_deref().filter(|q| !q.is_empty()) {
        Some(q) => format!("{base}{}?{q}", entry.path),
        None => format!("{base}{}", entry.path),
    }
}

pub fn is_sensitive_header(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "authorization"
            | "proxy-authorization"
            | "cookie"
            | "set-cookie"
            | "x-api-key"
            | "x-auth-token"
            | "x-telpora-daemon-token"
            | "x-csrf-token"
            | "x-xsrf-token"
    ) || lower.contains("secret")
        || lower.contains("token")
        || lower.contains("api-key")
        || lower.contains("password")
}

pub fn redact_headers(headers: &[(String, String)], include_secrets: bool) -> Vec<(String, String)> {
    if include_secrets {
        return headers.to_vec();
    }
    headers
        .iter()
        .map(|(k, v)| {
            if is_sensitive_header(k) {
                (k.clone(), "[REDACTED]".to_owned())
            } else {
                (k.clone(), v.clone())
            }
        })
        .collect()
}

pub fn redact_body_secrets(body: &str, include_secrets: bool) -> String {
    if include_secrets || body.is_empty() {
        return body.to_owned();
    }
    let mut out = body.to_owned();
    for prefix in ["tlp_live_", "sk_live_", "sk_test_", "ghp_", "xoxb-", "AIza"] {
        while let Some(idx) = out.find(prefix) {
            let tail = &out[idx..];
            let len = tail
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | '}' | ']' | '&'))
                .unwrap_or(tail.len());
            if len <= prefix.len() {
                break;
            }
            out.replace_range(idx..idx + len, "[REDACTED_TOKEN]");
        }
    }
    out
}

fn format_body_block(body: Option<&str>, skipped: Option<&str>, include_secrets: bool) -> String {
    if let Some(reason) = skipped {
        return format!("_(skipped: {reason})_");
    }
    let Some(raw) = body.filter(|b| !b.is_empty()) else {
        return "_(empty)_".to_owned();
    };
    let scrubbed = redact_body_secrets(raw, include_secrets);
    let trimmed = scrubbed.trim();
    let pretty = serde_json::from_str::<serde_json::Value>(trimmed)
        .ok()
        .and_then(|v| serde_json::to_string_pretty(&v).ok())
        .unwrap_or_else(|| scrubbed.clone());
    let bounded = if pretty.len() > 8_192 {
        format!("{}...\n[truncated at 8192 bytes]", &pretty[..8_192])
    } else {
        pretty
    };
    let lang = if trimmed.starts_with('{') || trimmed.starts_with('[') {
        "json"
    } else if trimmed.starts_with('<') {
        "html"
    } else {
        "text"
    };
    format!("```{lang}\n{bounded}\n```")
}

pub fn to_ai_markdown(entry: &TrafficEntry, include_secrets: bool) -> String {
    let url = full_url(entry);
    let status = entry
        .status
        .map(|s| s.to_string())
        .unwrap_or_else(|| "pending".to_owned());
    let duration = entry
        .duration_ms
        .map(|d| format!("{d}ms"))
        .unwrap_or_else(|| "—".to_owned());

    let mut md = String::new();
    md.push_str(&format!(
        "# Telpora Traffic Capture: {} {}\n\n",
        entry.method, entry.path
    ));
    md.push_str(&format!("- **Public URL:** `{url}`\n"));
    md.push_str(&format!("- **Local Target:** `{}`\n", entry.local_target));
    md.push_str(&format!("- **Tunnel Scope:** `{}`\n", entry.effective_scope()));
    md.push_str(&format!("- **Status:** `{status}` · **Duration:** `{duration}`\n"));
    md.push_str(&format!("- **Entry ID:** `{}`\n", entry.id));

    if let Some(ref wh) = entry.webhook {
        md.push_str(&format!(
            "- **Decoded Protocol:** `{}`{}",
            wh.title,
            wh.event_label
                .as_deref()
                .map(|l| format!(" (`{l}`)"))
                .unwrap_or_default()
        ));
        md.push('\n');
        for (k, v) in &wh.summary {
            md.push_str(&format!("  - {k}: `{v}`\n"));
        }
    }

    md.push_str("\n## Request Headers\n");
    for (k, v) in redact_headers(&entry.request_headers, include_secrets) {
        md.push_str(&format!("- `{k}`: `{v}`\n"));
    }

    md.push_str("\n## Request Body\n");
    md.push_str(&format_body_block(
        entry.request_body.as_deref(),
        entry.request_body_skipped.as_deref(),
        include_secrets,
    ));

    md.push_str("\n\n## Response Headers\n");
    for (k, v) in redact_headers(&entry.response_headers, include_secrets) {
        md.push_str(&format!("- `{k}`: `{v}`\n"));
    }

    md.push_str("\n## Response Body\n");
    md.push_str(&format_body_block(
        entry.response_body.as_deref(),
        entry.response_body_skipped.as_deref(),
        include_secrets,
    ));

    if !entry.sse_events.is_empty() {
        md.push_str(&format!(
            "\n\n## SSE Events ({} total)\n```text\n",
            entry.sse_events.len()
        ));
        for ev in entry.sse_events.iter().take(40) {
            if let Some(ref name) = ev.event {
                md.push_str(&format!("event: {name}\n"));
            }
            md.push_str(&format!("data: {}\n\n", redact_body_secrets(&ev.data, include_secrets)));
        }
        md.push_str("```");
    }

    md.push_str(&format!(
        "\n\n---\n_Captured by Telpora. Replay this request via MCP (`traffic_replay` with `id: \"{}\"`)._\n",
        entry.id
    ));
    md
}

fn shell_escape(raw: &str) -> String {
    format!("'{}'", raw.replace('\'', "'\\''"))
}

pub fn to_curl(entry: &TrafficEntry) -> String {
    let mut parts = vec![format!("curl -X {} {}", entry.method, shell_escape(&full_url(entry)))];
    for (k, v) in &entry.request_headers {
        if k.eq_ignore_ascii_case("content-length") || k.eq_ignore_ascii_case("host") {
            continue;
        }
        parts.push(format!("  -H {}", shell_escape(&format!("{k}: {v}"))));
    }
    if let Some(ref body) = entry.request_body
        && !body.is_empty()
    {
        parts.push(format!("  --data-raw {}", shell_escape(body)));
    }
    parts.join(" \\\n")
}

pub fn to_httpie(entry: &TrafficEntry) -> String {
    let mut parts = vec![format!("http {} {}", entry.method, shell_escape(&full_url(entry)))];
    for (k, v) in &entry.request_headers {
        if k.eq_ignore_ascii_case("content-length") || k.eq_ignore_ascii_case("host") {
            continue;
        }
        parts.push(format!("  {}", shell_escape(&format!("{k}:{v}"))));
    }
    let cmd = parts.join(" \\\n");
    if let Some(ref body) = entry.request_body
        && !body.is_empty()
    {
        format!("printf '%s' {} | {cmd}", shell_escape(body))
    } else {
        cmd
    }
}

pub fn to_fetch(entry: &TrafficEntry) -> String {
    let mut header_map = serde_json::Map::new();
    for (k, v) in &entry.request_headers {
        if k.eq_ignore_ascii_case("content-length") || k.eq_ignore_ascii_case("host") {
            continue;
        }
        header_map.insert(k.clone(), serde_json::Value::String(v.clone()));
    }

    let mut init = serde_json::Map::new();
    init.insert("method".into(), serde_json::Value::String(entry.method.clone()));
    init.insert("headers".into(), serde_json::Value::Object(header_map));
    if let Some(ref body) = entry.request_body
        && !body.is_empty()
    {
        init.insert("body".into(), serde_json::Value::String(body.clone()));
    }

    format!(
        "await fetch({}, {});",
        serde_json::to_string(&full_url(entry)).unwrap_or_else(|_| "\"\"".into()),
        serde_json::to_string_pretty(&serde_json::Value::Object(init)).unwrap_or_else(|_| "{}".into())
    )
}

pub fn to_har(entry: &TrafficEntry) -> String {
    let req_headers: Vec<_> = entry
        .request_headers
        .iter()
        .map(|(name, value)| json!({ "name": name, "value": value }))
        .collect();
    let resp_headers: Vec<_> = entry
        .response_headers
        .iter()
        .map(|(name, value)| json!({ "name": name, "value": value }))
        .collect();

    let req_mime = entry
        .request_headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
        .map(|(_, v)| v.as_str())
        .unwrap_or("text/plain");
    let resp_mime = entry
        .response_headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
        .map(|(_, v)| v.as_str())
        .unwrap_or("text/plain");

    let query_string: Vec<_> = entry
        .query
        .as_deref()
        .map(|q| {
            url::form_urlencoded::parse(q.as_bytes())
                .map(|(name, value)| json!({ "name": name, "value": value }))
                .collect()
        })
        .unwrap_or_default();

    let req_body = entry.request_body.as_deref().unwrap_or("");
    let resp_body = entry.response_body.as_deref().unwrap_or("");

    let har = json!({
        "log": {
            "version": "1.2",
            "creator": {
                "name": "Telpora Local Inspector",
                "version": env!("CARGO_PKG_VERSION")
            },
            "entries": [
                {
                    "startedDateTime": format_unix_ms_iso(entry.started_at_ms),
                    "time": entry.duration_ms.unwrap_or(0),
                    "request": {
                        "method": entry.method,
                        "url": full_url(entry),
                        "httpVersion": "HTTP/1.1",
                        "headers": req_headers,
                        "queryString": query_string,
                        "cookies": [],
                        "headersSize": -1,
                        "bodySize": req_body.len(),
                        "postData": if req_body.is_empty() {
                            serde_json::Value::Null
                        } else {
                            json!({ "mimeType": req_mime, "text": req_body })
                        }
                    },
                    "response": {
                        "status": entry.status.unwrap_or(0),
                        "statusText": "",
                        "httpVersion": "HTTP/1.1",
                        "headers": resp_headers,
                        "cookies": [],
                        "content": {
                            "size": resp_body.len(),
                            "mimeType": resp_mime,
                            "text": resp_body
                        },
                        "redirectURL": "",
                        "headersSize": -1,
                        "bodySize": resp_body.len()
                    },
                    "cache": {},
                    "timings": {
                        "send": 0,
                        "wait": entry.duration_ms.unwrap_or(0),
                        "receive": 0
                    }
                }
            ]
        }
    });

    serde_json::to_string_pretty(&har).unwrap_or_else(|_| "{}".into())
}

fn format_unix_ms_iso(ms: u64) -> String {
    let secs = ms / 1000;
    let rem_ms = ms % 1000;
    // Simple RFC3339 UTC timestamp from epoch seconds.
    let days = secs / 86_400;
    let sod = secs % 86_400;
    let hour = sod / 3600;
    let min = (sod % 3600) / 60;
    let sec = sod % 60;

    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}.{rem_ms:03}Z")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::inspector::store::TrafficKind;

    fn sample_entry() -> TrafficEntry {
        TrafficEntry {
            id: "entry-1".into(),
            parent_entry_id: None,
            tunnel_key: "primary".into(),
            scope_key: "primary".into(),
            public_url: "https://demo.telpora.io".into(),
            local_target: "127.0.0.1:3000".into(),
            kind: TrafficKind::Http,
            method: "POST".into(),
            path: "/webhooks/stripe".into(),
            query: Some("live=1".into()),
            status: Some(200),
            duration_ms: Some(14),
            started_at_ms: 1_700_000_000_000,
            request_headers: vec![
                ("content-type".into(), "application/json".into()),
                ("stripe-signature".into(), "t=1,v1=abc".into()),
            ],
            request_body: Some(r#"{"type":"invoice.paid"}"#.into()),
            request_body_skipped: None,
            response_headers: vec![("content-type".into(), "application/json".into())],
            response_body: Some(r#"{"ok":true}"#.into()),
            response_body_skipped: None,
            webhook: None,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        }
    }

    #[test]
    fn exports_curl_httpie_fetch_and_har() {
        let entry = sample_entry();

        let (_, curl) = export_entry(&entry, "curl").unwrap();
        assert!(curl.contains("curl -X POST 'https://demo.telpora.io/webhooks/stripe?live=1'"));
        assert!(curl.contains("stripe-signature: t=1,v1=abc"));

        let (_, httpie) = export_entry(&entry, "httpie").unwrap();
        assert!(httpie.contains("http POST 'https://demo.telpora.io/webhooks/stripe?live=1'"));

        let (_, fetch) = export_entry(&entry, "fetch").unwrap();
        assert!(fetch.contains("await fetch(\"https://demo.telpora.io/webhooks/stripe?live=1\""));

        let (_, har_str) = export_entry(&entry, "har").unwrap();
        let har: serde_json::Value = serde_json::from_str(&har_str).unwrap();
        assert_eq!(har["log"]["version"], "1.2");
        assert_eq!(har["log"]["entries"][0]["response"]["status"], 200);
        assert_eq!(har["log"]["entries"][0]["request"]["queryString"][0]["name"], "live");
        assert_eq!(har["log"]["entries"][0]["request"]["queryString"][0]["value"], "1");

        let (_, pest_post) = export_entry(&entry, "pest").unwrap();
        assert!(pest_post.contains("->postJson('/webhooks/stripe?live=1', json_decode("));
        assert!(pest_post.contains("$response->assertStatus(200);"));

        let mut get_entry = entry.clone();
        get_entry.method = "GET".into();
        get_entry.request_body = None;
        let (_, pest_get) = export_entry(&get_entry, "pest").unwrap();
        assert!(pest_get.contains("->getJson('/webhooks/stripe?live=1');"));
        assert!(!pest_get.contains("->getJson('/webhooks/stripe?live=1', [])"));

        let (_, reqwest_code) = export_entry(&entry, "reqwest").unwrap();
        assert!(reqwest_code.contains("client.post(\"https://demo.telpora.io/webhooks/stripe?live=1\")"));
        assert!(reqwest_code.contains("assert_eq!(resp.status().as_u16(), 200);"));

        // Shell escaping handles single quotes safely
        assert_eq!(shell_escape("it's"), "'it'\\''s'");
    }
}
