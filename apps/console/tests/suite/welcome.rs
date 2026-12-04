use laravel::testing::prelude::*;

#[laravel::test]
async fn the_welcome_page_renders_with_telpora_props(app: Application) {
    app.get("/")
        .await
        .assert_ok()
        .assert_inertia()
        .component("welcome")
        .equals("appHost", "telpora.localhost")
        .equals("tunnelDomain", "telpora.localhost")
        .equals("protocolVersion", telpora_protocol::PROTOCOL_VERSION);
}

#[laravel::test]
async fn missing_routes_render_the_lowercase_error_page(app: Application) {
    app.get("/nonexistent-phase-00-route")
        .await
        .assert_not_found()
        .assert_inertia()
        .component("error")
        .equals("error.status", 404);
}
