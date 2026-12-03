use laravel::console::{Console, command};

use crate::actions::tunnels;

/// Reap active tunnel sessions belonging to offline/crashed edge nodes.
#[command("tunnels:reap-stale")]
async fn reap_stale_tunnels(console: &mut Console) -> laravel::Result<()> {
    let reaped = tunnels::reap_stale_sessions().await?;
    console.line(format!("Reaped {reaped} stale tunnel session(s)."));
    Ok(())
}
