use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::{alerts, resources, workspaces};
use crate::models::{AlertChannel, AlertChannelPolicy, User, VALID_ALERT_CHANNEL_TYPES, VALID_ALERT_EVENTS};

#[derive(Debug, Serialize)]
pub struct AlertChannelView {
    pub id: i64,
    pub name: String,
    pub channel_type: String,
    pub events: serde_json::Value,
    pub is_enabled: bool,
    pub destination_preview: String,
    pub last_triggered_at: Option<String>,
    pub last_error: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreAlertChannelInput {
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(required, max_length(24))]
    pub channel_type: String,
    #[validate(max_length(255))]
    pub email: Option<String>,
    #[validate(max_length(2048))]
    pub webhook_url: Option<String>,
    #[validate(max_length(255))]
    pub secret: Option<String>,
    pub events: Vec<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ToggleAlertChannelInput {
    pub is_enabled: bool,
}

pub async fn index(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Page> {
    let (workspace, _plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let channels = AlertChannel::query()
        .filter(AlertChannel::workspace_id.eq(workspace.id))
        .order_by(AlertChannel::created_at.desc())
        .get()
        .await?;

    let rows: Vec<AlertChannelView> = channels
        .iter()
        .map(|c| AlertChannelView {
            id: c.id,
            name: c.name.clone(),
            channel_type: c.channel_type.clone(),
            events: c.events.clone(),
            is_enabled: c.is_enabled,
            destination_preview: alerts::mask_destination(c),
            last_triggered_at: c.last_triggered_at.map(|t| t.to_string()),
            last_error: c.last_error.clone(),
        })
        .collect();

    Ok(inertia::render(
        "alerts/index",
        props! {
            workspace,
            channels => rows,
            validTypes => VALID_ALERT_CHANNEL_TYPES,
            validEvents => VALID_ALERT_EVENTS,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<StoreAlertChannelInput>,
) -> laravel::Result<Redirect> {
    let (workspace, _plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    let created = match resources::create_alert_channel(
        &workspace,
        user.id,
        session.get::<i64>("impersonator_user_id"),
        &input.name,
        &input.channel_type,
        input.email,
        input.webhook_url,
        input.secret,
        input.events,
        "web",
    )
    .await?
    {
        Ok(created) => created,
        Err(err) => return Err(err.into_invalid_input().into()),
    };

    Ok(Redirect::to("/alerts").with("status", format!("Alert channel `{}` created.", created.name)))
}

pub async fn toggle(
    Authenticated(user): Authenticated<User>,
    mut alert_channel: AlertChannel,
    Valid(input): Valid<ToggleAlertChannelInput>,
) -> laravel::Result<Redirect> {
    user.authorize(AlertChannelPolicy::update, &alert_channel).await?;
    update!(alert_channel {
        is_enabled: input.is_enabled,
    })
    .await?;
    Ok(Redirect::to("/alerts").with("status", "Alert channel updated."))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    alert_channel: AlertChannel,
) -> laravel::Result<Redirect> {
    user.authorize(AlertChannelPolicy::delete, &alert_channel).await?;
    alert_channel.delete().await?;
    Ok(Redirect::to("/alerts").with("status", "Alert channel deleted."))
}

pub async fn test_ping(
    Authenticated(user): Authenticated<User>,
    alert_channel: AlertChannel,
) -> laravel::Result<Redirect> {
    user.authorize(AlertChannelPolicy::update, &alert_channel).await?;
    let name = alert_channel.name.clone();
    match alerts::deliver_alert(
        alert_channel,
        "alert.test",
        &format!("Test ping from Telpora for channel `{name}`."),
        r#"{"test":true}"#,
    )
    .await?
    {
        Ok(()) => Ok(Redirect::to("/alerts").with("status", format!("Test alert delivered to `{name}`."))),
        Err(err) => Ok(Redirect::to("/alerts").with("status", format!("Test alert failed: {err}"))),
    }
}
