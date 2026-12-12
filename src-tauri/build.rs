fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["get_app_health", "get_capabilities"]),
        ),
    )
    .expect("failed to build tauri application");
}
