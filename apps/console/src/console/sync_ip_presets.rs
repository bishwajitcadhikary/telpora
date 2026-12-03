use laravel::console::{Console, command};

use crate::jobs::sync_ip_presets::SyncIpPresets;

/// Sync official provider webhook IP CIDR presets (Stripe, GitHub).
#[command("ip-presets:sync")]
async fn sync_ip_presets(console: &mut Console) -> laravel::Result<()> {
    SyncIpPresets.dispatch().await?;
    console.line("Queued provider IP preset sync (stripe, github).");
    Ok(())
}
