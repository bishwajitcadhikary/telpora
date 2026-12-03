use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("app_settings", |table| {
            table.string("key").length(120).primary();
            table.jsonb("value");
            table.foreign_id("updated_by_user_id").nullable().references("users").null_on_delete();
            table.timestamp("updated_at");
        })
        .await?;

    tx.schema()
        .create("audit_logs", |table| {
            table.id();
            table.foreign_id("actor_user_id").nullable().references("users").null_on_delete();
            table.foreign_id("impersonator_user_id").nullable().references("users").null_on_delete();
            table.foreign_id("workspace_id").nullable().constrained().null_on_delete();
            table.string("action").length(96);
            table.string("target_type").length(64).nullable();
            table.string("target_id").length(64).nullable();
            table.jsonb("metadata");
            table.string("ip_address").length(45).nullable();
            table.timestamp("created_at");

            table.index(["created_at", "id"]);
            table.index(["actor_user_id", "created_at"]);
            table.index(["workspace_id", "created_at"]);
        })
        .await
}
