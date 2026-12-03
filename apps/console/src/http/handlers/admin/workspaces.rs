use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::audit;
use crate::models::{LimitOverrides, Plan, User, Workspace};

#[derive(Debug, Serialize)]
pub struct AdminWorkspaceRow {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub owner_id: i64,
    pub owner_email: String,
    pub is_personal: bool,
    pub plan_id: i64,
    pub plan_name: String,
    pub limit_overrides: serde_json::Value,
    pub created_at: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateWorkspacePlanInput {
    #[validate(required)]
    pub plan_id: i64,
    pub limit_overrides_json: Option<String>,
}

pub async fn index(Authenticated(_admin): Authenticated<User>) -> laravel::Result<Page> {
    let plans = Plan::query().order_by(Plan::id.asc()).get().await?;
    let workspaces = Workspace::query()
        .order_by(Workspace::created_at.desc())
        .limit(200)
        .get()
        .await?;

    let mut rows = Vec::with_capacity(workspaces.len());
    for ws in workspaces {
        let owner_email = User::find(ws.owner_id)
            .await?
            .map_or_else(|| format!("user#{}", ws.owner_id), |u| u.email);
        let plan_name = plans
            .iter()
            .find(|p| p.id == ws.plan_id)
            .map_or_else(|| format!("plan#{}", ws.plan_id), |p| p.name.clone());
        rows.push(AdminWorkspaceRow {
            id: ws.id,
            name: ws.name,
            slug: ws.slug,
            owner_id: ws.owner_id,
            owner_email,
            is_personal: ws.is_personal,
            plan_id: ws.plan_id,
            plan_name,
            limit_overrides: ws.limit_overrides.unwrap_or_else(|| serde_json::json!({})),
            created_at: ws.created_at.to_string(),
        });
    }

    Ok(inertia::render(
        "admin/workspaces/index",
        props! {
            workspaces => rows,
            plans => plans,
        },
    ))
}

pub async fn update_plan(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    mut workspace: Workspace,
    Valid(input): Valid<UpdateWorkspacePlanInput>,
) -> laravel::Result<Redirect> {
    let plan = Plan::find(input.plan_id)
        .await?
        .ok_or_else(|| laravel::Error::from(InvalidInput::new().with("plan_id", "Selected plan does not exist.")))?;

    let overrides_val = match input.limit_overrides_json.as_deref().map(str::trim) {
        Some(raw) if !raw.is_empty() => {
            // Strict schema validation against `LimitOverrides`!
            let parsed: LimitOverrides = serde_json::from_str(raw).map_err(|e| {
                laravel::Error::from(
                    InvalidInput::new().with("limit_overrides_json", format!("Invalid limit_overrides schema: {e}")),
                )
            })?;
            serde_json::to_value(parsed).unwrap_or_else(|_| serde_json::json!({}))
        }
        _ => serde_json::json!({}),
    };

    let ws_id = workspace.id;
    let ws_name = workspace.name.clone();
    update!(workspace {
        plan_id: plan.id,
        limit_overrides: Some(overrides_val.clone()),
    })
    .await?;

    audit::record(
        Some(admin.id),
        session.get::<i64>("impersonator_user_id"),
        Some(ws_id),
        "plan.overridden",
        Some("workspace"),
        Some(ws_id.to_string()),
        serde_json::json!({
            "plan_id": plan.id,
            "plan_slug": plan.slug,
            "limit_overrides": overrides_val,
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/workspaces").with("status", format!("Updated plan & overrides for `{ws_name}`.")))
}
