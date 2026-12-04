use app::actions::{tokens, workspaces};
use app::config::Telpora;
use app::models::{TunnelSession, User};
use laravel::model::create;
use laravel::testing::prelude::*;

#[laravel::test]
async fn internal_edge_endpoints_require_valid_secret_and_manage_tunnel_lifecycle(
    app: Application,
) -> laravel::Result<()> {
    let secret = Telpora::current().edge_secret;
    assert!(!secret.is_empty(), "TELPORA_EDGE_SECRET must be set in .env.testing");

    let user = User::factory().create().await?;
    let (mut workspace, _plan) = workspaces::active_workspace_for(&user).await?;
    laravel::model::update!(workspace {
        limit_overrides: Some(json!({ "allow_custom_subdomains": true })),
    })
    .await?;
    let issued = tokens::issue(&workspace, &user, "Tunnel CLI", &["tunnel:http".to_owned()], None, None).await?;

    let auth_payload = json!({
        "bearer_token": issued.plaintext,
        "client_version": "0.1.0",
        "client_ip": "127.0.0.1",
        "edge_node_id": "test-node-1",
        "region": "local",
        "tunnels": [
            {
                "kind": "http",
                "tunnel_key": "primary",
                "subdomain": "my-demo",
                "custom_domain": null,
                "local_target": "http://127.0.0.1:3000",
                "path_routes": [],
                "policy": {},
                "replay_inbox": true
            }
        ]
    });

    // Missing or invalid secret is rejected with 401.
    app.post("/internal/v1/sessions/authenticate")
        .json(auth_payload.clone())
        .await
        .assert_unauthorized();

    app.post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", "wrong-secret")
        .json(auth_payload.clone())
        .await
        .assert_unauthorized();

    // Valid secret authenticates and creates a tunnel_sessions row.
    let grant: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(auth_payload.clone())
        .await
        .assert_ok()
        .json();

    let session_id = grant["session_id"]
        .as_str()
        .expect("session_id should be present")
        .to_owned();
    assert_eq!(grant["workspace_id"], workspace.id);
    assert_eq!(grant["tunnels"][0]["subdomain"], "my-demo");
    assert_eq!(grant["grace_hold_seconds"], 45);

    // Reconnecting with resume_session_id reuses the same active row without creating a duplicate.
    let mut resume_payload = auth_payload;
    resume_payload["resume_session_id"] = json!(session_id);
    let resumed_grant: serde_json::Value = app
        .post("/internal/v1/sessions/authenticate")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(resume_payload)
        .await
        .assert_ok()
        .json();
    assert_eq!(resumed_grant["session_id"], session_id);
    let total_rows = TunnelSession::query()
        .filter(TunnelSession::workspace_id.eq(workspace.id))
        .count()
        .await?;
    assert_eq!(total_rows, 1);

    // Flush usage delta.
    let flush_resp: serde_json::Value = app
        .post("/internal/v1/usage/flush")
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "deltas": [
                {
                    "session_id": session_id,
                    "bytes_in": 1024,
                    "bytes_out": 4096,
                    "request_count": 7
                }
            ]
        }))
        .await
        .assert_ok()
        .json();
    assert_eq!(flush_resp["exceeded_workspace_ids"], json!([]));

    // User portal /tunnels lists the active session.
    let page = app.get("/tunnels").acting_as(&user).await.assert_ok().assert_inertia();
    page.component("tunnels/index");
    assert_eq!(page.prop("activeCount"), Some(&json!(1)));
    assert_eq!(page.prop("totalRequests"), Some(&json!(7)));
    assert_eq!(page.prop("sessions.0.subdomain"), Some(&json!("my-demo")));

    // Report disconnect.
    app.post(format!("/internal/v1/sessions/{session_id}/disconnect"))
        .header("x-telpora-internal-secret", secret.as_str())
        .json(json!({
            "session_id": session_id,
            "bytes_in": 512,
            "bytes_out": 256,
            "request_count": 2,
            "reason": "client_sigint"
        }))
        .await
        .assert_no_content();

    let session_uuid = laravel::str::Uuid::parse_str(&session_id).expect("valid uuid");
    let stored = TunnelSession::find_or_fail(session_uuid).await?;
    assert!(!stored.is_active());
    assert_eq!(stored.disconnect_reason.as_deref(), Some("client_sigint"));
    assert_eq!(stored.request_count, 9);
    assert_eq!(stored.bytes_in, 1536);
    assert_eq!(stored.bytes_out, 4352);

    // After disconnect, activeCount drops to 0 on /tunnels.
    let after = app.get("/tunnels").acting_as(&user).await.assert_ok().assert_inertia();
    after.component("tunnels/index");
    assert_eq!(after.prop("activeCount"), Some(&json!(0)));

    Ok(())
}

#[laravel::test]
async fn tunnels_page_scopes_sessions_to_authenticated_workspace(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let (owner_workspace, _) = workspaces::active_workspace_for(&owner).await?;

    create!(TunnelSession {
        id: laravel::str::uuid(),
        workspace_id: owner_workspace.id,
        user_id: Some(owner.id),
        api_token_id: None,
        edge_node_id: "local-1",
        region: "default",
        protocol: "http",
        subdomain: Some("private-tunnel".to_owned()),
        custom_domain_id: None,
        tcp_port: None,
        local_target: "http://127.0.0.1:3000",
        client_version: "0.1.0",
        client_ip: "127.0.0.1",
        policy_summary: json!({}),
        bytes_in: 0_i64,
        bytes_out: 0_i64,
        request_count: 0_i64,
        connected_at: laravel::now(),
        disconnected_at: None,
        disconnect_reason: None,
    })
    .await?;

    // Unauthenticated users are redirected to login.
    app.get("/tunnels").await.assert_redirect_to("/login");

    // Other user cannot see owner's tunnel sessions.
    let other_page = app.get("/tunnels").acting_as(&other).await.assert_ok().assert_inertia();
    other_page.component("tunnels/index");
    assert_eq!(other_page.prop("activeCount"), Some(&json!(0)));
    assert_eq!(other_page.prop("sessions"), Some(&json!([])));

    Ok(())
}
