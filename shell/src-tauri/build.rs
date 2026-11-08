fn main() {
    // Listing the commands makes them permissions, which capabilities/ grants per window and origin
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "open_main",
            "open_log",
            "open_url",
            "startup_error",
            "latest_download",
            "read_download",
        ]),
    ))
    .expect("failed to run tauri-build");
}
