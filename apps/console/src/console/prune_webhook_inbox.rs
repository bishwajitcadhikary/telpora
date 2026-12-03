use laravel::console::{Console, command};

use crate::actions::webhook_inbox;

/// Delete expired cloud webhook inbox deliveries.
#[command("inbox:prune")]
async fn prune_webhook_inbox(console: &mut Console) -> laravel::Result<()> {
    let deleted = webhook_inbox::prune_expired_deliveries().await?;
    console.line(format!("Pruned {deleted} expired webhook inbox delivery(s)."));
    Ok(())
}
