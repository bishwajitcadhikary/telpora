use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE custom_domains (
            id BIGSERIAL PRIMARY KEY,
            workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            domain VARCHAR(255) UNIQUE NOT NULL,
            verification_token VARCHAR(64) NOT NULL,
            dns_status VARCHAR(32) NOT NULL DEFAULT 'pending',
            dns_failure_reason TEXT NULL,
            verified_at TIMESTAMPTZ NULL,
            last_checked_at TIMESTAMPTZ NULL,
            error_page_html TEXT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE INDEX custom_domains_workspace_idx
         ON custom_domains (workspace_id)",
    )
    .statement()
    .await?;

    tx.query(
        "ALTER TABLE reserved_subdomains
         ADD CONSTRAINT reserved_subdomains_custom_domain_fk
         FOREIGN KEY (custom_domain_id) REFERENCES custom_domains(id) ON DELETE CASCADE",
    )
    .statement()
    .await?;

    tx.query(
        "ALTER TABLE tunnel_sessions
         ADD CONSTRAINT tunnel_sessions_custom_domain_fk
         FOREIGN KEY (custom_domain_id) REFERENCES custom_domains(id) ON DELETE SET NULL",
    )
    .statement()
    .await?;

    Ok(())
}
