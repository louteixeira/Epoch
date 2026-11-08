use std::{fs, path::Path};

use serde::{Deserialize, Serialize};

const FILE: &str = "shell.json";

/// What the shell remembers between launches, in the data folder next to the database.
#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// The server's port. It has to stay the same: the UI's sign-in is kept per origin.
    /// Earlier versions moved to a free port when theirs was taken, and saved it here.
    pub port: Option<u16>,
    /// Closing the main window hides it to the tray instead of quitting.
    pub keep_running: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { port: None, keep_running: true }
    }
}

impl Settings {
    pub fn load(data_dir: &Path) -> Self {
        fs::read_to_string(data_dir.join(FILE))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, data_dir: &Path) {
        if let Ok(text) = serde_json::to_string_pretty(self) {
            let _ = fs::write(data_dir.join(FILE), text);
        }
    }
}
