use laravel::config::Section;
use laravel::inertia::{self, Page, props};

use crate::config::telpora::Telpora;

pub async fn show(telpora: Section<Telpora>) -> Page {
    inertia::render(
        "welcome",
        props! {
            appHost => telpora.app_host.clone(),
            tunnelDomain => telpora.tunnel_domain.clone(),
            protocolVersion => telpora_protocol::PROTOCOL_VERSION,
        },
    )
}
