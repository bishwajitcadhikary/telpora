use app::actions::{edge_security, workspaces};
use app::config::Telpora;
use app::mail::edge_otp_code::EdgeOtpCodeEmail;
use app::models::{EdgeOtpChallenge, TunnelSession, User};
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use laravel::time::ToSpan;

async fn seed_active_tunnel_session() -> laravel::Result<TunnelSession> {
    let user = User::factory().create().await?;
    let (workspace, _) = workspaces::active_workspace_for(&user).await?;

    let session = create!(TunnelSession {
        id: laravel::str::uuid(),
        workspace_id: workspace.id,
        user_id: user.id,
        api_token_id: None,
        protocol: "http".to_owned(),
        subdomain: Some("otp-demo".to_owned()),
        custom_domain_id: None,
        tcp_port: None,
        local_target: "127.0.0.1:3000".to_owned(),
        region: "default".to_owned(),
        edge_node_id: "edge-test".to_owned(),
        client_ip: "127.0.0.1".to_owned(),
        client_version: "0.1.0".to_owned(),
        policy_summary: json!({}),
        bytes_in: 0,
        bytes_out: 0,
        request_count: 0,
        connected_at: laravel::now(),
        disconnected_at: None,
        disconnect_reason: None,
    })
    .await?;

    Ok(session)
}

fn extract_magic_token(magic_url: &str) -> String {
    let query = magic_url.split_once('?').map(|(_, q)| q).unwrap_or("");
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=')
            && k == "token"
        {
            return v.to_owned();
        }
    }
    panic!("magic_url missing token param: {magic_url}");
}

#[laravel::test]
async fn edge_otp_send_verify_lockout_and_single_use_enforced(app: Application) -> laravel::Result<()> {
    let mail = laravel::mail::fake();
    let session = seed_active_tunnel_session().await?;
    let secret = Telpora::current().edge_secret;

    // 1. Internal endpoint requires X-Telpora-Internal-Secret when configured (or verify via secret).
    if !secret.trim().is_empty() {
        app.post("/internal/v1/edge-otp/send")
            .json(json!({
                "tunnel_session_id": session.id.to_string(),
                "email": "alice@acme.dev",
                "host": "otp-demo.telpora.localhost",
                "scheme": "https",
            }))
            .await
            .assert_unauthorized();
    }

    // 2. Sending OTP queues EdgeOtpCodeEmail and stores hashed challenge.
    app.post("/internal/v1/edge-otp/send")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "email": "Alice@Acme.dev",
            "host": "otp-demo.telpora.localhost",
            "scheme": "https",
            "redirect_path": "/dashboard",
        }))
        .await
        .assert_ok();

    let queued = mail.queued::<EdgeOtpCodeEmail>();
    assert_eq!(queued.len(), 1);
    let alice_code = queued[0].mailable().code.clone();
    assert_eq!(alice_code.len(), 6);

    // 3. Wrong code increments attempts and locks out on 5th failure (429).
    for attempt in 1..=5 {
        let resp = app
            .post("/internal/v1/edge-otp/verify")
            .header("x-telpora-internal-secret", &secret)
            .json(json!({
                "tunnel_session_id": session.id.to_string(),
                "email": "alice@acme.dev",
                "code": "000000",
            }))
            .await;

        if attempt < 5 {
            resp.assert_unauthorized();
        } else {
            resp.assert_status(429);
        }
    }

    // Even the real code is rejected once locked out.
    app.post("/internal/v1/edge-otp/verify")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "email": "alice@acme.dev",
            "code": alice_code,
        }))
        .await
        .assert_status(429);

    // 4. Fresh challenge verifies with 6-digit code and rejects replay (single-use).
    edge_security::send_otp_challenge(
        &session.id.to_string(),
        "otp-demo.telpora.localhost",
        "bob@acme.dev",
        "https",
        "/",
    )
    .await?
    .expect("fresh otp");

    let bob_code = mail
        .queued::<EdgeOtpCodeEmail>()
        .last()
        .unwrap()
        .mailable()
        .code
        .clone();

    app.post("/internal/v1/edge-otp/verify")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "email": "bob@acme.dev",
            "code": bob_code,
        }))
        .await
        .assert_ok();

    app.post("/internal/v1/edge-otp/verify")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "email": "bob@acme.dev",
            "code": bob_code,
        }))
        .await
        .assert_unauthorized();

    // 5. Magic token verification works once and rejects replay.
    edge_security::send_otp_challenge(
        &session.id.to_string(),
        "otp-demo.telpora.localhost",
        "carol@acme.dev",
        "https",
        "/",
    )
    .await?
    .expect("magic otp");

    let carol_magic_token =
        extract_magic_token(&mail.queued::<EdgeOtpCodeEmail>().last().unwrap().mailable().magic_url);

    app.post("/internal/v1/edge-otp/verify")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "magic_token": carol_magic_token,
        }))
        .await
        .assert_ok();

    app.post("/internal/v1/edge-otp/verify")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "magic_token": carol_magic_token,
        }))
        .await
        .assert_unauthorized();

    // 6. Expired challenge is rejected.
    edge_security::send_otp_challenge(
        &session.id.to_string(),
        "otp-demo.telpora.localhost",
        "dave@acme.dev",
        "https",
        "/",
    )
    .await?
    .expect("expired otp");
    let dave_code = mail
        .queued::<EdgeOtpCodeEmail>()
        .last()
        .unwrap()
        .mailable()
        .code
        .clone();

    let mut challenge_row = EdgeOtpChallenge::query()
        .filter(EdgeOtpChallenge::email.eq("dave@acme.dev"))
        .first()
        .await?
        .expect("challenge row");
    update!(challenge_row {
        expires_at: laravel::now() - 1.minute(),
    })
    .await?;

    app.post("/internal/v1/edge-otp/verify")
        .header("x-telpora-internal-secret", &secret)
        .json(json!({
            "tunnel_session_id": session.id.to_string(),
            "email": "dave@acme.dev",
            "code": dave_code,
        }))
        .await
        .assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn edge_otp_send_rate_limits_at_five_per_window(app: Application) -> laravel::Result<()> {
    let _mail = laravel::mail::fake();
    let session = seed_active_tunnel_session().await?;
    let secret = Telpora::current().edge_secret;

    for i in 1..=6 {
        let resp = app
            .post("/internal/v1/edge-otp/send")
            .header("x-telpora-internal-secret", &secret)
            .json(json!({
                "tunnel_session_id": session.id.to_string(),
                "email": "spam@acme.dev",
                "host": "otp-demo.telpora.localhost",
                "scheme": "https",
            }))
            .await;

        if i <= 5 {
            resp.assert_ok();
        } else {
            resp.assert_status(429);
        }
    }

    Ok(())
}

#[laravel::test]
async fn ip_presets_validate_cidrs_and_serve_internal_lookup(app: Application) -> laravel::Result<()> {
    let secret = Telpora::current().edge_secret;

    let raw = vec![
        "3.18.12.63".to_owned(),
        "198.51.100.0/24".to_owned(),
        "2001:db8::/32".to_owned(),
        "not-an-ip".to_owned(),
        "10.0.0.1/99".to_owned(),
    ];
    let saved =
        edge_security::upsert_ip_preset("stripe", &raw, "https://stripe.com/files/ips/ips_webhooks.json").await?;
    let cidrs = saved.cidr_vec();
    assert_eq!(cidrs, vec!["198.51.100.0/24", "2001:db8::/32", "3.18.12.63/32"]);

    let resp = app
        .get("/internal/v1/ip-presets/stripe")
        .header("x-telpora-internal-secret", &secret)
        .await;
    resp.assert_ok();
    let body = resp.text();
    assert!(body.contains("3.18.12.63/32"));
    assert!(body.contains("198.51.100.0/24"));
    assert!(!body.contains("not-an-ip"));

    Ok(())
}

#[laravel::test]
async fn tunnel_policy_summary_never_persists_plaintext_secrets(_app: Application) -> laravel::Result<()> {
    let policy = telpora_protocol::policy::EdgePolicyConfig {
        allow_cidrs: vec!["10.0.0.0/8".to_owned()],
        deny_cidrs: vec!["10.0.0.9/32".to_owned()],
        allow_presets: vec!["stripe".to_owned()],
        rate_limit_rpm: Some(60),
        max_payload_bytes: Some(1_048_576),
        webhook_hmac: Some(telpora_protocol::policy::WebhookHmacConfig {
            provider: "stripe".to_owned(),
            secret: "whsec_super_secret_do_not_persist".to_owned(),
        }),
        basic_auth: Some("admin:super_secret_password".to_owned()),
        bearer_token: Some("tok_super_secret_bearer".to_owned()),
        email_auth_allowlist: vec!["@acme.dev".to_owned()],
    };

    let summary = app::actions::tunnels::summarize_edge_policy(&policy);
    let serialized = serde_json::to_string(&summary).unwrap();

    assert!(!serialized.contains("whsec_super_secret_do_not_persist"));
    assert!(!serialized.contains("super_secret_password"));
    assert!(!serialized.contains("tok_super_secret_bearer"));
    assert_eq!(summary["basic_auth_enabled"], json!(true));
    assert_eq!(summary["bearer_token_enabled"], json!(true));
    assert_eq!(summary["webhook_hmac_provider"], json!("stripe"));

    Ok(())
}
