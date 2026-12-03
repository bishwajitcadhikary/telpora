use laravel::broadcast::Channels;
use laravel::prelude::Request;

use crate::models::{User, WorkspaceMember};

pub fn routes(channel: &mut Channels) {
    channel.private("admin.tunnels", async |request: Request| {
        match request.user::<User>().await {
            Ok(Some(user)) => user.is_admin() && !user.is_suspended(),
            _ => false,
        }
    });

    channel.private("workspace.{workspace_id}", async |request: Request| {
        let Ok(Some(user)) = request.user::<User>().await else {
            return false;
        };
        if user.is_admin() && !user.is_suspended() {
            return true;
        }
        let Some(ws_id) = request.route_as::<i64>("workspace_id").ok() else {
            return false;
        };
        WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(ws_id) & WorkspaceMember::user_id.eq(user.id))
            .first()
            .await
            .ok()
            .flatten()
            .is_some()
    });
}
