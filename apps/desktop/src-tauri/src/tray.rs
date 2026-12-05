use std::sync::Mutex;

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_positioner::{Position, WindowExt};

use telpora_client::cli_installer;

use crate::state::AppState;

pub const TRAY_ID: &str = "telpora-tray";
pub const MENU_OPEN_WORKBENCH: &str = "tray_open_workbench";
pub const MENU_TUNNEL_COUNT: &str = "tray_tunnel_count";
pub const MENU_STOP_ALL: &str = "tray_stop_all";
pub const MENU_INSTALL_CLI: &str = "tray_install_cli";
pub const MENU_QUIT: &str = "tray_quit";

pub struct TrayMenuHandle<R: Runtime> {
    pub tunnel_count_item: Mutex<MenuItem<R>>,
    pub stop_all_item: Mutex<MenuItem<R>>,
}

pub fn is_authenticated<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<AppState>()
        .and_then(|s| s.load_config().ok())
        .and_then(|c| c.resolved_token())
        .is_some_and(|t| !t.trim().is_empty())
}

pub fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let authed = is_authenticated(app);
    let open_item = MenuItem::with_id(app, MENU_OPEN_WORKBENCH, "Open Telpora Workbench", true, None::<&str>)?;
    let count_item = MenuItem::with_id(
        app,
        MENU_TUNNEL_COUNT,
        if authed { "Active Tunnels: 0" } else { "Not signed in" },
        false,
        None::<&str>,
    )?;
    let stop_all_item = MenuItem::with_id(app, MENU_STOP_ALL, "Stop All Tunnels", false, None::<&str>)?;
    let install_cli_item = MenuItem::with_id(app, MENU_INSTALL_CLI, "Install CLI in PATH", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "Quit Telpora", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &count_item,
            &stop_all_item,
            &install_cli_item,
            &sep,
            &quit_item,
        ],
    )?;

    app.manage(TrayMenuHandle {
        tunnel_count_item: Mutex::new(count_item),
        stop_all_item: Mutex::new(stop_all_item),
    });

    let icon_bytes = include_bytes!("../icons/tray-icon.png");
    let icon = Image::from_bytes(icon_bytes)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip(if authed {
            "Telpora — Tunnels & Local Inspector"
        } else {
            "Telpora — Sign in required"
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN_WORKBENCH => {
                show_workbench(app);
            }
            MENU_STOP_ALL => {
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = app_handle.try_state::<AppState>() {
                        let _ = state.tunnels_stop_all().await;
                    }
                });
            }
            MENU_INSTALL_CLI => {
                let _ = cli_installer::install_bundled_cli();
            }
            MENU_QUIT => {
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = app_handle.try_state::<AppState>() {
                        state.shutdown_if_embedded().await;
                    }
                    app_handle.exit(0);
                });
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);

            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_tray_popover(tray.app_handle());
            }
        });

    #[cfg(target_os = "macos")]
    {
        builder = builder.icon_templated(icon);
    }
    #[cfg(not(target_os = "macos"))]
    {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn toggle_tray_popover<R: Runtime>(app: &AppHandle<R>) {
    if let Some(win) = app.get_webview_window("tray") {
        let is_visible = win.is_visible().unwrap_or(false);
        if is_visible {
            let _ = win.hide();
        } else {
            let _ = win.move_window(Position::TrayCenter);
            let _ = win.show();
            let _ = win.set_focus();
            let _ = app.emit("tray://opened", ());
        }
    }
}

pub fn update_tray_tunnel_count<R: Runtime>(app: &AppHandle<R>, active_count: usize) {
    let authed = is_authenticated(app);
    if let Some(handle) = app.try_state::<TrayMenuHandle<R>>() {
        if let Ok(item) = handle.tunnel_count_item.lock() {
            let text = if !authed {
                "Not signed in".to_owned()
            } else {
                format!("Active Tunnels: {active_count}")
            };
            let _ = item.set_text(text);
        }
        if let Ok(stop_item) = handle.stop_all_item.lock() {
            let _ = stop_item.set_enabled(authed && active_count > 0);
        }
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let tip = if !authed {
            "Telpora — Sign in required".to_owned()
        } else if active_count == 0 {
            "Telpora — No active tunnels".to_owned()
        } else {
            format!("Telpora — {active_count} active tunnel(s)")
        };
        let _ = tray.set_tooltip(Some(&tip));
    }
}

pub fn show_workbench<R: Runtime>(app: &AppHandle<R>) {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}
