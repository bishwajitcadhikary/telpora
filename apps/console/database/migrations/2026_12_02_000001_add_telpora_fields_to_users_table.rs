use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.string("role").length(32).default("user");
            table.timestamp("suspended_at").nullable();
            table.text("suspension_reason").nullable();
        })
        .await?;

    tx.query("ALTER TABLE users ALTER COLUMN password DROP NOT NULL")
        .statement()
        .await?;

    Ok(())
}
