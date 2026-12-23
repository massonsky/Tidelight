use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;

pub const FLAG: &str = "--autostart";

fn at_login() -> bool {
    std::env::args_os().skip(1).any(|arg| arg == FLAG)
}

// The main window is created hidden to avoid a flash when signing in.
// A tray host may only become available several seconds into the session.
pub fn present(app: &AppHandle) -> tauri::Result<()> {
    if !at_login() {
        return app.get_webview_window("main").unwrap().show();
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        for _ in 0..20 {
            if crate::tray::available(&app) {
                return;
            }
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
        crate::tray::show(&app);
    });
    Ok(())
}

#[tauri::command]
pub async fn startup(window: WebviewWindow, enabled: Option<bool>) -> Result<(bool, bool), String> {
    if window.label() != "main" {
        return Err("Недоступно в режиме обоев".into());
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let launch = app.autolaunch();
        if let Some(enable) = enabled {
            let result = if enable {
                launch.enable()
            } else {
                launch.disable()
            };
            result.map_err(|e| format!("Не удалось изменить автозапуск. {e}"))?;
        }
        let actual = launch
            .is_enabled()
            .map_err(|e| format!("Не удалось проверить автозапуск. {e}"))?;
        Ok((actual, at_login()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn startup_error(app: AppHandle) {
    crate::tray::show(&app);
}
