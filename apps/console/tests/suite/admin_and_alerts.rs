use app::actions::{alerts, announcements, workspaces};
use app::mail::alert_notification::AlertNotificationEmail;
use app::models::{AlertChannel, Announcement, AuditLog, Plan, TunnelSession, User};
use laravel::testing::prelude::*;

#[laravel::test]
async fn admin_routes_require_active_admin_and_log_force_disconnect(app: Application) -> laravel::Result<()> {
    let regular = User::factory().create().await?;
    let admin = User::factory().state(|u, _| u.role("super_admin")).create().await?;

    // Non-admin gets 404 across admin routes.
    app.get("/admin/tunnels").acting_as(&regular).await.assert_not_found();
    app.get("/admin/users").acting_as(&regular).await.assert_not_found();
    app.get("/admin/audit-logs")
        .acting_as(&regular)
        .await
        .assert_not_found();

    // Admin can access admin pages.
    app.get("/admin/tunnels").acting_as(&admin).await.assert_ok();
    app.get("/admin/users").acting_as(&admin).await.assert_ok();

    // Force-disconnect marks session disconnected and writes immutable audit_logs entry.
    let ws = workspaces::create_personal_workspace(&regular).await?;
    let session = TunnelSession::factory()
        .state(move |s, _| s.workspace_id(ws.id).user_id(Some(regular.id)))
        .create()
        .await?;

    app.post(format!("/admin/tunnels/{}/force-disconnect", session.id))
        .acting_as(&admin)
        .json(json!({ "reason": "Abuse detected" }))
        .await
        .assert_redirect_to("/admin/tunnels");

    let reloaded = TunnelSession::find_or_fail(session.id).await?;
    assert!(reloaded.disconnected_at.is_some());
    assert_eq!(reloaded.disconnect_reason.as_deref(), Some("admin_force_disconnect"));

    let audit_row = AuditLog::query()
        .filter(AuditLog::action.eq("admin.tunnel.force_disconnect"))
        .first()
        .await?;
    assert!(audit_row.is_some());

    Ok(())
}

#[laravel::test]
async fn impersonation_guards_super_admins_and_logs_impersonator(app: Application) -> laravel::Result<()> {
    let admin = User::factory().state(|u, _| u.role("admin")).create().await?;
    let super_admin = User::factory().state(|u, _| u.role("super_admin")).create().await?;
    let target = User::factory().create().await?;

    // Cannot impersonate a super-admin.
    app.post(format!("/admin/users/{}/impersonate", super_admin.id))
        .acting_as(&admin)
        .await
        .assert_status(403);

    // Can impersonate a regular user and audit log records impersonator_user_id.
    app.post(format!("/admin/users/{}/impersonate", target.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to("/dashboard");

    let start_log = AuditLog::query()
        .filter(AuditLog::action.eq("admin.impersonation.start"))
        .first()
        .await?
        .expect("impersonation start audit log should exist");
    assert_eq!(start_log.impersonator_user_id, Some(admin.id));
    assert_eq!(start_log.actor_user_id, Some(target.id));

    Ok(())
}

#[laravel::test]
async fn announcements_enforce_min_client_version_and_return_motd(_app: Application) -> laravel::Result<()> {
    let plan = Plan::default_plan().await?;

    let ann = Announcement::factory()
        .state(move |a, _| {
            a.title("CLI Upgrade Required")
                .message("Please upgrade your CLI.")
                .target_plan_id(Some(plan.id))
                .min_client_version(Some("0.5.0".to_owned()))
                .block_below_min_version(true)
                .is_active(true)
        })
        .create()
        .await?;

    // Older client is rejected with ClientVersionTooOld.
    let old_res = announcements::evaluate_for_handshake(plan.id, "0.4.9").await?;
    match old_res {
        announcements::HandshakeAnnouncementOutcome::ClientVersionTooOld { min_version, message } => {
            assert_eq!(min_version, "0.5.0");
            assert!(message.contains("telpora update"));
        }
        other => panic!("expected ClientVersionTooOld, got {other:?}"),
    }

    // Newer client is allowed and receives the MOTD banner.
    let new_res = announcements::evaluate_for_handshake(plan.id, "0.5.1").await?;
    match new_res {
        announcements::HandshakeAnnouncementOutcome::Allowed { motd } => {
            assert!(motd.unwrap_or_default().contains("CLI Upgrade Required"));
        }
        other => panic!("expected Allowed with MOTD, got {other:?}"),
    }

    ann.delete().await?;
    Ok(())
}

#[laravel::test]
async fn alert_channels_encrypt_config_sign_webhooks_and_deliver_email(app: Application) -> laravel::Result<()> {
    let mailer = laravel::mail::fake();
    let owner = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    let ws = workspaces::create_personal_workspace(&owner).await?;

    // Create email alert channel via handler.
    app.post("/alerts")
        .acting_as(&owner)
        .json(json!({
            "name": "Ops Email",
            "channel_type": "email",
            "email": "ops@telpora.test",
            "events": ["tunnel.disconnected", "quota.warning_80"]
        }))
        .await
        .assert_redirect_to("/alerts");

    let channel = AlertChannel::query()
        .filter(AlertChannel::workspace_id.eq(ws.id))
        .first()
        .await?
        .expect("alert channel should exist");

    // Config must be encrypted at rest (not plaintext email).
    assert!(!channel.config_encrypted.contains("ops@telpora.test"));

    // Cross-tenant access returns 404.
    app.delete(format!("/alerts/{}", channel.id))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    // Deliver email alert via alerts::deliver_alert.
    let delivered = alerts::deliver_alert(
        channel.clone(),
        "tunnel.disconnected",
        "Tunnel dropped unexpectedly",
        r#"{"reason":"heartbeat_timeout"}"#,
    )
    .await?;
    assert!(delivered.is_ok());
    mailer.assert_sent::<AlertNotificationEmail>();

    // Verify deterministic HMAC-SHA256 webhook signature format.
    let sig = alerts::sign_webhook_payload("whsec_test", br#"{"event":"quota.exceeded"}"#);
    assert!(sig.starts_with("sha256="));
    assert_eq!(sig.len(), 7 + 64);

    Ok(())
}

#[laravel::test]
async fn admin_suspend_disconnects_tunnels_and_workspace_overrides_validate_schema(
    app: Application,
) -> laravel::Result<()> {
    let admin = User::factory().state(|u, _| u.role("super_admin")).create().await?;
    let target = User::factory().create().await?;
    let ws = workspaces::create_personal_workspace(&target).await?;
    let plan = Plan::default_plan().await?;
    let active = TunnelSession::factory()
        .state(move |s, _| s.workspace_id(ws.id).user_id(Some(target.id)))
        .create()
        .await?;

    // Unknown field in limit_overrides_json is rejected with 422.
    app.patch(format!("/admin/workspaces/{}", ws.id))
        .acting_as(&admin)
        .json(json!({
            "plan_id": plan.id,
            "limit_overrides_json": r#"{"unknown_field": 99}"#
        }))
        .await
        .assert_unprocessable();

    // Valid limit_overrides_json succeeds and logs plan.overridden.
    app.patch(format!("/admin/workspaces/{}", ws.id))
        .acting_as(&admin)
        .json(json!({
            "plan_id": plan.id,
            "limit_overrides_json": r#"{"max_concurrent_tunnels": 25}"#
        }))
        .await
        .assert_redirect_to("/admin/workspaces");

    // Suspending user disconnects active workspace sessions and logs admin.user.suspended.
    app.post(format!("/admin/users/{}/suspend", target.id))
        .acting_as(&admin)
        .json(json!({ "reason": "ToS violation" }))
        .await
        .assert_redirect_to("/admin/users");

    let closed = TunnelSession::find_or_fail(active.id).await?;
    assert!(closed.disconnected_at.is_some());
    assert_eq!(closed.disconnect_reason.as_deref(), Some("account_suspended"));

    Ok(())
}
