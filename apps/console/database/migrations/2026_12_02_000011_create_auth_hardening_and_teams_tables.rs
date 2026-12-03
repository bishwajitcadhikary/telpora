use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "ALTER TABLE users
         ADD COLUMN totp_secret TEXT NULL,
         ADD COLUMN totp_confirmed_at TIMESTAMPTZ NULL,
         ADD COLUMN recovery_codes TEXT NULL",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE TABLE social_accounts (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            provider VARCHAR(32) NOT NULL,
            provider_user_id VARCHAR(255) NOT NULL,
            email VARCHAR(255) NULL,
            avatar_url TEXT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (provider, provider_user_id)
        )",
    )
    .statement()
    .await?;

    tx.query("CREATE INDEX social_accounts_user_id_idx ON social_accounts (user_id)")
        .statement()
        .await?;

    tx.query(
        "CREATE TABLE passkeys (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name VARCHAR(120) NOT NULL,
            credential_id BYTEA UNIQUE NOT NULL,
            public_key_cbor BYTEA NOT NULL,
            sign_count BIGINT NOT NULL DEFAULT 0,
            transports JSONB NOT NULL DEFAULT '[]'::jsonb,
            last_used_at TIMESTAMPTZ NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )",
    )
    .statement()
    .await?;

    tx.query("CREATE INDEX passkeys_user_id_idx ON passkeys (user_id)")
        .statement()
        .await?;

    tx.query(
        "CREATE TABLE workspace_invitations (
            id BIGSERIAL PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            invited_by_user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
            email VARCHAR(255) NOT NULL,
            role VARCHAR(32) NOT NULL DEFAULT 'member',
            token_hash VARCHAR(64) UNIQUE NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            accepted_at TIMESTAMPTZ NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )",
    )
    .statement()
    .await?;

    tx.query("CREATE INDEX workspace_invitations_workspace_email_idx ON workspace_invitations (workspace_id, email)")
        .statement()
        .await?;

    Ok(())
}
