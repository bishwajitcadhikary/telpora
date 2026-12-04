use app::models::{DeviceCode, User};
use laravel::testing::prelude::*;
use laravel::time::ToSpan;

#[laravel::test]
async fn device_flow_approves_and_consumes_token_once(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    let init_body: serde_json::Value = app
        .post("/api/v1/auth/device/code")
        .json(json!({ "client_name": "macbook-pro" }))
        .await
        .assert_ok()
        .json();
    let device_code = init_body["device_code"].as_str().expect("device_code").to_owned();
    let user_code = init_body["user_code"].as_str().expect("user_code").to_owned();

    // Pending before approval -> 202 Accepted
    app.post("/api/v1/auth/device/poll")
        .json(json!({ "device_code": &device_code }))
        .await
        .assert_status(202);

    // User approves in browser
    app.post("/device")
        .acting_as(&user)
        .form([("user_code", user_code.as_str()), ("decision", "approve")])
        .await
        .assert_redirect_to("/device");

    // Verify DeviceCode model never serializes its secret columns
    let device_row = DeviceCode::query()
        .filter(DeviceCode::user_code.eq(&user_code))
        .first()
        .await?
        .expect("device code row should exist");
    let serialized = serde_json::to_value(&device_row)?;
    assert!(serialized.get("device_code_hash").is_none());
    assert!(serialized.get("issued_token_plain_encrypted").is_none());

    // Next poll returns freshly minted plaintext token once
    let approved_body: serde_json::Value = app
        .post("/api/v1/auth/device/poll")
        .json(json!({ "device_code": &device_code }))
        .await
        .assert_ok()
        .json();
    let access_token = approved_body["access_token"].as_str().expect("access_token");
    assert!(access_token.starts_with("tlp_live_"));

    // Token works on /api/v1/whoami
    app.get("/api/v1/whoami")
        .header("authorization", format!("Bearer {access_token}"))
        .await
        .assert_ok();

    // Re-polling after consumption is rejected
    app.post("/api/v1/auth/device/poll")
        .json(json!({ "device_code": &device_code }))
        .await
        .assert_status(400);

    Ok(())
}

#[laravel::test]
async fn device_flow_denial_rejects_poll(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    let init: serde_json::Value = app
        .post("/api/v1/auth/device/code")
        .json(json!({ "client_name": "untrusted-box" }))
        .await
        .assert_ok()
        .json();

    let device_code = init["device_code"].as_str().expect("device_code").to_owned();
    let user_code = init["user_code"].as_str().expect("user_code").to_owned();

    app.post("/device")
        .acting_as(&user)
        .form([("user_code", user_code.as_str()), ("decision", "deny")])
        .await
        .assert_redirect_to("/device");

    let body: serde_json::Value = app
        .post("/api/v1/auth/device/poll")
        .json(json!({ "device_code": &device_code }))
        .await
        .assert_status(400)
        .json();
    assert_eq!(body["error"], "access_denied");

    Ok(())
}

#[laravel::test]
async fn expired_device_code_is_rejected(app: Application) -> laravel::Result<()> {
    let init: serde_json::Value = app
        .post("/api/v1/auth/device/code")
        .json(json!({}))
        .await
        .assert_ok()
        .json();

    let device_code = init["device_code"].as_str().expect("device_code").to_owned();

    app.travel(15.minutes());

    app.post("/api/v1/auth/device/poll")
        .json(json!({ "device_code": &device_code }))
        .await
        .assert_status(400);

    Ok(())
}
