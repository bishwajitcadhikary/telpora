use laravel::queue::{Queueable, job};
use serde::{Deserialize, Serialize};

use crate::actions::{alerts, domains};
use crate::models::CustomDomain;

#[derive(Debug, Clone, Serialize, Deserialize, Queueable)]
pub struct VerifyDomainDns {
    pub custom_domain_id: i64,
}

#[job]
impl VerifyDomainDns {
    pub async fn handle(self) -> laravel::Result<()> {
        let Some(domain) = CustomDomain::find(self.custom_domain_id).await? else {
            return Ok(());
        };
        let workspace_id = domain.workspace_id;
        let domain_name = domain.domain.clone();
        let previous_status = domain.dns_status.clone();

        let updated = domains::verify_domain_dns(domain).await?;
        // Only emit `domain.dns_failed` on state transition into `failed` (prevents repeated alert storms).
        if updated.dns_status == "failed" && previous_status != "failed" {
            let reason = updated
                .dns_failure_reason
                .as_deref()
                .unwrap_or("DNS verification failed.");
            let _ = alerts::trigger_workspace_event(
                workspace_id,
                "domain.dns_failed",
                &format!("Custom domain `{domain_name}` failed DNS verification: {reason}"),
                serde_json::json!({
                    "domain": domain_name,
                    "reason": reason,
                }),
            )
            .await;
        }
        Ok(())
    }
}
