use laravel::auth::Authenticated;
use laravel::prelude::*;

use crate::http::handlers::custom_domains;
use crate::jobs::verify_domain_dns::VerifyDomainDns;
use crate::models::{CustomDomain, CustomDomainPolicy, User};

pub async fn store(Authenticated(user): Authenticated<User>, custom_domain: CustomDomain) -> laravel::Result<Redirect> {
    user.authorize(CustomDomainPolicy::update, &custom_domain).await?;

    let domain_name = custom_domain.domain.clone();
    VerifyDomainDns {
        custom_domain_id: custom_domain.id,
    }
    .dispatch()
    .await?;

    Ok(redirect!(custom_domains::index).with("status", format!("Queued DNS verification for `{domain_name}`.")))
}
