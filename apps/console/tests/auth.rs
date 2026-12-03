use app::models::{User, Workspace, WorkspaceMember};
use laravel::auth::{ResetPasswordEmail, VerificationEmail};
use laravel::mail;
use laravel::testing::prelude::*;

#[laravel::test]
async fn users_can_register_and_get_a_personal_workspace(app: Application) -> laravel::Result<()> {
    let mail = mail::fake();

    app.post("/register")
        .form([
            ("name", "Ada Lovelace"),
            ("email", "ada@telpora.example"),
            ("password", "super-secret-pass"),
            ("password_confirmation", "super-secret-pass"),
        ])
        .await
        .assert_redirect_to("/dashboard");

    let user = User::query()
        .filter(User::email.eq("ada@telpora.example"))
        .first()
        .await?
        .expect("registered user should exist");

    let workspace = Workspace::query()
        .filter(Workspace::owner_id.eq(user.id) & Workspace::is_personal.eq(true))
        .first()
        .await?
        .expect("personal workspace should be auto-provisioned");

    app.assert_database_has(
        "workspace_members",
        json!({
            "workspace_id": workspace.id,
            "user_id": user.id,
            "role": "owner",
        }),
    )
    .await;

    assert_eq!(
        WorkspaceMember::query()
            .filter(WorkspaceMember::user_id.eq(user.id))
            .count()
            .await?,
        1
    );
    assert_eq!(mail.queued::<VerificationEmail>().len(), 1);

    app.get("/dashboard")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("dashboard/index")
        .has("workspace")
        .has("plan")
        .has("limits")
        .missing("auth.user.password")
        .missing("auth.user.remember_token");

    Ok(())
}

#[laravel::test]
async fn users_can_sign_in_and_sign_out(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.post("/login")
        .form([("email", user.email.as_str()), ("password", "password")])
        .await
        .assert_redirect_to("/dashboard");

    app.post("/logout").acting_as(&user).await.assert_redirect_to("/");

    Ok(())
}

#[laravel::test]
async fn suspended_users_cannot_sign_in(app: Application) -> laravel::Result<()> {
    let user = User::factory().suspended("Abuse violation").create().await?;

    app.post("/login")
        .form([("email", user.email.as_str()), ("password", "password")])
        .await
        .assert_redirect()
        .assert_invalid(&["email"]);

    Ok(())
}

#[laravel::test]
async fn guests_are_redirected_from_protected_routes(app: Application) {
    app.get("/dashboard").await.assert_redirect_to("/login");
    app.get("/tokens").await.assert_redirect_to("/login");
    app.get("/device").await.assert_redirect_to("/login");
}

#[laravel::test]
async fn password_reset_link_can_be_requested(app: Application) -> laravel::Result<()> {
    let mail = mail::fake();
    let user = User::factory().create().await?;

    app.post("/forgot-password")
        .form([("email", user.email.as_str())])
        .await
        .assert_redirect();

    assert_eq!(mail.queued::<ResetPasswordEmail>().len(), 1);

    Ok(())
}

#[laravel::test]
async fn unverified_users_can_view_notice_resend_and_verify_via_signed_link(app: Application) -> laravel::Result<()> {
    let mail = mail::fake();
    let user = User::factory().unverified().create().await?;

    app.get("/verify-email")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("auth/verify-email")
        .equals("email", &user.email)
        .equals("verified", false);

    app.post("/email/verification-notification")
        .acting_as(&user)
        .await
        .assert_redirect();

    let queued = mail.queued::<VerificationEmail>();
    assert_eq!(queued.len(), 1);
    let verification_url = queued[0].mailable().url.clone();
    let path_and_query = verification_url
        .split_once("://")
        .and_then(|(_, rest)| rest.find('/').map(|idx| &rest[idx..]))
        .unwrap_or(verification_url.as_str());

    app.get(path_and_query)
        .acting_as(&user)
        .await
        .assert_redirect_to("/dashboard");

    let refreshed = User::find_or_fail(user.id).await?;
    assert!(refreshed.email_verified_at.is_some());

    Ok(())
}

#[laravel::test]
async fn users_can_complete_password_reset_and_invalid_tokens_are_rejected(app: Application) -> laravel::Result<()> {
    let mail = mail::fake();
    let user = User::factory().create().await?;

    app.post("/forgot-password")
        .form([("email", user.email.as_str())])
        .await
        .assert_redirect();

    let queued = mail.queued::<ResetPasswordEmail>();
    assert_eq!(queued.len(), 1);
    let reset_token = queued[0].mailable().token.clone();

    app.get(format!("/reset-password/{reset_token}?email={}", user.email))
        .await
        .assert_ok()
        .assert_inertia()
        .component("auth/reset-password")
        .equals("token", &reset_token)
        .equals("email", &user.email);

    // Invalid reset token is rejected
    app.post("/reset-password")
        .form([
            ("token", "not-a-valid-reset-token"),
            ("email", user.email.as_str()),
            ("password", "new-secure-password"),
            ("password_confirmation", "new-secure-password"),
        ])
        .await
        .assert_redirect()
        .assert_invalid(&["email"]);

    // Valid reset token updates password
    app.post("/reset-password")
        .form([
            ("token", reset_token.as_str()),
            ("email", user.email.as_str()),
            ("password", "new-secure-password"),
            ("password_confirmation", "new-secure-password"),
        ])
        .await
        .assert_redirect_to("/login");

    // Old password no longer works
    app.post("/login")
        .form([("email", user.email.as_str()), ("password", "password")])
        .await
        .assert_redirect()
        .assert_invalid(&["email"]);

    // New password works
    app.post("/login")
        .form([("email", user.email.as_str()), ("password", "new-secure-password")])
        .await
        .assert_redirect_to("/dashboard");

    Ok(())
}
