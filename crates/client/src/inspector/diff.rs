use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::inspector::store::TrafficEntry;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DiffChangeKind {
    Unchanged,
    Added,
    Removed,
    Changed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HeaderDiffRow {
    pub name: String,
    pub kind: DiffChangeKind,
    pub left: Option<String>,
    pub right: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LineDiffRow {
    pub kind: DiffChangeKind,
    pub left_line: Option<usize>,
    pub right_line: Option<usize>,
    pub left_text: Option<String>,
    pub right_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EntryDiffResult {
    pub left_id: String,
    pub right_id: String,
    pub left_summary: String,
    pub right_summary: String,
    pub status_changed: bool,
    pub left_status: Option<u16>,
    pub right_status: Option<u16>,
    pub request_headers: Vec<HeaderDiffRow>,
    pub response_headers: Vec<HeaderDiffRow>,
    pub request_body: Vec<LineDiffRow>,
    pub response_body: Vec<LineDiffRow>,
}

pub fn diff_entries(left: &TrafficEntry, right: &TrafficEntry) -> EntryDiffResult {
    EntryDiffResult {
        left_id: left.id.clone(),
        right_id: right.id.clone(),
        left_summary: format!("{} {} ({:?})", left.method, left.path, left.status),
        right_summary: format!("{} {} ({:?})", right.method, right.path, right.status),
        status_changed: left.status != right.status,
        left_status: left.status,
        right_status: right.status,
        request_headers: diff_headers(&left.request_headers, &right.request_headers),
        response_headers: diff_headers(&left.response_headers, &right.response_headers),
        request_body: diff_body(left.request_body.as_deref(), right.request_body.as_deref()),
        response_body: diff_body(left.response_body.as_deref(), right.response_body.as_deref()),
    }
}

fn diff_headers(left: &[(String, String)], right: &[(String, String)]) -> Vec<HeaderDiffRow> {
    let mut left_map: BTreeMap<String, String> = BTreeMap::new();
    for (k, v) in left {
        left_map.insert(k.to_ascii_lowercase(), v.clone());
    }
    let mut right_map: BTreeMap<String, String> = BTreeMap::new();
    for (k, v) in right {
        right_map.insert(k.to_ascii_lowercase(), v.clone());
    }

    let mut keys: Vec<String> = left_map.keys().chain(right_map.keys()).cloned().collect();
    keys.sort();
    keys.dedup();

    keys.into_iter()
        .map(|name| {
            let l = left_map.get(&name).cloned();
            let r = right_map.get(&name).cloned();
            let kind = match (&l, &r) {
                (Some(lv), Some(rv)) if lv == rv => DiffChangeKind::Unchanged,
                (Some(_), Some(_)) => DiffChangeKind::Changed,
                (None, Some(_)) => DiffChangeKind::Added,
                (Some(_), None) => DiffChangeKind::Removed,
                (None, None) => DiffChangeKind::Unchanged,
            };
            HeaderDiffRow {
                name,
                kind,
                left: l,
                right: r,
            }
        })
        .collect()
}

fn normalize_body(raw: Option<&str>) -> Vec<String> {
    let Some(text) = raw.filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let formatted = serde_json::from_str::<serde_json::Value>(text)
        .ok()
        .and_then(|v| serde_json::to_string_pretty(&v).ok())
        .unwrap_or_else(|| text.to_owned());
    formatted.lines().map(ToOwned::to_owned).collect()
}

fn diff_body(left: Option<&str>, right: Option<&str>) -> Vec<LineDiffRow> {
    let l_lines = normalize_body(left);
    let r_lines = normalize_body(right);
    let n = l_lines.len().min(400);
    let m = r_lines.len().min(400);

    // LCS DP table for accurate line-level diffs.
    let mut dp = vec![vec![0_usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            if l_lines[i] == r_lines[j] {
                dp[i][j] = dp[i + 1][j + 1] + 1;
            } else {
                dp[i][j] = dp[i + 1][j].max(dp[i][j + 1]);
            }
        }
    }

    let mut rows = Vec::new();
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if l_lines[i] == r_lines[j] {
            rows.push(LineDiffRow {
                kind: DiffChangeKind::Unchanged,
                left_line: Some(i + 1),
                right_line: Some(j + 1),
                left_text: Some(l_lines[i].clone()),
                right_text: Some(r_lines[j].clone()),
            });
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            rows.push(LineDiffRow {
                kind: DiffChangeKind::Removed,
                left_line: Some(i + 1),
                right_line: None,
                left_text: Some(l_lines[i].clone()),
                right_text: None,
            });
            i += 1;
        } else {
            rows.push(LineDiffRow {
                kind: DiffChangeKind::Added,
                left_line: None,
                right_line: Some(j + 1),
                left_text: None,
                right_text: Some(r_lines[j].clone()),
            });
            j += 1;
        }
    }
    while i < n {
        rows.push(LineDiffRow {
            kind: DiffChangeKind::Removed,
            left_line: Some(i + 1),
            right_line: None,
            left_text: Some(l_lines[i].clone()),
            right_text: None,
        });
        i += 1;
    }
    while j < m {
        rows.push(LineDiffRow {
            kind: DiffChangeKind::Added,
            left_line: None,
            right_line: Some(j + 1),
            left_text: None,
            right_text: Some(r_lines[j].clone()),
        });
        j += 1;
    }

    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::inspector::store::TrafficKind;

    fn sample_entry(id: &str, status: u16, body: &str, header_val: &str) -> TrafficEntry {
        TrafficEntry {
            id: id.into(),
            parent_entry_id: None,
            tunnel_key: "web".into(),
            scope_key: "web".into(),
            public_url: "https://demo.telpora.test".into(),
            local_target: "127.0.0.1:8000".into(),
            kind: TrafficKind::Http,
            method: "POST".into(),
            path: "/webhooks/stripe".into(),
            query: None,
            status: Some(status),
            duration_ms: Some(25),
            started_at_ms: 1000,
            request_headers: vec![("x-ver".into(), header_val.into())],
            request_body: Some(body.into()),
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
    fn diffs_headers_and_pretty_json_bodies() {
        let left = sample_entry("a", 200, r#"{"amount":100,"status":"paid"}"#, "1");
        let right = sample_entry("b", 500, r#"{"amount":200,"status":"paid"}"#, "2");
        let diff = diff_entries(&left, &right);

        assert!(diff.status_changed);
        assert_eq!(diff.request_headers.len(), 1);
        assert_eq!(diff.request_headers[0].kind, DiffChangeKind::Changed);
        assert!(diff.request_body.iter().any(|r| r.kind == DiffChangeKind::Removed));
        assert!(diff.request_body.iter().any(|r| r.kind == DiffChangeKind::Added));
    }
}
