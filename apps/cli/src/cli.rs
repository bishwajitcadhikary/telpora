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
    /// Manage the unified local `telporad` daemon shared across CLI, Desktop, and Web Inspector.
    Daemon {
        #[command(subcommand)]
        action: DaemonAction,
    },
    /// List all active local tunnels managed by the unified daemon.
    #[command(alias = "list")]
    Ls {
        /// Emit machine-readable JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Show daemon status, Inspector URL, and active tunnels.
    Status {
        /// Emit machine-readable JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Stop one active tunnel (by ID, name, or subdomain) or all tunnels.
    Stop {
        /// Tunnel ID, name, or subdomain to stop.
        target: Option<String>,
        /// Stop all active tunnels.
        #[arg(long)]
        all: bool,
    },
    /// View or tail the local daemon runtime logs.
    Logs {
        /// Stream new log lines as they arrive.
        #[arg(short, long)]
        follow: bool,
        /// Number of recent lines to display.
        #[arg(short = 'n', long, default_value_t = 50)]
        lines: usize,
    },
    /// Print or open the unified Local Web Inspector URL.
    Inspect {
        /// Print the URL without attempting to open a browser.
        #[arg(long)]
        print_only: bool,
    },
    /// Inspect local configuration and state paths.
    Config {
        #[command(subcommand)]
        action: ConfigAction,
    },
    /// Generate shell completions (`bash`, `zsh`, `fish`, `powershell`, `elvish`).
    Completion { shell: clap_complete::Shell },
    /// Share the current project/folder (`telpora share` or `telpora share .`), a local HTTP service (`3000`, `myapp.test`), or a static directory (`./dist`).
    Share {
        /// Optional local target URL, host:port, port number, or path. Omit or pass `.` to auto-detect Valet/Herd/Docker or share the current directory.
        target: Option<String>,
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
        /// Disable the embedded Local Web Inspector (standalone mode only).
        #[arg(long)]
        no_inspector: bool,
        /// Preferred port for the Local Web Inspector (standalone mode only).
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable automatic replay of queued Cloud Webhook Inbox deliveries on connect.
        #[arg(long)]
        no_inbox_replay: bool,
        /// Emit machine-readable JSON status output.
        #[arg(long)]
        json: bool,
        /// Return immediately once connected and keep the tunnel running in the background daemon.
        #[arg(short = 'd', long)]
        detach: bool,
        /// Run directly in this process without attaching to the shared local daemon (useful for CI/Docker).
        #[arg(long)]
        standalone: bool,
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
    /// Hidden alias for `telpora share` (auto-detects the current directory).
    #[command(hide = true)]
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
        /// Disable the embedded Local Web Inspector (standalone mode only).
        #[arg(long)]
        no_inspector: bool,
        /// Preferred port for the Local Web Inspector (standalone mode only).
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable automatic replay of queued Cloud Webhook Inbox deliveries on connect.
        #[arg(long)]
        no_inbox_replay: bool,
        /// Emit machine-readable JSON status output.
        #[arg(long)]
        json: bool,
        /// Return immediately once connected and keep the tunnel running in the background daemon.
        #[arg(short = 'd', long)]
        detach: bool,
        /// Run directly in this process without attaching to the shared local daemon.
        #[arg(long)]
        standalone: bool,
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
        /// Return immediately once connected and keep the tunnel running in the background daemon.
        #[arg(short = 'd', long)]
        detach: bool,
        /// Run directly in this process without attaching to the shared local daemon.
        #[arg(long)]
        standalone: bool,
    },
    /// Launch and supervise all tunnels defined in `telpora.toml`.
    Up {
        /// Path to project config file.
        #[arg(long, default_value = "telpora.toml")]
        config: String,
        /// Override the edge WebSocket URL directly.
        #[arg(long)]
        edge_url: Option<String>,
        /// Disable the embedded Local Web Inspector (standalone mode only).
        #[arg(long)]
        no_inspector: bool,
        /// Preferred port for the Local Web Inspector (standalone mode only).
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable automatic replay of queued Cloud Webhook Inbox deliveries on connect.
        #[arg(long)]
        no_inbox_replay: bool,
        /// Emit machine-readable JSON status output.
        #[arg(long)]
        json: bool,
        /// Return immediately once connected and keep the stack running in the background daemon.
        #[arg(short = 'd', long)]
        detach: bool,
        /// Run directly in this process without attaching to the shared local daemon.
        #[arg(long)]
        standalone: bool,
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
    /// Run the local Telpora MCP server for AI coding agents (stdio by default, or Streamable HTTP with --http).
    Mcp {
        /// Optional loopback HTTP bind address (e.g. 127.0.0.1:4041) instead of stdio transport.
        #[arg(long)]
        http: Option<String>,
        /// Restrict MCP tools to read-only inspection (disables tunnel start/stop, replay, clear, and rule mutations).
        #[arg(long)]
        read_only: bool,
        /// Include unredacted Authorization/Cookie headers and tokens in MCP responses (disabled by default).
        #[arg(long)]
        include_secrets: bool,
    },
    /// Expose a local stdio MCP server over HTTPS Streamable HTTP/SSE through Telpora Edge.
    McpExpose {
        /// Optional requested subdomain.
        #[arg(long)]
        subdomain: Option<String>,
        /// Optional edge region slug or `auto`.
        #[arg(long)]
        region: Option<String>,
        /// Require Authorization: Bearer <token> at the Telpora edge.
        #[arg(long)]
        bearer: Option<String>,
        /// Command and arguments to spawn the stdio MCP server (pass after `--`).
        #[arg(last = true, required = true)]
        command: Vec<String>,
    },
    /// Configure AI agent integrations (install MCP configs and agent SKILL.md).
    Ai {
        #[command(subcommand)]
        action: AiAction,
    },
}

#[derive(Debug, Subcommand)]
pub enum AiAction {
    /// Detect installed AI coding tools and show Telpora MCP status.
    Status,
    /// Install Telpora MCP config into an AI client (`antigravity`, `claude-desktop`, `claude-code`, `cursor`, `windsurf`, `vscode`).
    InstallMcp {
        client: String,
        /// Install in read-only mode (`telpora mcp --read-only`).
        #[arg(long)]
        read_only: bool,
    },
    /// Remove Telpora MCP config from an AI client.
    UninstallMcp { client: String },
    /// Install the Telpora Agent Skill (`SKILL.md`) into `.agents/skills/telpora/` (or global `~/.agents/skills/telpora/`).
    InstallSkill {
        #[arg(long)]
        global: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum DaemonAction {
    /// Run the unified `telporad` daemon in the foreground (used by launchd/systemd and auto-spawn).
    Run {
        /// Preferred port for the unified Local Web Inspector.
        #[arg(long)]
        inspector_port: Option<u16>,
        /// Disable the embedded Local Web Inspector server.
        #[arg(long)]
        no_inspector: bool,
    },
    /// Start the local daemon in the background if not already running.
    Start,
    /// Gracefully stop the running local daemon and release all tunnels.
    Stop,
    /// Gracefully restart the local daemon.
    Restart,
    /// Show whether the local daemon and OS background service are running.
    Status {
        /// Emit machine-readable JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Install the OS background service (macOS LaunchAgent / Linux systemd --user / Windows Task).
    Install,
    /// Uninstall the OS background service.
    Uninstall,
}

#[derive(Debug, Subcommand)]
pub enum ConfigAction {
    /// Print canonical paths for config.toml, daemon socket, persisted state, and logs.
    Path,
}

#[derive(Debug, Subcommand)]
pub enum TokenAction {
    /// Save an API token securely (Keychain or config.toml). Pass `--stdin` to avoid shell history.
    Set {
        token: Option<String>,
        /// Read the API token from standard input (avoids exposing secrets in process args/history).
        #[arg(long)]
        stdin: bool,
    },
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
            "-d",
        ])
        .expect("share command should parse");

        match cli.command {
            Command::Share {
                target,
                subdomain,
                region,
                detach,
                standalone,
                ..
            } => {
                assert_eq!(target.as_deref(), Some("http://127.0.0.1:3000"));
                assert_eq!(subdomain.as_deref(), Some("demo"));
                assert_eq!(region, "eu");
                assert!(detach);
                assert!(!standalone);
            }
            other => panic!("unexpected command parsed: {other:?}"),
        }
    }

    #[test]
    fn parses_daemon_and_management_commands() {
        assert!(matches!(
            Cli::try_parse_from(["telpora", "daemon", "status"]).unwrap().command,
            Command::Daemon {
                action: DaemonAction::Status { json: false }
            }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "ls", "--json"]).unwrap().command,
            Command::Ls { json: true }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "stop", "--all"]).unwrap().command,
            Command::Stop { all: true, .. }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "logs", "-f", "-n", "100"])
                .unwrap()
                .command,
            Command::Logs {
                follow: true,
                lines: 100
            }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "completion", "zsh"]).unwrap().command,
            Command::Completion { .. }
        ));
        assert!(matches!(
            Cli::try_parse_from(["telpora", "token", "set", "--stdin"])
                .unwrap()
                .command,
            Command::Token {
                action: TokenAction::Set {
                    token: None,
                    stdin: true
                }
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
                assert_eq!(target.as_deref(), Some("./dist"));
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

    #[test]
    fn parses_bare_share_without_target_for_cwd_detection() {
        let cli = Cli::try_parse_from(["telpora", "share", "--subdomain", "myapp"]).unwrap();
        match cli.command {
            Command::Share { target, subdomain, .. } => {
                assert_eq!(target, None);
                assert_eq!(subdomain.as_deref(), Some("myapp"));
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }
}
