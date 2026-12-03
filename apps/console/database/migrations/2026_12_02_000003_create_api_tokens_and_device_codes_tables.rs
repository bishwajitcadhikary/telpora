use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("api_tokens", |table| {
            table.id();
            table.foreign_id("workspace_id").constrained().cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("name").length(120);
            table.string("token_prefix").length(24);
            table.string("token_hash").length(64).unique();
            table.jsonb("scopes");
            table.jsonb("allowed_subdomains").nullable();
            table.timestamp("expires_at").nullable();
            table.timestamp("last_used_at").nullable();
            table.string("last_used_ip").length(45).nullable();
            table.timestamp("revoked_at").nullable();
            table.timestamps();

            table.index(["workspace_id", "revoked_at"]);
        })
        .await?;

    tx.schema()
        .create("device_codes", |table| {
            table.id();
            table.string("device_code_hash").length(64).unique();
            table.string("user_code").length(16).unique();
            table.string("client_name").length(120);
            table.foreign_id("workspace_id").nullable().constrained().cascade_on_delete();
            table.foreign_id("user_id").nullable().constrained().cascade_on_delete();
            table.text("issued_token_plain_encrypted").nullable();
            table.timestamp("approved_at").nullable();
            table.timestamp("denied_at").nullable();
            table.timestamp("consumed_at").nullable();
            table.timestamp("expires_at");
            table.timestamps();
        })
        .await
}
