use app::actions::{tokens, workspaces};
use app::config::Telpora;
use app::models::{ReservedTcpPort, TunnelSession, User};
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn static_tcp_ports_enforce_plan_limits_and_cross_tenant_404(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (mut owner_ws, _plan) = workspaces::active_workspace_for(&owner).await?;

    // Free plan (allow_tcp = false, max_static_tcp_ports = 0) rejects allocation.
    app.post("/tcp-ports")
        .acting_as(&owner)
        .json(json!({ "label": "Postgres", "region": "default" }))
        .await
        .assert_invalid(&["label"]);

    // Enable TCP + 1 static port via workspace overrides.
    update!(owner_ws {
        limit_overrides: Some(json!({
            "allow_tcp": true,
            "max_static_tcp_ports": 1,
        })),
    })
    .await?;

    // First allocation succeeds.
    app.post("/tcp-ports")
        .acting_as(&owner)
        .json(json!({ "label": "Postgres Staging", "region": "default" }))
        .await
        .assert_redirect_to("/tcp-ports");

    let allocated = ReservedTcpPort::query()
        .filter(ReservedTcpPort::workspace_id.eq(owner_ws.id))
        .first()
        .await?
        .expect("static TCP port should exist");
    assert!((20_000..=29_999).contains(&allocated.port));
    assert_eq!(allocated.label.as_deref(), Some("Postgres Staging"));

    // Second allocation exceeds max_static_tcp_ports (1/1).
    app.post("/tcp-ports")
        .acting_as(&owner)
        .json(json!({ "label": "Redis", "region": "default" }))
        .await
        .assert_invalid(&["label"]);

    // Cross-tenant delete returns 404 (not 403).
    app.delete(format!("/tcp-ports/{}", allocated.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    // Owner views /tcp-ports Inertia page and releases the port.
    let page = app
        .get("/tcp-ports")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia();
    page.component("tcp-ports/index");
    assert_eq!(page.prop("ports.0.port"), Some(&json!(allocated.port)));

    app.delete(format!("/tcp-ports/{}", allocated.id))
        .acting_as(&owner)
        .await
        .assert_redirect_to("/tcp-ports");

    assert!(ReservedTcpPort::find(allocated.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn tcp_handshake_enforces_plan_scope_and_static_port_ownership(app: Application) -> laravel::Result<()> {
    let secret = Telpora::current().edge_secret;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (mut owner_ws, _) = workspaces::active_workspace_for(&owner).await?;
    let (mut other_ws, _) = workspaces::active_workspace_for(&other).await?;

    let http_only_token =
        tokens::issue(&owner_ws, &owner, "HTTP Only", &["tunnel:http".to_owned()], None, None).await?;
    let tcp_token = tokens::issue(
        &owner_ws,
        &owner,
        "TCP CLI",
        &["tunnel:http".to_owned(), "tunnel:tcp".to_owned()],
        None,
        None,
    )
    .await?;
    let other_tcp_token = tokens::issue(
        &other_ws,
        &other,
        "Other TCP CLI",
        &["tunnel:tcp".to_owned()],
        None,
        None,
    )
    .await?;

    // 1. Free plan (allow_tcp = false) is rejected with tcp_forbidden.
    let free_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": tcp_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "default",
            "tunnels": [{
                "kind": "tcp",
                "tunnel_key": "primary-tcp",
                "requested_port": null,
                "local_target": "127.0.0.1:5432",
                "policy": {}
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(free_reject["code"], "tcp_forbidden");

    // Upgrade both workspaces to allow_tcp.
    update!(owner_ws {
        limit_overrides: Some(json!({ "allow_tcp": true, "max_static_tcp_ports": 2 })),
    })
    .await?;
    update!(other_ws {
        limit_overrides: Some(json!({ "allow_tcp": true, "max_static_tcp_ports": 2 })),
    })
    .await?;

    // 2. Token missing tunnel:tcp scope is rejected with insufficient_scope.
    let scope_reject: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": http_only_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "default",
            "tunnels": [{
                "kind": "tcp",
                "tunnel_key": "primary-tcp",
                "requested_port": null,
                "local_target": "127.0.0.1:5432",
                "policy": {}
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(scope_reject["code"], "insufficient_scope");

    // 3. Allocate a static port for owner_ws; other_ws cannot claim it.
    app.post("/tcp-ports")
        .acting_as(&owner)
        .json(json!({ "label": "SSH", "region": "default" }))
        .await
        .assert_redirect_to("/tcp-ports");

    let reserved = ReservedTcpPort::query()
        .filter(ReservedTcpPort::workspace_id.eq(owner_ws.id))
        .first()
        .await?
        .expect("reserved port");

    let not_owned: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": other_tcp_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "default",
            "tunnels": [{
                "kind": "tcp",
                "tunnel_key": "primary-tcp",
                "requested_port": reserved.port,
                "local_target": "127.0.0.1:22",
                "policy": {}
            }]
        }))
        .await
        .assert_forbidden()
        .json();
    assert_eq!(not_owned["code"], "static_port_not_owned");

    // 4. Owner successfully binds their static TCP port and persists a tcp tunnel_sessions row.
    let grant: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "bearer_token": tcp_token.plaintext,
            "client_version": "0.1.0",
            "client_ip": "127.0.0.1",
            "edge_node_id": "test-1",
            "region": "default",
            "tunnels": [{
                "kind": "tcp",
                "tunnel_key": "primary-tcp",
                "requested_port": reserved.port,
                "local_target": "127.0.0.1:22",
                "policy": {}
            }]
        }))
        .await
        .assert_ok()
        .json();

    assert_eq!(grant["tunnels"][0]["kind"], "tcp");
    assert_eq!(grant["tunnels"][0]["port"], reserved.port);
    let session_uuid = laravel::str::Uuid::parse_str(grant["session_id"].as_str().unwrap()).unwrap();
    let stored = TunnelSession::find_or_fail(session_uuid).await?;
    assert_eq!(stored.protocol, "tcp");
    assert_eq!(stored.tcp_port, Some(reserved.port));

    Ok(())
}
