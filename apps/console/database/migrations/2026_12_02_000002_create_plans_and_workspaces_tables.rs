use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("plans", |table| {
            table.id();
            table.string("slug").length(64).unique();
            table.string("name").length(120);
            table.text("description").nullable();
            table.boolean("is_default").default(false);
            table.integer("max_concurrent_tunnels").default(2);
            table.integer("max_reserved_subdomains").default(1);
            table.integer("max_custom_domains").default(0);
            table.integer("max_static_tcp_ports").default(0);
            table.big_integer("monthly_bandwidth_bytes").default(1_073_741_824_i64);
            table.integer("max_session_minutes").default(60);
            table.integer("cooldown_minutes").default(15);
            table.integer("requests_per_minute").default(120);
            table.big_integer("max_payload_bytes").default(10_485_760_i64);
            table.boolean("allow_custom_subdomains").default(false);
            table.boolean("allow_tcp").default(false);
            table.boolean("allow_webhook_inbox").default(false);
            table.integer("inbox_retention_hours").default(24);
            table.boolean("skip_interstitial").default(false);
            table.string("external_price_id").length(255).nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("workspaces", |table| {
            table.id();
            table.string("name").length(120);
            table.string("slug").length(120).unique();
            table.foreign_id("owner_id").references("users").restrict_on_delete();
            table.boolean("is_personal").default(false);
            table.foreign_id("plan_id").references("plans").restrict_on_delete();
            table.jsonb("limit_overrides").nullable();
            table.timestamp("cooldown_ends_at").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("workspace_members", |table| {
            table.id();
            table.foreign_id("workspace_id").constrained().cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("role").length(32).default("member");
            table.timestamps();

            table.unique(["workspace_id", "user_id"]);
        })
        .await
}
