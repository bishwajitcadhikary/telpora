use laravel::config::Section;
use laravel::http::header::CONTENT_TYPE;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::config::telpora::Telpora;
use crate::http::handlers::api::regions::current_regions;
use crate::mail::support_inquiry::SupportInquiryEmail;
use crate::models::{Announcement, Plan};

pub const DOCS_ROUTES: &[(&str, &str)] = &[
    ("getting-started", "installation"),
    ("getting-started", "quickstart"),
    ("getting-started", "concepts"),
    ("guides", "http-and-static"),
    ("guides", "tcp-tunnels"),
    ("guides", "framework-detection"),
    ("guides", "project-config"),
    ("guides", "custom-domains"),
    ("inspector", "local-inspector"),
    ("inspector", "breakpoints-and-mocks"),
    ("inspector", "webhook-decoders"),
    ("inspector", "webhook-inbox"),
    ("desktop", "workbench"),
    ("ai", "mcp-server"),
    ("security", "edge-policies"),
    ("reference", "cli"),
    ("reference", "api"),
    ("self-hosting", "deployment"),
];

pub const COMPARE_SLUGS: &[&str] = &["ngrok", "cloudflare-tunnel", "expose", "tailscale-funnel"];

pub const USE_CASE_SLUGS: &[&str] = &["webhooks", "ai-agents", "client-previews", "self-hosting"];

pub const BLOG_SLUGS: &[&str] = &[
    "yamux-over-websockets",
    "split-domains-and-caddy-on-demand-tls",
    "debugging-ai-agents-and-mcp-without-leaking-secrets",
    "cloud-webhook-inbox-offline-capture",
];

#[derive(Debug, Clone, Serialize)]
pub struct SiteContext {
    pub app_host: String,
    pub tunnel_domain: String,
    pub protocol_version: u16,
    pub app_version: String,
    pub support_email: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicPlan {
    pub id: i64,
    pub slug: String,
    pub name: String,
    pub description: Option<String>,
    pub is_default: bool,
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
}

impl From<Plan> for PublicPlan {
    fn from(plan: Plan) -> Self {
        Self {
            id: plan.id,
            slug: plan.slug,
            name: plan.name,
            description: plan.description,
            is_default: plan.is_default,
            max_concurrent_tunnels: plan.max_concurrent_tunnels,
            max_reserved_subdomains: plan.max_reserved_subdomains,
            max_custom_domains: plan.max_custom_domains,
            max_static_tcp_ports: plan.max_static_tcp_ports,
            monthly_bandwidth_bytes: plan.monthly_bandwidth_bytes,
            max_session_minutes: plan.max_session_minutes,
            cooldown_minutes: plan.cooldown_minutes,
            requests_per_minute: plan.requests_per_minute,
            max_payload_bytes: plan.max_payload_bytes,
            allow_custom_subdomains: plan.allow_custom_subdomains,
            allow_tcp: plan.allow_tcp,
            allow_webhook_inbox: plan.allow_webhook_inbox,
            inbox_retention_hours: plan.inbox_retention_hours,
            skip_interstitial: plan.skip_interstitial,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicAnnouncement {
    pub id: i64,
    pub title: String,
    pub message: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicRegionStatus {
    pub id: String,
    pub label: String,
    pub status: String,
}

pub fn app_version() -> String {
    std::env::var("TELPORA_LATEST_CLI_VERSION")
        .ok()
        .map(|value| value.trim().trim_start_matches('v').to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned())
}

pub fn support_email() -> String {
    std::env::var("TELPORA_SUPPORT_EMAIL")
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "support@telpora.com".to_owned())
}

pub fn site_context(telpora: &Telpora) -> SiteContext {
    SiteContext {
        app_host: telpora.app_host.clone(),
        tunnel_domain: telpora.tunnel_domain.clone(),
        protocol_version: telpora_protocol::PROTOCOL_VERSION,
        app_version: app_version(),
        support_email: support_email(),
    }
}

fn site_base_url(telpora: &Telpora) -> String {
    if let Ok(raw) = std::env::var("APP_URL") {
        let trimmed = raw.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_owned();
        }
    }
    let scheme = if telpora.app_host.contains("localhost") || telpora.app_host.starts_with("127.0.0.1") {
        "http"
    } else {
        "https"
    };
    format!("{scheme}://{}", telpora.app_host)
}

pub async fn features(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/features",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn download(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/download",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn pricing(telpora: Section<Telpora>) -> laravel::Result<Page> {
    let ctx = site_context(&telpora);
    let plans: Vec<PublicPlan> = Plan::query()
        .order_by(Plan::id.asc())
        .get()
        .await?
        .into_iter()
        .map(PublicPlan::from)
        .collect();

    Ok(inertia::render(
        "marketing/pricing",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
            plans => plans,
        },
    ))
}

pub async fn compare_index(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/compare-index",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn compare_show(telpora: Section<Telpora>, request: Request) -> laravel::Result<Page> {
    let slug = request.route_as::<String>("slug").unwrap_or_default();
    if !COMPARE_SLUGS.contains(&slug.as_str()) {
        return Err(laravel::abort(404));
    }
    let ctx = site_context(&telpora);
    Ok(inertia::render(
        "marketing/compare-show",
        props! {
            slug => slug,
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    ))
}

pub async fn use_cases_index(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/use-cases-index",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn use_cases_show(telpora: Section<Telpora>, request: Request) -> laravel::Result<Page> {
    let slug = request.route_as::<String>("slug").unwrap_or_default();
    if !USE_CASE_SLUGS.contains(&slug.as_str()) {
        return Err(laravel::abort(404));
    }
    let ctx = site_context(&telpora);
    Ok(inertia::render(
        "marketing/use-cases-show",
        props! {
            slug => slug,
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    ))
}

pub async fn security(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/security",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
            supportEmail => ctx.support_email,
        },
    )
}

pub async fn status(telpora: Section<Telpora>) -> laravel::Result<Page> {
    let ctx = site_context(&telpora);

    let db_ok = match laravel::db::default_connection() {
        Ok(conn) => conn.query("SELECT 1").statement().await.is_ok(),
        Err(_) => false,
    };

    let redis_status = match std::env::var("REDIS_URL")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
    {
        None => "disabled",
        Some(url) => match redis::Client::open(url) {
            Ok(client) => match tokio::time::timeout(
                std::time::Duration::from_secs(2),
                client.get_multiplexed_async_connection(),
            )
            .await
            {
                Ok(Ok(mut conn)) => {
                    let ping: Result<String, _> = redis::cmd("PING").query_async(&mut conn).await;
                    if ping.is_ok() { "ok" } else { "error" }
                }
                _ => "error",
            },
            Err(_) => "error",
        },
    };

    let regions = current_regions().await;
    let public_regions: Vec<PublicRegionStatus> = regions
        .regions
        .into_iter()
        .map(|region| PublicRegionStatus {
            id: region.id,
            label: region.label,
            status: "operational".to_owned(),
        })
        .collect();

    let now_ts: laravel::time::Timestamp = laravel::now().into();
    let announcements: Vec<PublicAnnouncement> = Announcement::query()
        .filter(Announcement::is_active.eq(true))
        .order_by(Announcement::created_at.desc())
        .get()
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|ann| ann.target_plan_id.is_none())
        .filter(|ann| ann.starts_at.is_none_or(|start| now_ts >= start))
        .filter(|ann| ann.ends_at.is_none_or(|end| now_ts <= end))
        .take(10)
        .map(|ann| PublicAnnouncement {
            id: ann.id,
            title: ann.title,
            message: ann.message,
            created_at: ann.created_at.to_string(),
        })
        .collect();

    Ok(inertia::render(
        "marketing/status",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
            coreStatus => if db_ok { "operational" } else { "degraded" },
            routingStatus => match redis_status {
                "ok" => "operational",
                "disabled" => "standby",
                _ => "degraded",
            },
            overallOperational => db_ok && redis_status != "error",
            defaultRegion => regions.default_region,
            regions => public_regions,
            announcements => announcements,
        },
    ))
}

pub async fn blog_index(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/blog-index",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn blog_show(telpora: Section<Telpora>, request: Request) -> laravel::Result<Page> {
    let slug = request.route_as::<String>("slug").unwrap_or_default();
    if !BLOG_SLUGS.contains(&slug.as_str()) {
        return Err(laravel::abort(404));
    }
    let ctx = site_context(&telpora);
    Ok(inertia::render(
        "marketing/blog-show",
        props! {
            slug => slug,
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    ))
}

pub async fn changelog(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/changelog",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn support(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/support",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
            supportEmail => ctx.support_email,
        },
    )
}

#[laravel::input]
#[validate(anyone)]
pub struct SupportContactInput {
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(required, email, max_length(255))]
    pub email: String,
    #[validate(required, max_length(64))]
    pub topic: String,
    #[validate(required, min_length(10), max_length(4000))]
    pub message: String,
    #[validate(max_length(120))]
    pub website: Option<String>,
}

pub async fn submit_support(Valid(input): Valid<SupportContactInput>) -> laravel::Result<Redirect> {
    // Honeypot anti-spam trap: silently succeed without dispatching mail.
    if input.website.as_deref().map(str::trim).is_some_and(|v| !v.is_empty()) {
        return Ok(Redirect::to("/support").with("status", "Your message has been received. We will reply shortly."));
    }

    let email = input.email.trim().to_owned();
    let inquiry = SupportInquiryEmail {
        name: input.name.trim().to_owned(),
        email: email.clone(),
        topic: input.topic.trim().to_owned(),
        message: input.message.trim().to_owned(),
    };

    laravel::mail::to(support_email()).send(inquiry).await?;

    Ok(Redirect::to("/support").with(
        "status",
        format!("Support request sent. We will reply to {email} shortly."),
    ))
}

pub async fn docs_index(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "docs/show",
        props! {
            section => Option::<String>::None,
            slug => Option::<String>::None,
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    )
}

pub async fn docs_show(telpora: Section<Telpora>, request: Request) -> laravel::Result<Page> {
    let section = request.route_as::<String>("section").unwrap_or_default();
    let slug = request.route_as::<String>("slug").unwrap_or_default();
    if !DOCS_ROUTES
        .iter()
        .any(|(valid_section, valid_slug)| *valid_section == section && *valid_slug == slug)
    {
        return Err(laravel::abort(404));
    }
    let ctx = site_context(&telpora);
    Ok(inertia::render(
        "docs/show",
        props! {
            section => Some(section),
            slug => Some(slug),
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
        },
    ))
}

pub async fn about(telpora: Section<Telpora>) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/about",
        props! {
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
            supportEmail => ctx.support_email,
        },
    )
}

async fn render_legal(telpora: Section<Telpora>, document: &'static str) -> Page {
    let ctx = site_context(&telpora);
    inertia::render(
        "marketing/legal",
        props! {
            document => document,
            appHost => ctx.app_host,
            tunnelDomain => ctx.tunnel_domain,
            protocolVersion => ctx.protocol_version,
            appVersion => ctx.app_version,
            supportEmail => ctx.support_email,
        },
    )
}

pub async fn privacy(telpora: Section<Telpora>) -> Page {
    render_legal(telpora, "privacy").await
}

pub async fn terms(telpora: Section<Telpora>) -> Page {
    render_legal(telpora, "terms").await
}

pub async fn license(telpora: Section<Telpora>) -> Page {
    render_legal(telpora, "license").await
}

pub async fn sitemap_xml(telpora: Section<Telpora>) -> Response {
    let base = site_base_url(&telpora);
    let mut paths: Vec<String> = vec![
        "/".to_owned(),
        "/features".to_owned(),
        "/download".to_owned(),
        "/pricing".to_owned(),
        "/compare".to_owned(),
        "/use-cases".to_owned(),
        "/security".to_owned(),
        "/status".to_owned(),
        "/blog".to_owned(),
        "/changelog".to_owned(),
        "/support".to_owned(),
        "/docs".to_owned(),
        "/about".to_owned(),
        "/privacy".to_owned(),
        "/terms".to_owned(),
        "/license".to_owned(),
    ];

    for slug in COMPARE_SLUGS {
        paths.push(format!("/compare/{slug}"));
    }
    for slug in USE_CASE_SLUGS {
        paths.push(format!("/use-cases/{slug}"));
    }
    for slug in BLOG_SLUGS {
        paths.push(format!("/blog/{slug}"));
    }
    for (section, slug) in DOCS_ROUTES {
        paths.push(format!("/docs/{section}/{slug}"));
    }

    let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    xml.push_str("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");
    for path in paths {
        xml.push_str(&format!("  <url><loc>{base}{path}</loc></url>\n"));
    }
    xml.push_str("</urlset>\n");

    (StatusCode::OK, [(CONTENT_TYPE, "application/xml; charset=utf-8")], xml).into_response()
}

pub async fn robots_txt(telpora: Section<Telpora>) -> Response {
    let base = site_base_url(&telpora);
    let body = format!(
        "User-agent: *\n\
         Allow: /\n\
         Disallow: /dashboard\n\
         Disallow: /settings\n\
         Disallow: /api\n\n\
         Sitemap: {base}/sitemap.xml\n"
    );

    (StatusCode::OK, [(CONTENT_TYPE, "text/plain; charset=utf-8")], body).into_response()
}

pub async fn install_sh() -> Response {
    Redirect::to("https://raw.githubusercontent.com/telpora/telpora/main/infra/distribution/install.sh")
        .into_response()
}
