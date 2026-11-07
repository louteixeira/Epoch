//! The newest model or sliced file in Downloads, which the widget offers to estimate in
//! one click (a browser page can't look in folders). Only the Downloads folder itself,
//! and only files with the extensions the server accepts, which the page passes in.

use std::{fs, path::PathBuf, time::UNIX_EPOCH};

use serde::Serialize;
use tauri::{ipc::Response, AppHandle, Manager};

#[derive(Serialize)]
pub struct Download {
    name: String,
    /// When it was last written, in milliseconds since 1970 (JavaScript's Date)
    modified_ms: u64,
    size: u64,
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().download_dir().map_err(|err| err.to_string())
}

fn accepted(name: &str, extensions: &[String]) -> bool {
    let name = name.to_lowercase();
    extensions.iter().any(|ext| name.ends_with(&ext.to_lowercase()))
}

/// From the widget: the newest file in Downloads with one of `extensions`, if any.
#[tauri::command]
pub fn latest_download(app: AppHandle, extensions: Vec<String>) -> Option<Download> {
    fs::read_dir(folder(&app).ok()?)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            let name = entry.file_name().into_string().ok()?;
            if !meta.is_file() || !accepted(&name, &extensions) {
                return None;
            }
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            Some(Download { name, modified_ms: modified.as_millis() as u64, size: meta.len() })
        })
        .max_by_key(|download| download.modified_ms)
}

/// From the widget: the contents of a file in Downloads, sent to the page as raw bytes.
#[tauri::command]
pub fn read_download(app: AppHandle, name: String, extensions: Vec<String>) -> Result<Response, String> {
    // A bare file name in Downloads, nothing that climbs out of it
    let path = folder(&app)?.join(&name);
    if path.file_name().and_then(|n| n.to_str()) != Some(name.as_str()) || !accepted(&name, &extensions) {
        return Err(format!("{name} isn't a file Epoch can read from Downloads."));
    }
    fs::read(&path).map(Response::new).map_err(|err| err.to_string())
}
