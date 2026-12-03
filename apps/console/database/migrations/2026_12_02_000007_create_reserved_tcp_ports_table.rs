use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE reserved_tcp_ports (
            id BIGSERIAL PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            region VARCHAR(32) NOT NULL DEFAULT 'default',
            port INTEGER NOT NULL,
            label VARCHAR(120) NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT reserved_tcp_ports_region_port_unique UNIQUE (region, port)
        )",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX reserved_tcp_ports_workspace_idx
         ON reserved_tcp_ports (workspace_id)",
    )
    .statement()
    .await?;

    Ok(())
}
