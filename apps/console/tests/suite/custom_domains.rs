use std::collections::HashMap;
use std::net::IpAddr;

use app::actions::domains::{DnsLookup, verify_domain_with_resolver};
use app::actions::{tokens, workspaces};
use app::config::Telpora;
use app::events::DomainDnsFailed;
use app::models::{CustomDomain, TunnelSession, User};
use async_trait::async_trait;
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[derive(Default)]
struct MockDnsLookup {
    txt: HashMap<String, Vec<String>>,
    cname: HashMap<String, Vec<String>>,
    ips: HashMap<String, Vec<IpAddr>>,
}

#[async_trait]
impl DnsLookup for MockDnsLookup {
    async fn lookup_txt(&self, host: &str) -> Result<Vec<String>, String> {
        Ok(self.txt.get(host).cloned().unwrap_or_default())
    }

    async fn lookup_cname(&self, host: &str) -> Result<Vec<String>, String> {
        Ok(self.cname.get(host).cloned().unwrap_or_default())
    }

    async fn lookup_ips(&self, host: &str) -> Result<Vec<IpAddr>, String> {
        Ok(self.ips.get(host).cloned().unwrap_or_default())
    }
}

#[laravel::test]
async fn custom_domains_enforce_quota_fqdn_validation_custom_404_and_tenant_isolation(
    app: Application,
) -> laravel::Result<()> {
    let queue = laravel::queue::fake();
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (mut owner_ws, _) = workspaces::active_workspace_for(&owner).await?;

    // Free plan (max_custom_domains = 0) rejects adding a domain.
    app.post("/domains")
        .acting_as(&owner)
        .json(json!({ "domain": "tunnels.acme.dev" }))
        .await
        .assert_invalid(&["domain"]);

    update!(owner_ws {
        limit_overrides: Some(json!({ "max_custom_domains": 1 })),
    })
    .await?;

    // Invalid FQDN & IP literals are rejected.
    app.post("/domains")
        .acting_as(&owner)
        .json(json!({ "domain": "127.0.0.1" }))
        .await
        .assert_invalid(&["domain"]);

    app.post("/domains")
        .acting_as(&owner)
        .json(json!({ "domain": "telpora.localhost" }))
        .await
        .assert_invalid(&["domain"]);

    // Adding a valid domain succeeds.
    app.post("/domains")
        .acting_as(&owner)
        .json(json!({ "domain": "tunnels.acme.dev" }))
        .await
        .assert_redirect_to("/domains");

    let domain = CustomDomain::query()
        .filter(CustomDomain::workspace_id.eq(owner_ws.id))
        .first()
        .await?
        .expect("custom domain should exist");
    assert_eq!(domain.domain, "tunnels.acme.dev");
    assert_eq!(domain.dns_status, "pending");
    assert!(domain.verification_token.starts_with("tlp-verify-"));
    queue.assert_pushed::<app::jobs::verify_domain_dns::VerifyDomainDns>();

    // Second domain hits max_custom_domains (1/1).
    app.post("/domains")
        .acting_as(&owner)
        .json(json!({ "domain": "second.acme.dev" }))
        .await
        .assert_invalid(&["domain"]);

    // Cross-tenant update, verify, and delete all return 404.
    app.patch(format!("/domains/{}", domain.id))
        .acting_as(&other)
        .json(json!({ "error_page_html": "<h1>hacked</h1>" }))
        .await
        .assert_not_found();

    app.post(format!("/domains/{}/verify", domain.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    app.delete(format!("/domains/{}", domain.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    // Owner updates custom 404 HTML (scripts stripped) and views /domains.
    app.patch(format!("/domains/{}", domain.id))
        .acting_as(&owner)
        .json(json!({
            "error_page_html": "<h1>%%subdomain%% offline</h1><script>alert(1)</script>"
        }))
        .await
        .assert_redirect_to("/domains");

    let reloaded = CustomDomain::find_or_fail(domain.id).await?;
    let html = reloaded.error_page_html.as_deref().unwrap_or("");
    assert!(html.contains("%%subdomain%% offline"));
    assert!(!html.contains("<script"));

    let page = app.get("/domains").acting_as(&owner).await.assert_ok().assert_inertia();
    page.component("domains/index");
    assert_eq!(page.prop("domains.0.domain"), Some(&json!("tunnels.acme.dev")));

    // Owner can delete domain.
    app.delete(format!("/domains/{}", domain.id))
        .acting_as(&owner)
        .await
        .assert_redirect_to("/domains");
    assert!(CustomDomain::find(domain.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn dns_verification_caddy_ask_and_custom_domain_handshake_work_end_to_end(
    app: Application,
) -> laravel::Result<()> {
    let secret = Telpora::current().edge_secret;
    let events = laravel::event::fake();

    let owner = User::factory().create().await?;
    let (mut owner_ws, _) = workspaces::active_workspace_for(&owner).await?;
    update!(owner_ws {
        limit_overrides: Some(json!({
            "allow_custom_subdomains": true,
            "max_custom_domains": 3,
        })),
    })
    .await?;

    let token = tokens::issue(&owner_ws, &owner, "Domain CLI", &["tunnel:http".to_owned()], None, None).await?;

    let domain = create!(CustomDomain {
        workspace_id: owner_ws.id,
        domain: "mybrand.example.com",
        verification_token: "tlp-verify-abc123",
        dns_status: "pending",
        error_page_html: Some("<h1>%%subdomain%% on mybrand is offline</h1>".to_owned()),
    })
    .await?;

    // 1. Unverified custom domain is rejected by tunnel handshake & Caddy ask endpoint.
    let unverified_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "default",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "demo",
                "custom_domain": "mybrand.example.com",
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(unverified_reject["code"], "custom_domain_unverified");

    // External (non-loopback) request without secret -> 403 Forbidden.
    app.get("/internal/can-issue-certificate?domain=mybrand.example.com")
        .with_ip([203, 0, 113, 5])
        .await
        .assert_forbidden();

    // With secret, unverified custom domain -> 404.
    app.get("/internal/can-issue-certificate?domain=mybrand.example.com")
        .header("x-telpora-internal-secret", secret.as_str())
        .await
        .assert_not_found();

    // Platform app host -> 200 OK.
    app.get("/internal/can-issue-certificate?domain=telpora.localhost")
        .header("x-telpora-internal-secret", secret.as_str())
        .await
        .assert_ok();

    // 2. TXT mismatch transitions pending -> failed.
    let bad_dns = MockDnsLookup {
        txt: HashMap::from([(
            "_telpora-verify.mybrand.example.com".to_owned(),
            vec!["wrong-token".to_owned()],
        )]),
        cname: HashMap::from([("mybrand.example.com".to_owned(), vec!["telpora.localhost".to_owned()])]),
        ..Default::default()
    };
    let failed = verify_domain_with_resolver(domain, &bad_dns).await?;
    assert_eq!(failed.dns_status, "failed");
    assert!(failed.dns_failure_reason.is_some());

    // 3. Matching TXT + CNAME transitions failed -> verified.
    let good_dns = MockDnsLookup {
        txt: HashMap::from([(
            "_telpora-verify.mybrand.example.com".to_owned(),
            vec!["tlp-verify-abc123".to_owned()],
        )]),
        cname: HashMap::from([("mybrand.example.com".to_owned(), vec!["telpora.localhost".to_owned()])]),
        ..Default::default()
    };
    let verified = verify_domain_with_resolver(failed, &good_dns).await?;
    assert_eq!(verified.dns_status, "verified");
    assert!(verified.verified_at.is_some());

    // Verified custom domain -> Caddy ask returns 200 OK.
    app.get("/internal/can-issue-certificate?domain=mybrand.example.com")
        .header("x-telpora-internal-secret", secret.as_str())
        .await
        .assert_ok();

    // Custom offline error page endpoint substitutes %%subdomain%%.
    let err_page: serde_json::Value = app
        .get("/internal/v1/domains/error-page?host=demo.mybrand.example.com")
        .header("x-telpora-internal-secret", secret.as_str())
        .await
        .assert_ok()
        .json();
    assert_eq!(err_page["html"], "<h1>demo on mybrand is offline</h1>");

    // Verified custom domain succeeds on tunnel handshake and records custom_domain_id.
    let grant: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "default",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "demo",
                "custom_domain": "mybrand.example.com",
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_ok()
        .json();
    assert_eq!(grant["tunnels"][0]["domain"], "mybrand.example.com");
    let session_uuid = laravel::str::Uuid::parse_str(grant["session_id"].as_str().unwrap()).unwrap();
    let stored = TunnelSession::find_or_fail(session_uuid).await?;
    assert_eq!(stored.custom_domain_id, Some(verified.id));

    // Active subdomain under verified custom domain -> Caddy ask returns 200 OK.
    app.get("/internal/can-issue-certificate?domain=demo.mybrand.example.com")
        .header("x-telpora-internal-secret", secret.as_str())
        .await
        .assert_ok();

    // 4. Breaking DNS on a previously verified domain dispatches DomainDnsFailed.
    let broken_dns = MockDnsLookup::default();
    let degraded = verify_domain_with_resolver(verified, &broken_dns).await?;
    assert_eq!(degraded.dns_status, "failed");
    events.assert_dispatched::<DomainDnsFailed>();

    // 5. Explicit wrong CNAME still fails even if resolved IPs happen to match.
    let shared_ip: IpAddr = "104.21.47.184".parse().unwrap();
    let wrong_cname_dns = MockDnsLookup {
        txt: HashMap::from([(
            "_telpora-verify.mybrand.example.com".to_owned(),
            vec!["tlp-verify-abc123".to_owned()],
        )]),
        cname: HashMap::from([("mybrand.example.com".to_owned(), vec!["other.example.com".to_owned()])]),
        ips: HashMap::from([
            ("mybrand.example.com".to_owned(), vec![shared_ip]),
            ("telpora.localhost".to_owned(), vec![shared_ip]),
        ]),
    };
    let wrong_cname = verify_domain_with_resolver(degraded, &wrong_cname_dns).await?;
    assert_eq!(wrong_cname.dns_status, "failed");

    // 6. Flattened CNAME (empty CNAME + matching A/AAAA IPs + valid TXT) verifies.
    let flattened_dns = MockDnsLookup {
        txt: HashMap::from([(
            "_telpora-verify.mybrand.example.com".to_owned(),
            vec!["tlp-verify-abc123".to_owned()],
        )]),
        cname: HashMap::new(),
        ips: HashMap::from([
            ("mybrand.example.com".to_owned(), vec![shared_ip]),
            ("telpora.localhost".to_owned(), vec![shared_ip]),
        ]),
    };
    let flattened_verified = verify_domain_with_resolver(wrong_cname, &flattened_dns).await?;
    assert_eq!(flattened_verified.dns_status, "verified");

    Ok(())
}
