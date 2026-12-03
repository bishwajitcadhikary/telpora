use laravel::model::model;
use laravel::time::Timestamp;

#[model(table = "audit_logs")]
pub struct AuditLog {
    pub id: i64,
    pub actor_user_id: Option<i64>,
    pub impersonator_user_id: Option<i64>,
    pub workspace_id: Option<i64>,
    pub action: String,
    pub target_type: Option<String>,
    pub target_id: Option<String>,
    pub metadata: serde_json::Value,
    pub ip_address: Option<String>,
    pub created_at: Timestamp,
}
