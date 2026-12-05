use laravel::db::seeder;
use laravel::model::create;
use serde_json::json;

use crate::models::{AppSetting, Plan, User, Workspace, WorkspaceMember};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    seed_plans().await?;
    seed_settings().await?;
    seed_dev_admin().await?;

    Ok(())
}

#[seeder(without_events)]
pub async fn seed_plans() -> laravel::Result<()> {
    if Plan::query().filter(Plan::slug.eq("free")).first().await?.is_none() {
        create!(Plan {
            slug: "free",
            name: "Free",
            description: Some("Personal HTTPS, WebSocket, and SSE tunnels with local inspection and breakpoints."),
            is_default: true,
            max_concurrent_tunnels: 2,
            max_reserved_subdomains: 1,
            max_custom_domains: 0,
            max_static_tcp_ports: 0,
            monthly_bandwidth_bytes: 1_073_741_824_i64,
            max_session_minutes: 60,
            cooldown_minutes: 15,
            requests_per_minute: 120,
            max_payload_bytes: 10_485_760_i64,
            allow_custom_subdomains: false,
            allow_tcp: false,
            allow_webhook_inbox: false,
            inbox_retention_hours: 24,
            skip_interstitial: false,
        })
        .await?;
    }

    if Plan::query().filter(Plan::slug.eq("pro")).first().await?.is_none() {
        create!(Plan {
            slug: "pro",
            name: "Pro",
            description: Some(
                "Unlimited sessions, custom subdomains, custom domains, TCP ports, and Cloud Webhook Inbox."
            ),
            is_default: false,
            max_concurrent_tunnels: 10,
            max_reserved_subdomains: 10,
            max_custom_domains: 3,
            max_static_tcp_ports: 2,
            monthly_bandwidth_bytes: 53_687_091_200_i64,
            max_session_minutes: 0,
            cooldown_minutes: 0,
            requests_per_minute: 1_200,
            max_payload_bytes: 104_857_600_i64,
            allow_custom_subdomains: true,
            allow_tcp: true,
            allow_webhook_inbox: true,
            inbox_retention_hours: 168,
            skip_interstitial: true,
        })
        .await?;
    }

    if Plan::query().filter(Plan::slug.eq("custom")).first().await?.is_none() {
        create!(Plan {
            slug: "custom",
            name: "Custom",
            description: Some("Dedicated edge quotas, extended webhook retention, and priority engineering support."),
            is_default: false,
            max_concurrent_tunnels: 0,
            max_reserved_subdomains: 100,
            max_custom_domains: 25,
            max_static_tcp_ports: 10,
            monthly_bandwidth_bytes: 0,
            max_session_minutes: 0,
            cooldown_minutes: 0,
            requests_per_minute: 0,
            max_payload_bytes: 268_435_456_i64,
            allow_custom_subdomains: true,
            allow_tcp: true,
            allow_webhook_inbox: true,
            inbox_retention_hours: 720,
            skip_interstitial: true,
        })
        .await?;
    }

    Ok(())
}

#[seeder(without_events)]
pub async fn seed_settings() -> laravel::Result<()> {
    let defaults = [
        ("registration_enabled", json!(true)),
        (
            "blocked_subdomain_patterns",
            json!(["app", "admin", "api", "www", "mail", "auth", "status", "docs"]),
        ),
        ("default_motd", json!("Connected to Telpora.")),
        ("grace_hold_seconds", json!(45)),
        ("tcp_port_range", json!({ "from": 50000, "to": 60000 })),
    ];

    for (key, value) in defaults {
        if AppSetting::query()
            .filter(AppSetting::key.eq(key))
            .first()
            .await?
            .is_none()
        {
            create!(AppSetting {
                key,
                value,
                updated_at: laravel::now(),
            })
            .await?;
        }
    }

    Ok(())
}

async fn seed_dev_admin() -> laravel::Result<()> {
    let email = "admin@telpora.localhost";
    if User::query().filter(User::email.eq(email)).first().await?.is_some() {
        return Ok(());
    }

    let pro_plan = match Plan::query().filter(Plan::slug.eq("pro")).first().await? {
        Some(plan) => plan,
        None => Plan::default_plan().await?,
    };

    let admin = create!(User {
        name: "Telpora Admin",
        email,
        email_verified_at: laravel::now(),
        password: "password",
        role: "super_admin",
    })
    .await?;

    let workspace = create!(Workspace {
        name: "Telpora Admin",
        slug: "telpora-admin",
        owner_id: admin.id,
        is_personal: true,
        plan_id: pro_plan.id,
    })
    .await?;

    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: admin.id,
        role: "owner",
    })
    .await?;

    Ok(())
}
