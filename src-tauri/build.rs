fn main() {
    // Ensure generated frontend/template directories exist on fresh clones
    // so `cargo test` and `cargo check` succeed before a full Vite build.
    let _ = std::fs::create_dir_all("resources/player-template");
    let _ = std::fs::create_dir_all("../packages/player-app/dist");
    tauri_build::build()
}
