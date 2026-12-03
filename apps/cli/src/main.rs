mod cli;
mod daemon_cmd;
mod inspector_assets;

use std::io::{self, Read};
use std::process::ExitCode;

use clap::{CommandFactory, Parser};
use telpora_client::tunnel::{EXIT_INVALID, ShareCwdOptions, ShareOptions, ShareTcpOptions};
use telpora_client::{auth, decoders, inspector, regions, tunnel, updater};

use crate::cli::{AiAction, Cli, Command, DecodersAction, TokenAction};

#[tokio::main]
async fn main() -> ExitCode {
    inspector::set_spa_fallback_factory(inspector_assets::spa_fallback_router);

    let args = Cli::parse();
    let control_url = args.control_url.as_deref();

    match args.command {
        Command::Login { name } => auth::login(control_url, name.as_deref()).await,
        Command::Logout => auth::logout(),
        Command::Whoami => auth::whoami(control_url).await,
        Command::Token { action } => match action {
            TokenAction::Set { token, stdin } => {
                let raw = if stdin {
                    let mut buf = String::new();
                    if let Err(err) = io::stdin().read_to_string(&mut buf) {
                        eprintln!("error: failed reading token from stdin: {err}");
                        return ExitCode::from(EXIT_INVALID);
                    }
                    buf.trim().to_owned()
                } else if let Some(t) = token {
                    t
                } else {
                    eprintln!("error: pass a token argument or `--stdin`.");
                    return ExitCode::from(EXIT_INVALID);
                };
                auth::token_set(&raw)
            }
            TokenAction::Show => auth::token_show(),
        },
        Command::Daemon { action } => daemon_cmd::handle_daemon(action).await,
        Command::Ls { json } => daemon_cmd::handle_ls(json).await,
        Command::Status { json } => daemon_cmd::handle_status(json).await,
        Command::Stop { target, all } => daemon_cmd::handle_stop(target, all).await,
        Command::Logs { follow, lines } => daemon_cmd::handle_logs(follow, lines).await,
        Command::Inspect { print_only } => daemon_cmd::handle_inspect(print_only).await,
        Command::Config { action } => daemon_cmd::handle_config(action),
        Command::Completion { shell } => {
            let mut cmd = Cli::command();
            clap_complete::generate(shell, &mut cmd, "telpora", &mut io::stdout());
            ExitCode::SUCCESS
        }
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
            detach,
            standalone,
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
            let resolved_target = match target.as_deref().map(str::trim) {
                None | Some("") | Some(".") | Some("./") => {
                    let cwd = match std::env::current_dir() {
                        Ok(dir) => dir,
                        Err(err) => {
                            eprintln!("error: unable to read current directory: {err}");
                            return ExitCode::from(1);
                        }
                    };
                    if let Some(detected) = telpora_client::detect::detect_cwd_target(&cwd) {
                        if !json {
                            println!("Auto-detected: {}", detected.summary());
                        }
                        detected.target_url()
                    } else {
                        cwd.display().to_string()
                    }
                }
                Some(explicit) => explicit.to_owned(),
            };
            let opts = ShareOptions {
                target: resolved_target,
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
            };
            if standalone {
                tunnel::run_share(control_url, opts).await
            } else {
                daemon_cmd::run_share_via_daemon(control_url, opts, detach).await
            }
        }
        Command::ShareCwd {
            subdomain,
            domain,
            region,
            edge_url,
            host_header,
            qr,
            prevent_cors,
            no_vite,
            no_inspector,
            inspector_port,
            no_inbox_replay,
            json,
            detach,
            standalone,
        } => {
            let opts = ShareCwdOptions {
                subdomain,
                domain,
                region,
                edge_url,
                host_header,
                qr,
                prevent_cors,
                no_vite,
                no_inspector,
                inspector_port,
                no_inbox_replay,
                json,
            };
            if standalone {
                tunnel::run_share_cwd(control_url, opts).await
            } else {
                daemon_cmd::run_share_cwd_via_daemon(control_url, opts, detach).await
            }
        }
        Command::ShareTcp {
            target,
            port,
            region,
            edge_url,
            allow_ips,
            deny_ips,
            detach,
            standalone,
        } => {
            let opts = ShareTcpOptions {
                target,
                port,
                region,
                edge_url,
                allow_ips,
                deny_ips,
            };
            if standalone {
                tunnel::run_share_tcp(control_url, opts).await
            } else {
                daemon_cmd::run_share_tcp_via_daemon(control_url, opts, detach).await
            }
        }
        Command::Up {
            config,
            edge_url,
            no_inspector,
            inspector_port,
            no_inbox_replay,
            json,
            detach,
            standalone,
        } => {
            if standalone {
                tunnel::run_up(
                    control_url,
                    &config,
                    edge_url.as_deref(),
                    no_inspector,
                    inspector_port,
                    no_inbox_replay,
                    json,
                )
                .await
            } else {
                daemon_cmd::run_up_via_daemon(control_url, &config, edge_url.as_deref(), no_inbox_replay, json, detach)
                    .await
            }
        }
        Command::Decoders { action } => match action {
            DecodersAction::List => decoders::run_decoders_list(),
            DecodersAction::Validate { path } => decoders::run_decoders_validate(path.as_deref()),
        },
        Command::Regions => regions::run_regions(control_url).await,
        Command::Update { check } => updater::run_update(control_url, check).await,
        Command::Mcp {
            http,
            read_only,
            include_secrets,
        } => {
            let opts = telpora_client::mcp::McpServerOptions {
                read_only,
                include_secrets,
            };
            let res = if let Some(addr) = http {
                telpora_client::mcp::run_http_server(&addr, opts).await
            } else {
                telpora_client::mcp::run_stdio_server(opts).await
            };
            match res {
                Ok(()) => ExitCode::SUCCESS,
                Err(err) => {
                    eprintln!("error: {err}");
                    ExitCode::FAILURE
                }
            }
        }
        Command::McpExpose {
            subdomain,
            region,
            bearer,
            command,
        } => {
            let opts = telpora_client::mcp::expose::McpExposeOptions {
                command,
                subdomain,
                region,
                bearer_token: bearer,
            };
            match telpora_client::mcp::expose::run_mcp_expose(opts).await {
                Ok(()) => ExitCode::SUCCESS,
                Err(err) => {
                    eprintln!("error: {err}");
                    ExitCode::FAILURE
                }
            }
        }
        Command::Ai { action } => match action {
            AiAction::Status => {
                for c in telpora_client::mcp::client_configs::detect_mcp_clients(false) {
                    let state = if c.installed {
                        "installed"
                    } else if c.detected {
                        "detected"
                    } else {
                        "not found"
                    };
                    println!("{:<16} {:<10} {}", c.id, state, c.config_path);
                }
                ExitCode::SUCCESS
            }
            AiAction::InstallMcp { client, read_only } => {
                match telpora_client::mcp::client_configs::install_mcp_client(&client, read_only) {
                    Ok(status) => {
                        println!("Installed Telpora MCP into {} ({})", status.name, status.config_path);
                        ExitCode::SUCCESS
                    }
                    Err(err) => {
                        eprintln!("error: {err}");
                        ExitCode::FAILURE
                    }
                }
            }
            AiAction::UninstallMcp { client } => {
                match telpora_client::mcp::client_configs::uninstall_mcp_client(&client, false) {
                    Ok(status) => {
                        println!("Removed Telpora MCP from {} ({})", status.name, status.config_path);
                        ExitCode::SUCCESS
                    }
                    Err(err) => {
                        eprintln!("error: {err}");
                        ExitCode::FAILURE
                    }
                }
            }
            AiAction::InstallSkill { global } => {
                match telpora_client::mcp::client_configs::install_agent_skill(global) {
                    Ok(path) => {
                        println!("Installed Telpora Agent Skill at {}", path.display());
                        ExitCode::SUCCESS
                    }
                    Err(err) => {
                        eprintln!("error: {err}");
                        ExitCode::FAILURE
                    }
                }
            }
        },
    }
}
