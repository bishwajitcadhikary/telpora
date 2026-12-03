use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde_json::json;

use crate::actions::workspaces;
use crate::models::User;

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let user = request.user::<User>().await?;
        let (auth_user, user_workspaces, active_workspace_id) = if let Some(ref u) = user {
            let ws_list = workspaces::list_user_workspaces(u).await.unwrap_or_default();
            let active_id = workspaces::active_workspace_for_request(u, request)
                .await
                .map(|(ws, _)| ws.id)
                .ok();
            (
                Some(json!({
                    "id": u.id,
                    "name": u.name,
                    "email": u.email,
                    "role": u.role,
                    "email_verified": u.email_verified_at.is_some(),
                    "two_factor_enabled": u.has_two_factor_enabled(),
                })),
                ws_list,
                active_id,
            )
        } else {
            (None, Vec::new(), None)
        };

        let impersonating = request.session().ok().and_then(|session| {
            let admin_id = session.get::<i64>("impersonator_user_id")?;
            let admin_name = session
                .get::<String>("impersonator_name")
                .unwrap_or_else(|| "Admin".to_owned());
            Some(json!({
                "admin_id": admin_id,
                "admin_name": admin_name,
            }))
        });

        Ok(props! {
            name => laravel::config().app.name.clone(),
            auth => json!({ "user": auth_user }),
            workspaces => user_workspaces,
            activeWorkspaceId => active_workspace_id,
            impersonating => impersonating,
            status => request.session().ok().and_then(|session| session.get::<String>("status")),
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("error")
    }
}
