use app::actions::{tokens, workspaces};
use app::models::{ApiToken, User};
use laravel::testing::prelude::*;
use laravel::time::ToSpan;

#[laravel::test]
async fn users_can_create_authenticate_and_revoke_scoped_api_tokens(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let (workspace, _plan) = workspaces::active_workspace_for(&user).await?;

    let page = app
        .post("/tokens")
        .acting_as(&user)
        .follow_redirects()
        .json(json!({
            "name": "CI Pipeline",
            "scopes": ["tunnel:http", "tunnel:tcp"],
            "expires_in_days": 30,
        }))
        .await
        .assert_ok()
        .assert_inertia();
    page.component("tokens/index")
        .has_flash("newToken")
        .missing("tokens.0.token_hash")
        .missing("auth.user.password")
        .missing("auth.user.remember_token");
    let flashed_token = page
        .page()
        .flash
        .get("newToken")
        .and_then(|value| value.as_str())
        .expect("flashed newToken should be a string");
    assert!(flashed_token.starts_with("tlp_live_"));

    let stored = ApiToken::query()
        .filter(ApiToken::workspace_id.eq(workspace.id))
        .first()
        .await?
        .expect("token row should be persisted");
    assert_eq!(stored.name, "CI Pipeline");
    assert!(stored.token_prefix.starts_with("tlp_live_"));

    let issued = tokens::issue(
        &workspace,
        &user,
        "Workstation",
        &["tunnel:http".to_owned()],
        None,
        None,
    )
    .await?;

    let body: serde_json::Value = app
        .get("/api/v1/whoami")
        .header("authorization", format!("Bearer {}", issued.plaintext))
        .await
        .assert_ok()
        .json();
    assert_eq!(body["user"]["email"], user.email);
    assert_eq!(body["workspace"]["id"], workspace.id);
    assert_eq!(body["token"]["prefix"], issued.record.token_prefix);
    assert!(body["user"].get("password").is_none());
    assert!(body["token"].get("token_hash").is_none());

    app.delete(format!("/tokens/{}", issued.record.id))
        .acting_as(&user)
        .await
        .assert_redirect_to("/tokens");

    app.get("/api/v1/whoami")
        .header("authorization", format!("Bearer {}", issued.plaintext))
        .await
        .assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn cross_workspace_token_revocation_returns_404(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    let (owner_ws, _) = workspaces::active_workspace_for(&owner).await?;
    let _ = workspaces::active_workspace_for(&outsider).await?;

    let issued = tokens::issue(
        &owner_ws,
        &owner,
        "Owner Secret",
        &["tunnel:http".to_owned()],
        None,
        None,
    )
    .await?;

    app.delete(format!("/tokens/{}", issued.record.id))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn expired_tokens_fail_whoami_with_401(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let (workspace, _) = workspaces::active_workspace_for(&user).await?;

    let issued = tokens::issue(
        &workspace,
        &user,
        "Short Lived",
        &["tunnel:http".to_owned()],
        None,
        Some((laravel::now() + 1.hours()).into()),
    )
    .await?;

    app.travel(2.hours());

    app.get("/api/v1/whoami")
        .header("authorization", format!("Bearer {}", issued.plaintext))
        .await
        .assert_unauthorized();

    Ok(())
}
