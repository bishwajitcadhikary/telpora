pub mod commands;
pub mod state;
pub mod tray;

use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use telpora_client::cli_installer::{CliInstallStatus, check_cli_status, install_bundled_cli};
use telpora_client::config::GlobalConfig;
use telpora_client::inspector::store::InspectorEvent;
use telpora_client::tunnel::manager::TunnelManagerEvent;

use crate::state::AppState;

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

fn spawn_event_bridges(app: AppHandle, state: &AppState) {
    let mut inspector_rx = state.inspector.subscribe();
    let app_for_inspector = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut notified_5xx = std::collections::HashSet::<String>::new();
        while let Ok(evt) = inspector_rx.recv().await {
            let _ = app_for_inspector.emit("inspector://event", &evt);

            match &evt {
                InspectorEvent::BreakpointHit { paused } => {
                    let _ = app_for_inspector.emit("inspector://breakpoint-hit", paused);
                    let _ = app_for_inspector
                        .notification()
                        .builder()
                        .title("Telpora Breakpoint Paused")
                        .body(format!(
                            "{} {} matched rule `{}`",
                            paused.method, paused.path, paused.rule_name
                        ))
                        .show();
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
                        if GlobalConfig::load().map(|c| c.desktop.notify_on_5xx).unwrap_or(true) {
                            let _ = app_for_inspector
                                .notification()
                                .builder()
                                .title(format!("HTTP {status} on {}", entry.tunnel_key))
                                .body(format!("{} {}", entry.method, entry.path))
                                .show();
                        }
                    }
                }
                _ => {}
            }
        }
    });

    let mut tunnels_rx = state.tunnels.subscribe();
    let app_for_tunnels = app;
    tauri::async_runtime::spawn(async move {
        while let Ok(evt) = tunnels_rx.recv().await {
            let _ = app_for_tunnels.emit("tunnels://event", &evt);
            match &evt {
                TunnelManagerEvent::Updated { tunnels } => {
                    tray::update_tray_tunnel_count(&app_for_tunnels, tunnels.len());
                    let _ = app_for_tunnels.emit("tunnels://updated", tunnels);
                }
                TunnelManagerEvent::Disconnected { name, reason, .. } => {
                    if GlobalConfig::load()
                        .map(|c| c.desktop.notify_on_disconnect)
                        .unwrap_or(true)
                    {
                        let _ = app_for_tunnels
                            .notification()
                            .builder()
                            .title(format!("Tunnel `{name}` Disconnected"))
                            .body(reason)
                            .show();
                    }
                }
                TunnelManagerEvent::InboxReplaying {
                    subdomain,
                    queued_count,
                    ..
                } => {
                    if GlobalConfig::load()
                        .map(|c| c.desktop.notify_on_inbox_replay)
                        .unwrap_or(true)
                    {
                        let _ = app_for_tunnels
                            .notification()
                            .builder()
                            .title("Cloud Webhook Inbox Replaying")
                            .body(format!("Replaying {queued_count} queued webhook(s) to `{subdomain}`"))
                            .show();
                    }
                }
                TunnelManagerEvent::Error { .. } => {}
            }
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

            let state = app.state::<AppState>();
            spawn_event_bridges(handle, &state);
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            ("main", WindowEvent::CloseRequested { api, .. }) => {
                let close_to_tray = GlobalConfig::load().map(|c| c.desktop.close_to_tray).unwrap_or(true);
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
            // Settings, CLI Auto-Installer, Decoder Studio, Updater & Windows
            commands::system::settings_get,
            commands::system::settings_save,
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
