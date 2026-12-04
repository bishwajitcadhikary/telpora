use std::sync::{Arc, Mutex};

use app::actions::{tokens, tunnels, webhook_inbox, workspaces};
use app::config::Telpora;
use app::jobs::replay_inbox_webhooks::ReplayInboxWebhooks;
use app::models::{ReservedSubdomain, User, WebhookInboxDelivery};
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use laravel::time::ToSpan;
use telpora_edge::AuthSessionRequest;
use telpora_protocol::control::TunnelSpec;
use telpora_protocol::policy::EdgePolicyConfig;

#[laravel::test]
async fn webhook_inbox_enforces_plan_gating_captures_five_webhooks_replays_in_order_and_prunes(
    app: Application,
) -> laravel::Result<()> {
    let queue = laravel::queue::fake();
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (mut ws, _) = workspaces::active_workspace_for(&owner).await?;
    let secret = Telpora::current().edge_secret;

    // Allow reserved subdomains, but keep allow_webhook_inbox = false first.
    update!(ws {
        limit_overrides: Some(json!({
            "max_reserved_subdomains": 2,
            "allow_custom_subdomains": true,
            "allow_webhook_inbox": false
        })),
    })
    .await?;

    let reserved = create!(ReservedSubdomain {
        workspace_id: ws.id,
        subdomain: "stripe-hook".to_owned(),
        custom_domain_id: None,
        webhook_inbox_enabled: false,
    })
    .await?;

    // 1. Free/disabled plan cannot toggle Inbox on.
    app.patch(format!("/subdomains/{}/inbox", reserved.id))
        .acting_as(&owner)
        .await
        .assert_invalid(&["webhook_inbox_enabled"]);

    // Offline capture returns 404 when not enabled.
    app.post("/internal/v1/inbox/capture")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "host": "stripe-hook.telpora.localhost",
            "method": "POST",
            "path": "/webhooks/stripe",
            "query_string": null,
            "headers": [["content-type", "application/json"]],
            "body": b"{\"seq\":0}".to_vec(),
            "source_ip": "54.187.174.169"
        }))
        .await
        .assert_not_found();

    // 2. Upgrade plan override to allow_webhook_inbox = true and toggle on.
    update!(ws {
        limit_overrides: Some(json!({
            "max_reserved_subdomains": 2,
            "allow_custom_subdomains": true,
            "allow_webhook_inbox": true,
            "inbox_retention_hours": 72,
            "max_payload_bytes": 64
        })),
    })
    .await?;

    // Cross-tenant toggle returns 404.
    app.patch(format!("/subdomains/{}/inbox", reserved.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    app.patch(format!("/subdomains/{}/inbox", reserved.id))
        .acting_as(&owner)
        .await
        .assert_redirect_to("/subdomains");

    // Oversized payload is rejected with 413 Payload Too Large.
    app.post("/internal/v1/inbox/capture")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "host": "stripe-hook.telpora.localhost",
            "method": "POST",
            "path": "/webhooks/stripe",
            "query_string": null,
            "headers": [["content-type", "application/json"]],
            "body": vec![b'x'; 128],
            "source_ip": "54.187.174.169"
        }))
        .await
        .assert_status(413);

    // 3. Send 5 Stripe webhooks while offline -> all 5 return 202 Accepted.
    let mut delivery_ids = Vec::new();
    for seq in 1..=5 {
        let resp = app
            .post("/internal/v1/inbox/capture")
            .header("x-telpora-internal-secret", &secret)
            .json(json!({
                "host": "stripe-hook.telpora.localhost",
                "method": "POST",
                "path": "/webhooks/stripe",
                "query_string": format!("seq={seq}"),
                "headers": [
                    ["content-type", "application/json"],
                    ["stripe-signature", "t=123,v1=abc"]
                ],
                "body": format!("{{\"seq\":{seq}}}").into_bytes(),
                "source_ip": "54.187.174.169"
            }))
            .await;
        resp.assert_status(202);
        let json_body: serde_json::Value = serde_json::from_str(&resp.text()).unwrap();
        delivery_ids.push(json_body["delivery_id"].as_str().unwrap().to_owned());
    }

    // 4. Cross-tenant access to delivery returns 404.
    app.get(format!("/webhook-inbox/{}", delivery_ids[0]))
        .acting_as(&other)
        .await
        .assert_not_found();
    app.post(format!("/webhook-inbox/{}/replay", delivery_ids[0]))
        .acting_as(&other)
        .await
        .assert_not_found();
    app.delete(format!("/webhook-inbox/{}", delivery_ids[0]))
        .acting_as(&other)
        .await
        .assert_not_found();

    // Owner can view index & show pages.
    app.get("/webhook-inbox").acting_as(&owner).await.assert_ok();
    app.get(format!("/webhook-inbox/{}", delivery_ids[0]))
        .acting_as(&owner)
        .await
        .assert_ok();

    // 5a. Connecting with `replay_inbox: false` (--no-inbox-replay) skips auto-replay.
    let issued_token = tokens::issue(&ws, &owner, "cli-inbox-test", &["tunnel:http".to_owned()], None, None).await?;

    let no_replay_grant = tunnels::authenticate_session(AuthSessionRequest {
        bearer_token: issued_token.plaintext.clone(),
        client_version: "0.1.0".to_owned(),
        client_ip: "127.0.0.1".to_owned(),
        edge_node_id: "edge-test".to_owned(),
        region: "default".to_owned(),
        resume_session_id: None,
        tunnels: vec![TunnelSpec::Http {
            tunnel_key: "primary".to_owned(),
            subdomain: Some("stripe-hook".to_owned()),
            custom_domain: None,
            local_target: "127.0.0.1:3000".to_owned(),
            path_routes: Vec::new(),
            policy: EdgePolicyConfig::default(),
            replay_inbox: false,
        }],
    })
    .await
    .expect("session with replay_inbox=false should authenticate");
    assert!(no_replay_grant.inbox_replays.is_empty());
    queue.assert_nothing_pushed();

    // Mark the no-replay session disconnected so we can reconnect with replay_inbox: true.
    tunnels::report_session_closed(telpora_edge::SessionDisconnectReport {
        session_id: no_replay_grant.session_id,
        bytes_in: 0,
        bytes_out: 0,
        request_count: 0,
        reason: "client_closed".to_owned(),
    })
    .await?;

    // 5b. Reconnecting CLI with `replay_inbox: true` dispatches ReplayInboxWebhooks and returns inbox_replays.
    let grant = tunnels::authenticate_session(AuthSessionRequest {
        bearer_token: issued_token.plaintext,
        client_version: "0.1.0".to_owned(),
        client_ip: "127.0.0.1".to_owned(),
        edge_node_id: "edge-test".to_owned(),
        region: "default".to_owned(),
        resume_session_id: None,
        tunnels: vec![TunnelSpec::Http {
            tunnel_key: "primary".to_owned(),
            subdomain: Some("stripe-hook".to_owned()),
            custom_domain: None,
            local_target: "127.0.0.1:3000".to_owned(),
            path_routes: Vec::new(),
            policy: EdgePolicyConfig::default(),
            replay_inbox: true,
        }],
    })
    .await
    .expect("session should authenticate");

    assert_eq!(grant.inbox_replays, vec![("primary".to_owned(), 5)]);
    queue.assert_pushed::<ReplayInboxWebhooks>();

    // 6. Execute ordered replay against a mock edge receiver and verify exact arrival order.
    let received_order: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let order_clone = Arc::clone(&received_order);
    let mock_edge = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mock_edge_addr = mock_edge.local_addr().unwrap();
    tokio::spawn(async move {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        while let Ok((mut sock, _)) = mock_edge.accept().await {
            let order = Arc::clone(&order_clone);
            tokio::spawn(async move {
                let mut buf = vec![0_u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let text = String::from_utf8_lossy(&buf[..n]).into_owned();
                if let Some((_, body)) = text.split_once("\r\n\r\n") {
                    order.lock().unwrap().push(body.to_owned());
                }
                let _ = sock
                    .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
                    .await;
            });
        }
    });

    let replayed =
        webhook_inbox::replay_all_queued_for_subdomain(reserved.id, Some(&format!("http://{mock_edge_addr}"))).await?;
    assert_eq!(replayed.len(), 5);
    for item in &replayed {
        assert_eq!(item.status, "replayed");
        assert_eq!(item.last_response_status, Some(200));
        assert_eq!(item.replay_attempts, 1);
    }
    assert_eq!(
        *received_order.lock().unwrap(),
        vec![
            r#"{"seq":1}"#,
            r#"{"seq":2}"#,
            r#"{"seq":3}"#,
            r#"{"seq":4}"#,
            r#"{"seq":5}"#,
        ]
    );

    // 7. Expiration pruning deletes expired rows and preserves non-expired rows.
    let mut first = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::reserved_subdomain_id.eq(reserved.id))
        .first()
        .await?
        .unwrap();
    update!(first {
        expires_at: laravel::now() - 1.hour(),
    })
    .await?;

    let pruned = webhook_inbox::prune_expired_deliveries().await?;
    assert_eq!(pruned, 1);
    let remaining = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::reserved_subdomain_id.eq(reserved.id))
        .count()
        .await?;
    assert_eq!(remaining, 4);

    // 8. Owner can filter by status/subdomain and delete a delivery.
    app.get(format!("/webhook-inbox?status=replayed&subdomain_id={}", reserved.id))
        .acting_as(&owner)
        .await
        .assert_ok();

    let to_delete = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::reserved_subdomain_id.eq(reserved.id))
        .first()
        .await?
        .unwrap();
    app.delete(format!("/webhook-inbox/{}", to_delete.id))
        .acting_as(&owner)
        .await
        .assert_redirect_to("/webhook-inbox");

    let after_delete = WebhookInboxDelivery::query()
        .filter(WebhookInboxDelivery::reserved_subdomain_id.eq(reserved.id))
        .count()
        .await?;
    assert_eq!(after_delete, 3);

    Ok(())
}
