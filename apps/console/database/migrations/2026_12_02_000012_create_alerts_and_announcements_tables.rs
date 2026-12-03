use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        r#"
        CREATE TABLE IF NOT EXISTS alert_channels (
            id BIGSERIAL PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            name VARCHAR(120) NOT NULL,
            channel_type VARCHAR(24) NOT NULL,
            config_encrypted TEXT NOT NULL,
            events JSONB NOT NULL DEFAULT '[]'::jsonb,
            is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
            last_triggered_at TIMESTAMPTZ NULL,
            last_error TEXT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        "#,
    )
    .statement()
    .await?;

    tx.query(
        r#"
        CREATE INDEX IF NOT EXISTS alert_channels_workspace_enabled_idx
            ON alert_channels (workspace_id, is_enabled)
        "#,
    )
    .statement()
    .await?;

    tx.query(
        r#"
        CREATE TABLE IF NOT EXISTS announcements (
            id BIGSERIAL PRIMARY KEY,
            title VARCHAR(160) NOT NULL,
            message TEXT NOT NULL,
            target_plan_id BIGINT NULL REFERENCES plans(id) ON DELETE SET NULL,
            min_client_version VARCHAR(32) NULL,
            block_below_min_version BOOLEAN NOT NULL DEFAULT FALSE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            starts_at TIMESTAMPTZ NULL,
            ends_at TIMESTAMPTZ NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        "#,
    )
    .statement()
    .await?;

    tx.query(
        r#"
        CREATE INDEX IF NOT EXISTS announcements_active_plan_idx
            ON announcements (is_active, target_plan_id)
        "#,
    )
    .statement()
    .await?;

    Ok(())
}
