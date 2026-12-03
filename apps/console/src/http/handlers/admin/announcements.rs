use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::actions::audit;
use crate::models::{Announcement, Plan, User};

#[laravel::input]
#[validate(authenticated)]
pub struct UpsertAnnouncementInput {
    #[validate(required, max_length(160))]
    pub title: String,
    #[validate(required, max_length(2000))]
    pub message: String,
    pub target_plan_id: Option<i64>,
    #[validate(max_length(32))]
    pub min_client_version: Option<String>,
    pub block_below_min_version: bool,
    pub is_active: bool,
}

pub async fn index(Authenticated(_admin): Authenticated<User>) -> laravel::Result<Page> {
    let announcements = Announcement::query()
        .order_by(Announcement::created_at.desc())
        .get()
        .await?;
    let plans = Plan::query().order_by(Plan::id.asc()).get().await?;

    Ok(inertia::render(
        "admin/announcements/index",
        props! {
            announcements,
            plans,
        },
    ))
}

pub async fn store(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    Valid(input): Valid<UpsertAnnouncementInput>,
) -> laravel::Result<Redirect> {
    let min_ver = input
        .min_client_version
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty());

    let ann = create!(Announcement {
        title: input.title.trim().to_owned(),
        message: input.message.trim().to_owned(),
        target_plan_id: input.target_plan_id.filter(|id| *id > 0),
        min_client_version: min_ver.clone(),
        block_below_min_version: input.block_below_min_version,
        is_active: input.is_active,
    })
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.announcement.created",
        Some("announcement"),
        Some(ann.id.to_string()),
        serde_json::json!({
            "title": ann.title,
            "min_client_version": min_ver,
            "block_below_min_version": input.block_below_min_version,
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/announcements").with("status", "Announcement created."))
}

pub async fn update_announcement(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    mut announcement: Announcement,
    Valid(input): Valid<UpsertAnnouncementInput>,
) -> laravel::Result<Redirect> {
    let ann_id = announcement.id;
    let min_ver = input
        .min_client_version
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty());

    update!(announcement {
        title: input.title.trim().to_owned(),
        message: input.message.trim().to_owned(),
        target_plan_id: input.target_plan_id.filter(|id| *id > 0),
        min_client_version: min_ver.clone(),
        block_below_min_version: input.block_below_min_version,
        is_active: input.is_active,
    })
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.announcement.updated",
        Some("announcement"),
        Some(ann_id.to_string()),
        serde_json::json!({
            "is_active": input.is_active,
            "min_client_version": min_ver,
            "block_below_min_version": input.block_below_min_version,
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/announcements").with("status", "Announcement updated."))
}

pub async fn destroy(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    announcement: Announcement,
) -> laravel::Result<Redirect> {
    let ann_id = announcement.id;
    announcement.delete().await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.announcement.deleted",
        Some("announcement"),
        Some(ann_id.to_string()),
        serde_json::json!({}),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/announcements").with("status", "Announcement deleted."))
}
