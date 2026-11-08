// No console window alongside the app in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Epoch for the desktop. Starts the bundled server on this machine, shows the same UI
//! as the browser in its window, and adds what a browser can't: a tray icon and widget.
//! Everything else belongs in backend/ and frontend/, so the web version never falls behind.

mod downloads;
mod server;
mod settings;
mod tray;
mod windows;

use std::{
    path::PathBuf,
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use tauri::{ipc::CapabilityBuilder, AppHandle, Manager, RunEvent, State};

use server::Server;
use tauri_plugin_window_state::StateFlags;
use settings::Settings;

/// How long the server gets to answer before the window says it couldn't start.
const STARTUP_TIMEOUT: Duration = Duration::from_secs(30);
/// Passed by the login item: start in the tray, without opening the window.
const AT_LOGIN: &str = "--at-login";

pub struct AppState {
    /// Where the UI is served from.
    pub url: String,
    /// The Django server's port, polled until it's up.
    health_port: u16,
    /// %APPDATA%\Epoch: the database, uploads, logs and shell.json.
    pub data_dir: PathBuf,
    pub settings: Mutex<Settings>,
    server: Mutex<Option<Server>>,
    ready: AtomicBool,
    startup_error: Mutex<Option<String>>,
    pub widget_hidden_at: Mutex<Option<Instant>>,
}

impl AppState {
    pub fn is_ready(&self) -> bool {
        self.ready.load(Ordering::SeqCst)
    }
}

/// From the UI (frontend/src/lib/shell.ts): bring up the main window, at a link if given.
#[tauri::command]
fn open_main(app: AppHandle, hash: String) {
    if let Some(widget) = app.get_webview_window(windows::WIDGET) {
        let _ = widget.hide();
    }
    windows::show_main(&app, &hash);
}

/// From the starting-up page: why the server didn't start, once that's known.
#[tauri::command]
fn startup_error(state: State<AppState>) -> Option<String> {
    state.startup_error.lock().unwrap().clone()
}

/// From the starting-up page: show the folder with the server's log.
#[tauri::command]
fn open_log(state: State<AppState>) {
    let opener = if cfg!(windows) { "explorer" } else if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    let _ = Command::new(opener).arg(state.data_dir.join("logs")).spawn();
}

/// From the UI: open a model's web page (a planned print's link) in the default browser.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only web links can be opened.".into());
    }
    // Not through cmd, which would read the link's & as a command separator
    let opener = if cfg!(windows) { "explorer" } else if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    Command::new(opener).arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        // First, so a second launch only brings up this one instead of starting another
        // server on the same database
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::show_main(app, "");
        }))
        .plugin(tauri_plugin_autostart::Builder::new().arg(AT_LOGIN).build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&[windows::WIDGET])
                // Whether the window shows is up to the launch (not at login), not the last run
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            open_main,
            startup_error,
            open_log,
            open_url,
            downloads::latest_download,
            downloads::read_download,
        ])
        .setup(|app| {
            let data_dir = app.path().data_dir()?.join("Epoch");
            std::fs::create_dir_all(&data_dir)?;
            let mut settings = Settings::load(&data_dir);

            // In development the UI comes from Vite, which forwards /api to Django on 8000
            // (see the root package.json's dev scripts); nothing is started here
            let (url, health_port) = if cfg!(debug_assertions) {
                ("http://localhost:5173".to_string(), 8000)
            } else {
                let port = *settings.port.get_or_insert(server::DEFAULT_PORT);
                settings.save(&data_dir);
                (format!("http://127.0.0.1:{port}"), port)
            };

            app.manage(AppState {
                url: url.clone(),
                health_port,
                data_dir,
                settings: Mutex::new(settings),
                server: Mutex::new(None),
                ready: AtomicBool::new(false),
                startup_error: Mutex::new(None),
                widget_hidden_at: Mutex::new(None),
            });
            let at_login = std::env::args().any(|arg| arg == AT_LOGIN);
            // The UI's pages may use the app's commands, but only at the address it serves them
            // from, not any page on this machine
            app.add_capability(
                CapabilityBuilder::new("app")
                    .remote(format!("{url}/*"))
                    .local(false)
                    .windows([windows::MAIN, windows::WIDGET])
                    .permission("allow-open-main")
                    .permission("allow-open-url")
                    .permission("allow-latest-download")
                    .permission("allow-read-download"),
            )?;
            windows::create_main(app.handle(), !at_login)?;
            tray::create(app.handle())?;

            let app = app.handle().clone();
            thread::spawn(move || start(&app));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Epoch")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                // Dropping it stops the server
                app.state::<AppState>().server.lock().unwrap().take();
            }
        });
}

/// Starts the server, waits for it, then swaps the starting-up page for the UI.
fn start(app: &AppHandle) {
    let state = app.state::<AppState>();
    match launch(app, &state) {
        Ok(()) => {
            state.ready.store(true, Ordering::SeqCst);
            if let (Some(main), Ok(url)) = (app.get_webview_window(windows::MAIN), state.url.parse()) {
                let _ = main.navigate(url);
            }
        }
        Err(message) => *state.startup_error.lock().unwrap() = Some(message),
    }
}

fn launch(app: &AppHandle, state: &AppState) -> Result<(), String> {
    if !cfg!(debug_assertions) {
        server::wait_for_port(state.health_port)?;
        let exe_name = if cfg!(windows) { "epoch-server.exe" } else { "epoch-server" };
        let exe = app
            .path()
            .resource_dir()
            .map_err(|err| err.to_string())?
            .join("epoch-server")
            .join(exe_name);
        let server = Server::spawn(&exe, state.health_port, &state.data_dir)
            .map_err(|err| format!("Couldn't run {}: {err}", exe.display()))?;
        *state.server.lock().unwrap() = Some(server);
    }

    let healthy = server::wait_until_healthy(state.health_port, STARTUP_TIMEOUT, || {
        state.server.lock().unwrap().as_mut().is_some_and(Server::has_exited)
    });
    if healthy {
        Ok(())
    } else if cfg!(debug_assertions) {
        Err("Start the dev servers first: npm run dev, and Django on port 8000.".into())
    } else {
        Err("The server stopped or didn't answer in time.".into())
    }
}
