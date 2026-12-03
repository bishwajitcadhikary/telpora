use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE tunnel_sessions (
            id UUID PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
            api_token_id BIGINT NULL REFERENCES api_tokens(id) ON DELETE SET NULL,
            edge_node_id VARCHAR(64) NOT NULL,
            region VARCHAR(32) NOT NULL DEFAULT 'default',
            protocol VARCHAR(16) NOT NULL,
            subdomain VARCHAR(63) NULL,
            custom_domain_id BIGINT NULL,
            tcp_port INTEGER NULL,
            local_target VARCHAR(255) NOT NULL,
            client_version VARCHAR(32) NOT NULL,
            client_ip VARCHAR(45) NOT NULL,
            policy_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
            bytes_in BIGINT NOT NULL DEFAULT 0,
            bytes_out BIGINT NOT NULL DEFAULT 0,
            request_count BIGINT NOT NULL DEFAULT 0,
            connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            disconnected_at TIMESTAMPTZ NULL,
            disconnect_reason VARCHAR(64) NULL
        )",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX tunnel_sessions_workspace_disconnected_idx
         ON tunnel_sessions (workspace_id, disconnected_at)",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX tunnel_sessions_disconnected_edge_idx
         ON tunnel_sessions (disconnected_at, edge_node_id)",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX tunnel_sessions_subdomain_domain_idx
         ON tunnel_sessions (subdomain, custom_domain_id)",
    )
    .statement()
    .await?;

    Ok(())
}
