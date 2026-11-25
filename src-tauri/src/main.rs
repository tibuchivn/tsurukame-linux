// Desktop shell: opens a Tauri window on the built SPA and keeps the Node
// sidecar (API + session) alive for as long as the app runs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{Manager, RunEvent};

struct Sidecar(Mutex<Option<Child>>);

/// Project root in a dev build; next to the executable in a release build
/// (where the packaging step places `dist/`).
fn project_root() -> PathBuf {
    if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri has a parent")
            .to_path_buf()
    } else {
        std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(PathBuf::from))
            .unwrap_or_else(|| PathBuf::from("."))
    }
}

fn port_is_open() -> bool {
    TcpStream::connect_timeout(
        &"127.0.0.1:8787".parse().expect("valid socket address"),
        Duration::from_millis(250),
    )
    .is_ok()
}

fn start_sidecar() -> Option<Child> {
    if port_is_open() {
        // A dev server is already serving the API; do not spawn a second one.
        return None;
    }

    let root = project_root();
    let server = root.join("dist").join("server.mjs");
    if !server.exists() {
        eprintln!(
            "tsurukame: sidecar not built at {} — run `npm run build:server`",
            server.display()
        );
        return None;
    }

    let demo = std::env::var("TSURUKAME_DEMO").is_ok();
    let mut command = Command::new("node");
    command
        .arg(&server)
        .current_dir(&root)
        .stdout(Stdio::null())
        .stderr(Stdio::inherit());
    if demo {
        command.arg("--demo");
    }

    match command.spawn() {
        Ok(child) => Some(child),
        Err(error) => {
            eprintln!("tsurukame: could not start the sidecar: {error}");
            None
        }
    }
}

fn main() {
    let sidecar = Sidecar(Mutex::new(start_sidecar()));

    tauri::Builder::default()
        .manage(sidecar)
        .build(tauri::generate_context!())
        .expect("failed to build the Tauri application")
        .run(|app_handle, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                if let Some(state) = app_handle.try_state::<Sidecar>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                }
            }
        });
}
