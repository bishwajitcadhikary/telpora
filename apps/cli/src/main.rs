mod cli;
mod inspector_assets;

use std::process::ExitCode;

use clap::Parser;
use telpora_client::tunnel::{ShareCwdOptions, ShareOptions, ShareTcpOptions};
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
            TokenAction::Set { token } => auth::token_set(&token),
            TokenAction::Show => auth::token_show(),
        },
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
            tunnel::run_share(
                control_url,
                ShareOptions {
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
                },
            )
            .await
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
        } => {
            tunnel::run_share_cwd(
                control_url,
                ShareCwdOptions {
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
                },
            )
            .await
        }
        Command::ShareTcp {
            target,
            port,
            region,
            edge_url,
            allow_ips,
            deny_ips,
        } => {
            tunnel::run_share_tcp(
                control_url,
                ShareTcpOptions {
                    target,
                    port,
                    region,
                    edge_url,
                    allow_ips,
                    deny_ips,
                },
            )
            .await
        }
        Command::Up {
            config,
            edge_url,
            no_inspector,
            inspector_port,
            no_inbox_replay,
            json,
        } => {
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
        }
        Command::Decoders { action } => match action {
            DecodersAction::List => decoders::run_decoders_list(),
            DecodersAction::Validate { path } => decoders::run_decoders_validate(path.as_deref()),
        },
        Command::Regions => regions::run_regions(control_url).await,
        Command::Update { check } => updater::run_update(control_url, check).await,
    }
}
