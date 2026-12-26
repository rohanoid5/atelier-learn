fn main() {
    // Ensure generated frontend/template directories exist on fresh clones
    // so `cargo test` and `cargo check` succeed before a full Vite build.
    let _ = std::fs::create_dir_all("resources/player-template");
    let _ = std::fs::create_dir_all("../packages/player-app/dist");
    emit_release_channel();
    tauri_build::build()
}

/// The channel comes from the environment rather than the app version because
/// Windows MSI bundles reject versions such as `0.2.0-beta.1`.
fn emit_release_channel() {
    println!("cargo:rerun-if-env-changed=ATELIER_CHANNEL");
    let requested = std::env::var("ATELIER_CHANNEL").unwrap_or_default();
    let channel = match requested.trim() {
        "" if std::env::var("PROFILE").as_deref() == Ok("debug") => "dev",
        "" => "stable",
        known @ ("dev" | "beta" | "stable") => known,
        other => panic!("ATELIER_CHANNEL must be dev, beta, or stable (got \"{other}\")"),
    };
    println!("cargo:rustc-env=ATELIER_RELEASE_CHANNEL={channel}");
}
