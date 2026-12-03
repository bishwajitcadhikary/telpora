pub mod forwarder;
pub mod manager;
pub mod session;
pub mod stack;

use std::collections::HashMap;
use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::AtomicUsize;
use std::time::Duration;

use http::HeaderValue;
use qrcode::QrCode;
use qrcode::render::unicode;
use rand::Rng;
use telpora_protocol::control::{
    AssignedTunnel, ControlEvent, ControlRequest, PathRouteSpec, TunnelSpec, read_control_frame, write_control_frame,
};
use telpora_protocol::mux::spawn_mux;
use telpora_protocol::policy::{EdgePolicyConfig, TcpPolicyConfig, WebhookHmacConfig};
use telpora_protocol::transport::WsByteStream;
use telpora_protocol::{CONTROL_PATH, PROTOCOL_VERSION};
use tokio_tungstenite::connect_async;

use crate::config::{GlobalConfig, ProjectConfig};
use crate::decoders::DecoderRegistry;
use crate::detect::vite::{ViteHotGuard, ViteHotInfo};
use crate::inspector::store::{ActiveTunnelStatus, InspectorStore};
use crate::inspector::{InspectorServerHandle, start_inspector_server};
use crate::static_server::{StaticServerHandle, StaticServerOptions, start_static_server};
use crate::tunnel::forwarder::{
    HostHeaderMode, LocalTarget, TunnelRouteTable, TunnelRoutingMap, handle_incoming_stream, parse_header_pair,
};

pub const EXIT_RUNTIME: u8 = 1;
pub const EXIT_INVALID: u8 = 2;
pub const EXIT_AUTH: u8 = 3;
pub const EXIT_REJECTED: u8 = 4;

pub struct ShareOptions {
    pub target: String,
    pub subdomain: Option<String>,
    pub domain: Option<String>,
    pub region: String,
    pub edge_url: Option<String>,
    pub routes: Vec<String>,
    pub host_header: Option<String>,
    pub request_headers: Vec<String>,
    pub response_headers: Vec<String>,
    pub qr: bool,
    pub prevent_cors: bool,
    pub spa: bool,
    pub dir_listing: bool,
    pub no_vite: bool,
    pub no_inspector: bool,
    pub inspector_port: Option<u16>,
    pub no_inbox_replay: bool,
    pub json: bool,
    pub basic_auth: Option<String>,
    pub bearer_token: Option<String>,
    pub email_auth: Vec<String>,
    pub allow_ips: Vec<String>,
    pub deny_ips: Vec<String>,
    pub allow_presets: Vec<String>,
    pub verify_webhook: Option<String>,
    pub rate_limit: Option<u32>,
    pub max_body: Option<u64>,
}

pub struct ShareCwdOptions {
    pub subdomain: Option<String>,
    pub domain: Option<String>,
    pub region: String,
    pub edge_url: Option<String>,
    pub host_header: Option<String>,
    pub qr: bool,
    pub prevent_cors: bool,
    pub no_vite: bool,
    pub no_inspector: bool,
    pub inspector_port: Option<u16>,
    pub no_inbox_replay: bool,
    pub json: bool,
}

pub struct ShareTcpOptions {
    pub target: String,
    pub port: Option<u16>,
    pub region: String,
    pub edge_url: Option<String>,
    pub allow_ips: Vec<String>,
    pub deny_ips: Vec<String>,
}

pub async fn run_share_tcp(control_url_override: Option<&str>, opts: ShareTcpOptions) -> ExitCode {
    let config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: failed loading config: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let Some(token) = config.resolved_token() else {
        eprintln!("Not authenticated. Run `telpora login` or `telpora token set <token>` first.");
        return ExitCode::from(EXIT_AUTH);
    };

    let local_target = match LocalTarget::parse(&opts.target, false) {
        Ok(target) => Arc::new(target),
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let control_url = config.resolved_control_url(control_url_override);
    let (resolved_region, edge_ws_url) = if opts.edge_url.is_none()
        && let Some((reg, url)) = crate::regions::resolve_region_edge_url(&control_url, &opts.region).await
    {
        (reg, url)
    } else {
        (
            opts.region.clone(),
            resolve_edge_ws_url(opts.edge_url.as_deref(), &control_url),
        )
    };

    let tunnel_spec = TunnelSpec::Tcp {
        tunnel_key: "primary-tcp".to_owned(),
        requested_port: opts.port,
        local_target: local_target.connect_addr(),
        policy: TcpPolicyConfig {
            allow_cidrs: opts.allow_ips,
            deny_cidrs: opts.deny_ips,
        },
    };

    let mut routing = TunnelRoutingMap::new();
    routing.insert("primary-tcp".to_owned(), TunnelRouteTable::single(local_target));

    run_reconnect_loop(
        &edge_ws_url,
        &token,
        &resolved_region,
        vec![tunnel_spec],
        Arc::new(routing),
        false,
        false,
        None,
        None,
        None,
    )
    .await
}

pub async fn run_share(control_url_override: Option<&str>, opts: ShareOptions) -> ExitCode {
    let config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: failed loading config: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let Some(token) = config.resolved_token() else {
        eprintln!("Not authenticated. Run `telpora login` or `telpora token set <token>` first.");
        return ExitCode::from(EXIT_AUTH);
    };

    let mut _static_servers: Vec<StaticServerHandle> = Vec::new();
    let effective_target = if Path::new(&opts.target).exists() {
        match start_static_server(StaticServerOptions {
            root: Path::new(&opts.target).to_path_buf(),
            spa: opts.spa,
            dir_listing: opts.dir_listing,
        })
        .await
        {
            Ok(handle) => {
                let url = handle.local_url();
                if !opts.json {
                    println!("Serving local path `{}` on {url}", opts.target);
                }
                _static_servers.push(handle);
                url
            }
            Err(err) => {
                eprintln!(
                    "error: failed starting local static server for `{}`: {err}",
                    opts.target
                );
                return ExitCode::from(EXIT_RUNTIME);
            }
        }
    } else {
        opts.target.clone()
    };

    let host_header = HostHeaderMode::parse(opts.host_header.as_deref());
    let req_headers = match parse_headers_list(&opts.request_headers) {
        Ok(h) => h,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };
    let resp_headers = match parse_headers_list(&opts.response_headers) {
        Ok(h) => h,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let local_target = match LocalTarget::parse_with_options(
        &effective_target,
        host_header.clone(),
        req_headers.clone(),
        resp_headers.clone(),
        opts.prevent_cors,
    ) {
        Ok(target) => Arc::new(target),
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let (path_routes, route_targets) = match parse_cli_path_routes(
        &opts.routes,
        &host_header,
        &req_headers,
        &resp_headers,
        opts.prevent_cors,
    ) {
        Ok(pair) => pair,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let webhook_hmac = match parse_webhook_hmac(opts.verify_webhook.as_deref()) {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let control_url = config.resolved_control_url(control_url_override);
    let (resolved_region, edge_ws_url) = if opts.edge_url.is_none()
        && let Some((reg, url)) = crate::regions::resolve_region_edge_url(&control_url, &opts.region).await
    {
        (reg, url)
    } else {
        (
            opts.region.clone(),
            resolve_edge_ws_url(opts.edge_url.as_deref(), &control_url),
        )
    };

    let custom_domain = opts.domain.or_else(|| {
        let trimmed = config.default_domain.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_owned())
        }
    });

    let policy = EdgePolicyConfig {
        allow_cidrs: opts.allow_ips,
        deny_cidrs: opts.deny_ips,
        allow_presets: opts.allow_presets,
        rate_limit_rpm: opts.rate_limit,
        max_payload_bytes: opts.max_body,
        webhook_hmac,
        basic_auth: opts.basic_auth,
        bearer_token: opts.bearer_token,
        email_auth_allowlist: opts.email_auth,
    };

    let mut specs = vec![TunnelSpec::Http {
        tunnel_key: "primary".to_owned(),
        subdomain: opts.subdomain,
        custom_domain,
        local_target: local_target.connect_addr(),
        path_routes,
        policy,
        replay_inbox: !opts.no_inbox_replay,
    }];

    let mut routing = TunnelRoutingMap::new();
    routing.insert(
        "primary".to_owned(),
        TunnelRouteTable {
            scope_key: "primary".to_owned(),
            default_target: local_target,
            path_routes: route_targets,
        },
    );

    let mut vite_info = None;
    if !opts.no_vite
        && let Ok(cwd) = std::env::current_dir()
        && let Some(hot) = crate::detect::vite::detect_vite_hot(&cwd)
        && let Ok(vite_target) = LocalTarget::parse(&hot.local_url, true)
    {
        let vite_target = Arc::new(vite_target);
        specs.push(TunnelSpec::Http {
            tunnel_key: "vite-hmr".to_owned(),
            subdomain: None,
            custom_domain: None,
            local_target: vite_target.connect_addr(),
            path_routes: Vec::new(),
            policy: EdgePolicyConfig::default(),
            replay_inbox: false,
        });
        routing.insert("vite-hmr".to_owned(), TunnelRouteTable::single(vite_target));
        vite_info = Some(hot);
    }

    let (inspector_store, inspector_url, _inspector_handle) =
        maybe_start_inspector(&config, opts.no_inspector, opts.inspector_port).await;

    run_reconnect_loop(
        &edge_ws_url,
        &token,
        &resolved_region,
        specs,
        Arc::new(routing),
        opts.qr,
        opts.json,
        vite_info,
        inspector_store,
        inspector_url,
    )
    .await
}

pub async fn run_share_cwd(control_url_override: Option<&str>, opts: ShareCwdOptions) -> ExitCode {
    let cwd = match std::env::current_dir() {
        Ok(dir) => dir,
        Err(err) => {
            eprintln!("error: unable to read current directory: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let Some(detected) = crate::detect::detect_cwd_target(&cwd) else {
        eprintln!(
            "error: could not auto-detect a local Herd/Valet site or Docker Compose service in `{}`.",
            cwd.display()
        );
        eprintln!("Hint: pass a target explicitly, e.g. `telpora share 3000` or `telpora share ./dist --spa`.");
        return ExitCode::from(EXIT_INVALID);
    };

    if !opts.json {
        println!("Auto-detected: {}", detected.summary());
    }

    run_share(
        control_url_override,
        ShareOptions {
            target: detected.target_url(),
            subdomain: opts.subdomain,
            domain: opts.domain,
            region: opts.region,
            edge_url: opts.edge_url,
            routes: Vec::new(),
            host_header: opts.host_header,
            request_headers: Vec::new(),
            response_headers: Vec::new(),
            qr: opts.qr,
            prevent_cors: opts.prevent_cors,
            spa: false,
            dir_listing: false,
            no_vite: opts.no_vite,
            no_inspector: opts.no_inspector,
            inspector_port: opts.inspector_port,
            no_inbox_replay: opts.no_inbox_replay,
            json: opts.json,
            basic_auth: None,
            bearer_token: None,
            email_auth: Vec::new(),
            allow_ips: Vec::new(),
            deny_ips: Vec::new(),
            allow_presets: Vec::new(),
            verify_webhook: None,
            rate_limit: None,
            max_body: None,
        },
    )
    .await
}

pub async fn run_up(
    control_url_override: Option<&str>,
    config_path: &str,
    edge_url_override: Option<&str>,
    no_inspector: bool,
    inspector_port: Option<u16>,
    no_inbox_replay: bool,
    json_output: bool,
) -> ExitCode {
    let global = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: failed loading global config: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let Some(token) = global.resolved_token() else {
        eprintln!("Not authenticated. Run `telpora login` or `telpora token set <token>` first.");
        return ExitCode::from(EXIT_AUTH);
    };

    let project = match ProjectConfig::load_from(Path::new(config_path)) {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let compiled = match stack::compile_project_stack(&project, no_inbox_replay).await {
        Ok(c) => c,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };
    let _static_servers = compiled.static_servers;
    let specs = compiled.specs;
    let routing = compiled.routing;

    let control_url = global.resolved_control_url(control_url_override);
    let (resolved_region, edge_ws_url) = if edge_url_override.is_none()
        && let Some((reg, url)) = crate::regions::resolve_region_edge_url(&control_url, &project.region).await
    {
        (reg, url)
    } else {
        (
            project.region.clone(),
            resolve_edge_ws_url(edge_url_override, &control_url),
        )
    };

    let (inspector_store, inspector_url, _inspector_handle) =
        maybe_start_inspector(&global, no_inspector, inspector_port).await;

    run_reconnect_loop(
        &edge_ws_url,
        &token,
        &resolved_region,
        specs,
        Arc::new(routing),
        false,
        json_output,
        None,
        inspector_store,
        inspector_url,
    )
    .await
}

async fn maybe_start_inspector(
    global: &GlobalConfig,
    no_inspector: bool,
    port_override: Option<u16>,
) -> (
    Option<Arc<InspectorStore>>,
    Option<String>,
    Option<InspectorServerHandle>,
) {
    if no_inspector {
        return (None, None, None);
    }

    let store = InspectorStore::new(
        global.max_logged_requests,
        global.skip_body_log.to_inspector_config(),
        DecoderRegistry::load_default(),
    );
    let preferred_port = port_override.unwrap_or(global.inspector_port);
    match start_inspector_server(preferred_port, Arc::clone(&store)).await {
        Ok(handle) => {
            let url = handle.url();
            (Some(store), Some(url), Some(handle))
        }
        Err(err) => {
            eprintln!("warning: failed starting Local Web Inspector: {err}");
            (None, None, None)
        }
    }
}

fn parse_headers_list(raw: &[String]) -> Result<Vec<(http::HeaderName, HeaderValue)>, String> {
    raw.iter().map(|entry| parse_header_pair(entry)).collect()
}

fn parse_webhook_hmac(spec: Option<&str>) -> Result<Option<WebhookHmacConfig>, String> {
    let Some(raw) = spec else {
        return Ok(None);
    };
    match raw.split_once(':') {
        Some((provider, secret)) if !provider.trim().is_empty() && !secret.trim().is_empty() => {
            Ok(Some(WebhookHmacConfig {
                provider: provider.trim().to_ascii_lowercase(),
                secret: secret.trim().to_owned(),
            }))
        }
        _ => Err("--verify-webhook must be formatted as <provider>:<secret> (e.g. stripe:whsec_...)".to_owned()),
    }
}

pub type ParsedPathRoutes = (Vec<PathRouteSpec>, HashMap<String, Arc<LocalTarget>>);

pub fn parse_cli_path_routes(
    raw_routes: &[String],
    host_header: &HostHeaderMode,
    req_headers: &[(http::HeaderName, HeaderValue)],
    resp_headers: &[(http::HeaderName, HeaderValue)],
    prevent_cors: bool,
) -> Result<ParsedPathRoutes, String> {
    let mut specs = Vec::new();
    let mut targets = HashMap::new();
    for (idx, item) in raw_routes.iter().enumerate() {
        let Some((prefix_raw, target_raw)) = item.split_once('=') else {
            return Err(format!(
                "Invalid --route `{item}`: expected `<prefix>=<target>` (e.g. `/api=http://127.0.0.1:8000`)"
            ));
        };
        let prefix = prefix_raw.trim();
        if !prefix.starts_with('/') {
            return Err(format!("Route prefix `{prefix}` must start with `/`"));
        }
        let target = Arc::new(LocalTarget::parse_with_options(
            target_raw.trim(),
            host_header.clone(),
            req_headers.to_vec(),
            resp_headers.to_vec(),
            prevent_cors,
        )?);
        let id = format!("r-{idx}");
        specs.push(PathRouteSpec {
            id: id.clone(),
            prefix: prefix.to_owned(),
            target: target.connect_addr(),
        });
        targets.insert(id, target);
    }
    Ok((specs, targets))
}

#[allow(clippy::too_many_arguments)]
async fn run_reconnect_loop(
    edge_ws_url: &str,
    token: &str,
    region: &str,
    tunnels: Vec<TunnelSpec>,
    routing: Arc<TunnelRoutingMap>,
    show_qr: bool,
    json_output: bool,
    vite_info: Option<ViteHotInfo>,
    inspector: Option<Arc<InspectorStore>>,
    inspector_url: Option<String>,
) -> ExitCode {
    let mut resume_token: Option<String> = None;
    let mut backoff_secs: u64 = 1;

    loop {
        match run_single_session(
            edge_ws_url,
            token,
            region,
            resume_token.clone(),
            tunnels.clone(),
            Arc::clone(&routing),
            show_qr,
            json_output,
            vite_info.as_ref(),
            inspector.clone(),
            inspector_url.as_deref(),
        )
        .await
        {
            SessionOutcome::GracefulExit => return ExitCode::SUCCESS,
            SessionOutcome::Rejected(message) => {
                eprintln!("Tunnel rejected: {message}");
                return ExitCode::from(EXIT_REJECTED);
            }
            SessionOutcome::Disconnected {
                connected,
                next_resume_token,
                reason,
            } => {
                if connected {
                    backoff_secs = 1;
                }
                resume_token = next_resume_token;
                let jitter_ms: u64 = rand::rng().random_range(0..=500);
                let wait = Duration::from_secs(backoff_secs) + Duration::from_millis(jitter_ms);
                eprintln!(
                    "Connection lost ({reason}). Reconnecting in {:.1}s...",
                    wait.as_secs_f32()
                );

                tokio::select! {
                    _ = tokio::time::sleep(wait) => {}
                    _ = shutdown_signal() => {
                        return ExitCode::SUCCESS;
                    }
                }

                backoff_secs = (backoff_secs * 2).min(15);
            }
        }
    }
}

enum SessionOutcome {
    GracefulExit,
    Rejected(String),
    Disconnected {
        connected: bool,
        next_resume_token: Option<String>,
        reason: String,
    },
}

#[allow(clippy::too_many_arguments)]
async fn run_single_session(
    edge_ws_url: &str,
    token: &str,
    region: &str,
    resume_token: Option<String>,
    tunnels: Vec<TunnelSpec>,
    routing: Arc<TunnelRoutingMap>,
    show_qr: bool,
    json_output: bool,
    vite_info: Option<&ViteHotInfo>,
    inspector: Option<Arc<InspectorStore>>,
    inspector_url: Option<&str>,
) -> SessionOutcome {
    let request = match session::build_ws_connect_request(edge_ws_url, token) {
        Ok(req) => req,
        Err(err) => return SessionOutcome::Rejected(err),
    };

    let (ws_stream, _) = match connect_async(request).await {
        Ok(pair) => pair,
        Err(err) => {
            return SessionOutcome::Disconnected {
                connected: false,
                next_resume_token: resume_token,
                reason: format!("edge connection failed: {err}"),
            };
        }
    };

    let transport = WsByteStream::new(session::TungsteniteAdapter::new(ws_stream));
    let (mux_handle, mut mux_incoming) = spawn_mux(transport, yamux::Mode::Client);

    let mut control_stream = match mux_handle.open_stream().await {
        Ok(stream) => stream,
        Err(err) => {
            return SessionOutcome::Disconnected {
                connected: false,
                next_resume_token: resume_token,
                reason: format!("failed opening control stream: {err}"),
            };
        }
    };

    let policy_specs = tunnels.clone();
    let hello = ControlRequest::Hello {
        protocol_version: PROTOCOL_VERSION,
        client_version: env!("CARGO_PKG_VERSION").to_owned(),
        resume_token: resume_token.clone(),
        tunnels,
    };

    if let Err(err) = write_control_frame(&mut control_stream, &hello).await {
        return SessionOutcome::Disconnected {
            connected: false,
            next_resume_token: resume_token,
            reason: format!("failed sending hello: {err}"),
        };
    }

    let welcome = match tokio::time::timeout(
        Duration::from_secs(15),
        read_control_frame::<_, ControlEvent>(&mut control_stream),
    )
    .await
    {
        Ok(Ok(ControlEvent::Welcome {
            session_id,
            resume_token: issued_resume_token,
            tunnels: assigned_tunnels,
            motd,
            ..
        })) => (session_id, issued_resume_token, assigned_tunnels, motd),
        Ok(Ok(ControlEvent::Rejected { message, .. })) => {
            mux_handle.close().await;
            return SessionOutcome::Rejected(message);
        }
        Ok(Ok(other)) => {
            mux_handle.close().await;
            return SessionOutcome::Rejected(format!("unexpected server response: {other:?}"));
        }
        Ok(Err(err)) => {
            mux_handle.close().await;
            return SessionOutcome::Disconnected {
                connected: false,
                next_resume_token: resume_token,
                reason: format!("control stream closed during handshake: {err}"),
            };
        }
        Err(_) => {
            mux_handle.close().await;
            return SessionOutcome::Disconnected {
                connected: false,
                next_resume_token: resume_token,
                reason: "handshake timed out".to_owned(),
            };
        }
    };

    let (session_id, active_resume_token, assigned_tunnels, motd) = welcome;

    // Cross-platform Vite HMR guard + `notify` watcher: rewrites `public/hot` to the assigned
    // Vite tunnel URL, re-applies if Vite restarts, and guarantees restoration on Drop or exit.
    let (_vite_guard, _vite_watcher_keepalive, vite_watch_task) = if let Some(hot) = vite_info
        && let Some(AssignedTunnel::Http { public_url, .. }) = assigned_tunnels
            .iter()
            .find(|t| matches!(t, AssignedTunnel::Http { tunnel_key, .. } if tunnel_key == "vite-hmr"))
    {
        match ViteHotGuard::rewrite(hot.path.clone(), public_url) {
            Ok(guard) => {
                if !json_output {
                    println!(
                        "  ViteHMR: {} -> {public_url} (auto-restores on exit)",
                        hot.path.display()
                    );
                }
                let cwd = hot.path.parent().and_then(|p| p.parent()).map(Path::to_path_buf);
                let (watcher, task) = if let Some(project_dir) = cwd
                    && let Ok((watcher, mut rx)) = crate::detect::vite::watch_vite_hot(&project_dir)
                {
                    let target_public = public_url.clone();
                    let hot_file = hot.path.clone();
                    let task = tokio::spawn(async move {
                        while let Some(updated) = rx.recv().await {
                            if updated.local_url != target_public {
                                let _ = std::fs::write(&hot_file, target_public.trim());
                            }
                        }
                    });
                    (Some(watcher), Some(task))
                } else {
                    (None, None)
                };
                (Some(guard), watcher, task)
            }
            Err(err) => {
                eprintln!("warning: failed updating Vite public/hot: {err}");
                (None, None, None)
            }
        }
    } else {
        (None, None, None)
    };

    let mut public_url_map = HashMap::new();
    let mut status_list = Vec::new();
    for t in &assigned_tunnels {
        match t {
            AssignedTunnel::Http {
                tunnel_key,
                public_url,
                local_target,
                ..
            } => {
                public_url_map.insert(tunnel_key.clone(), public_url.clone());
                status_list.push(ActiveTunnelStatus {
                    tunnel_key: tunnel_key.clone(),
                    scope_key: tunnel_key.clone(),
                    kind: "http".to_owned(),
                    public_url: public_url.clone(),
                    local_target: local_target.clone(),
                    status: "online".to_owned(),
                });
            }
            AssignedTunnel::Tcp {
                tunnel_key,
                public_addr,
                local_target,
                ..
            } => {
                let addr_str = format!("tcp://{public_addr}");
                public_url_map.insert(tunnel_key.clone(), addr_str.clone());
                status_list.push(ActiveTunnelStatus {
                    tunnel_key: tunnel_key.clone(),
                    scope_key: tunnel_key.clone(),
                    kind: "tcp".to_owned(),
                    public_url: addr_str,
                    local_target: local_target.clone(),
                    status: "online".to_owned(),
                });
            }
        }
    }
    if let Some(ref store) = inspector {
        store.set_tunnels(status_list);
    }
    let public_urls = Arc::new(public_url_map);

    if json_output {
        println!(
            "{}",
            serde_json::json!({
                "event": "online",
                "session_id": session_id,
                "region": region,
                "inspector_url": inspector_url,
                "tunnels": assigned_tunnels,
                "policies": summarize_policies(&policy_specs),
            })
        );
    } else {
        print_banner(
            &session_id,
            region,
            &assigned_tunnels,
            &policy_specs,
            motd.as_deref(),
            inspector_url,
            show_qr,
        );
    }

    let active_tcp_connections = Arc::new(AtomicUsize::new(0));
    let stream_task = tokio::spawn(async move {
        while let Some(stream) = mux_incoming.accept().await {
            let routing = Arc::clone(&routing);
            let counter = Arc::clone(&active_tcp_connections);
            let inspector = inspector.clone();
            let public_urls = Arc::clone(&public_urls);
            tokio::spawn(async move {
                handle_incoming_stream(stream, routing, counter, inspector, public_urls).await;
            });
        }
    });

    let (mut control_read, mut control_write) = tokio::io::split(control_stream);
    let (event_tx, mut event_rx) = tokio::sync::mpsc::channel::<Result<ControlEvent, String>>(32);
    let control_reader_task = tokio::spawn(async move {
        loop {
            match read_control_frame::<_, ControlEvent>(&mut control_read).await {
                Ok(event) => {
                    if event_tx.send(Ok(event)).await.is_err() {
                        break;
                    }
                }
                Err(err) => {
                    let _ = event_tx.send(Err(err.to_string())).await;
                    break;
                }
            }
        }
    });

    let mut ping_interval = tokio::time::interval(Duration::from_secs(15));
    ping_interval.tick().await;

    let outcome = loop {
        tokio::select! {
            _ = shutdown_signal() => {
                if !json_output {
                    println!("\nShutting down tunnel gracefully...");
                }
                let _ = write_control_frame(
                    &mut control_write,
                    &ControlRequest::GracefulClose {
                        reason: "client_shutdown".to_owned(),
                    },
                )
                .await;
                break SessionOutcome::GracefulExit;
            }
            _ = ping_interval.tick() => {
                let ts_millis = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64;
                if let Err(err) = write_control_frame(&mut control_write, &ControlRequest::Ping { ts_millis }).await {
                    break SessionOutcome::Disconnected {
                        connected: true,
                        next_resume_token: Some(active_resume_token.clone()),
                        reason: format!("heartbeat write failed: {err}"),
                    };
                }
            }
            event = event_rx.recv() => {
                match event {
                    Some(Ok(ControlEvent::ForceDisconnect { message, reconnect_allowed, .. })) => {
                        if reconnect_allowed {
                            break SessionOutcome::Disconnected {
                                connected: true,
                                next_resume_token: Some(active_resume_token.clone()),
                                reason: message,
                            };
                        }
                        break SessionOutcome::Rejected(message);
                    }
                    Some(Ok(ControlEvent::InboxReplayStarting {
                        tunnel_key,
                        queued_count,
                    })) => {
                        if !json_output {
                            println!("  Inbox:     Replaying {queued_count} queued webhook(s) for [{tunnel_key}]...");
                        }
                    }
                    Some(Ok(_)) => {}
                    Some(Err(err)) => {
                        break SessionOutcome::Disconnected {
                            connected: true,
                            next_resume_token: Some(active_resume_token.clone()),
                            reason: format!("control channel closed: {err}"),
                        };
                    }
                    None => {
                        break SessionOutcome::Disconnected {
                            connected: true,
                            next_resume_token: Some(active_resume_token.clone()),
                            reason: "control reader exited".to_owned(),
                        };
                    }
                }
            }
        }
    };

    if let Some(task) = vite_watch_task {
        task.abort();
    }
    drop(_vite_watcher_keepalive);
    if let Some(ref guard) = _vite_guard {
        guard.restore();
    }
    control_reader_task.abort();
    stream_task.abort();
    mux_handle.close().await;
    outcome
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut sigterm =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("sigterm handler");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = sigterm.recv() => {}
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

fn print_banner(
    session_id: &str,
    region: &str,
    tunnels: &[AssignedTunnel],
    specs: &[TunnelSpec],
    motd: Option<&str>,
    inspector_url: Option<&str>,
    show_qr: bool,
) {
    println!("Telpora tunnel online");
    println!("  Session:   {session_id}");
    println!("  Region:    {region}");
    if let Some(url) = inspector_url {
        println!("  Inspector: {url}");
    }
    for tunnel in tunnels {
        match tunnel {
            AssignedTunnel::Http {
                tunnel_key,
                public_url,
                local_target,
                ..
            } => {
                println!("  Forward: [{tunnel_key}] {public_url} -> {local_target}");
                if let Some(TunnelSpec::Http { path_routes, .. }) = specs
                    .iter()
                    .find(|s| matches!(s, TunnelSpec::Http { tunnel_key: k, .. } if k == tunnel_key))
                {
                    for route in path_routes {
                        println!("    Route: {public_url}{} -> {}", route.prefix, route.target);
                    }
                }
                if show_qr && let Ok(code) = QrCode::new(public_url.as_bytes()) {
                    let rendered = code
                        .render::<unicode::Dense1x2>()
                        .dark_color(unicode::Dense1x2::Light)
                        .light_color(unicode::Dense1x2::Dark)
                        .build();
                    println!("\n{rendered}\n");
                }
            }
            AssignedTunnel::Tcp {
                tunnel_key,
                public_addr,
                local_target,
                ..
            } => {
                println!("  Forward: [{tunnel_key}] tcp://{public_addr} -> {local_target}");
            }
        }
    }
    let active_policies = summarize_policies(specs);
    if !active_policies.is_empty() {
        println!("  Policy:  {}", active_policies.join(", "));
    }
    if let Some(motd) = motd {
        println!("  Notice:  {motd}");
    }
    println!("Press Ctrl+C to stop.");
}

fn summarize_policies(specs: &[TunnelSpec]) -> Vec<String> {
    let mut tags = Vec::new();
    for spec in specs {
        match spec {
            TunnelSpec::Http { policy, .. } => {
                if !policy.allow_cidrs.is_empty() {
                    tags.push(format!("allow-ip({})", policy.allow_cidrs.len()));
                }
                if !policy.deny_cidrs.is_empty() {
                    tags.push(format!("deny-ip({})", policy.deny_cidrs.len()));
                }
                if !policy.allow_presets.is_empty() {
                    tags.push(format!("presets({})", policy.allow_presets.join("+")));
                }
                if let Some(rpm) = policy.rate_limit_rpm {
                    tags.push(format!("rate-limit({rpm}/m)"));
                }
                if let Some(max) = policy.max_payload_bytes {
                    tags.push(format!("max-body({max}B)"));
                }
                if let Some(ref hmac) = policy.webhook_hmac {
                    tags.push(format!("hmac({})", hmac.provider));
                }
                if policy.basic_auth.is_some() {
                    tags.push("basic-auth".to_owned());
                }
                if policy.bearer_token.is_some() {
                    tags.push("bearer-auth".to_owned());
                }
                if !policy.email_auth_allowlist.is_empty() {
                    tags.push(format!("email-otp({})", policy.email_auth_allowlist.len()));
                }
            }
            TunnelSpec::Tcp { policy, .. } => {
                if !policy.allow_cidrs.is_empty() {
                    tags.push(format!("allow-ip({})", policy.allow_cidrs.len()));
                }
                if !policy.deny_cidrs.is_empty() {
                    tags.push(format!("deny-ip({})", policy.deny_cidrs.len()));
                }
            }
        }
    }
    tags
}

#[allow(clippy::too_many_arguments)]
pub fn build_edge_policy(
    allow_cidrs: Vec<String>,
    deny_cidrs: Vec<String>,
    allow_presets: Vec<String>,
    basic_auth: Option<String>,
    bearer_token: Option<String>,
    email_auth: Vec<String>,
    verify_webhook: Option<String>,
    rate_limit_rpm: Option<u32>,
    max_payload_bytes: Option<u64>,
) -> Result<EdgePolicyConfig, String> {
    let basic_auth = match basic_auth.filter(|s| !s.trim().is_empty()) {
        Some(raw) => {
            if !raw.contains(':') {
                return Err("Basic auth must be formatted as `user:password`".to_owned());
            }
            Some(raw)
        }
        None => None,
    };

    let webhook_hmac = match verify_webhook.filter(|s| !s.trim().is_empty()) {
        Some(raw) => {
            let (provider, secret) = raw
                .split_once(':')
                .ok_or_else(|| "Webhook verification must be formatted as `<provider>:<secret>`".to_owned())?;
            Some(WebhookHmacConfig {
                provider: provider.trim().to_ascii_lowercase(),
                secret: secret.trim().to_owned(),
            })
        }
        None => None,
    };

    Ok(EdgePolicyConfig {
        allow_cidrs,
        deny_cidrs,
        allow_presets,
        rate_limit_rpm,
        max_payload_bytes,
        webhook_hmac,
        basic_auth,
        bearer_token: bearer_token.filter(|s| !s.trim().is_empty()),
        email_auth_allowlist: email_auth,
    })
}

pub fn resolve_edge_ws_url(cli_override: Option<&str>, control_url: &str) -> String {
    let base = cli_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| {
            std::env::var("TELPORA_EDGE_URL")
                .ok()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| control_url.to_owned());

    let trimmed = base.trim_end_matches('/');
    let ws_base = if let Some(rest) = trimmed.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        trimmed.to_owned()
    };

    if ws_base.ends_with(CONTROL_PATH) {
        ws_base
    } else {
        format!("{ws_base}{CONTROL_PATH}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_local_targets() {
        let port_only = LocalTarget::parse("3000", false).expect("port only");
        assert_eq!(port_only.connect_addr(), "127.0.0.1:3000");

        let colon_port = LocalTarget::parse(":8080", false).expect("colon port");
        assert_eq!(colon_port.connect_addr(), "127.0.0.1:8080");

        let host_only = LocalTarget::parse("myapp.test", false).expect("host only");
        assert_eq!(host_only.connect_addr(), "myapp.test:80");
        assert_eq!(host_only.authority, "myapp.test");

        let full_url = LocalTarget::parse("http://127.0.0.1:8080", true).expect("full url");
        assert_eq!(full_url.connect_addr(), "127.0.0.1:8080");
        assert!(full_url.prevent_cors);
    }

    #[test]
    fn resolves_ws_edge_urls() {
        assert_eq!(
            resolve_edge_ws_url(None, "https://telpora.io"),
            "wss://telpora.io/_telpora/control"
        );
        assert_eq!(
            resolve_edge_ws_url(Some("http://127.0.0.1:8080"), "https://telpora.io"),
            "ws://127.0.0.1:8080/_telpora/control"
        );
    }

    #[test]
    fn parses_cli_path_routes_and_rejects_bad_prefix() {
        let (specs, targets) = parse_cli_path_routes(
            &["/api=http://127.0.0.1:8000".to_owned(), "/ws=:9000".to_owned()],
            &HostHeaderMode::Rewrite,
            &[],
            &[],
            false,
        )
        .expect("valid routes");
        assert_eq!(specs.len(), 2);
        assert_eq!(specs[0].prefix, "/api");
        assert_eq!(targets["r-0"].connect_addr(), "127.0.0.1:8000");
        assert_eq!(targets["r-1"].connect_addr(), "127.0.0.1:9000");

        assert!(
            parse_cli_path_routes(
                &["api=http://127.0.0.1:8000".to_owned()],
                &HostHeaderMode::Rewrite,
                &[],
                &[],
                false
            )
            .is_err()
        );
    }
}
