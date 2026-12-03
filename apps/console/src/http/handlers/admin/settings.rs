use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::actions::audit;
use crate::models::{AppSetting, User};

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateSettingsInput {
    pub registration_enabled: bool,
    pub blocked_subdomain_patterns: String,
    pub default_motd: Option<String>,
    pub grace_hold_seconds: i64,
    pub tcp_port_min: i64,
    pub tcp_port_max: i64,
}

async fn upsert_setting(key: &str, value: serde_json::Value, user_id: i64) -> laravel::Result<()> {
    if let Some(mut existing) = AppSetting::find(key.to_owned()).await? {
        update!(existing {
            value: value,
            updated_by_user_id: Some(user_id),
        })
        .await?;
    } else {
        create!(AppSetting {
            key: key.to_owned(),
            value: value,
            updated_by_user_id: Some(user_id),
        })
        .await?;
    }
    Ok(())
}

pub async fn index(Authenticated(_admin): Authenticated<User>) -> laravel::Result<Page> {
    let registration_enabled = AppSetting::find("registration_enabled".to_owned())
        .await?
        .and_then(|s| s.value.as_bool())
        .unwrap_or(true);

    let blocked_patterns: Vec<String> = AppSetting::find("blocked_subdomain_patterns".to_owned())
        .await?
        .and_then(|s| s.value.as_array().cloned())
        .map(|arr| {
            arr.into_iter()
                .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                .collect()
        })
        .unwrap_or_else(|| vec!["app".into(), "admin".into(), "api".into(), "www".into()]);

    let default_motd = AppSetting::find("default_motd".to_owned())
        .await?
        .and_then(|s| s.value.as_str().map(ToOwned::to_owned))
        .unwrap_or_default();

    let grace_hold_seconds = AppSetting::find("grace_hold_seconds".to_owned())
        .await?
        .and_then(|s| s.value.as_i64())
        .unwrap_or(45);

    let tcp_range = AppSetting::find("tcp_port_range".to_owned()).await?;
    let tcp_port_min = tcp_range
        .as_ref()
        .and_then(|s| s.value.get("min").and_then(serde_json::Value::as_i64))
        .unwrap_or(20_000);
    let tcp_port_max = tcp_range
        .as_ref()
        .and_then(|s| s.value.get("max").and_then(serde_json::Value::as_i64))
        .unwrap_or(40_000);

    Ok(inertia::render(
        "admin/settings/index",
        props! {
            registrationEnabled => registration_enabled,
            blockedSubdomainPatterns => blocked_patterns.join("\n"),
            defaultMotd => default_motd,
            graceHoldSeconds => grace_hold_seconds,
            tcpPortMin => tcp_port_min,
            tcpPortMax => tcp_port_max,
        },
    ))
}

pub async fn update_settings(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    Valid(input): Valid<UpdateSettingsInput>,
) -> laravel::Result<Redirect> {
    let patterns: Vec<String> = input
        .blocked_subdomain_patterns
        .lines()
        .map(|l| l.trim().to_ascii_lowercase())
        .filter(|l| !l.is_empty())
        .collect();

    let grace = input.grace_hold_seconds.clamp(5, 600);
    let port_min = input.tcp_port_min.clamp(1024, 65_000);
    let port_max = input.tcp_port_max.clamp(port_min + 1, 65_535);

    upsert_setting(
        "registration_enabled",
        serde_json::json!(input.registration_enabled),
        admin.id,
    )
    .await?;
    upsert_setting("blocked_subdomain_patterns", serde_json::json!(patterns), admin.id).await?;
    upsert_setting(
        "default_motd",
        serde_json::json!(input.default_motd.unwrap_or_default().trim()),
        admin.id,
    )
    .await?;
    upsert_setting("grace_hold_seconds", serde_json::json!(grace), admin.id).await?;
    upsert_setting(
        "tcp_port_range",
        serde_json::json!({ "min": port_min, "max": port_max }),
        admin.id,
    )
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.settings.updated",
        Some("app_setting"),
        None,
        serde_json::json!({
            "registration_enabled": input.registration_enabled,
            "blocked_count": patterns.len(),
            "grace_hold_seconds": grace,
            "tcp_port_range": [port_min, port_max],
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/settings").with("status", "Global settings updated."))
}
