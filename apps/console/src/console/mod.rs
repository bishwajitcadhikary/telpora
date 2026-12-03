mod prune_expired_auth;
mod prune_webhook_inbox;
mod reap_stale_tunnels;
mod sync_ip_presets;
mod verify_domains;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule
        .command("tunnels:reap-stale")
        .every_five_minutes()
        .without_overlapping();
    schedule.command("domains:verify").hourly().without_overlapping();
    schedule.command("ip-presets:sync").daily().without_overlapping();
    schedule.command("inbox:prune").hourly().without_overlapping();
    schedule.command("auth:prune-expired").hourly().without_overlapping();
}
