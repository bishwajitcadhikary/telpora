use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    // Prevent race-condition duplicate active HTTP tunnel assignments on the same (subdomain, domain).
    tx.query(
        r#"
        CREATE UNIQUE INDEX IF NOT EXISTS tunnel_sessions_active_http_host_uidx
            ON tunnel_sessions (subdomain, COALESCE(custom_domain_id, 0))
            WHERE disconnected_at IS NULL AND subdomain IS NOT NULL
        "#,
    )
    .statement()
    .await?;

    // Prevent race-condition duplicate active TCP port assignments in the same region.
    tx.query(
        r#"
        CREATE UNIQUE INDEX IF NOT EXISTS tunnel_sessions_active_tcp_port_uidx
            ON tunnel_sessions (region, tcp_port)
            WHERE disconnected_at IS NULL AND tcp_port IS NOT NULL
        "#,
    )
    .statement()
    .await?;

    // Fast lookup of active sessions per workspace and per edge node (used by API sync & stale reaper).
    tx.query(
        r#"
        CREATE INDEX IF NOT EXISTS tunnel_sessions_workspace_active_idx
            ON tunnel_sessions (workspace_id, connected_at DESC)
            WHERE disconnected_at IS NULL
        "#,
    )
    .statement()
    .await?;

    tx.query(
        r#"
        CREATE INDEX IF NOT EXISTS tunnel_sessions_edge_active_idx
            ON tunnel_sessions (edge_node_id)
            WHERE disconnected_at IS NULL
        "#,
    )
    .statement()
    .await?;

    Ok(())
}
