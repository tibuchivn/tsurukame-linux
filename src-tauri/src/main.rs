// Desktop shell: opens a Tauri window on the built SPA and keeps the Node
// sidecar (API + session) alive for as long as the app runs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::OpenOptions;
use std::io::Write;
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{Manager, RunEvent};

struct Sidecar(Mutex<Option<Child>>);

/// Same file the Node sidecar appends to, so a desktop launch (no terminal) still
/// leaves a trace of what the shell did.
fn log_line(message: &str) {
    eprintln!("tsurukame: {message}");

    let path = std::env::var("TSURUKAME_LOG")
        .map(PathBuf::from)
        .ok()
        .or_else(|| {
            std::env::var("XDG_DATA_HOME")
                .ok()
                .map(PathBuf::from)
                .map(|base| base.join("tsurukame").join("log").join("server.log"))
        })
        .or_else(|| {
            std::env::var("HOME").ok().map(|home| {
                PathBuf::from(home)
                    .join(".local")
                    .join("share")
                    .join("tsurukame")
                    .join("log")
                    .join("server.log")
            })
        });

    if let Some(path) = path {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
            let _ = writeln!(file, "{} [shell] {message}", now_iso());
        }
    }
}

fn now_iso() -> String {
    // Seconds since the epoch is enough to correlate with the sidecar lines.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    format!("epoch+{}", now.as_secs())
}

/// Where the sidecar script lives and what its working directory should be.
/// Dev: `<repo>/dist/server.mjs`, run from `<repo>`.
/// Release: `<resource dir>/server.mjs` (Tauri unpacks `bundle.resources` there).
fn sidecar_location(app: &tauri::AppHandle) -> Option<(PathBuf, PathBuf)> {
    if cfg!(debug_assertions) {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri has a parent")
            .to_path_buf();
        Some((root.join("dist").join("server.mjs"), root))
    } else {
        let dir = app.path().resource_dir().ok()?;
        Some((dir.join("server.mjs"), dir))
    }
}

fn port_is_open() -> bool {
    TcpStream::connect_timeout(
        &"127.0.0.1:8787".parse().expect("valid socket address"),
        Duration::from_millis(250),
    )
    .is_ok()
}

/// Finds a Node runtime: PATH first, then the usual packaged locations, then the
/// Hermes-managed toolchains this project was developed against (a desktop launch
/// often has a much smaller PATH than the shell).
fn which_on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

fn find_node() -> Option<PathBuf> {
    if let Ok(configured) = std::env::var("TSURUKAME_NODE") {
        if !configured.is_empty() {
            return Some(PathBuf::from(configured));
        }
    }

    if which_on_path("node").is_some() {
        return Some(PathBuf::from("node"));
    }

    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from("/usr/bin/node"),
        PathBuf::from("/usr/local/bin/node"),
        PathBuf::from("/usr/bin/nodejs"),
    ];

    // Fall back to the toolchains Hermes manages on this machine (a desktop launch
    // usually has a much smaller PATH than the shell did).
    if let Ok(home) = std::env::var("HOME") {
        let tools = PathBuf::from(home).join(".hermes").join("tools");
        if let Ok(entries) = std::fs::read_dir(&tools) {
            let mut managed: Vec<PathBuf> = entries
                .flatten()
                .map(|entry| entry.path().join("bin").join("node"))
                .filter(|candidate| candidate.is_file())
                .collect();
            managed.sort();
            managed.reverse();
            candidates.extend(managed);
        }
    }

    candidates.into_iter().find(|candidate| candidate.is_file())
}

fn start_sidecar(app: &tauri::AppHandle) -> Option<Child> {
    if port_is_open() {
        // A dev server is already serving the API; do not spawn a second one.
        log_line("port 8787 already serves the API — not spawning a second sidecar");
        return None;
    }

    let (server, working_dir) = sidecar_location(app)?;
    if !server.exists() {
        log_line(&format!(
            "sidecar not found at {} — run `npm run build:server` (dev) or reinstall",
            server.display()
        ));
        return None;
    }

    let node = find_node()?;
    let mut command = Command::new(&node);
    command
        .arg(&server)
        .current_dir(&working_dir)
        .stdout(Stdio::null())
        .stderr(Stdio::inherit());
    if std::env::var("TSURUKAME_DEMO").is_ok() {
        command.arg("--demo");
    }

    log_line(&format!(
        "spawning sidecar {} with {} in {}",
        server.display(),
        node.display(),
        working_dir.display()
    ));

    match command.spawn() {
        Ok(child) => {
            log_line(&format!("sidecar started (pid {})", child.id()));
            Some(child)
        }
        Err(error) => {
            log_line(&format!(
                "could not start the sidecar (is `node` installed?): {error}"
            ));
            None
        }
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let child = start_sidecar(app.handle());
            app.manage(Sidecar(Mutex::new(child)));
            Ok(())
        })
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
