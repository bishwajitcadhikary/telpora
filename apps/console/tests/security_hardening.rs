use app::actions::{alerts, domains, tokens, workspaces};
use app::models::{User, WorkspaceMember};
use laravel::testing::prelude::*;

#[tokio::test]
async fn ssrf_webhook_validator_rejects_loopback_private_and_metadata_targets() {
    assert!(
        alerts::validate_and_resolve_webhook_url("http://127.0.0.1:8000/hook")
            .await
            .is_err()
    );
    assert!(
        alerts::validate_and_resolve_webhook_url("http://169.254.169.254/latest/meta-data/")
            .await
            .is_err()
    );
    assert!(
        alerts::validate_and_resolve_webhook_url("http://localhost:2019/config")
            .await
            .is_err()
    );
    assert!(
        alerts::validate_and_resolve_webhook_url("http://10.0.0.5/internal")
            .await
            .is_err()
    );
    assert!(
        alerts::validate_and_resolve_webhook_url("http://[::1]:8080/admin")
            .await
            .is_err()
    );
    assert!(
        alerts::validate_and_resolve_webhook_url("ftp://example.com/hook")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn error_page_sanitizer_blocks_svg_and_event_handler_xss() {
    let dirty = r#"<h1>Offline</h1><svg/onfocus="alert(1)" autofocus><details open ontoggle="alert(2)">x</details><a href="JaVaScRiPt:alert(3)">click</a>"#;
    let clean = domains::sanitize_error_page_html(dirty);
    assert!(clean.contains("<h1>Offline</h1>"));
    assert!(!clean.to_ascii_lowercase().contains("onfocus"));
    assert!(!clean.to_ascii_lowercase().contains("ontoggle"));
    assert!(!clean.to_ascii_lowercase().contains("javascript:"));
    assert!(!clean.to_ascii_lowercase().contains("<svg"));
}

#[laravel::test]
async fn removed_workspace_member_loses_bearer_token_access_and_invitations_check_email(
    _app: Application,
) -> laravel::Result<()> {
    let _mail = laravel::mail::fake();
    let owner = User::factory().create().await?;
    let ws = workspaces::create_team_workspace(&owner, "Sec Team").await?;
    let member = User::factory().create().await?;
    let intruder = User::factory().create().await?;

    // Create invitation for member; intruder must NOT be able to accept it.
    let (_inv, raw_token) = workspaces::invite_member(&ws, &owner, &member.email, "member")
        .await?
        .expect("invitation should succeed");
    let hijack = workspaces::accept_invitation(&raw_token, &intruder).await?;
    assert!(hijack.is_err(), "wrong email must not accept another user's invitation");

    let accepted = workspaces::accept_invitation(&raw_token, &member).await?;
    assert!(accepted.is_ok(), "intended invitee should accept invitation");

    // Issue token for member, verify it authenticates while a member, then remove member & verify rejection.
    let issued = tokens::issue(
        &ws,
        &member,
        "member-cli",
        &["tunnel:http".to_owned()],
        Some(vec!["staging".to_owned()]),
        None,
    )
    .await?;
    assert!(tokens::authenticate_bearer(&issued.plaintext, None).await?.is_some());

    let membership = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(ws.id) & WorkspaceMember::user_id.eq(member.id))
        .first()
        .await?
        .expect("membership row");
    membership.delete().await?;

    assert!(
        tokens::authenticate_bearer(&issued.plaintext, None).await?.is_none(),
        "removed workspace member must immediately fail bearer auth"
    );

    Ok(())
}
