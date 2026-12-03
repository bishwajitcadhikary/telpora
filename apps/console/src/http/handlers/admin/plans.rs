use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::actions::audit;
use crate::models::{Plan, User, Workspace};

#[laravel::input]
#[validate(authenticated)]
pub struct UpsertPlanInput {
    #[validate(required, max_length(64))]
    pub slug: String,
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(max_length(500))]
    pub description: Option<String>,
    pub max_concurrent_tunnels: i32,
    pub max_reserved_subdomains: i32,
    pub max_custom_domains: i32,
    pub max_static_tcp_ports: i32,
    pub monthly_bandwidth_bytes: i64,
    pub max_session_minutes: i32,
    pub cooldown_minutes: i32,
    pub requests_per_minute: i32,
    pub max_payload_bytes: i64,
    pub allow_custom_subdomains: bool,
    pub allow_tcp: bool,
    pub allow_webhook_inbox: bool,
    pub inbox_retention_hours: i32,
    pub skip_interstitial: bool,
    pub is_default: Option<bool>,
}

pub async fn index(Authenticated(_admin): Authenticated<User>) -> laravel::Result<Page> {
    let plans = Plan::query().order_by(Plan::id.asc()).get().await?;
    Ok(inertia::render("admin/plans/index", props! { plans }))
}

pub async fn store(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    Valid(input): Valid<UpsertPlanInput>,
) -> laravel::Result<Redirect> {
    let slug = input.slug.trim().to_ascii_lowercase();
    if Plan::query().filter(Plan::slug.eq(&slug)).first().await?.is_some() {
        return Err(InvalidInput::new()
            .with("slug", format!("Plan slug `{slug}` already exists."))
            .into());
    }

    let plan = create!(Plan {
        slug: slug.clone(),
        name: input.name.trim().to_owned(),
        description: input.description.filter(|s| !s.trim().is_empty()),
        is_default: input.is_default.unwrap_or(false),
        max_concurrent_tunnels: input.max_concurrent_tunnels,
        max_reserved_subdomains: input.max_reserved_subdomains,
        max_custom_domains: input.max_custom_domains,
        max_static_tcp_ports: input.max_static_tcp_ports,
        monthly_bandwidth_bytes: input.monthly_bandwidth_bytes,
        max_session_minutes: input.max_session_minutes,
        cooldown_minutes: input.cooldown_minutes,
        requests_per_minute: input.requests_per_minute,
        max_payload_bytes: input.max_payload_bytes,
        allow_custom_subdomains: input.allow_custom_subdomains,
        allow_tcp: input.allow_tcp,
        allow_webhook_inbox: input.allow_webhook_inbox,
        inbox_retention_hours: input.inbox_retention_hours,
        skip_interstitial: input.skip_interstitial,
    })
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.plan.created",
        Some("plan"),
        Some(plan.id.to_string()),
        serde_json::json!({ "slug": slug, "name": plan.name }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/plans").with("status", format!("Created plan `{}`.", plan.name)))
}

pub async fn update_plan(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    mut plan: Plan,
    Valid(input): Valid<UpsertPlanInput>,
) -> laravel::Result<Redirect> {
    let plan_id = plan.id;
    let slug = input.slug.trim().to_ascii_lowercase();

    update!(plan {
        slug: slug.clone(),
        name: input.name.trim().to_owned(),
        description: input.description.filter(|s| !s.trim().is_empty()),
        is_default: input.is_default.unwrap_or(plan.is_default),
        max_concurrent_tunnels: input.max_concurrent_tunnels,
        max_reserved_subdomains: input.max_reserved_subdomains,
        max_custom_domains: input.max_custom_domains,
        max_static_tcp_ports: input.max_static_tcp_ports,
        monthly_bandwidth_bytes: input.monthly_bandwidth_bytes,
        max_session_minutes: input.max_session_minutes,
        cooldown_minutes: input.cooldown_minutes,
        requests_per_minute: input.requests_per_minute,
        max_payload_bytes: input.max_payload_bytes,
        allow_custom_subdomains: input.allow_custom_subdomains,
        allow_tcp: input.allow_tcp,
        allow_webhook_inbox: input.allow_webhook_inbox,
        inbox_retention_hours: input.inbox_retention_hours,
        skip_interstitial: input.skip_interstitial,
    })
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.plan.updated",
        Some("plan"),
        Some(plan_id.to_string()),
        serde_json::json!({ "slug": slug }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/plans").with("status", "Plan updated."))
}

pub async fn destroy(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    plan: Plan,
) -> laravel::Result<Redirect> {
    if plan.is_default {
        return Ok(Redirect::to("/admin/plans").with("status", "Cannot delete the default plan."));
    }
    let in_use = Workspace::query()
        .filter(Workspace::plan_id.eq(plan.id))
        .count()
        .await?;
    if in_use > 0 {
        return Ok(Redirect::to("/admin/plans").with(
            "status",
            format!("Cannot delete plan `{}` while {in_use} workspace(s) use it.", plan.name),
        ));
    }

    let plan_id = plan.id;
    let plan_slug = plan.slug.clone();
    plan.delete().await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        None,
        "admin.plan.deleted",
        Some("plan"),
        Some(plan_id.to_string()),
        serde_json::json!({ "slug": plan_slug }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/plans").with("status", "Plan deleted."))
}
