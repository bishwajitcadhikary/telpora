mod inspire;
mod prune_webhook_inbox;
mod sync_ip_presets;
mod verify_domains;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.command("inspire").hourly();
    schedule.command("domains:verify").hourly();
    schedule.command("ip-presets:sync").daily();
    schedule.command("inbox:prune").hourly();
}
