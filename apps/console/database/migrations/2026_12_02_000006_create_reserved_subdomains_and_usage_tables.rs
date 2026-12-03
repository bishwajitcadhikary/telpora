use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE reserved_subdomains (
            id BIGSERIAL PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            subdomain VARCHAR(63) NOT NULL,
            custom_domain_id BIGINT NULL,
            webhook_inbox_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT reserved_subdomains_subdomain_domain_unique
                UNIQUE NULLS NOT DISTINCT (subdomain, custom_domain_id)
        )",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX reserved_subdomains_workspace_idx
         ON reserved_subdomains (workspace_id)",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE TABLE workspace_usage_monthly (
            id BIGSERIAL PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            period_ym CHAR(7) NOT NULL,
            bytes_in BIGINT NOT NULL DEFAULT 0,
            bytes_out BIGINT NOT NULL DEFAULT 0,
            request_count BIGINT NOT NULL DEFAULT 0,
            cooldown_count INTEGER NOT NULL DEFAULT 0,
            quota_warned_80_at TIMESTAMPTZ NULL,
            quota_warned_100_at TIMESTAMPTZ NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT workspace_usage_monthly_workspace_period_unique
                UNIQUE (workspace_id, period_ym)
        )",
    )
    .statement()
    .await?;

    Ok(())
}
