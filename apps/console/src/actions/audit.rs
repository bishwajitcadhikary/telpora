use laravel::model::create;

use crate::models::AuditLog;

#[allow(clippy::too_many_arguments)]
pub async fn record(
    actor_user_id: Option<i64>,
    impersonator_user_id: Option<i64>,
    workspace_id: Option<i64>,
    action: &str,
    target_type: Option<&str>,
    target_id: Option<String>,
    metadata: serde_json::Value,
    ip_address: Option<String>,
) -> laravel::Result<AuditLog> {
    create!(AuditLog {
        actor_user_id,
        impersonator_user_id,
        workspace_id,
        action,
        target_type,
        target_id,
        metadata,
        ip_address,
        created_at: laravel::now(),
    })
    .await
}
