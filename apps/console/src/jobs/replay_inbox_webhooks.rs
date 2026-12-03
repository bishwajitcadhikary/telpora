use laravel::queue::{Queueable, job};
use serde::{Deserialize, Serialize};

use crate::actions::webhook_inbox;

#[derive(Debug, Clone, Serialize, Deserialize, Queueable)]
pub struct ReplayInboxWebhooks {
    pub reserved_subdomain_id: i64,
}

#[job]
impl ReplayInboxWebhooks {
    pub async fn handle(self) -> laravel::Result<()> {
        let replayed = webhook_inbox::replay_all_queued_for_subdomain(self.reserved_subdomain_id, None).await?;
        tracing::info!(
            reserved_subdomain_id = self.reserved_subdomain_id,
            count = replayed.len(),
            "replayed queued webhook inbox deliveries"
        );
        Ok(())
    }
}
