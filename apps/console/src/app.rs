use laravel::config::mail::MailerConfig;
use laravel::foundation::ApplicationBuilder;
use laravel::{Application, inertia, model};

use crate::http::middleware::{EnsureNotSuspended, HandleInertiaRequests};
use crate::models::User;
use crate::routes;

fn configured_trusted_proxies() -> Vec<String> {
    let raw = std::env::var("TELPORA_TRUSTED_PROXIES")
        .unwrap_or_else(|_| "127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16".to_owned());
    raw.split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

fn configured_trusted_hosts() -> Vec<String> {
    let mut hosts = vec![
        "127.0.0.1".to_owned(),
        "[::1]".to_owned(),
        "localhost".to_owned(),
        "console".to_owned(),
        "telpora-console".to_owned(),
    ];

    if let Ok(app_url) = std::env::var("APP_URL")
        && let Ok(parsed) = url::Url::parse(app_url.trim())
        && let Some(host) = parsed.host_str()
    {
        let h = host.to_ascii_lowercase();
        hosts.push(h.clone());
        hosts.push(format!("*.{h}"));
    }

    if let Ok(app_host) = std::env::var("TELPORA_APP_HOST") {
        let h = app_host.trim().to_ascii_lowercase();
        if !h.is_empty() {
            hosts.push(h.clone());
            hosts.push(format!("*.{h}"));
        }
    }

    if let Ok(extra) = std::env::var("TELPORA_TRUSTED_HOSTS") {
        for item in extra.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            hosts.push(item.to_ascii_lowercase());
        }
    }

    hosts.sort();
    hosts.dedup();
    hosts
}

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_config(|config, env| {
            config.set(crate::config::Telpora::from_env(env));
            config.set(crate::config::OAuthConfig::from_env(env));
            config.mail.add_mailer("smtp", MailerConfig::custom("smtp"));
        })
        .with_services(|app| {
            app.mail().extend("smtp", crate::mail::smtp_transport::factory);
        })
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<User>>();
        })
        .with_routing(|routing, _| {
            routing
                .web(routes::web::routes)
                .api(routes::api::routes)
                .routes(routes::internal::routes)
                .channels(routes::channels::routes)
                .health("/up");
        })
        .with_middleware(|middleware, _| {
            let proxies = configured_trusted_proxies();
            if !proxies.is_empty() {
                let _ = middleware.try_trust_proxies(proxies);
            }
            middleware.trust_hosts(configured_trusted_hosts());
            middleware.web(|web| {
                web.append(EnsureNotSuspended);
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
        .booted(|_| async move { crate::edge::spawn_embedded_edge() })
}

pub fn create() -> Application {
    configure().create()
}
