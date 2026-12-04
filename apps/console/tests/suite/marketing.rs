use app::mail::support_inquiry::SupportInquiryEmail;
use app::seeders::seed_plans;
use laravel::testing::prelude::*;
use serde_json::json;

#[laravel::test]
async fn public_marketing_pages_render_expected_inertia_components(app: Application) {
    seed_plans().await.expect("seed plans");

    let pages = [
        ("/features", "marketing/features"),
        ("/download", "marketing/download"),
        ("/pricing", "marketing/pricing"),
        ("/compare", "marketing/compare-index"),
        ("/compare/ngrok", "marketing/compare-show"),
        ("/compare/cloudflare-tunnel", "marketing/compare-show"),
        ("/use-cases", "marketing/use-cases-index"),
        ("/use-cases/webhooks", "marketing/use-cases-show"),
        ("/use-cases/ai-agents", "marketing/use-cases-show"),
        ("/security", "marketing/security"),
        ("/status", "marketing/status"),
        ("/blog", "marketing/blog-index"),
        ("/blog/yamux-over-websockets", "marketing/blog-show"),
        ("/changelog", "marketing/changelog"),
        ("/support", "marketing/support"),
        ("/docs", "docs/show"),
        ("/docs/getting-started/quickstart", "docs/show"),
        ("/docs/reference/cli", "docs/show"),
        ("/docs/reference/api", "docs/show"),
        ("/docs/self-hosting/deployment", "docs/show"),
        ("/about", "marketing/about"),
        ("/privacy", "marketing/legal"),
        ("/terms", "marketing/legal"),
        ("/license", "marketing/legal"),
    ];

    for (path, component) in pages {
        app.get(path).await.assert_ok().assert_inertia().component(component);
    }
}

#[laravel::test]
async fn pricing_page_exposes_live_database_plans(app: Application) {
    seed_plans().await.expect("seed plans");

    app.get("/pricing")
        .await
        .assert_ok()
        .assert_inertia()
        .component("marketing/pricing")
        .has("plans");
}

#[laravel::test]
async fn status_page_reports_live_core_and_region_health(app: Application) {
    app.get("/status")
        .await
        .assert_ok()
        .assert_inertia()
        .component("marketing/status")
        .equals("coreStatus", "operational")
        .has("regions");
}

#[laravel::test]
async fn unknown_marketing_and_docs_slugs_return_404(app: Application) {
    for path in [
        "/docs/unknown/page",
        "/compare/not-a-competitor",
        "/blog/does-not-exist",
        "/use-cases/unknown-flow",
    ] {
        app.get(path)
            .await
            .assert_not_found()
            .assert_inertia()
            .component("error")
            .equals("error.status", 404);
    }
}

#[laravel::test]
async fn support_contact_form_validates_and_dispatches_mail(app: Application) {
    let mail = laravel::mail::fake();

    // Invalid input rejected with 422 validation errors on JSON request
    app.post("/support/contact")
        .json(json!({
            "name": "",
            "email": "not-an-email",
            "topic": "Technical Troubleshooting",
            "message": "short"
        }))
        .await
        .assert_unprocessable();

    assert_eq!(mail.sent::<SupportInquiryEmail>().len(), 0);

    // Honeypot submission silently redirects without dispatching mail
    app.post("/support/contact")
        .json(json!({
            "name": "Bot",
            "email": "bot@spam.example",
            "topic": "Technical Troubleshooting",
            "message": "Automated spam payload that should not trigger SMTP.",
            "website": "https://spam.example"
        }))
        .await
        .assert_redirect_to("/support");

    assert_eq!(mail.sent::<SupportInquiryEmail>().len(), 0);

    // Valid input dispatches SupportInquiryEmail
    app.post("/support/contact")
        .json(json!({
            "name": "Bishwajit",
            "email": "dev@frolax.agency",
            "topic": "Self-Hosting & Enterprise",
            "message": "We would like to run Telpora with SMTP and multi-region edges."
        }))
        .await
        .assert_redirect_to("/support");

    assert_eq!(mail.sent::<SupportInquiryEmail>().len(), 1);
}

#[laravel::test]
async fn sitemap_xml_and_robots_txt_are_served(app: Application) {
    let sitemap = app.get("/sitemap.xml").await.assert_ok().text();
    assert!(sitemap.contains("<urlset"));
    assert!(sitemap.contains("/docs/getting-started/quickstart"));
    assert!(sitemap.contains("/compare/ngrok"));
    assert!(sitemap.contains("/pricing"));

    let robots = app.get("/robots.txt").await.assert_ok().text();
    assert!(robots.contains("Disallow: /dashboard"));
    assert!(!robots.contains("/admin"));
    assert!(!robots.contains("/internal"));
    assert!(robots.contains("Sitemap:"));
}
