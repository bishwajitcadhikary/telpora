use laravel::auth::{Auth, Authenticated};
use laravel::http::StatusCode;
use laravel::prelude::*;

use crate::actions::audit;
use crate::models::User;

pub const IMPERSONATOR_USER_ID_KEY: &str = "impersonator_user_id";
pub const IMPERSONATOR_NAME_KEY: &str = "impersonator_name";

pub async fn start(
    Authenticated(admin): Authenticated<User>,
    auth: Auth<User>,
    session: Session,
    target: User,
) -> laravel::Result<Redirect> {
    if session.get::<i64>(IMPERSONATOR_USER_ID_KEY).is_some() {
        return Err(laravel::Error::new(
            StatusCode::FORBIDDEN,
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "Nested impersonation is forbidden.",
            ),
        ));
    }

    if target.id == admin.id || target.is_super_admin() {
        return Err(laravel::Error::new(
            StatusCode::FORBIDDEN,
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "Cannot impersonate yourself or a super-admin.",
            ),
        ));
    }

    if target.is_suspended() {
        return Ok(Redirect::to("/admin/users").with("status", "Cannot impersonate a suspended user."));
    }

    session.put(IMPERSONATOR_USER_ID_KEY, admin.id);
    session.put(IMPERSONATOR_NAME_KEY, admin.name.clone());
    session.forget(crate::actions::workspaces::ACTIVE_WORKSPACE_SESSION_KEY);

    auth.login(&target).await?;

    audit::record(
        Some(target.id),
        Some(admin.id),
        None,
        "admin.impersonation.start",
        Some("user"),
        Some(target.id.to_string()),
        serde_json::json!({
            "admin_id": admin.id,
            "target_email": target.email,
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/dashboard").with("status", format!("Now impersonating {}.", target.email)))
}

pub async fn stop(
    Authenticated(current): Authenticated<User>,
    auth: Auth<User>,
    session: Session,
) -> laravel::Result<Redirect> {
    let Some(admin_id) = session.get::<i64>(IMPERSONATOR_USER_ID_KEY) else {
        return Ok(Redirect::to("/dashboard"));
    };

    let admin = User::find_or_fail(admin_id).await?;
    session.forget(IMPERSONATOR_USER_ID_KEY);
    session.forget(IMPERSONATOR_NAME_KEY);
    session.forget(crate::actions::workspaces::ACTIVE_WORKSPACE_SESSION_KEY);

    auth.login(&admin).await?;

    audit::record(
        Some(current.id),
        Some(admin.id),
        None,
        "admin.impersonation.stop",
        Some("user"),
        Some(current.id.to_string()),
        serde_json::json!({
            "admin_id": admin.id,
            "target_email": current.email,
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/users").with("status", "Returned to your administrator session."))
}
