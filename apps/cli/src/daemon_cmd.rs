use std::fs::File;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::Path;
use std::process::{Command as ProcessCommand, ExitCode};
use std::time::Duration;

use qrcode::QrCode;
use qrcode::render::unicode;
use serde_json::json;
use telpora_client::config::{GlobalConfig, ProjectConfig};
use telpora_client::daemon::client::DaemonClient;
use telpora_client::daemon::protocol::DaemonEvent;
use telpora_client::daemon::server::{DaemonServerHandle, DaemonStartOptions};
use telpora_client::daemon::{daemon_dir, log_file_path, meta_path, service, socket_path, state_path};
use telpora_client::inspector::store::InspectorEvent;
use telpora_client::tunnel::manager::{
    ManagedTunnelSnapshot, StartHttpTunnelRequest, StartStaticFolderRequest, StartTcpTunnelRequest, TunnelManagerEvent,
};
use telpora_client::tunnel::{
    EXIT_INVALID, EXIT_REJECTED, EXIT_RUNTIME, ShareCwdOptions, ShareOptions, ShareTcpOptions,
};

use crate::cli::{ConfigAction, DaemonAction};

pub async fn handle_daemon(action: DaemonAction) -> ExitCode {
    match action {
        DaemonAction::Run {
            inspector_port,
            no_inspector,
        } => {
            let opts = DaemonStartOptions {
                enable_inspector: !no_inspector,
                inspector_port,
            };
            match DaemonServerHandle::start(opts).await {
                Ok(handle) => {
                    handle.wait_until_shutdown().await;
                    ExitCode::SUCCESS
                }
                Err(err) => {
                    eprintln!("error: {err}");
                    ExitCode::from(EXIT_RUNTIME)
                }
            }
        }
        DaemonAction::Start => match DaemonClient::connect_or_start().await {
            Ok(client) => match client.health().await {
                Ok(h) => {
                    println!(
                        "Telpora daemon running (pid={}, v{}, active_tunnels={}, inspector={})",
                        h.pid,
                        h.version,
                        h.active_tunnels,
                        h.inspector_url.as_deref().unwrap_or("disabled")
                    );
                    ExitCode::SUCCESS
                }
                Err(err) => {
                    eprintln!("error: {err}");
                    ExitCode::from(EXIT_RUNTIME)
                }
            },
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::from(EXIT_RUNTIME)
            }
        },
        DaemonAction::Stop => match DaemonClient::try_connect().await {
            Ok(Some(client)) => match client.shutdown().await {
                Ok(()) => {
                    println!("Telpora daemon stopped.");
                    ExitCode::SUCCESS
                }
                Err(err) => {
                    eprintln!("error: failed stopping daemon: {err}");
                    ExitCode::from(EXIT_RUNTIME)
                }
            },
            Ok(None) => {
                println!("Telpora daemon is not running.");
                ExitCode::SUCCESS
            }
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::from(EXIT_RUNTIME)
            }
        },
        DaemonAction::Restart => {
            if let Ok(Some(client)) = DaemonClient::try_connect().await {
                let _ = client.shutdown().await;
                for _ in 0..20 {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    if DaemonClient::try_connect().await.ok().flatten().is_none() {
                        break;
                    }
                }
            }
            match DaemonClient::connect_or_start().await {
                Ok(client) => match client.health().await {
                    Ok(h) => {
                        println!("Telpora daemon restarted (pid={}, v{}).", h.pid, h.version);
                        ExitCode::SUCCESS
                    }
                    Err(err) => {
                        eprintln!("error: {err}");
                        ExitCode::from(EXIT_RUNTIME)
                    }
                },
                Err(err) => {
                    eprintln!("error: {err}");
                    ExitCode::from(EXIT_RUNTIME)
                }
            }
        }
        DaemonAction::Status { json: as_json } => {
            let svc = service::service_status().ok();
            let health = match DaemonClient::try_connect().await {
                Ok(Some(c)) => c.health().await.ok(),
                _ => None,
            };
            if as_json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&json!({
                        "running": health.is_some(),
                        "health": health,
                        "service": svc,
                    }))
                    .unwrap_or_default()
                );
                return ExitCode::SUCCESS;
            }
            match health {
                Some(h) => {
                    println!(
                        "Daemon:     running (pid {}, v{}, uptime {}s)",
                        h.pid, h.version, h.uptime_secs
                    );
                    println!("Tunnels:    {} active ({} total)", h.active_tunnels, h.total_tunnels);
                    println!("Inspector:  {}", h.inspector_url.as_deref().unwrap_or("disabled"));
                    println!("Logs:       {}", h.log_path);
                }
                None => {
                    println!("Daemon:     stopped");
                }
            }
            if let Some(s) = svc {
                println!(
                    "Service:    {} ({}, {})",
                    if s.installed { "installed" } else { "not installed" },
                    s.platform,
                    s.unit_path
                );
            }
            ExitCode::SUCCESS
        }
        DaemonAction::Install => match service::install_service() {
            Ok(s) => {
                println!("Installed Telpora daemon service ({}) at {}", s.platform, s.unit_path);
                ExitCode::SUCCESS
            }
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::from(EXIT_RUNTIME)
            }
        },
        DaemonAction::Uninstall => match service::uninstall_service() {
            Ok(s) => {
                println!("Uninstalled Telpora daemon service ({}).", s.platform);
                ExitCode::SUCCESS
            }
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::from(EXIT_RUNTIME)
            }
        },
    }
}

pub async fn handle_ls(as_json: bool) -> ExitCode {
    let client = match DaemonClient::try_connect().await {
        Ok(Some(c)) => c,
        Ok(None) => {
            if as_json {
                println!("[]");
            } else {
                println!("No active tunnels (daemon is not running).");
            }
            return ExitCode::SUCCESS;
        }
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    match client.tunnels_list().await {
        Ok(tunnels) => {
            if as_json {
                println!("{}", serde_json::to_string_pretty(&tunnels).unwrap_or_default());
                return ExitCode::SUCCESS;
            }
            if tunnels.is_empty() {
                println!("No active tunnels.");
                return ExitCode::SUCCESS;
            }
            println!(
                "{:<10} {:<8} {:<13} {:<8} {:<38} TARGET",
                "ID", "KIND", "STATUS", "REGION", "PUBLIC URL"
            );
            for t in tunnels {
                let short_id: String = t.id.chars().take(8).collect();
                let url = t.public_urls.first().cloned().unwrap_or_else(|| "-".to_owned());
                println!(
                    "{:<10} {:<8} {:<13} {:<8} {:<38} {}",
                    short_id, t.kind, t.status, t.region, url, t.local_target
                );
            }
            ExitCode::SUCCESS
        }
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::from(EXIT_RUNTIME)
        }
    }
}

pub async fn handle_status(as_json: bool) -> ExitCode {
    let health = match DaemonClient::try_connect().await {
        Ok(Some(c)) => {
            let h = c.health().await.ok();
            let tunnels = c.tunnels_list().await.unwrap_or_default();
            Some((h, tunnels))
        }
        _ => None,
    };

    if as_json {
        let (h, tunnels) = health.unwrap_or((None, Vec::new()));
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({
                "running": h.is_some(),
                "daemon": h,
                "tunnels": tunnels,
            }))
            .unwrap_or_default()
        );
        return ExitCode::SUCCESS;
    }

    match health {
        Some((Some(h), tunnels)) => {
            println!(
                "Telpora daemon v{} (pid {}, uptime {}s)",
                h.version, h.pid, h.uptime_secs
            );
            if let Some(url) = h.inspector_url {
                println!("Inspector: {url}");
            }
            println!("Active tunnels: {}", h.active_tunnels);
            for t in tunnels {
                let short_id: String = t.id.chars().take(8).collect();
                let urls = if t.public_urls.is_empty() {
                    "(connecting)".to_owned()
                } else {
                    t.public_urls.join(", ")
                };
                println!(
                    "  • [{short_id}] {} ({}) -> {} [{}]",
                    t.name, t.status, urls, t.local_target
                );
            }
        }
        _ => {
            println!("Telpora daemon is stopped. Run `telpora share <target>` or `telpora daemon start`.");
        }
    }
    ExitCode::SUCCESS
}

pub async fn handle_stop(target: Option<String>, all: bool) -> ExitCode {
    let client = match DaemonClient::try_connect().await {
        Ok(Some(c)) => c,
        Ok(None) => {
            println!("Telpora daemon is not running.");
            return ExitCode::SUCCESS;
        }
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    if all {
        return match client.tunnels_stop_all().await {
            Ok(()) => {
                println!("Stopped all active tunnels.");
                ExitCode::SUCCESS
            }
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::from(EXIT_RUNTIME)
            }
        };
    }

    let Some(query) = target else {
        eprintln!("error: pass a tunnel ID, name, or subdomain — or `--all`.");
        return ExitCode::from(EXIT_INVALID);
    };

    match client.tunnels_stop_query(&query).await {
        Ok(res) if res.stopped => {
            if let Some(t) = res.tunnel {
                println!("Stopped tunnel `{}` ({}).", t.name, &t.id[..8.min(t.id.len())]);
            } else {
                println!("Stopped tunnel `{query}`.");
            }
            ExitCode::SUCCESS
        }
        Ok(_) => {
            eprintln!("error: no active tunnel matched `{query}`.");
            ExitCode::from(EXIT_INVALID)
        }
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::from(EXIT_RUNTIME)
        }
    }
}

pub async fn handle_logs(follow: bool, lines: usize) -> ExitCode {
    let Ok(path) = log_file_path() else {
        eprintln!("error: unable to resolve daemon log file path.");
        return ExitCode::from(EXIT_RUNTIME);
    };

    if !path.exists() {
        println!("No daemon logs yet ({}).", path.display());
        if !follow {
            return ExitCode::SUCCESS;
        }
        while !path.exists() {
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    }

    let Ok(file) = File::open(&path) else {
        eprintln!("error: failed opening {}", path.display());
        return ExitCode::from(EXIT_RUNTIME);
    };
    let reader = BufReader::new(file);
    let all_lines: Vec<String> = reader.lines().map_while(Result::ok).collect();
    let start = all_lines.len().saturating_sub(lines);
    for line in &all_lines[start..] {
        println!("{line}");
    }

    if !follow {
        return ExitCode::SUCCESS;
    }

    let mut pos = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => break,
            _ = tokio::time::sleep(Duration::from_millis(300)) => {
                if let Ok(mut f) = File::open(&path) {
                    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
                    if len < pos {
                        pos = 0; // rotated
                    }
                    if len > pos && f.seek(SeekFrom::Start(pos)).is_ok() {
                        let mut r = BufReader::new(f);
                        let mut line = String::new();
                        while r.read_line(&mut line).unwrap_or(0) > 0 {
                            print!("{line}");
                            pos += line.len() as u64;
                            line.clear();
                        }
                    }
                }
            }
        }
    }

    ExitCode::SUCCESS
}

pub async fn handle_inspect(print_only: bool) -> ExitCode {
    let client = match DaemonClient::connect_or_start().await {
        Ok(c) => c,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let health = match client.health().await {
        Ok(h) => h,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let Some(url) = health.inspector_url else {
        eprintln!("error: Local Web Inspector is disabled on the running daemon.");
        return ExitCode::from(EXIT_RUNTIME);
    };

    println!("{url}");
    if !print_only {
        open_browser_url(&url);
    }
    ExitCode::SUCCESS
}

pub fn handle_config(action: ConfigAction) -> ExitCode {
    match action {
        ConfigAction::Path => {
            println!(
                "config: {}",
                GlobalConfig::default_path()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|e| format!("<error: {e}>"))
            );
            println!(
                "daemon_dir: {}",
                daemon_dir()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|e| format!("<error: {e}>"))
            );
            println!(
                "socket: {}",
                socket_path()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|e| format!("<error: {e}>"))
            );
            println!(
                "metadata: {}",
                meta_path()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|e| format!("<error: {e}>"))
            );
            println!(
                "state: {}",
                state_path()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|e| format!("<error: {e}>"))
            );
            println!(
                "logs: {}",
                log_file_path()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|e| format!("<error: {e}>"))
            );
            ExitCode::SUCCESS
        }
    }
}

pub async fn run_share_via_daemon(control_url: Option<&str>, opts: ShareOptions, detach: bool) -> ExitCode {
    let client = match DaemonClient::connect_or_start().await {
        Ok(c) => c,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let mut events = match client.subscribe_events().await {
        Ok(rx) => rx,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let target_path = Path::new(&opts.target);
    let snapshot = if target_path.exists() {
        let abs = std::fs::canonicalize(target_path).unwrap_or_else(|_| target_path.to_path_buf());
        let req = StartStaticFolderRequest {
            name: abs.file_name().map(|s| s.to_string_lossy().to_string()),
            folder_path: abs.display().to_string(),
            subdomain: opts.subdomain,
            domain: opts.domain,
            region: Some(opts.region),
            control_url: control_url.map(str::to_owned),
            edge_url: opts.edge_url,
            spa: opts.spa,
            dir_listing: opts.dir_listing,
            basic_auth: opts.basic_auth,
            email_auth: opts.email_auth,
        };
        match client.tunnels_start_static(&req).await {
            Ok(snap) => snap,
            Err(err) => {
                eprintln!("error: {err}");
                return ExitCode::from(EXIT_INVALID);
            }
        }
    } else {
        let parsed_routes: Result<Vec<(String, String)>, String> = opts
            .routes
            .iter()
            .map(|r| {
                r.split_once('=')
                    .map(|(p, t)| (p.trim().to_owned(), t.trim().to_owned()))
                    .ok_or_else(|| format!("Invalid --route `{r}` (expected `/prefix=target`)."))
            })
            .collect();
        let routes = match parsed_routes {
            Ok(r) => r,
            Err(err) => {
                eprintln!("error: {err}");
                return ExitCode::from(EXIT_INVALID);
            }
        };

        let cwd = std::env::current_dir().ok().map(|p| p.display().to_string());

        let req = StartHttpTunnelRequest {
            name: None,
            target: opts.target,
            subdomain: opts.subdomain,
            domain: opts.domain,
            region: Some(opts.region),
            control_url: control_url.map(str::to_owned),
            edge_url: opts.edge_url,
            cwd,
            no_vite: opts.no_vite,
            routes,
            host_header: opts.host_header,
            request_headers: opts.request_headers,
            response_headers: opts.response_headers,
            prevent_cors: opts.prevent_cors,
            replay_inbox: !opts.no_inbox_replay,
            basic_auth: opts.basic_auth,
            bearer_token: opts.bearer_token,
            email_auth: opts.email_auth,
            allow_ips: opts.allow_ips,
            deny_ips: opts.deny_ips,
            allow_presets: opts.allow_presets,
            verify_webhook: opts.verify_webhook,
            rate_limit: opts.rate_limit,
            max_body: opts.max_body.map(|b| b.to_string()),
        };

        match client.tunnels_start_http(&req).await {
            Ok(snap) => snap,
            Err(err) => {
                eprintln!("error: {err}");
                return ExitCode::from(EXIT_INVALID);
            }
        }
    };

    supervise_daemon_tunnel(&client, snapshot, &mut events, opts.qr, opts.json, detach).await
}

pub async fn run_share_cwd_via_daemon(control_url: Option<&str>, opts: ShareCwdOptions, detach: bool) -> ExitCode {
    let cwd = match std::env::current_dir() {
        Ok(dir) => dir,
        Err(err) => {
            eprintln!("error: unable to read current directory: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let Some(detected) = telpora_client::detect::detect_cwd_target(&cwd) else {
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

    run_share_via_daemon(
        control_url,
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
        detach,
    )
    .await
}

pub async fn run_share_tcp_via_daemon(control_url: Option<&str>, opts: ShareTcpOptions, detach: bool) -> ExitCode {
    let client = match DaemonClient::connect_or_start().await {
        Ok(c) => c,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let mut events = match client.subscribe_events().await {
        Ok(rx) => rx,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let req = StartTcpTunnelRequest {
        name: None,
        target: opts.target,
        port: opts.port,
        region: Some(opts.region),
        control_url: control_url.map(str::to_owned),
        edge_url: opts.edge_url,
        allow_ips: opts.allow_ips,
        deny_ips: opts.deny_ips,
    };

    let snapshot = match client.tunnels_start_tcp(&req).await {
        Ok(snap) => snap,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    supervise_daemon_tunnel(&client, snapshot, &mut events, false, false, detach).await
}

pub async fn run_up_via_daemon(
    control_url: Option<&str>,
    config_path: &str,
    edge_url: Option<&str>,
    no_inbox_replay: bool,
    json_output: bool,
    detach: bool,
) -> ExitCode {
    let cfg_path = Path::new(config_path);
    let project = match ProjectConfig::load_from(cfg_path) {
        Ok(p) => p,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    let stack_name = cfg_path
        .canonicalize()
        .ok()
        .and_then(|p| {
            p.parent()
                .and_then(|d| d.file_name())
                .map(|n| n.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| "stack".to_owned());

    let client = match DaemonClient::connect_or_start().await {
        Ok(c) => c,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let mut events = match client.subscribe_events().await {
        Ok(rx) => rx,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME);
        }
    };

    let snapshot = match client
        .tunnels_start_stack(
            stack_name,
            project,
            control_url.map(str::to_owned),
            edge_url.map(str::to_owned),
            no_inbox_replay,
        )
        .await
    {
        Ok(snap) => snap,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_INVALID);
        }
    };

    supervise_daemon_tunnel(&client, snapshot, &mut events, false, json_output, detach).await
}

async fn supervise_daemon_tunnel(
    client: &DaemonClient,
    initial: ManagedTunnelSnapshot,
    events: &mut tokio::sync::mpsc::Receiver<DaemonEvent>,
    show_qr: bool,
    json_output: bool,
    detach: bool,
) -> ExitCode {
    let tunnel_id = initial.id.clone();
    let inspector_url = client.metadata().inspector_url.clone();
    let mut seen_in_events = false;
    let mut announced = false;
    let mut known_urls: Vec<String> = Vec::new();
    let mut seen_completed = std::collections::HashSet::<String>::new();

    // Check current state right away in case it already transitioned to connected.
    if let Ok(list) = client.tunnels_list().await
        && let Some(snap) = list.into_iter().find(|t| t.id == tunnel_id)
    {
        seen_in_events = true;
        if snap.status == "connected" {
            print_connected_banner(&snap, inspector_url.as_deref(), show_qr, json_output);
            known_urls = snap.public_urls.clone();
            announced = true;
            if detach {
                return ExitCode::SUCCESS;
            }
        }
    }

    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                if !detach {
                    let _ = client.tunnels_stop(&tunnel_id).await;
                    if !json_output {
                        println!("\nTunnel stopped cleanly.");
                    }
                }
                return ExitCode::SUCCESS;
            }
            maybe_evt = events.recv() => {
                let Some(evt) = maybe_evt else {
                    if !json_output {
                        eprintln!("Daemon event stream closed.");
                    }
                    return ExitCode::from(EXIT_RUNTIME);
                };

                match evt {
                    DaemonEvent::Tunnel(TunnelManagerEvent::Updated { tunnels }) => {
                        match tunnels.into_iter().find(|t| t.id == tunnel_id) {
                            Some(snap) => {
                                seen_in_events = true;
                                if snap.status == "connected" && !announced {
                                    print_connected_banner(&snap, inspector_url.as_deref(), show_qr, json_output);
                                    known_urls = snap.public_urls.clone();
                                    announced = true;
                                    if detach {
                                        return ExitCode::SUCCESS;
                                    }
                                } else if snap.status == "connected" && snap.public_urls != known_urls {
                                    known_urls = snap.public_urls.clone();
                                } else if snap.status == "stopped" {
                                    let reason = snap.last_error.unwrap_or_else(|| "Tunnel rejected or stopped".to_owned());
                                    if json_output {
                                        println!("{}", json!({"event": "stopped", "id": tunnel_id, "reason": reason}));
                                    } else {
                                        eprintln!("error: {reason}");
                                    }
                                    return ExitCode::from(EXIT_REJECTED);
                                }
                            }
                            None if seen_in_events && announced => {
                                // Stopped remotely (e.g., from Desktop UI or `telpora stop`).
                                if !json_output {
                                    println!("Tunnel stopped externally.");
                                }
                                return ExitCode::SUCCESS;
                            }
                            None => {
                                // Ignore stale initial snapshot queued before our start request registered.
                            }
                        }
                    }
                    DaemonEvent::Tunnel(TunnelManagerEvent::Disconnected { id, reason, .. }) if id == tunnel_id => {
                        if json_output {
                            println!("{}", json!({"event": "disconnected", "id": id, "reason": reason}));
                        } else {
                            eprintln!("Tunnel disconnected: {reason}");
                        }
                        return ExitCode::from(EXIT_REJECTED);
                    }
                    DaemonEvent::Tunnel(TunnelManagerEvent::Error { id, message, .. }) if id == tunnel_id => {
                        if json_output {
                            println!("{}", json!({"event": "error", "id": id, "message": message}));
                        } else {
                            eprintln!("Connection lost ({message}). Reconnecting...");
                        }
                    }
                    DaemonEvent::Tunnel(TunnelManagerEvent::InboxReplaying { id, subdomain, queued_count }) if id == tunnel_id => {
                        if !json_output {
                            println!("Replaying {queued_count} queued webhook(s) to `{subdomain}`...");
                        }
                    }
                    DaemonEvent::Inspector(InspectorEvent::EntryUpdated { entry }) => {
                        if !json_output
                            && !known_urls.is_empty()
                            && known_urls.iter().any(|u| u == &entry.public_url)
                            && let Some(status) = entry.status
                            && seen_completed.insert(entry.id.clone())
                        {
                            if seen_completed.len() > 512 {
                                seen_completed.clear();
                            }
                            let dur = entry.duration_ms.unwrap_or(0);
                            println!("  {status:>3}  {:<6} {}  ({dur}ms)", entry.method, entry.path);
                        }
                    }
                    DaemonEvent::Shutdown => {
                        if !json_output {
                            println!("Telpora daemon shut down.");
                        }
                        return ExitCode::SUCCESS;
                    }
                    _ => {}
                }
            }
        }
    }
}

fn print_connected_banner(snap: &ManagedTunnelSnapshot, inspector_url: Option<&str>, show_qr: bool, json_output: bool) {
    if json_output {
        println!(
            "{}",
            json!({
                "event": "connected",
                "id": snap.id,
                "name": snap.name,
                "kind": snap.kind,
                "region": snap.region,
                "public_urls": snap.public_urls,
                "local_target": snap.local_target,
                "inspector_url": inspector_url,
            })
        );
        return;
    }

    let short_id: String = snap.id.chars().take(8).collect();
    println!(
        "Telpora tunnel active [{short_id}] (region: {}, managed by telporad)",
        snap.region
    );
    for url in &snap.public_urls {
        println!("  Forwarding  {url}  ->  {}", snap.local_target);
    }
    if let Some(insp) = inspector_url {
        println!("  Inspector   {insp}");
    }
    if let Some(ref motd) = snap.motd
        && !motd.trim().is_empty()
    {
        println!("  Notice      {motd}");
    }
    if show_qr
        && let Some(first_url) = snap.public_urls.first()
        && let Ok(code) = QrCode::new(first_url.as_bytes())
    {
        let rendered = code
            .render::<unicode::Dense1x2>()
            .dark_color(unicode::Dense1x2::Light)
            .light_color(unicode::Dense1x2::Dark)
            .build();
        println!("\n{rendered}");
    }
}

fn open_browser_url(url: &str) {
    #[cfg(target_os = "macos")]
    let _ = ProcessCommand::new("open").arg(url).spawn();
    #[cfg(target_os = "linux")]
    let _ = ProcessCommand::new("xdg-open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = ProcessCommand::new("cmd").args(["/C", "start", "", url]).spawn();
}
