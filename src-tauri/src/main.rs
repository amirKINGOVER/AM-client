#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, Window};

struct SidecarState(Mutex<Option<Child>>);

#[tauri::command]
fn am_window_minimize(window: Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn am_window_toggle_maximize(window: Window) -> Result<bool, String> {
    let is_max = window.is_maximized().map_err(|e| e.to_string())?;
    if is_max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn am_window_close(window: Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

fn find_sidecar_binary() -> Option<PathBuf> {
    let exe_path = std::env::current_exe().ok()?;
    let exe_dir = exe_path.parent()?;
    #[cfg(target_os = "windows")]
    let candidates = [
        exe_dir.join("am-backend.exe"),
        exe_dir.join("binaries").join("am-backend.exe"),
    ];
    #[cfg(not(target_os = "windows"))]
    let candidates = [
        exe_dir.join("am-backend"),
        exe_dir.join("binaries").join("am-backend"),
    ];
    for c in candidates {
        if c.exists() {
            return Some(c);
        }
    }
    None
}

fn wait_for_backend(timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if TcpStream::connect("127.0.0.1:3000").is_ok() {
            return true;
        }
        thread::sleep(Duration::from_millis(150));
    }
    false
}

fn main() {
    tauri::Builder::default()
        .manage(SidecarState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            am_window_minimize,
            am_window_toggle_maximize,
            am_window_close
        ])
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let data_dir = app_data_dir.join("am_client_data");
            let resource_dir = app
                .path()
                .resource_dir()
                .unwrap_or_else(|_| PathBuf::from("."));

            if let Some(sidecar_path) = find_sidecar_binary() {
                let mut cmd = Command::new(&sidecar_path);
                cmd.env("AM_DATA_DIR", &data_dir)
                    .env("AM_APP_ROOT", &resource_dir)
                    .env("AM_IS_PACKAGED", "1")
                    .env("NODE_ENV", "production")
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());

                #[cfg(target_os = "windows")]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
                }

                if let Ok(child) = cmd.spawn() {
                    if let Some(state) = app.try_state::<SidecarState>() {
                        if let Ok(mut guard) = state.0.lock() {
                            *guard = Some(child);
                        }
                    }
                }
            }

            if let Some(main_win) = app.get_webview_window("main") {
                let win_clone = main_win.clone();
                thread::spawn(move || {
                    if wait_for_backend(Duration::from_secs(15)) {
                        if let Ok(url) = "http://127.0.0.1:3000/#launcher".parse() {
                            let _ = win_clone.navigate(url);
                        }
                    }
                });
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building AM CLIENT 2.0 Rust desktop app")
        .run(|app_handle, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                if let Some(state) = app_handle.try_state::<SidecarState>() {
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
