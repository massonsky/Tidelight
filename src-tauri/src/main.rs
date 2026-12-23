#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod media;
mod startup;
mod tray;
mod volume;
mod wallpaper;
use tauri::Manager;

#[tauri::command]
async fn media_sessions() -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(media::sessions)
        .await
        .map_err(|_| "Не удалось прочитать медиасессии")?
}

#[tauri::command]
async fn track_info(link: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || media::enrich(&link))
        .await
        .map_err(|_| "Не удалось прочитать метаданные")?
}
fn main() {
    // KDE Wayland doesn't position normal toplevels at tray coordinates.
    // Prefer the existing XWayland display for this process only. Respect
    // explicit backend choices and keep native Wayland as a fallback.
    #[cfg(target_os = "linux")]
    if std::env::var_os("GDK_BACKEND").is_none()
        && std::env::var_os("WAYLAND_DISPLAY").is_some()
        && std::env::var("DISPLAY").is_ok_and(|v| !v.is_empty())
        && std::env::var("XDG_CURRENT_DESKTOP")
            .is_ok_and(|v| v.split(':').any(|d| d.eq_ignore_ascii_case("KDE")))
    {
        gtk::gdk::set_allowed_backends("x11,wayland");
    }
    tauri::Builder::default()
        // Register first so a second launch never starts capture or touches the wallpaper.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|arg| arg == startup::FLAG) {
                tray::show(app);
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .arg(startup::FLAG)
                .build(),
        )
        .manage(tray::popup::Popup::default())
        .manage(wallpaper::Wallpaper::default())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            wallpaper::recover();
            app.manage(audio::Audio::new());
            if let Err(err) = tray::install(app.handle()) {
                eprintln!("Не удалось создать значок в трее: {err}");
            }
            startup::present(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "tray-popup" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    tray::popup::dismiss(window.app_handle());
                }
                return;
            }
            if window.label() != "main" {
                return;
            }
            match event {
                tauri::WindowEvent::CloseRequested { api, .. }
                    if tray::available(window.app_handle()) =>
                {
                    if window.hide().is_ok() {
                        api.prevent_close();
                    }
                }
                tauri::WindowEvent::Destroyed => window.app_handle().exit(0),
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            tray::tray_sync,
            tray::popup::popup_markup,
            tray::popup::popup_ready,
            tray::popup::popup_close,
            tray::popup::popup_hover,
            tray::popup::popup_publish,
            tray::player::tray_player,
            tray::player::tray_cover,
            startup::startup,
            startup::startup_error,
            wallpaper::desktop_action,
            wallpaper::desktop_cursor,
            wallpaper::wallpaper_mode,
            wallpaper::wallpaper_active,
            wallpaper::wallpaper_update,
            wallpaper::wallpaper_frame,
            media_sessions,
            volume::app_volume,
            media::media_control,
            media::cover_data,
            track_info,
            audio::applications,
            audio::set_sensitivity,
            audio::select_source,
            audio::spectrum
        ])
        .build(tauri::generate_context!())
        .expect("Failed to start Tidelight")
        .run(|_app, _event| {
            // Finder can reopen the running app without starting another process.
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::Reopen { .. }) {
                tray::show(_app);
            }
            #[cfg(target_os = "linux")]
            if matches!(_event, tauri::RunEvent::Exit) {
                wallpaper::on_exit(_app);
            }
        });
}
