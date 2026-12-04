use laravel::config::Section;
use laravel::inertia::{self, Page, props};

use crate::config::telpora::Telpora;
use crate::http::handlers::marketing;

pub async fn show(telpora: Section<Telpora>) -> Page {
    let ctx = marketing::site_context(&telpora);

    inertia::render(
        "welcome",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}
