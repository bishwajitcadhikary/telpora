use laravel::model::{BelongsTo, model};
use laravel::time::Timestamp;

use crate::models::Workspace;

#[model(table = "workspace_usage_monthly")]
pub struct WorkspaceUsageMonthly {
    pub id: i64,
    pub workspace_id: i64,
    pub period_ym: String,
    pub bytes_in: i64,
    pub bytes_out: i64,
    pub request_count: i64,
    pub cooldown_count: i32,
    pub quota_warned_80_at: Option<Timestamp>,
    pub quota_warned_100_at: Option<Timestamp>,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
}

impl WorkspaceUsageMonthly {
    pub fn total_bytes(&self) -> i64 {
        self.bytes_in.saturating_add(self.bytes_out)
    }
}
