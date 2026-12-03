use axum::Router;
use axum::http::{StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use rust_embed::RustEmbed;

#[derive(RustEmbed)]
#[folder = "../inspector/dist"]
pub struct InspectorAssets;

pub fn spa_fallback_router() -> Router {
    Router::new().fallback(serve_embedded_spa)
}

pub async fn serve_embedded_spa(uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    let asset_path = if raw_path.is_empty() { "index.html" } else { raw_path };

    if let Some(file) = InspectorAssets::get(asset_path) {
        let mime = mime_guess::from_path(asset_path).first_or_octet_stream();
        return ([(header::CONTENT_TYPE, mime.as_ref())], file.data).into_response();
    }

    if !asset_path.contains('.')
        && let Some(index) = InspectorAssets::get("index.html")
    {
        return ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], index.data).into_response();
    }

    (StatusCode::NOT_FOUND, "Not Found").into_response()
}
