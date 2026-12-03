use laravel::http::{Middleware, Next, Request, Response, StatusCode};
use laravel::prelude::*;

use crate::actions::tunnels;
use crate::http::handlers::internal;

#[derive(Clone, Copy)]
struct RequireInternalEdgeSecret;

impl Middleware for RequireInternalEdgeSecret {
    async fn handle(&self, request: Request, next: Next) -> laravel::Result<Response> {
        let provided = request.header("x-telpora-internal-secret");
        if !tunnels::verify_internal_secret(provided) {
            return Ok(StatusCode::UNAUTHORIZED.into_response());
        }

        Ok(next.run(request).await)
    }
}

pub fn routes(route: &mut Router) {
    route.get("/internal/can-issue-certificate", internal::certificates::can_issue);

    route
        .prefix("/internal/v1")
        .middleware(RequireInternalEdgeSecret)
        .group(|internal_routes| {
            internal_routes.post("/sessions/authenticate", internal::edge_sessions::authenticate);
            internal_routes.post("/sessions/{id}/disconnect", internal::edge_sessions::disconnect);
            internal_routes.post("/usage/flush", internal::edge_sessions::flush_usage);
            internal_routes.get("/domains/error-page", internal::certificates::offline_error_page);
            internal_routes.post("/edge-otp/send", internal::edge_security::send_otp);
            internal_routes.post("/edge-otp/verify", internal::edge_security::verify_otp);
            internal_routes.get("/ip-presets/{slug}", internal::edge_security::show_ip_preset);
            internal_routes
                .post("/inbox/capture", internal::webhook_inbox::capture)
                .middleware(laravel::http::middleware::LimitBody::bytes(16 * 1024 * 1024));
        });
}
