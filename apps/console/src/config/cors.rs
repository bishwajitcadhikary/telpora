use laravel::config;
use laravel::config::cors::{Allowed, Cors};
use laravel::http::header::HeaderName;
use laravel::http::{HeaderValue, Method};
use laravel::time::ToSpan;

#[config::section]
fn cors() -> Cors {
    let mut raw_origins = vec![
        "tauri://localhost".to_owned(),
        "http://tauri.localhost".to_owned(),
        "https://tauri.localhost".to_owned(),
    ];

    if let Ok(app_url) = std::env::var("APP_URL") {
        let trimmed = app_url.trim().trim_end_matches('/').to_owned();
        if !trimmed.is_empty() {
            raw_origins.push(trimmed);
        }
    }

    if std::env::var("APP_ENV").unwrap_or_default() != "production" {
        raw_origins.push("http://127.0.0.1:1420".to_owned());
        raw_origins.push("http://localhost:1420".to_owned());
        raw_origins.push("http://127.0.0.1:8000".to_owned());
        raw_origins.push("http://localhost:8000".to_owned());
    }

    let origins: Vec<HeaderValue> = raw_origins
        .into_iter()
        .filter_map(|o| HeaderValue::from_str(&o).ok())
        .collect();

    Cors {
        paths: vec!["api/*".to_owned()],
        methods: Allowed::Only(vec![
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ]),
        origins: Allowed::Only(origins),
        origin_patterns: Vec::new(),
        headers: Allowed::Only(vec![
            HeaderName::from_static("authorization"),
            HeaderName::from_static("content-type"),
            HeaderName::from_static("accept"),
            HeaderName::from_static("x-requested-with"),
        ]),
        exposed_headers: Vec::new(),
        max_age: Some(600.seconds().into()),
        credentials: false,
    }
}
