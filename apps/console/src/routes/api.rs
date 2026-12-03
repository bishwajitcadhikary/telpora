use laravel::http::middleware::Throttle;
use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::api;

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));

    route
        .post("/v1/auth/device/code", api::device_auth::create_code)
        .middleware(Throttle::per_minute(15).bucket("device-code"));
    route
        .post("/v1/auth/device/poll", api::device_auth::poll)
        .middleware(Throttle::per_minute(30).bucket("device-poll"));
    route.get("/v1/whoami", api::whoami::show);
    route
        .get("/v1/regions", api::regions::index)
        .middleware(Throttle::per_minute(120).bucket("api-regions"));
    route
        .get("/v1/client/latest", api::client_latest::show)
        .middleware(Throttle::per_minute(120).bucket("api-client-latest"));
    route
        .get("/v1/announcements", api::announcements::index)
        .middleware(Throttle::per_minute(120).bucket("api-announcements"));

    route.get("/v1/usage", api::desktop_resources::usage);
    route.get("/v1/tunnels", api::desktop_resources::list_tunnels);
    route.delete(
        "/v1/tunnels/{tunnel_session}",
        api::desktop_resources::disconnect_tunnel,
    );

    route.get("/v1/subdomains", api::desktop_resources::list_subdomains);
    route.post("/v1/subdomains", api::desktop_resources::create_subdomain);
    route.patch(
        "/v1/subdomains/{reserved_subdomain}/inbox",
        api::desktop_resources::toggle_subdomain_inbox,
    );
    route.delete(
        "/v1/subdomains/{reserved_subdomain}",
        api::desktop_resources::delete_subdomain,
    );

    route.get("/v1/domains", api::desktop_resources::list_domains);
    route.post("/v1/domains", api::desktop_resources::create_domain);
    route.patch("/v1/domains/{custom_domain}", api::desktop_resources::update_domain);
    route.post(
        "/v1/domains/{custom_domain}/verify",
        api::desktop_resources::verify_domain,
    );
    route.delete("/v1/domains/{custom_domain}", api::desktop_resources::delete_domain);

    route.get("/v1/tcp-ports", api::desktop_resources::list_tcp_ports);
    route.post("/v1/tcp-ports", api::desktop_resources::allocate_tcp_port);
    route.delete(
        "/v1/tcp-ports/{reserved_tcp_port}",
        api::desktop_resources::delete_tcp_port,
    );

    route.get("/v1/webhook-inbox", api::desktop_resources::list_inbox);
    route.post("/v1/webhook-inbox/replay-all", api::desktop_resources::replay_all_inbox);
    route.get(
        "/v1/webhook-inbox/{webhook_inbox_delivery}",
        api::desktop_resources::get_inbox_delivery,
    );
    route.post(
        "/v1/webhook-inbox/{webhook_inbox_delivery}/replay",
        api::desktop_resources::replay_inbox_delivery,
    );
    route.delete(
        "/v1/webhook-inbox/{webhook_inbox_delivery}",
        api::desktop_resources::delete_inbox_delivery,
    );

    route.get("/v1/tokens", api::desktop_resources::list_tokens);
    route.post("/v1/tokens", api::desktop_resources::create_token);
    route.delete("/v1/tokens/{api_token}", api::desktop_resources::delete_token);

    route.get("/v1/alerts", api::desktop_resources::list_alerts);
    route.post("/v1/alerts", api::desktop_resources::create_alert);
    route.patch("/v1/alerts/{alert_channel}", api::desktop_resources::toggle_alert);
    route.post("/v1/alerts/{alert_channel}/test", api::desktop_resources::test_alert);
    route.delete("/v1/alerts/{alert_channel}", api::desktop_resources::delete_alert);
}
