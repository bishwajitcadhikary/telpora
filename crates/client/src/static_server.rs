use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use axum::Router;
use axum::extract::State;
use axum::http::header::{ETAG, IF_NONE_MATCH};
use axum::http::{HeaderValue, Method, StatusCode, Uri};
use axum::response::{Html, IntoResponse, Response};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use tower_http::services::{ServeDir, ServeFile};

#[derive(Debug, Clone)]
pub struct StaticServerOptions {
    pub root: PathBuf,
    pub spa: bool,
    pub dir_listing: bool,
}

pub struct StaticServerHandle {
    pub addr: SocketAddr,
    task: JoinHandle<()>,
}

impl StaticServerHandle {
    pub fn local_url(&self) -> String {
        format!("http://{}", self.addr)
    }
}

impl Drop for StaticServerHandle {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Clone)]
struct EtagState {
    root: PathBuf,
    is_single_file: bool,
    spa: bool,
}

pub async fn start_static_server(opts: StaticServerOptions) -> Result<StaticServerHandle, std::io::Error> {
    let canonical_root = std::fs::canonicalize(&opts.root)?;
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let addr = listener.local_addr()?;
    let is_single_file = canonical_root.is_file();

    let base_router = if is_single_file {
        let serve_file = ServeFile::new(&canonical_root);
        Router::new().fallback_service(serve_file)
    } else if opts.spa {
        let index_path = canonical_root.join("index.html");
        let serve_dir = ServeDir::new(&canonical_root).fallback(ServeFile::new(index_path));
        Router::new().fallback_service(serve_dir)
    } else if opts.dir_listing {
        let serve_dir = ServeDir::new(&canonical_root).append_index_html_on_directories(true);
        let state = canonical_root.clone();
        Router::new()
            .fallback(
                move |State(root): State<PathBuf>, uri: Uri| async move { serve_dir_listing_fallback(&root, &uri) },
            )
            .with_state(state)
            .layer(axum::middleware::from_fn_with_state(
                (canonical_root.clone(), serve_dir),
                |State((root, svc)): State<(PathBuf, ServeDir)>,
                 req: axum::http::Request<axum::body::Body>,
                 next: axum::middleware::Next| async move {
                    let path = req.uri().path().to_owned();
                    if let Some(resolved) = safe_join(&root, &path)
                        && resolved.is_dir()
                        && !resolved.join("index.html").is_file()
                    {
                        return next.run(req).await;
                    }
                    use tower::ServiceExt as _;
                    match svc.oneshot(req).await {
                        Ok(resp) => resp.into_response(),
                        Err(never) => match never {},
                    }
                },
            ))
    } else {
        let serve_dir = ServeDir::new(&canonical_root).append_index_html_on_directories(true);
        Router::new().fallback_service(serve_dir)
    };

    let etag_state = EtagState {
        root: canonical_root,
        is_single_file,
        spa: opts.spa,
    };

    let router =
        base_router.layer(axum::middleware::from_fn_with_state(
            etag_state,
            |State(state): State<EtagState>,
             req: axum::http::Request<axum::body::Body>,
             next: axum::middleware::Next| async move {
                let etag = if matches!(*req.method(), Method::GET | Method::HEAD) {
                    resolve_served_file(&state, req.uri().path()).and_then(|file| compute_weak_etag(&file))
                } else {
                    None
                };

                if let Some(ref tag) = etag
                    && let Some(if_none_match) = req.headers().get(IF_NONE_MATCH).and_then(|v| v.to_str().ok())
                    && etag_matches(if_none_match, tag)
                {
                    let mut resp = StatusCode::NOT_MODIFIED.into_response();
                    if let Ok(val) = HeaderValue::from_str(tag) {
                        resp.headers_mut().insert(ETAG, val);
                    }
                    return resp;
                }

                let mut resp = next.run(req).await;
                if let Some(tag) = etag
                    && resp.status().is_success()
                    && !resp.headers().contains_key(ETAG)
                    && let Ok(val) = HeaderValue::from_str(&tag)
                {
                    resp.headers_mut().insert(ETAG, val);
                }
                resp
            },
        ));

    let task = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    Ok(StaticServerHandle { addr, task })
}

fn resolve_served_file(state: &EtagState, uri_path: &str) -> Option<PathBuf> {
    if state.is_single_file {
        return Some(state.root.clone());
    }

    if let Some(resolved) = safe_join(&state.root, uri_path) {
        if resolved.is_file() {
            return Some(resolved);
        }
        if resolved.is_dir() {
            let idx = resolved.join("index.html");
            if idx.is_file() {
                return Some(idx);
            }
        }
    } else if state.spa {
        let idx = state.root.join("index.html");
        if idx.is_file() {
            return Some(idx);
        }
    }

    None
}

fn compute_weak_etag(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(format!(
        "W/\"{:x}-{:x}-{:x}\"",
        meta.len(),
        modified.as_secs(),
        modified.subsec_nanos()
    ))
}

fn etag_matches(if_none_match: &str, etag: &str) -> bool {
    let trimmed = if_none_match.trim();
    if trimmed == "*" {
        return true;
    }
    let normalized_target = etag.trim().trim_start_matches("W/");
    trimmed
        .split(',')
        .any(|candidate| candidate.trim().trim_start_matches("W/") == normalized_target)
}

fn safe_join(root: &Path, uri_path: &str) -> Option<PathBuf> {
    let decoded = percent_decode(uri_path);
    let mut rel = PathBuf::new();
    for comp in Path::new(&decoded).components() {
        match comp {
            Component::Normal(part) => rel.push(part),
            Component::RootDir | Component::CurDir => {}
            Component::ParentDir | Component::Prefix(_) => return None,
        }
    }
    let candidate = root.join(rel);
    let canonical = std::fs::canonicalize(&candidate).ok()?;
    if canonical.starts_with(root) {
        Some(canonical)
    } else {
        None
    }
}

fn serve_dir_listing_fallback(root: &Path, uri: &Uri) -> Response {
    let Some(dir) = safe_join(root, uri.path()) else {
        return (StatusCode::NOT_FOUND, "Not Found").into_response();
    };
    if !dir.is_dir() {
        return (StatusCode::NOT_FOUND, "Not Found").into_response();
    }

    let Ok(read_dir) = std::fs::read_dir(&dir) else {
        return (StatusCode::FORBIDDEN, "Unable to read directory").into_response();
    };

    let mut entries: Vec<(String, bool)> = read_dir
        .filter_map(Result::ok)
        .map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_dir = entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false);
            (name, is_dir)
        })
        .collect();
    entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let base_path = uri.path().trim_end_matches('/');
    let display_path = if base_path.is_empty() { "/" } else { base_path };
    let mut items = String::new();
    if !base_path.is_empty() {
        let parent_href = match base_path.rsplit_once('/') {
            Some(("", _)) | None => "/".to_owned(),
            Some((parent, _)) => format!("{parent}/"),
        };
        items.push_str(&format!(r#"<li><a href="{}">../</a></li>"#, escape_html(&parent_href)));
    }
    for (name, is_dir) in entries {
        let suffix = if is_dir { "/" } else { "" };
        let encoded_name = percent_encode_segment(&name);
        let href = format!("{base_path}/{encoded_name}{suffix}");
        items.push_str(&format!(
            r#"<li><a href="{}">{}{}</a></li>"#,
            escape_html(&href),
            escape_html(&name),
            suffix
        ));
    }

    let html = format!(
        r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Index of {path}</title><style>body{{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;max-width:720px;margin:40px auto;padding:0 20px;color:#0f172a}}ul{{list-style:none;padding:0}}li{{padding:6px 0;border-bottom:1px solid #e2e8f0}}a{{color:#0f172a;text-decoration:none}}a:hover{{text-decoration:underline}}</style></head><body><h1>Index of {path}</h1><ul>{items}</ul></body></html>"#,
        path = escape_html(display_path),
    );
    Html(html).into_response()
}

fn percent_encode_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for byte in segment.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(*byte, b'-' | b'.' | b'_' | b'~') {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3])
            && let Ok(val) = u8::from_str_radix(hex_str, 16)
        {
            out.push(val);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn serves_spa_fallback_range_requests_etag_single_file_and_dir_listing() {
        let dir = std::env::temp_dir().join(format!("telpora-static-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("index.html"), "<html>spa-root</html>").unwrap();
        std::fs::write(dir.join("hello.txt"), "0123456789abcdef").unwrap();
        std::fs::write(dir.join("report #1.txt"), "hash-file").unwrap();
        std::fs::write(dir.join("sub").join("<img src=x>.txt"), "xss-safe").unwrap();

        // 1. SPA mode + Range requests + ETag / If-None-Match (304)
        let spa_server = start_static_server(StaticServerOptions {
            root: dir.clone(),
            spa: true,
            dir_listing: false,
        })
        .await
        .unwrap();

        let client = reqwest::Client::new();
        let spa_resp = client
            .get(format!("{}/deep/client/route", spa_server.local_url()))
            .send()
            .await
            .unwrap();
        assert_eq!(spa_resp.status(), StatusCode::OK);
        let spa_etag = spa_resp
            .headers()
            .get(ETAG)
            .expect("ETag header should be present")
            .to_str()
            .unwrap()
            .to_owned();
        assert_eq!(spa_resp.text().await.unwrap(), "<html>spa-root</html>");

        let not_modified = client
            .get(format!("{}/deep/client/route", spa_server.local_url()))
            .header(IF_NONE_MATCH, &spa_etag)
            .send()
            .await
            .unwrap();
        assert_eq!(not_modified.status(), StatusCode::NOT_MODIFIED);

        let range_resp = client
            .get(format!("{}/hello.txt", spa_server.local_url()))
            .header("range", "bytes=0-4")
            .send()
            .await
            .unwrap();
        assert_eq!(range_resp.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(range_resp.text().await.unwrap(), "01234");
        drop(spa_server);

        // 2. Single-file mode + ETag
        let file_server = start_static_server(StaticServerOptions {
            root: dir.join("hello.txt"),
            spa: false,
            dir_listing: false,
        })
        .await
        .unwrap();
        let file_resp = client.get(file_server.local_url()).send().await.unwrap();
        assert_eq!(file_resp.status(), StatusCode::OK);
        assert!(file_resp.headers().contains_key(ETAG));
        assert_eq!(file_resp.text().await.unwrap(), "0123456789abcdef");
        drop(file_server);

        // 3. Directory listing mode (without index.html), percent-encoding, XSS escaping & path traversal guard
        std::fs::remove_file(dir.join("index.html")).unwrap();
        let listing_server = start_static_server(StaticServerOptions {
            root: dir.clone(),
            spa: false,
            dir_listing: true,
        })
        .await
        .unwrap();

        let list_resp = client.get(listing_server.local_url()).send().await.unwrap();
        assert_eq!(list_resp.status(), StatusCode::OK);
        let body = list_resp.text().await.unwrap();
        assert!(body.contains("hello.txt"));
        assert!(body.contains("report%20%231.txt"));

        let sub_resp = client
            .get(format!("{}/sub", listing_server.local_url()))
            .send()
            .await
            .unwrap();
        assert_eq!(sub_resp.status(), StatusCode::OK);
        let sub_body = sub_resp.text().await.unwrap();
        assert!(sub_body.contains(r#"href="/""#));
        assert!(sub_body.contains("&lt;img src=x&gt;.txt"));
        assert!(!sub_body.contains("<img src=x>"));

        let traversal = client
            .get(format!("{}/%2e%2e/etc/passwd", listing_server.local_url()))
            .send()
            .await
            .unwrap();
        assert_eq!(traversal.status(), StatusCode::NOT_FOUND);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
