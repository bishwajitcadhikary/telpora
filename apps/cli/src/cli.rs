use clap::{Parser, Subcommand};

#[derive(Debug, Parser)]
#[command(
    name = "telpora",
    version,
    about = "Telpora — multiplexed Rust tunneling client for local HTTP, WebSockets, SSE, and TCP"
)]
pub struct Cli {
    /// Override the Control Plane base URL (default from config.toml or TELPORA_CONTROL_URL).
    #[arg(long, global = true)]
    pub control_url: Option<String>,

    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
#[allow(clippy::large_enum_variant)]
pub enum Command {
    /// Authenticate this machine via browser device login.
    Login {
        /// Optional friendly token name (defaults to machine hostname).
        #[arg(long)]
        name: Option<String>,
    },
    /// Clear local stored credentials.
    Logout,
    /// Display authenticated user, active workspace, plan, and token scopes.
    Whoami,
    /// Manage the locally stored API token.
    Token {
        #[command(subcommand)]
        action: TokenAction,
    },
    /// Share a local HTTP service (e.g. `3000`, `http://127.0.0.1:8000`, `myapp.test`) or static directory/file (`./dist`).
    Share {
        /// Local target URL, host:port, port number, or local directory/file path.
        target: String,
        /// Request a specific subdomain.
        #[arg(long)]
        subdomain: Option<String>,
        /// Custom domain configured in your workspace.
        #[arg(long)]
        domain: Option<String>,
        /// Target edge region slug or `auto`.
        #[arg(long, default_value = "auto")]
        region: String,
        /// Override the edge WebSocket URL directly (e.g. ws://127.0.0.1:8080).
        #[arg(long)]
        edge_url: Option<String>,
        /// Path-based route mapping `<prefix>=<target>` (e.g. `/api=http://127.0.0.1:8000`, repeatable).
        #[arg(long = "route")]
        routes: Vec<String>,
        /// Host header mode: `rewrite` (default), `preserve`, or a custom hostname.
        #[arg(long)]
        host_header: Option<String>,
        /// Set an upstream request header (`Name: Value`, repeatable).
        #[arg(long = "request-header")]
        request_headers: Vec<String>,
        /// Set a downstream response header (`Name: Value`, repeatable).
        #[arg(long = "response-header")]
        response_headers: Vec<String>,
        /// Render a terminal QR code for the public tunnel URL.
        #[arg(long)]
        qr: bool,
        /// Add permissive CORS headers and handle preflight OPTIONS requests.
        #[arg(long)]
        prevent_cors: bool,
        /// Static directory mode: fall back unknown routes to `index.html`.
        #[arg(long)]
        spa: bool,
        /// Static directory mode: render an HTML directory listing when `index.html` is absent.
        #[arg(long)]
        dir_listing: bool,
        /// Disable automatic Vite `public/hot` HMR pairing.
        #[arg(long)]
        no_vite: bool,
        /// Disable the embedded Local Web Inspector.
        #[arg(long)]
        no_inspector: bool,
        /// Preferred port for the Local Web Inspector (auto-increments if occupied).
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable automatic replay of queued Cloud Webhook Inbox deliveries on connect.
        #[arg(long)]
        no_inbox_replay: bool,
        /// Emit machine-readable JSON status output.
        #[arg(long)]
        json: bool,
        /// Protect tunnel at the edge with HTTP Basic Auth (`user:password`).
        #[arg(long)]
        basic_auth: Option<String>,
        /// Protect tunnel at the edge with a Bearer token (`Authorization: Bearer <token>`).
        #[arg(long)]
        bearer_token: Option<String>,
        /// Protect tunnel at the edge with Email OTP (`@company.com` or `alice@example.com`, repeatable).
        #[arg(long)]
        email_auth: Vec<String>,
        /// Allow only these client IP/CIDR ranges (repeatable).
        #[arg(long = "allow-ip")]
        allow_ips: Vec<String>,
        /// Deny these client IP/CIDR ranges (repeatable, evaluated before allow-ip).
        #[arg(long = "deny-ip")]
        deny_ips: Vec<String>,
        /// Allow provider webhook IP preset slugs (e.g. `stripe`, `github`, repeatable).
        #[arg(long = "allow-preset")]
        allow_presets: Vec<String>,
        /// Verify webhook HMAC signatures at the edge (`<provider>:<secret>`, e.g. `stripe:whsec_...`).
        #[arg(long)]
        verify_webhook: Option<String>,
        /// Limit requests per minute at the edge (clamped to plan maximum).
        #[arg(long)]
        rate_limit: Option<u32>,
        /// Maximum request body size in bytes at the edge (clamped to plan maximum).
        #[arg(long)]
        max_body: Option<u64>,
    },
    /// Auto-detect local dev site in the current directory (Laravel Herd/Valet, Docker Compose, Vite HMR) and share it.
    ShareCwd {
        /// Request a specific subdomain.
        #[arg(long)]
        subdomain: Option<String>,
        /// Custom domain configured in your workspace.
        #[arg(long)]
        domain: Option<String>,
        /// Target edge region slug or `auto`.
        #[arg(long, default_value = "auto")]
        region: String,
        /// Override the edge WebSocket URL directly.
        #[arg(long)]
        edge_url: Option<String>,
        /// Host header mode: `rewrite` (default), `preserve`, or a custom hostname.
        #[arg(long)]
        host_header: Option<String>,
        /// Render a terminal QR code for the public tunnel URL.
        #[arg(long)]
        qr: bool,
        /// Add permissive CORS headers and handle preflight OPTIONS requests.
        #[arg(long)]
        prevent_cors: bool,
        /// Disable automatic Vite `public/hot` HMR pairing.
        #[arg(long)]
        no_vite: bool,
        /// Disable the embedded Local Web Inspector.
        #[arg(long)]
        no_inspector: bool,
        /// Preferred port for the Local Web Inspector (auto-increments if occupied).
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable automatic replay of queued Cloud Webhook Inbox deliveries on connect.
        #[arg(long)]
        no_inbox_replay: bool,
        /// Emit machine-readable JSON status output.
        #[arg(long)]
        json: bool,
    },
    /// Share a local TCP port (e.g. `127.0.0.1:5432` or `5432`).
    ShareTcp {
        /// Local TCP target (`127.0.0.1:5432` or `5432`).
        target: String,
        /// Optional reserved static TCP port.
        #[arg(long)]
        port: Option<u16>,
        /// Target edge region slug or `auto`.
        #[arg(long, default_value = "auto")]
        region: String,
        /// Override the edge WebSocket URL directly (e.g. ws://127.0.0.1:8080).
        #[arg(long)]
        edge_url: Option<String>,
        /// Allow only these client IP/CIDR ranges (repeatable).
        #[arg(long = "allow-ip")]
        allow_ips: Vec<String>,
        /// Deny these client IP/CIDR ranges (repeatable, evaluated before allow-ip).
        #[arg(long = "deny-ip")]
        deny_ips: Vec<String>,
    },
    /// Launch and supervise all tunnels defined in `telpora.toml`.
    Up {
        /// Path to project config file.
        #[arg(long, default_value = "telpora.toml")]
        config: String,
        /// Override the edge WebSocket URL directly.
        #[arg(long)]
        edge_url: Option<String>,
        /// Disable the embedded Local Web Inspector.
        #[arg(long)]
        no_inspector: bool,
        /// Preferred port for the Local Web Inspector (auto-increments if occupied).
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable automatic replay of queued Cloud Webhook Inbox deliveries on connect.
        #[arg(long)]
        no_inbox_replay: bool,
        /// Emit machine-readable JSON status output.
        #[arg(long)]
        json: bool,
    },
    /// List or validate built-in and custom TOML webhook decoders.
    Decoders {
        #[command(subcommand)]
        action: DecodersAction,
    },
    /// List available Telpora edge regions with measured RTT latency.
    Regions,
    /// Check for or apply verified binary updates.
    Update {
        /// Check for updates without modifying the binary.
        #[arg(long)]
        check: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum TokenAction {
    /// Save an API token to `~/.config/telpora/config.toml`.
    Set { token: String },
    /// Show the currently configured API token (masked).
    Show,
}

#[derive(Debug, Subcommand)]
pub enum DecodersAction {
    /// List all built-in and custom TOML webhook decoders.
    List,
    /// Validate custom TOML webhook decoder file(s).
    Validate {
        /// Optional path to a specific decoder TOML file (defaults to ~/.config/telpora/decoders/*.toml).
        path: Option<String>,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_share_command_with_flags() {
        let cli = Cli::try_parse_from([
            "telpora",
            "share",
            "http://127.0.0.1:3000",
            "--subdomain",
            "demo",
            "--region",
            "eu",
        ])
        .expect("share command should parse");

        match cli.command {
            Command::Share {
                target,
                subdomain,
                domain,
                region,
                edge_url,
                routes,
                host_header,
                request_headers,
                response_headers,
                qr,
                prevent_cors,
                spa,
                dir_listing,
                no_vite,
                no_inspector,
                inspector_port,
                no_inbox_replay,
                json,
                basic_auth,
                bearer_token,
                email_auth,
                allow_ips,
                deny_ips,
                allow_presets,
                verify_webhook,
                rate_limit,
                max_body,
            } => {
                assert_eq!(target, "http://127.0.0.1:3000");
                assert_eq!(subdomain.as_deref(), Some("demo"));
                assert_eq!(domain, None);
                assert_eq!(region, "eu");
                assert_eq!(edge_url, None);
                assert!(routes.is_empty());
                assert_eq!(host_header, None);
                assert!(request_headers.is_empty());
                assert!(response_headers.is_empty());
                assert!(!qr);
                assert!(!prevent_cors);
                assert!(!spa);
                assert!(!dir_listing);
                assert!(!no_vite);
                assert!(!no_inspector);
                assert_eq!(inspector_port, None);
                assert!(!no_inbox_replay);
                assert!(!json);
                assert_eq!(basic_auth, None);
                assert_eq!(bearer_token, None);
                assert!(email_auth.is_empty());
                assert!(allow_ips.is_empty());
                assert!(deny_ips.is_empty());
                assert!(allow_presets.is_empty());
                assert_eq!(verify_webhook, None);
                assert_eq!(rate_limit, None);
                assert_eq!(max_body, None);
            }
            other => panic!("unexpected command parsed: {other:?}"),
        }
    }

    #[test]
    fn parses_login_token_and_up_commands() {
        assert!(matches!(
            Cli::try_parse_from(["telpora", "login", "--control-url", "http://127.0.0.1:8000"])
                .expect("login should parse")
                .command,
            Command::Login { .. }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "token", "show"])
                .expect("token show should parse")
                .command,
            Command::Token {
                action: TokenAction::Show
            }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "up"]).expect("up should parse").command,
            Command::Up { .. }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "share-cwd", "--no-vite"])
                .expect("share-cwd should parse")
                .command,
            Command::ShareCwd { no_vite: true, .. }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "decoders", "list"])
                .expect("decoders list should parse")
                .command,
            Command::Decoders {
                action: DecodersAction::List
            }
        ));
    }

    #[test]
    fn parses_phase_06_and_07_flags() {
        let cli = Cli::try_parse_from([
            "telpora",
            "share",
            "./dist",
            "--spa",
            "--route",
            "/api=http://127.0.0.1:8000",
            "--host-header",
            "myapp.local",
            "--request-header",
            "X-Env: tunnel",
            "--response-header",
            "X-Frame-Options: SAMEORIGIN",
            "--basic-auth",
            "admin:secret",
            "--bearer-token",
            "tok_123",
            "--email-auth",
            "@acme.dev",
            "--allow-ip",
            "10.0.0.0/8",
            "--deny-ip",
            "10.0.0.99/32",
            "--allow-preset",
            "stripe",
            "--verify-webhook",
            "stripe:whsec_test",
            "--rate-limit",
            "60",
            "--max-body",
            "1048576",
        ])
        .expect("flags should parse");

        match cli.command {
            Command::Share {
                target,
                spa,
                routes,
                host_header,
                request_headers,
                response_headers,
                basic_auth,
                bearer_token,
                email_auth,
                allow_ips,
                deny_ips,
                allow_presets,
                verify_webhook,
                rate_limit,
                max_body,
                ..
            } => {
                assert_eq!(target, "./dist");
                assert!(spa);
                assert_eq!(routes, vec!["/api=http://127.0.0.1:8000"]);
                assert_eq!(host_header.as_deref(), Some("myapp.local"));
                assert_eq!(request_headers, vec!["X-Env: tunnel"]);
                assert_eq!(response_headers, vec!["X-Frame-Options: SAMEORIGIN"]);
                assert_eq!(basic_auth.as_deref(), Some("admin:secret"));
                assert_eq!(bearer_token.as_deref(), Some("tok_123"));
                assert_eq!(email_auth, vec!["@acme.dev"]);
                assert_eq!(allow_ips, vec!["10.0.0.0/8"]);
                assert_eq!(deny_ips, vec!["10.0.0.99/32"]);
                assert_eq!(allow_presets, vec!["stripe"]);
                assert_eq!(verify_webhook.as_deref(), Some("stripe:whsec_test"));
                assert_eq!(rate_limit, Some(60));
                assert_eq!(max_body, Some(1_048_576));
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }
}
