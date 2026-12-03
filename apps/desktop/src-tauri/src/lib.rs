pub mod commands;
pub mod state;
pub mod tray;

use std::collections::HashSet;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use telpora_client::cli_installer::{CliInstallStatus, check_cli_status, install_bundled_cli};
use telpora_client::config::GlobalConfig;
use telpora_client::daemon::protocol::DaemonEvent;
use telpora_client::inspector::store::InspectorEvent;
use telpora_client::tunnel::manager::{ManagedTunnelSnapshot, TunnelManagerEvent};

use crate::state::{AppState, DaemonBackend};

#[allow(unused_variables)]
fn apply_native_vibrancy(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        use window_vibrancy::{NSVisualEffectMaterial, apply_vibrancy};
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = apply_vibrancy(&main_win, NSVisualEffectMaterial::Sidebar, None, None);
        }
        if let Some(tray_win) = app.get_webview_window("tray") {
            let _ = apply_vibrancy(&tray_win, NSVisualEffectMaterial::Popover, None, Some(14.0));
        }
    }

    #[cfg(target_os = "windows")]
    {
        use window_vibrancy::{apply_acrylic, apply_mica};
        if let Some(main_win) = app.get_webview_window("main") {
            if apply_mica(&main_win, None).is_err() {
                let _ = apply_acrylic(&main_win, Some((18, 21, 27, 210)));
            }
        }
        if let Some(tray_win) = app.get_webview_window("tray") {
            if apply_mica(&tray_win, None).is_err() {
                let _ = apply_acrylic(&tray_win, Some((18, 21, 27, 230)));
            }
        }
    }
}

fn active_tunnel_count(tunnels: &[ManagedTunnelSnapshot]) -> usize {
    tunnels
        .iter()
        .filter(|t| matches!(t.status.as_str(), "connected" | "connecting" | "reconnecting"))
        .count()
}

#[derive(Debug, Clone, serde::Serialize)]
struct AppNotificationEvent {
    kind: &'static str,
    severity: &'static str,
    title: String,
    body: String,
    entry_id: Option<String>,
    pause_id: Option<String>,
    tunnel_name: Option<String>,
    scope_key: Option<String>,
    subdomain: Option<String>,
}

fn should_send_os_notification(app: &AppHandle, state: &AppState) -> bool {
    if !state.desktop_prefs().os_notifications {
        return false;
    }
    // Avoid duplicate popups when the user is actively looking at the Telpora Workbench
    // (in-app actionable notifications handle focused UX directly).
    if let Some(win) = app.get_webview_window("main")
        && win.is_focused().unwrap_or(false)
    {
        return false;
    }
    // On macOS dev runs outside a signed `.app` bundle, UNUserNotificationCenter
    // attributes alerts to "Terminal" — suppress OS alerts unless packaged inside `.app`.
    #[cfg(target_os = "macos")]
    {
        let in_app_bundle = std::env::current_exe()
            .ok()
            .map(|p| p.to_string_lossy().contains(".app/"))
            .unwrap_or(false);
        if !in_app_bundle {
            return false;
        }
    }
    true
}

fn dispatch_daemon_event(app: &AppHandle, state: &AppState, notified_5xx: &mut HashSet<String>, evt: DaemonEvent) {
    match evt {
        DaemonEvent::Inspector(ievt) => {
            let _ = app.emit("inspector://event", &ievt);
            match &ievt {
                InspectorEvent::BreakpointHit { paused } => {
                    let _ = app.emit("inspector://breakpoint-hit", paused);
                    let title = "Breakpoint Paused".to_owned();
                    let body = format!("{} {} matched rule `{}`", paused.method, paused.path, paused.rule_name);
                    let _ = app.emit(
                        "app://notification",
                        &AppNotificationEvent {
                            kind: "breakpoint",
                            severity: "warning",
                            title: title.clone(),
                            body: body.clone(),
                            entry_id: None,
                            pause_id: Some(paused.id.clone()),
                            tunnel_name: Some(paused.tunnel_key.clone()),
                            scope_key: Some(if paused.scope_key.trim().is_empty() {
                                paused.tunnel_key.clone()
                            } else {
                                paused.scope_key.clone()
                            }),
                            subdomain: None,
                        },
                    );
                    if should_send_os_notification(app, state) {
                        let _ = app.notification().builder().title(&title).body(&body).show();
                    }
                }
                InspectorEvent::EntryUpdated { entry } => {
                    if let Some(status) = entry.status
                        && status >= 500
                        && notified_5xx.insert(entry.id.clone())
                    {
                        if notified_5xx.len() > 256 {
                            notified_5xx.clear();
                            notified_5xx.insert(entry.id.clone());
                        }
                        if state.desktop_prefs().notify_on_5xx {
                            let title = format!("HTTP {status} on {}", entry.tunnel_key);
                            let body = format!("{} {}", entry.method, entry.path);
                            let _ = app.emit(
                                "app://notification",
                                &AppNotificationEvent {
                                    kind: "http_5xx",
                                    severity: "error",
                                    title: title.clone(),
                                    body: body.clone(),
                                    entry_id: Some(entry.id.clone()),
                                    pause_id: None,
                                    tunnel_name: Some(entry.tunnel_key.clone()),
                                    scope_key: Some(entry.effective_scope().to_owned()),
                                    subdomain: None,
                                },
                            );
                            if should_send_os_notification(app, state) {
                                let _ = app.notification().builder().title(&title).body(&body).show();
                            }
                        }
                    }
                }
                _ => {}
            }
        }
        DaemonEvent::Tunnel(tevt) => {
            let _ = app.emit("tunnels://event", &tevt);
            match &tevt {
                TunnelManagerEvent::Updated { tunnels } => {
                    tray::update_tray_tunnel_count(app, active_tunnel_count(tunnels));
                    let _ = app.emit("tunnels://updated", tunnels);
                }
                TunnelManagerEvent::Disconnected { name, reason, .. } => {
                    if state.desktop_prefs().notify_on_disconnect {
                        let title = format!("Tunnel `{name}` Disconnected");
                        let _ = app.emit(
                            "app://notification",
                            &AppNotificationEvent {
                                kind: "disconnect",
                                severity: "warning",
                                title: title.clone(),
                                body: reason.clone(),
                                entry_id: None,
                                pause_id: None,
                                tunnel_name: Some(name.clone()),
                                scope_key: None,
                                subdomain: None,
                            },
                        );
                        if should_send_os_notification(app, state) {
                            let _ = app.notification().builder().title(&title).body(reason).show();
                        }
                    }
                }
                TunnelManagerEvent::InboxReplaying {
                    subdomain,
                    queued_count,
                    ..
                } => {
                    if state.desktop_prefs().notify_on_inbox_replay {
                        let title = "Cloud Webhook Inbox Replaying".to_owned();
                        let body = format!("Replaying {queued_count} queued webhook(s) to `{subdomain}`");
                        let _ = app.emit(
                            "app://notification",
                            &AppNotificationEvent {
                                kind: "inbox_replay",
                                severity: "info",
                                title: title.clone(),
                                body: body.clone(),
                                entry_id: None,
                                pause_id: None,
                                tunnel_name: None,
                                scope_key: None,
                                subdomain: Some(subdomain.clone()),
                            },
                        );
                        if should_send_os_notification(app, state) {
                            let _ = app.notification().builder().title(&title).body(&body).show();
                        }
                    }
                }
                TunnelManagerEvent::Error { .. } => {}
            }
        }
        DaemonEvent::RulesChanged => {
            let _ = app.emit("daemon://rules-changed", ());
        }
        DaemonEvent::Shutdown => {}
    }
}

fn spawn_event_bridges(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut notified_5xx = HashSet::<String>::new();

        loop {
            let state = app.state::<AppState>();
            let backend = match state.ensure_backend().await {
                Ok(b) => b,
                Err(_) => {
                    tokio::time::sleep(Duration::from_millis(750)).await;
                    continue;
                }
            };

            if let Ok(tunnels) = state.tunnels_list().await {
                tray::update_tray_tunnel_count(&app, active_tunnel_count(&tunnels));
                let _ = app.emit("tunnels://updated", &tunnels);
            }

            match backend {
                DaemonBackend::Embedded(handle) => {
                    let mut rx = handle.runtime.subscribe();
                    while let Ok(evt) = rx.recv().await {
                        let is_shutdown = matches!(evt, DaemonEvent::Shutdown);
                        dispatch_daemon_event(&app, &state, &mut notified_5xx, evt);
                        if is_shutdown {
                            break;
                        }
                    }
                }
                DaemonBackend::Remote(client) => match client.subscribe_events().await {
                    Ok(mut rx) => {
                        while let Some(evt) = rx.recv().await {
                            let is_shutdown = matches!(evt, DaemonEvent::Shutdown);
                            dispatch_daemon_event(&app, &state, &mut notified_5xx, evt);
                            if is_shutdown {
                                break;
                            }
                        }
                        state.reset_remote_backend().await;
                    }
                    Err(_) => {
                        state.reset_remote_backend().await;
                    }
                },
            }

            tokio::time::sleep(Duration::from_millis(400)).await;
        }
    });
}

fn register_global_palette_shortcut(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let modifiers = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let modifiers = Modifiers::CONTROL | Modifiers::SHIFT;

    let shortcut = Shortcut::new(Some(modifiers), Code::KeyT);
    let _ = app
        .global_shortcut()
        .on_shortcut(shortcut, move |app_handle, _s, event| {
            if event.state == ShortcutState::Pressed {
                tray::show_workbench(app_handle);
                let _ = app_handle.emit("app://open-command-palette", ());
            }
        });
}

fn maybe_auto_install_cli() {
    if let Ok(cfg) = GlobalConfig::load()
        && cfg.desktop.auto_install_cli
        && matches!(
            check_cli_status(),
            CliInstallStatus::NotInstalled { .. } | CliInstallStatus::Outdated { .. }
        )
    {
        let _ = install_bundled_cli();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::new();

    tauri::Builder::default()
        .manage(app_state)
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            apply_native_vibrancy(&handle);
            tray::setup_tray(&handle)?;
            register_global_palette_shortcut(&handle);
            maybe_auto_install_cli();
            spawn_event_bridges(handle);
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            ("main", WindowEvent::CloseRequested { api, .. }) => {
                let close_to_tray = window
                    .app_handle()
                    .try_state::<AppState>()
                    .map(|s| s.desktop_prefs().close_to_tray)
                    .unwrap_or(true);
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            ("tray", WindowEvent::Focused(false)) => {
                let _ = window.hide();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            // Auth
            commands::auth::auth_whoami,
            commands::auth::auth_start_device_flow,
            commands::auth::auth_poll_device_flow,
            commands::auth::auth_set_token,
            commands::auth::auth_logout,
            commands::auth::auth_switch_console_url,
            // Tunnels & Service Discovery
            commands::tunnels::tunnels_list,
            commands::tunnels::tunnels_start_http,
            commands::tunnels::tunnels_start_tcp,
            commands::tunnels::tunnels_start_static_folder,
            commands::tunnels::tunnels_stop,
            commands::tunnels::tunnels_stop_all,
            commands::tunnels::tunnels_qr_svg,
            commands::tunnels::services_discover,
            // Inspector, Diff, Breakpoints & Mocks
            commands::inspector::inspector_list,
            commands::inspector::inspector_get,
            commands::inspector::inspector_clear,
            commands::inspector::inspector_paused_captures,
            commands::inspector::inspector_set_capture_paused,
            commands::inspector::inspector_replay,
            commands::inspector::inspector_replay_modified,
            commands::inspector::inspector_export,
            commands::inspector::inspector_diff,
            commands::inspector::breakpoints_list,
            commands::inspector::breakpoints_paused,
            commands::inspector::breakpoints_upsert,
            commands::inspector::breakpoints_delete,
            commands::inspector::breakpoints_resolve,
            commands::inspector::mocks_list,
            commands::inspector::mocks_upsert,
            commands::inspector::mocks_delete,
            // Stacks (telpora.toml)
            commands::stacks::stack_load_file,
            commands::stacks::stack_save_file,
            commands::stacks::stack_parse_toml,
            commands::stacks::stack_format_toml,
            commands::stacks::stack_start,
            commands::stacks::stack_stop,
            // Cloud Resources & Regions
            commands::cloud::cloud_usage,
            commands::cloud::cloud_announcements_list,
            commands::cloud::cloud_tunnels_list,
            commands::cloud::cloud_tunnel_disconnect,
            commands::cloud::cloud_subdomains_list,
            commands::cloud::cloud_subdomains_create,
            commands::cloud::cloud_subdomains_toggle_inbox,
            commands::cloud::cloud_subdomains_delete,
            commands::cloud::cloud_domains_list,
            commands::cloud::cloud_domains_create,
            commands::cloud::cloud_domains_update_error_page,
            commands::cloud::cloud_domains_verify,
            commands::cloud::cloud_domains_delete,
            commands::cloud::cloud_tcp_ports_list,
            commands::cloud::cloud_tcp_ports_allocate,
            commands::cloud::cloud_tcp_ports_delete,
            commands::cloud::cloud_inbox_list,
            commands::cloud::cloud_inbox_get,
            commands::cloud::cloud_inbox_replay,
            commands::cloud::cloud_inbox_replay_all,
            commands::cloud::cloud_inbox_delete,
            commands::cloud::cloud_tokens_list,
            commands::cloud::cloud_tokens_create,
            commands::cloud::cloud_tokens_delete,
            commands::cloud::cloud_alerts_list,
            commands::cloud::cloud_alerts_create,
            commands::cloud::cloud_alerts_toggle,
            commands::cloud::cloud_alerts_test,
            commands::cloud::cloud_alerts_delete,
            commands::cloud::regions_probe,
            // AI & MCP Ecosystem
            commands::ai::ai_config_get,
            commands::ai::ai_config_save,
            commands::ai::ai_test_connection,
            commands::ai::ai_mcp_clients_detect,
            commands::ai::ai_mcp_client_install,
            commands::ai::ai_mcp_client_uninstall,
            commands::ai::ai_skill_status,
            commands::ai::ai_install_skill,
            commands::ai::ai_uninstall_skill,
            commands::ai::ai_explain_entry,
            commands::ai::ai_generate_mock,
            commands::ai::ai_generate_decoder,
            commands::ai::ai_generate_stack,
            // Settings, CLI Auto-Installer, Decoder Studio, Updater & Windows
            commands::system::settings_get,
            commands::system::settings_save,
            commands::system::daemon_info,
            commands::system::cli_status,
            commands::system::cli_install,
            commands::system::cli_uninstall,
            commands::system::decoders_list,
            commands::system::decoders_save,
            commands::system::decoders_delete,
            commands::system::decoders_test,
            commands::system::app_check_update,
            commands::system::window_open_workbench,
            commands::system::window_hide_tray,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Telpora desktop application");
}
