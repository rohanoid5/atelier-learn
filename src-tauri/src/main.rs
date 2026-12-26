// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) = atelier_learn_lib::mcp_proxy::run_if_requested(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
    atelier_learn_lib::run();
}
