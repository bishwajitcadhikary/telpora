use app::actions::{oauth, passkeys, two_factor, workspaces};
use app::mail::workspace_invitation::WorkspaceInvitationEmail;
use app::models::{Passkey, SocialAccount, User, Workspace, WorkspaceMember};
use laravel::testing::prelude::*;
use totp_rs::{Algorithm, Secret, TOTP};

#[laravel::test]
async fn oauth_profile_creates_user_links_account_and_protects_last_login_method(
    app: Application,
) -> laravel::Result<()> {
    let profile = oauth::OAuthProfile {
        provider: "github".to_owned(),
        provider_user_id: "gh-9001".to_owned(),
        email: "octocat@github.test".to_owned(),
        email_verified: true,
        name: "Octo Cat".to_owned(),
        avatar_url: None,
    };

    let created = oauth::complete_oauth_profile(profile.clone(), None)
        .await?
        .expect("oauth signup should succeed");
    assert_eq!(created.email, "octocat@github.test");
    assert!(created.password.is_none());

    // Cannot unlink sole sign-in method (no password, no other social/passkey).
    let link = SocialAccount::query()
        .filter(SocialAccount::user_id.eq(created.id))
        .first()
        .await?
        .expect("social account should exist");
    assert!(!oauth::can_unlink_social_account(&created, link.id).await?);

    // Cross-user unlink returns 404.
    let outsider = User::factory().create().await?;
    app.delete(format!("/settings/security/oauth/{}", link.id))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn totp_two_factor_enrolls_rejects_replay_and_consumes_recovery_codes_once(
    app: Application,
) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let prov = two_factor::begin_provisioning(&user)?;
    assert!(prov.otpauth_url.starts_with("otpauth://totp/Telpora:"));

    let secret_bytes = Secret::Encoded(prov.secret_base32.clone()).to_bytes().unwrap();
    let totp = TOTP::new(
        Algorithm::SHA1,
        6,
        1,
        30,
        secret_bytes,
        Some("Telpora".to_owned()),
        user.email.clone(),
    )
    .unwrap();
    let valid_code = totp.generate_current().unwrap();

    // Confirm enrollment returns 8 recovery codes.
    let recovery_codes = two_factor::confirm_enrollment(user.clone(), &prov.secret_base32, &valid_code)
        .await?
        .expect("enrollment should succeed");
    assert_eq!(recovery_codes.len(), 8);

    let reloaded = User::find_or_fail(user.id).await?;
    assert!(reloaded.has_two_factor_enabled());
    // Ensure totp_secret & recovery_codes are encrypted at rest (never stored as raw base32 or raw JSON).
    assert_ne!(reloaded.totp_secret.as_deref(), Some(prov.secret_base32.as_str()));
    assert!(!reloaded.recovery_codes.as_deref().unwrap_or("").starts_with('['));

    // Replaying the exact same TOTP code in the same 30s window is rejected!
    assert!(!two_factor::verify_challenge(reloaded.clone(), &valid_code).await?);

    // Recovery code works once and is consumed.
    assert!(two_factor::verify_challenge(reloaded.clone(), &recovery_codes[0]).await?);
    let after_consume = User::find_or_fail(user.id).await?;
    assert!(!two_factor::verify_challenge(after_consume, &recovery_codes[0]).await?);

    // Password login for a 2FA-enabled user redirects to /two-factor-challenge.
    app.post("/login")
        .json(json!({
            "email": user.email,
            "password": "password"
        }))
        .await
        .assert_redirect_to("/two-factor-challenge");

    Ok(())
}

#[laravel::test]
async fn passkey_challenge_generation_and_ownership_policy_work(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;

    let (ccr, _state) = passkeys::start_registration(&owner).await?;
    assert_eq!(ccr.public_key.rp.name, "Telpora");

    let pk = Passkey::factory()
        .state(move |p, _| p.user_id(owner.id))
        .create()
        .await?;

    // Cross-user rename & revoke return 404.
    app.patch(format!("/settings/security/passkeys/{}", pk.id))
        .acting_as(&other)
        .json(json!({ "name": "Hacked Key" }))
        .await
        .assert_not_found();

    app.delete(format!("/settings/security/passkeys/{}", pk.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    // Owner can rename and revoke.
    app.patch(format!("/settings/security/passkeys/{}", pk.id))
        .acting_as(&owner)
        .json(json!({ "name": "MacBook Touch ID" }))
        .await
        .assert_redirect_to("/settings/security");

    app.delete(format!("/settings/security/passkeys/{}", pk.id))
        .acting_as(&owner)
        .await
        .assert_redirect_to("/settings/security");

    Ok(())
}

#[laravel::test]
async fn team_workspaces_invitations_and_rbac_enforce_owner_admin_member_outsider(
    app: Application,
) -> laravel::Result<()> {
    let mail = laravel::mail::fake();
    let owner = User::factory().create().await?;
    let member_user = User::factory().create().await?;
    let outsider = User::factory().create().await?;

    // Owner creates a team workspace.
    app.post("/teams")
        .acting_as(&owner)
        .json(json!({ "name": "Acme Core" }))
        .await
        .assert_redirect_to("/teams/settings");

    let team = Workspace::query()
        .filter(Workspace::owner_id.eq(owner.id) & Workspace::is_personal.eq(false))
        .first()
        .await?
        .expect("team workspace should exist");

    // Owner invites member_user as `member`.
    let (_inv, raw_token) = workspaces::invite_member(&team, &owner, &member_user.email, "member")
        .await?
        .expect("invitation should succeed");
    assert_eq!(mail.queued::<WorkspaceInvitationEmail>().len(), 1);

    // member_user accepts invitation via POST /teams/invitations/{token}/accept.
    app.post(format!("/teams/invitations/{raw_token}/accept"))
        .acting_as(&member_user)
        .await
        .assert_redirect_to("/dashboard");

    // Member cannot invite new users (returns 404 via WorkspacePolicy::manage_members).
    app.post(format!("/teams/{}/invitations", team.id))
        .acting_as(&member_user)
        .json(json!({ "email": "another@acme.dev", "role": "member" }))
        .await
        .assert_not_found();

    // Outsider cannot switch to the team workspace or invite members (404).
    app.post("/workspaces/switch")
        .acting_as(&outsider)
        .json(json!({ "workspace_id": team.id }))
        .await
        .assert_not_found();

    // Owner promotes member_user to admin; now admin CAN invite!
    let member_row = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(team.id) & WorkspaceMember::user_id.eq(member_user.id))
        .first()
        .await?
        .expect("membership should exist");

    app.patch(format!("/teams/{}/members/{}", team.id, member_row.id))
        .acting_as(&owner)
        .json(json!({ "role": "admin" }))
        .await
        .assert_redirect_to("/teams/settings");

    app.post(format!("/teams/{}/invitations", team.id))
        .acting_as(&member_user)
        .json(json!({ "email": "new-hire@acme.dev", "role": "member" }))
        .await
        .assert_redirect_to("/teams/settings");

    Ok(())
}
