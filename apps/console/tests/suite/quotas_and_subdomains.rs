use app::actions::{tokens, workspaces};
use app::config::Telpora;
use app::models::{AppSetting, ReservedSubdomain, User, Workspace};
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[laravel::test]
async fn reserved_subdomains_enforce_plan_limits_validation_blocklist_and_tenant_isolation(
    app: Application,
) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (mut owner_ws, _plan) = workspaces::active_workspace_for(&owner).await?;

    // Override max_reserved_subdomains = 0 to verify zero-allowance rejection.
    update!(owner_ws {
        limit_overrides: Some(json!({ "max_reserved_subdomains": 0 })),
    })
    .await?;

    app.post("/subdomains")
        .acting_as(&owner)
        .json(json!({ "subdomain": "my-webhook" }))
        .await
        .assert_invalid(&["subdomain"]);

    // Restore workspace to allow 1 reserved subdomain.
    update!(owner_ws {
        limit_overrides: Some(json!({
            "max_reserved_subdomains": 1,
            "allow_custom_subdomains": true,
        })),
    })
    .await?;

    // Built-in blocked subdomain is rejected.
    app.post("/subdomains")
        .acting_as(&owner)
        .json(json!({ "subdomain": "admin" }))
        .await
        .assert_invalid(&["subdomain"]);

    // Global app_settings blocked_subdomain_patterns is enforced.
    create!(AppSetting {
        key: "blocked_subdomain_patterns".to_owned(),
        value: json!(["phish-*"]),
        updated_by_user_id: None,
        updated_at: laravel::now(),
    })
    .await?;

    app.post("/subdomains")
        .acting_as(&owner)
        .json(json!({ "subdomain": "phish-bank" }))
        .await
        .assert_invalid(&["subdomain"]);

    // Invalid DNS label is rejected.
    app.post("/subdomains")
        .acting_as(&owner)
        .json(json!({ "subdomain": "-bad_label-" }))
        .await
        .assert_invalid(&["subdomain"]);

    // Valid subdomain reservation succeeds.
    app.post("/subdomains")
        .acting_as(&owner)
        .json(json!({ "subdomain": "acme-hooks" }))
        .await
        .assert_redirect_to("/subdomains");

    let reserved = ReservedSubdomain::query()
        .filter(ReservedSubdomain::workspace_id.eq(owner_ws.id))
        .first()
        .await?
        .expect("reserved subdomain should exist");
    assert_eq!(reserved.subdomain, "acme-hooks");

    // Exceeding max_reserved_subdomains (1/1) is rejected.
    app.post("/subdomains")
        .acting_as(&owner)
        .json(json!({ "subdomain": "second-one" }))
        .await
        .assert_invalid(&["subdomain"]);

    // Cross-tenant delete returns 404 (not 403).
    app.delete(format!("/subdomains/{}", reserved.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    // Owner can view /subdomains and release their reservation.
    let page = app
        .get("/subdomains")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia();
    page.component("subdomains/index");
    assert_eq!(page.prop("subdomains.0.subdomain"), Some(&json!("acme-hooks")));

    app.delete(format!("/subdomains/{}", reserved.id))
        .acting_as(&owner)
        .await
        .assert_redirect_to("/subdomains");

    assert!(ReservedSubdomain::find(reserved.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn tunnel_handshake_enforces_concurrent_limit_custom_subdomain_reserved_cooldown_and_bandwidth(
    app: Application,
) -> laravel::Result<()> {
    let secret = Telpora::current().edge_secret;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (owner_ws, _plan) = workspaces::active_workspace_for(&owner).await?;
    let (mut other_ws, _) = workspaces::active_workspace_for(&other).await?;

    let owner_token = tokens::issue(&owner_ws, &owner, "Owner CLI", &["tunnel:http".to_owned()], None, None).await?;
    let other_token = tokens::issue(&other_ws, &other, "Other CLI", &["tunnel:http".to_owned()], None, None).await?;

    // 1. Free plan rejects custom subdomain with custom_subdomain_forbidden.
    let custom_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": owner_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "custom-name",
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(custom_reject["code"], "custom_subdomain_forbidden");

    // 2. Free plan allows random subdomains up to max_concurrent_tunnels (2), then rejects 3rd tunnel.
    let first_grant: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": owner_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": null,
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_ok()
        .json();
    let first_session_id = first_grant["session_id"].as_str().expect("session_id").to_owned();

    // Second concurrent tunnel is still within Free plan limit (2/2).
    app.post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": owner_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": null,
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3001",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_ok();

    // Third concurrent tunnel exceeds max_concurrent_tunnels (2).
    let limit_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": owner_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": null,
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3002",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(limit_reject["code"], "plan_limit_exceeded");

    // 3. Disconnecting with reason "session_timeout" triggers workspace cooldown.
    app.post(format!("/internal/v1/sessions/{first_session_id}/disconnect"))
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "session_id": first_session_id,
            "bytes_in": 100,
            "bytes_out": 200,
            "request_count": 1,
            "reason": "session_timeout"
        }))
        .await
        .assert_no_content();

    let cooldown_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": owner_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": null,
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(cooldown_reject["code"], "cooldown_active");
    assert!(cooldown_reject["retry_after_seconds"].as_u64().unwrap_or(0) > 0);

    // 4. Another workspace cannot claim a subdomain reserved by owner_ws.
    create!(ReservedSubdomain {
        workspace_id: owner_ws.id,
        subdomain: "owned-by-alice",
        custom_domain_id: None,
        webhook_inbox_enabled: false,
    })
    .await?;

    update!(other_ws {
        limit_overrides: Some(json!({
            "allow_custom_subdomains": true,
            "monthly_bandwidth_bytes": 1000,
        })),
    })
    .await?;

    let reserved_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": other_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "owned-by-alice",
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(reserved_reject["code"], "subdomain_reserved");

    // 5. Usage flush crossing monthly_bandwidth_bytes returns exceeded_workspace_ids and blocks new sessions.
    let other_grant: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": other_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "bob-site",
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_ok()
        .json();
    let other_session_id = other_grant["session_id"].as_str().expect("session_id").to_owned();

    let flush_resp: serde_json::Value = app
        .post("/internal/v1/usage/flush")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "deltas": [{
                "session_id": other_session_id,
                "bytes_in": 600,
                "bytes_out": 600,
                "request_count": 4
            }]
        }))
        .await
        .assert_ok()
        .json();
    assert_eq!(flush_resp["exceeded_workspace_ids"], json!([other_ws.id]));

    let bw_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": other_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "local",
            "tunnels": [{
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "bob-site-2",
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(bw_reject["code"], "bandwidth_quota_exceeded");

    // Ensure owner_ws cooldown is persisted.
    let reloaded_owner_ws = Workspace::find_or_fail(owner_ws.id).await?;
    assert!(reloaded_owner_ws.cooldown_ends_at.is_some());

    Ok(())
}
