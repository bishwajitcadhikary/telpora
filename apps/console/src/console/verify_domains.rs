use laravel::console::{Console, command};

use crate::jobs::verify_domain_dns::VerifyDomainDns;
use crate::models::CustomDomain;

/// Re-verify DNS records for all configured custom domains.
#[command("domains:verify")]
async fn verify_domains(console: &mut Console) -> laravel::Result<()> {
    let domains = CustomDomain::query().get().await?;
    let count = domains.len();
    for domain in domains {
        VerifyDomainDns {
            custom_domain_id: domain.id,
        }
        .dispatch()
        .await?;
    }
    console.line(format!("Queued DNS verification for {count} custom domain(s)."));
    Ok(())
}
