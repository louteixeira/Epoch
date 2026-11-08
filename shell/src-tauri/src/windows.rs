//! The main window (the whole UI) and the widget window (the UI's /widget page by the tray).

use std::time::{Duration, Instant};

use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

use crate::AppState;

pub const MAIN: &str = "main";
pub const WIDGET: &str = "widget";

const WIDGET_SIZE: (f64, f64) = (360.0, 480.0);
/// Gap between the widget and the screen's edges, in logical pixels.
const WIDGET_MARGIN: f64 = 12.0;
/// Clicking the tray icon while the widget is open first takes focus from it, which hides
/// it; a click this soon after is that same click, meant to close it, not to reopen it.
const REOPEN_GUARD: Duration = Duration::from_millis(300);
/// The browser's own right-click menu (Back, Refresh, Print…) doesn't belong in an app; text
/// fields keep theirs, for copy and paste.
const NO_BROWSER_MENU: &str = "document.addEventListener('contextmenu', (e) => { if (!e.target.closest?.('input, textarea, [contenteditable]')) e.preventDefault(); });";

/// The main window, showing the bundled starting-up page until the server answers. Hidden
/// when started at login, until it's opened from the tray.
pub fn create_main(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Epoch")
        .visible(visible)
        .inner_size(1200.0, 800.0)
        .min_inner_size(420.0, 520.0)
        // Let the page handle dropped files (the Estimator's upload) instead of the window
        .disable_drag_drop_handler()
        .initialization_script(NO_BROWSER_MENU)
        .build()?;

    let app = app.clone();
    let handle = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            let keep_running = app.state::<AppState>().settings.lock().unwrap().keep_running;
            if keep_running {
                api.prevent_close();
                let _ = handle.hide();
            } else {
                app.exit(0);
            }
        }
    });
    Ok(window)
}

/// Brings up the main window, at a link into the UI (see frontend/src/lib/links.ts) if one is given.
pub fn show_main(app: &AppHandle, hash: &str) {
    let Some(window) = app.get_webview_window(MAIN) else { return };
    if !hash.is_empty() && app.state::<AppState>().is_ready() {
        // The UI follows hash changes without reloading
        if let Ok(hash) = serde_json::to_string(hash) {
            let _ = window.eval(&format!("window.location.hash = {hash}"));
        }
    }
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// Shows the widget next to the tray, or hides it if it's open. `near` is where the tray
/// icon was clicked, when it was.
pub fn toggle_widget(app: &AppHandle, near: Option<PhysicalPosition<f64>>) {
    let state = app.state::<AppState>();
    if !state.is_ready() {
        // Nothing to show yet: the starting-up page says what's happening
        show_main(app, "");
        return;
    }
    let widget = match app.get_webview_window(WIDGET) {
        Some(widget) => widget,
        None => match create_widget(app) {
            Ok(widget) => widget,
            Err(err) => {
                eprintln!("couldn't open the widget: {err}");
                return;
            }
        },
    };
    if widget.is_visible().unwrap_or(false) {
        let _ = widget.hide();
        return;
    }
    if state.widget_hidden_at.lock().unwrap().is_some_and(|at| at.elapsed() < REOPEN_GUARD) {
        return;
    }
    let _ = place_widget(&widget, near);
    let _ = widget.show();
    let _ = widget.set_focus();
}

fn create_widget(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let url = format!("{}/widget", app.state::<AppState>().url);
    let widget = WebviewWindowBuilder::new(app, WIDGET, WebviewUrl::External(url.parse().expect("valid URL")))
        .title("Epoch")
        .inner_size(WIDGET_SIZE.0, WIDGET_SIZE.1)
        .resizable(false)
        .decorations(false)
        .shadow(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .disable_drag_drop_handler()
        .initialization_script(NO_BROWSER_MENU)
        .build()?;

    let app = app.clone();
    let handle = widget.clone();
    widget.on_window_event(move |event| match event {
        // A popup: it goes away as soon as you click elsewhere
        WindowEvent::Focused(false) if lost_to_another_window(&handle) => {
            let _ = handle.hide();
            *app.state::<AppState>().widget_hidden_at.lock().unwrap() = Some(Instant::now());
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = handle.hide();
        }
        _ => {}
    });
    Ok(widget)
}

/// Whether focus went to another window. Focus also moves between the window and its web
/// content (back and forth while the page first loads), which mustn't close the widget.
#[cfg(windows)]
fn lost_to_another_window(widget: &WebviewWindow) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    widget.hwnd().map_or(true, |hwnd| unsafe { GetForegroundWindow() } != hwnd.0)
}

#[cfg(not(windows))]
fn lost_to_another_window(_widget: &WebviewWindow) -> bool {
    true
}

/// Bottom right of the screen the tray icon is on, above the taskbar, centred under the
/// icon where there's room.
fn place_widget(widget: &WebviewWindow, near: Option<PhysicalPosition<f64>>) -> tauri::Result<()> {
    let monitor = match near {
        Some(point) => widget.monitor_from_point(point.x, point.y)?,
        None => None,
    };
    let Some(monitor) = monitor.or(widget.primary_monitor()?) else { return Ok(()) };
    let area = monitor.work_area();
    let size = widget.outer_size()?;
    let margin = (WIDGET_MARGIN * monitor.scale_factor()) as i32;
    let (width, height) = (size.width as i32, size.height as i32);
    let left = area.position.x + margin;
    let right = area.position.x + area.size.width as i32 - width - margin;
    let x = near.map_or(right, |point| point.x as i32 - width / 2).clamp(left, right.max(left));
    let y = area.position.y + area.size.height as i32 - height - margin;
    widget.set_position(PhysicalPosition::new(x, y))
}
