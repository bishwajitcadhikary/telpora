use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{audit, resources, workspaces};
use crate::config::Telpora;
use crate::models::{CustomDomain, CustomDomainPolicy, User};

#[laravel::input]
#[validate(authenticated)]
pub struct CreateCustomDomainInput {
    #[validate(required, max_length(253))]
    pub domain: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateCustomDomainInput {
    #[validate(max_length(16384))]
    pub error_page_html: Option<String>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
) -> laravel::Result<Page> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;
    let limits = workspace.effective_limits(&plan);
    let custom_domains = CustomDomain::query()
        .filter(CustomDomain::workspace_id.eq(workspace.id))
        .order_by(CustomDomain::created_at.desc())
        .get()
        .await?;
    let telpora = Telpora::current();

    Ok(inertia::render(
        "domains/index",
        props! {
            workspace,
            plan,
            limits,
            domains => custom_domains,
            tunnelDomain => telpora.tunnel_domain,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: laravel::session::Session,
    Valid(input): Valid<CreateCustomDomainInput>,
) -> laravel::Result<Redirect> {
    let (workspace, plan) = workspaces::active_workspace_for_session(&user, &session).await?;

    let created = match resources::create_custom_domain(&workspace, &plan, user.id, &input.domain, "web").await? {
        Ok(created) => created,
        Err(err) => return Err(err.into_invalid_input().into()),
    };

    Ok(redirect!(index).with(
        "status",
        format!(
            "Added `{}`. Configure the CNAME and TXT records below, then click Verify DNS.",
            created.domain
        ),
    ))
}

pub async fn update_domain(
    Authenticated(user): Authenticated<User>,
    custom_domain: CustomDomain,
    Valid(input): Valid<UpdateCustomDomainInput>,
) -> laravel::Result<Redirect> {
    user.authorize(CustomDomainPolicy::update, &custom_domain).await?;

    let workspace_id = custom_domain.workspace_id;
    let updated = match resources::update_custom_domain_error_page(
        workspace_id,
        user.id,
        custom_domain,
        input.error_page_html,
        "web",
    )
    .await?
    {
        Ok(updated) => updated,
        Err(err) => return Err(err.into_invalid_input().into()),
    };

    Ok(redirect!(index).with(
        "status",
        format!("Saved custom offline 404 page for `{}`.", updated.domain),
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    custom_domain: CustomDomain,
) -> laravel::Result<Redirect> {
    user.authorize(CustomDomainPolicy::delete, &custom_domain).await?;

    let domain_name = custom_domain.domain.clone();
    let workspace_id = custom_domain.workspace_id;
    let record_id = custom_domain.id;

    custom_domain.delete().await?;

    audit::record(
        Some(user.id),
        None,
        Some(workspace_id),
        "domain.deleted",
        Some("custom_domain"),
        Some(record_id.to_string()),
        serde_json::json!({ "domain": domain_name }),
        None,
    )
    .await?;

    Ok(redirect!(index).with("status", format!("Removed custom domain `{domain_name}`.")))
}
