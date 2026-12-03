use app::actions::{tokens, workspaces};
use app::models::{Plan, User, VALID_SCOPES, WebhookInboxDelivery};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::ToSpan;

#[laravel::test]
async fn desktop_bearer_api_crud_scopes_quotas_and_cross_tenant_404_isolation_work(
    app: Application,
) -> laravel::Result<()> {
    let alice = User::factory().create().await?;
    let bob = User::factory().create().await?;

    let mut alice_ws = workspaces::create_personal_workspace(&alice).await?;
    let bob_ws = workspaces::create_personal_workspace(&bob).await?;

    let plan = Plan::default_plan().await?;
    update!(alice_ws {
        plan_id: plan.id,
        limit_overrides: Some(json!({
            "max_reserved_subdomains": 10,
            "max_custom_domains": 5,
            "max_static_tcp_ports": 1,
            "allow_tcp": true,
            "allow_webhook_inbox": true
        })),
    })
    .await?;

    let all_scopes: Vec<String> = VALID_SCOPES.iter().map(|s| (*s).to_owned()).collect();
    let alice_token = tokens::issue(&alice_ws, &alice, "Desktop", &all_scopes, None, None).await?;
    let narrow_token = tokens::issue(
        &alice_ws,
        &alice,
        "HTTP Only Token",
        &["tunnel:http".to_owned()],
        None,
        None,
    )
    .await?;
    let bob_token = tokens::issue(&bob_ws, &bob, "Bob Desktop", &all_scopes, None, None).await?;

    let alice_auth = format!("Bearer {}", alice_token.plaintext);
    let narrow_auth = format!("Bearer {}", narrow_token.plaintext);
    let bob_auth = format!("Bearer {}", bob_token.plaintext);

    // 1. Unauthenticated fails with 401.
    app.get("/api/v1/usage").await.assert_status(401);

    // 2. Usage works for Alice.
    let usage = app.get("/api/v1/usage").header("authorization", &alice_auth).await;
    usage.assert_ok();
    assert_eq!(usage.json()["workspace"]["id"].as_i64(), Some(alice_ws.id));

    // 3. Reserved subdomains CRUD + toggle inbox + cross-tenant 404.
    let created_sub = app
        .post("/api/v1/subdomains")
        .header("authorization", &alice_auth)
        .json(json!({ "subdomain": "desktop-test-sub" }))
        .await;
    created_sub.assert_status(201);
    let sub_id = created_sub.json()["subdomain"]["id"].as_i64().expect("subdomain id");

    app.patch(format!("/api/v1/subdomains/{sub_id}/inbox"))
        .header("authorization", &alice_auth)
        .json(json!({ "inbox_enabled": true }))
        .await
        .assert_ok();

    app.delete(format!("/api/v1/subdomains/{sub_id}"))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();

    // 4. Custom domains CRUD (GET/POST/PATCH/verify/DELETE) + cross-tenant 404.
    let created_dom = app
        .post("/api/v1/domains")
        .header("authorization", &alice_auth)
        .json(json!({ "domain": "hooks.desktop-test.example" }))
        .await;
    created_dom.assert_status(201);
    let dom_id = created_dom.json()["domain"]["id"].as_i64().expect("domain id");

    let dom_list = app.get("/api/v1/domains").header("authorization", &alice_auth).await;
    dom_list.assert_ok();
    assert!(
        serde_json::to_string(&dom_list.json())
            .unwrap()
            .contains("hooks.desktop-test.example")
    );

    app.patch(format!("/api/v1/domains/{dom_id}"))
        .header("authorization", &alice_auth)
        .json(json!({ "error_page_html": "<h1>Offline</h1>" }))
        .await
        .assert_ok();

    app.post(format!("/api/v1/domains/{dom_id}/verify"))
        .header("authorization", &alice_auth)
        .await
        .assert_ok();

    app.delete(format!("/api/v1/domains/{dom_id}"))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();

    app.delete(format!("/api/v1/domains/{dom_id}"))
        .header("authorization", &alice_auth)
        .await
        .assert_status(204);

    // 5. Cloud Webhook Inbox: narrow-scope 403, GET detail (body_utf8 + body_base64 + headers), replay, replay-all, DELETE, cross-tenant 404.
    let delivery = create!(WebhookInboxDelivery {
        id: Uuid::new_v4(),
        workspace_id: alice_ws.id,
        reserved_subdomain_id: sub_id,
        method: "POST",
        path: "/webhooks/stripe",
        query_string: Some("live=1".to_owned()),
        headers: json!([["content-type", "application/json"], ["stripe-signature", "t=1,v1=abc"]]),
        body: b"{\"type\":\"invoice.paid\"}".to_vec(),
        body_size: 23,
        source_ip: "203.0.113.10",
        status: "queued",
        replay_attempts: 0,
        last_replayed_at: None,
        last_response_status: None,
        received_at: laravel::now(),
        expires_at: laravel::now() + 24.hours(),
    })
    .await?;

    // Narrow token lacking inbox:read is rejected with 403.
    app.get("/api/v1/webhook-inbox")
        .header("authorization", &narrow_auth)
        .await
        .assert_status(403);

    app.get("/api/v1/webhook-inbox")
        .header("authorization", &alice_auth)
        .await
        .assert_ok();

    let detail = app
        .get(format!("/api/v1/webhook-inbox/{}", delivery.id))
        .header("authorization", &alice_auth)
        .await;
    detail.assert_ok();
    let detail_json = detail.json();
    assert_eq!(
        detail_json["delivery"]["body_utf8"].as_str(),
        Some("{\"type\":\"invoice.paid\"}")
    );
    assert!(
        detail_json["delivery"]["body_base64"]
            .as_str()
            .is_some_and(|s| !s.is_empty())
    );
    assert_eq!(detail_json["delivery"]["headers"][0][0].as_str(), Some("content-type"));

    // Cross-tenant GET & DELETE return 404.
    app.get(format!("/api/v1/webhook-inbox/{}", delivery.id))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();

    // Narrow token lacking inbox:replay is rejected on replay/delete.
    app.post(format!("/api/v1/webhook-inbox/{}/replay", delivery.id))
        .header("authorization", &narrow_auth)
        .await
        .assert_status(403);

    app.post(format!("/api/v1/webhook-inbox/{}/replay", delivery.id))
        .header("authorization", &alice_auth)
        .await
        .assert_ok();

    app.post("/api/v1/webhook-inbox/replay-all")
        .header("authorization", &alice_auth)
        .json(json!({ "reserved_subdomain_id": sub_id }))
        .await
        .assert_ok();

    app.delete(format!("/api/v1/webhook-inbox/{}", delivery.id))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();

    app.delete(format!("/api/v1/webhook-inbox/{}", delivery.id))
        .header("authorization", &alice_auth)
        .await
        .assert_status(204);

    // 6. Alert channels: validation 422, CRUD, secret non-leakage, PATCH toggle, POST test, cross-tenant 404.
    app.post("/api/v1/alerts")
        .header("authorization", &alice_auth)
        .json(json!({
            "name": "",
            "channel_type": "webhook",
            "webhook_url": "not-a-url",
            "events": ["tunnel.disconnected"]
        }))
        .await
        .assert_status(422);

    let created_alert = app
        .post("/api/v1/alerts")
        .header("authorization", &alice_auth)
        .json(json!({
            "name": "Desktop Webhook",
            "channel_type": "email",
            "email": "ops@desktop-test.example",
            "events": ["tunnel.disconnected"]
        }))
        .await;
    created_alert.assert_status(201);
    let alert_id = created_alert.json()["channel"]["id"].as_i64().expect("alert id");

    let list_alerts = app.get("/api/v1/alerts").header("authorization", &alice_auth).await;
    list_alerts.assert_ok();
    let alerts_text = serde_json::to_string(&list_alerts.json()).unwrap();
    assert!(!alerts_text.contains("config_encrypted"));

    app.patch(format!("/api/v1/alerts/{alert_id}"))
        .header("authorization", &alice_auth)
        .json(json!({ "is_enabled": false }))
        .await
        .assert_ok();

    app.post(format!("/api/v1/alerts/{alert_id}/test"))
        .header("authorization", &alice_auth)
        .await
        .assert_ok();

    app.delete(format!("/api/v1/alerts/{alert_id}"))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();

    // 7. Scoped API Tokens: privilege-escalation 403, mint, GET list without token_hash, DELETE + cross-tenant 404.
    app.post("/api/v1/tokens")
        .header("authorization", &narrow_auth)
        .json(json!({ "name": "Escalated", "scopes": ["tunnel:http", "inbox:replay"] }))
        .await
        .assert_status(403);

    let minted = app
        .post("/api/v1/tokens")
        .header("authorization", &alice_auth)
        .json(json!({ "name": "CI Token", "scopes": ["tunnel:http"] }))
        .await;
    minted.assert_status(201);
    let minted_json = minted.json();
    assert!(
        minted_json["plain_token"]
            .as_str()
            .unwrap_or("")
            .starts_with("tlp_live_")
    );
    let minted_id = minted_json["token"]["id"].as_i64().expect("token id");

    let list_tokens = app.get("/api/v1/tokens").header("authorization", &alice_auth).await;
    list_tokens.assert_ok();
    let tokens_str = serde_json::to_string(&list_tokens.json()).unwrap();
    assert!(!tokens_str.contains("token_hash"));

    app.delete(format!("/api/v1/tokens/{minted_id}"))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();

    app.delete(format!("/api/v1/tokens/{minted_id}"))
        .header("authorization", &alice_auth)
        .await
        .assert_status(204);

    // 8. Static TCP ports: narrow-scope 403, allocate, quota 422 on 2nd port, cross-tenant 404, DELETE.
    app.post("/api/v1/tcp-ports")
        .header("authorization", &narrow_auth)
        .json(json!({ "label": "Blocked" }))
        .await
        .assert_status(403);

    let tcp_resp = app
        .post("/api/v1/tcp-ports")
        .header("authorization", &alice_auth)
        .json(json!({ "label": "Postgres Dev" }))
        .await;
    tcp_resp.assert_status(201);
    let tcp_id = tcp_resp.json()["port"]["id"].as_i64().expect("tcp port id");

    // Quota limit is 1 -> second allocation fails with 422.
    app.post("/api/v1/tcp-ports")
        .header("authorization", &alice_auth)
        .json(json!({ "label": "Second Blocked By Quota" }))
        .await
        .assert_status(422);

    app.delete(format!("/api/v1/tcp-ports/{tcp_id}"))
        .header("authorization", &bob_auth)
        .await
        .assert_not_found();
    app.delete(format!("/api/v1/tcp-ports/{tcp_id}"))
        .header("authorization", &alice_auth)
        .await
        .assert_status(204);

    // Clean up subdomain & alert.
    app.delete(format!("/api/v1/subdomains/{sub_id}"))
        .header("authorization", &alice_auth)
        .await
        .assert_status(204);
    app.delete(format!("/api/v1/alerts/{alert_id}"))
        .header("authorization", &alice_auth)
        .await
        .assert_status(204);

    Ok(())
}
