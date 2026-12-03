use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE webhook_inbox_deliveries (
            id UUID PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            reserved_subdomain_id BIGINT NOT NULL REFERENCES reserved_subdomains(id) ON DELETE CASCADE,
            method VARCHAR(16) NOT NULL,
            path TEXT NOT NULL,
            query_string TEXT NULL,
            headers JSONB NOT NULL,
            body BYTEA NOT NULL,
            body_size INTEGER NOT NULL,
            source_ip VARCHAR(45) NOT NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'queued',
            replay_attempts INTEGER NOT NULL DEFAULT 0,
            last_replayed_at TIMESTAMPTZ NULL,
            last_response_status INTEGER NULL,
            received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at TIMESTAMPTZ NOT NULL
        )",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX webhook_inbox_deliveries_sub_status_received_idx
         ON webhook_inbox_deliveries (reserved_subdomain_id, status, received_at)",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX webhook_inbox_deliveries_expires_at_idx
         ON webhook_inbox_deliveries (expires_at)",
    )
    .statement()
    .await?;

    Ok(())
}
