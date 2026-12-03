mod cli;
mod daemon_cmd;
mod inspector_assets;

use std::io::{self, Read};
use std::process::ExitCode;

use clap::{CommandFactory, Parser};
use telpora_client::tunnel::{EXIT_INVALID, ShareCwdOptions, ShareOptions, ShareTcpOptions};
use telpora_client::{auth, decoders, inspector, regions, tunnel, updater};

use crate::cli::{Cli, Command, DecodersAction, TokenAction};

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
            let opts = ShareOptions {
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
    }
}
