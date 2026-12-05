use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{
    admin, agent_discovery, alert_channels, api_tokens, auth, custom_domain_verifications, custom_domains, dashboard,
    device_authorizations, health, marketing, reserved_subdomains, reserved_tcp_ports, security_settings, teams,
    tunnels, webhook_inbox, welcome,
};
use crate::http::middleware::RequireAdmin;

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/features", marketing::features);
    route.get("/download", marketing::download);
    route.get("/pricing", marketing::pricing);
    route.get("/compare", marketing::compare_index);
    route.get("/compare/{slug}", marketing::compare_show);
    route.get("/use-cases", marketing::use_cases_index);
    route.get("/use-cases/{slug}", marketing::use_cases_show);
    route.get("/security", marketing::security);
    route.get("/status", marketing::status);
    route.get("/blog", marketing::blog_index);
    route.get("/blog/{slug}", marketing::blog_show);
    route.get("/changelog", marketing::changelog);
    route.get("/support", marketing::support);
    route
        .post("/support/contact", marketing::submit_support)
        .middleware(Throttle::per_minute(5).bucket("support-contact"));
    route.get("/docs", marketing::docs_index);
    route.get("/docs/{section}/{slug}", marketing::docs_show);
    route.get("/about", marketing::about);
    route.get("/privacy", marketing::privacy);
    route.get("/terms", marketing::terms);
    route.get("/license", marketing::license);
    route.get("/sitemap.xml", marketing::sitemap_xml);
    route.get("/robots.txt", marketing::robots_txt);
    route.get("/install.sh", marketing::install_sh);

    route.get("/readyz", health::readyz);
    route.get("/metrics", health::metrics);
    route.get("/llms.txt", agent_discovery::llms_txt);
    route.get("/llms-full.txt", agent_discovery::llms_txt);
    route.get("/.well-known/agent.json", agent_discovery::agent_card);

    route.middleware(RedirectIfAuthenticated).group(|guest| {
        guest.get("/login", auth::sessions::create);
        guest
            .post("/login", auth::sessions::store)
            .middleware(Throttle::per_minute(10).bucket("login"));

        guest.get("/register", auth::registrations::create);
        guest
            .post("/register", auth::registrations::store)
            .middleware(Throttle::per_minute(10).bucket("register"));

        guest.get("/forgot-password", auth::password_resets::create);
        guest
            .post("/forgot-password", auth::password_resets::store)
            .middleware(Throttle::per_minute(6).bucket("forgot-password"));

        guest.get("/reset-password/{token}", auth::password_resets::edit);
        guest
            .post("/reset-password", auth::password_resets::update)
            .middleware(Throttle::per_minute(6).bucket("reset-password"));

        guest.get("/two-factor-challenge", auth::two_factor::challenge_show);
        guest
            .post("/two-factor-challenge", auth::two_factor::challenge_verify)
            .middleware(Throttle::per_minute(10).bucket("2fa-challenge"));

        guest
            .post("/auth/passkeys/login/start", auth::passkeys::login_start)
            .middleware(Throttle::per_minute(10).bucket("passkey-login"));
        guest
            .post("/auth/passkeys/login/finish", auth::passkeys::login_finish)
            .middleware(Throttle::per_minute(10).bucket("passkey-login"));
    });

    route
        .get("/auth/oauth/{provider}/redirect", auth::oauth::redirect)
        .middleware(Throttle::per_minute(20).bucket("oauth"));
    route
        .get("/auth/oauth/{provider}/callback", auth::oauth::callback)
        .middleware(Throttle::per_minute(20).bucket("oauth"));

    route.middleware(Authenticate).group(|authed| {
        authed.post("/logout", auth::sessions::destroy);

        authed.get("/verify-email", auth::email_verifications::show);
        authed
            .post("/email/verification-notification", auth::email_verifications::store)
            .middleware(Throttle::per_minute(6).bucket("verify-email"));
        authed.get("/verify-email/{id}/{hash}", auth::email_verifications::verify);

        authed.get("/dashboard", dashboard::index);
        authed.get("/tunnels", tunnels::index);
        authed.get("/subdomains", reserved_subdomains::index);
        authed.post("/subdomains", reserved_subdomains::store);
        authed.patch(
            "/subdomains/{reserved_subdomain}/inbox",
            reserved_subdomains::toggle_inbox,
        );
        authed.delete("/subdomains/{reserved_subdomain}", reserved_subdomains::destroy);

        authed.get("/webhook-inbox", webhook_inbox::index);
        authed.get("/webhook-inbox/{webhook_inbox_delivery}", webhook_inbox::show);
        authed.post("/webhook-inbox/{webhook_inbox_delivery}/replay", webhook_inbox::replay);
        authed.post(
            "/webhook-inbox/subdomains/{reserved_subdomain}/replay-all",
            webhook_inbox::replay_all,
        );
        authed.delete("/webhook-inbox/{webhook_inbox_delivery}", webhook_inbox::destroy);
        authed.get("/tcp-ports", reserved_tcp_ports::index);
        authed.post("/tcp-ports", reserved_tcp_ports::store);
        authed.delete("/tcp-ports/{reserved_tcp_port}", reserved_tcp_ports::destroy);

        authed.get("/domains", custom_domains::index);
        authed.post("/domains", custom_domains::store);
        authed.patch("/domains/{custom_domain}", custom_domains::update_domain);
        authed.delete("/domains/{custom_domain}", custom_domains::destroy);
        authed.post("/domains/{custom_domain}/verify", custom_domain_verifications::store);

        authed.get("/tokens", api_tokens::index);
        authed.post("/tokens", api_tokens::store);
        authed.delete("/tokens/{api_token}", api_tokens::destroy);

        authed.get("/device", device_authorizations::show);
        authed
            .post("/device", device_authorizations::store)
            .middleware(Throttle::per_minute(15).bucket("device-approve"));

        authed.get("/settings/security", security_settings::index);
        authed.delete("/settings/security/oauth/{social_account}", auth::oauth::unlink);
        authed.post("/settings/security/two-factor/provision", auth::two_factor::provision);
        authed.post("/settings/security/two-factor/confirm", auth::two_factor::confirm);
        authed.post(
            "/settings/security/two-factor/recovery-codes",
            auth::two_factor::regenerate_codes,
        );
        authed.delete("/settings/security/two-factor", auth::two_factor::disable);
        authed.post(
            "/settings/security/passkeys/register/start",
            auth::passkeys::register_start,
        );
        authed.post(
            "/settings/security/passkeys/register/finish",
            auth::passkeys::register_finish,
        );
        authed.patch("/settings/security/passkeys/{passkey}", auth::passkeys::rename);
        authed.delete("/settings/security/passkeys/{passkey}", auth::passkeys::destroy);

        authed.get("/teams/settings", teams::settings);
        authed.post("/teams", teams::create_team);
        authed.post("/workspaces/switch", teams::switch_workspace);
        authed.post("/teams/{workspace}/invitations", teams::invite);
        authed.delete(
            "/teams/{workspace}/invitations/{workspace_invitation}",
            teams::revoke_invitation,
        );
        authed.get("/teams/invitations/{token}", teams::show_invitation);
        authed.post("/teams/invitations/{token}/accept", teams::accept_invitation);
        authed.patch(
            "/teams/{workspace}/members/{workspace_member}",
            teams::update_member_role,
        );
        authed.delete("/teams/{workspace}/members/{workspace_member}", teams::remove_member);

        authed.get("/alerts", alert_channels::index);
        authed.post("/alerts", alert_channels::store);
        authed.patch("/alerts/{alert_channel}", alert_channels::toggle);
        authed.delete("/alerts/{alert_channel}", alert_channels::destroy);
        authed.post("/alerts/{alert_channel}/test", alert_channels::test_ping);

        // Accessible while impersonating a regular user so admins can always return.
        authed.post("/admin/impersonation/stop", admin::impersonations::stop);
    });

    route.middleware(RequireAdmin).group(|adm| {
        adm.get("/admin/tunnels", admin::tunnels::index);
        adm.post(
            "/admin/tunnels/{tunnel_session}/force-disconnect",
            admin::tunnels::force_disconnect,
        );

        adm.get("/admin/users", admin::users::index);
        adm.post("/admin/users/{user}/suspend", admin::users::suspend);
        adm.post("/admin/users/{user}/unsuspend", admin::users::unsuspend);
        adm.post("/admin/users/{user}/impersonate", admin::impersonations::start);

        adm.get("/admin/workspaces", admin::workspaces::index);
        adm.patch("/admin/workspaces/{workspace}", admin::workspaces::update_plan);

        adm.get("/admin/plans", admin::plans::index);
        adm.post("/admin/plans", admin::plans::store);
        adm.patch("/admin/plans/{plan}", admin::plans::update_plan);
        adm.delete("/admin/plans/{plan}", admin::plans::destroy);

        adm.get("/admin/settings", admin::settings::index);
        adm.patch("/admin/settings", admin::settings::update_settings);

        adm.get("/admin/announcements", admin::announcements::index);
        adm.post("/admin/announcements", admin::announcements::store);
        adm.patch(
            "/admin/announcements/{announcement}",
            admin::announcements::update_announcement,
        );
        adm.delete("/admin/announcements/{announcement}", admin::announcements::destroy);

        adm.get("/admin/audit-logs", admin::audit_logs::index);
    });

    route.fallback(async || laravel::abort(404));
}
