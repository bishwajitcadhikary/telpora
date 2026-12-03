use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE edge_otp_challenges (
            id UUID PRIMARY KEY,
            tunnel_session_id UUID NOT NULL,
            email VARCHAR(255) NOT NULL,
            code_hash VARCHAR(64) NOT NULL,
            magic_token_hash VARCHAR(64) UNIQUE NOT NULL,
            attempts SMALLINT NOT NULL DEFAULT 0,
            expires_at TIMESTAMPTZ NOT NULL,
            verified_at TIMESTAMPTZ NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX edge_otp_challenges_session_email_idx
         ON edge_otp_challenges (tunnel_session_id, email, created_at DESC)",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE TABLE ip_preset_lists (
            slug VARCHAR(32) PRIMARY KEY,
            cidrs JSONB NOT NULL,
            source_url TEXT NOT NULL,
            synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )",
    )
    .statement()
    .await?;

    Ok(())
}
