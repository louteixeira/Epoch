use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};

use tauri_plugin_autostart::ManagerExt;

use crate::{windows, AppState};

/// The tray icon: a click opens the widget, the menu has the rest.
pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let keep_running = app.state::<AppState>().settings.lock().unwrap().keep_running;
    // The login item lives in the OS (the registry's Run key on Windows), so it's read from there
    let at_login = CheckMenuItem::with_id(
        app,
        "at_login",
        "Open at Login",
        true,
        app.autolaunch().is_enabled().unwrap_or(false),
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Open Epoch", true, None::<&str>)?,
            &MenuItem::with_id(app, "widget", "Show Widget", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &at_login,
            &CheckMenuItem::with_id(app, "keep_running", "Keep Running When Closed", true, keep_running, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit Epoch", true, None::<&str>)?,
        ],
    )?;

    TrayIconBuilder::with_id("epoch")
        .icon(app.default_window_icon().expect("the bundle has an icon").clone())
        .tooltip("Epoch")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => windows::show_main(app, ""),
            "at_login" => {
                let autolaunch = app.autolaunch();
                let enabled = autolaunch.is_enabled().unwrap_or(false);
                let result = if enabled { autolaunch.disable() } else { autolaunch.enable() };
                if let Err(err) = result {
                    eprintln!("couldn't change Open at Login: {err}");
                }
                // The menu ticked or unticked it itself; show what the OS has instead
                let _ = at_login.set_checked(autolaunch.is_enabled().unwrap_or(false));
            }
            "widget" => windows::toggle_widget(app, None),
            "keep_running" => {
                // The menu ticks or unticks the item itself
                let state = app.state::<AppState>();
                let mut settings = state.settings.lock().unwrap();
                settings.keep_running = !settings.keep_running;
                settings.save(&state.data_dir);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = event
            {
                windows::toggle_widget(tray.app_handle(), Some(position));
            }
        })
        .build(app)?;
    Ok(())
}
