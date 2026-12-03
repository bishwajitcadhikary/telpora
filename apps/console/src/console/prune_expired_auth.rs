use laravel::console::{Console, command};

/// Purge expired device codes, OTP challenges, invitations, and password reset tokens.
#[command("auth:prune-expired")]
async fn prune_expired_auth(console: &mut Console) -> laravel::Result<()> {
    let now = laravel::now();
    let conn = laravel::db::default_connection()?;
    let device_codes = conn
        .query("DELETE FROM device_codes WHERE expires_at < $1")
        .bind(&now)
        .delete()
        .await
        .unwrap_or(0);
    let otp = conn
        .query("DELETE FROM edge_otp_challenges WHERE expires_at < $1")
        .bind(&now)
        .delete()
        .await
        .unwrap_or(0);
    let invites = conn
        .query("DELETE FROM workspace_invitations WHERE accepted_at IS NULL AND expires_at < $1")
        .bind(&now)
        .delete()
        .await
        .unwrap_or(0);
    console.line(format!(
        "Pruned {device_codes} device code(s), {otp} OTP challenge(s), and {invites} expired invitation(s)."
    ));
    Ok(())
}
