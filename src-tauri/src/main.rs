#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod lighting;
mod local_http;
mod media;
mod obs;
mod remote;
mod saver;
mod scene_file;
mod startup;
mod tray;
mod updates;
mod video;
mod volume;
mod wallpaper;
mod window_frame;
use tauri::Manager;

#[tauri::command]
async fn export_preset(
    data: String,
    window: tauri::WebviewWindow,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Недоступно в этом окне".into());
    }
    let dir = window.path().download_dir().map_err(|e| e.to_string())?;
    let name = tauri::async_runtime::spawn_blocking(move || scene_file::save(&dir, &data))
        .await
        .map_err(|_| "Не удалось сохранить пресет")??;
    Ok(serde_json::json!({"name":name}))
}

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
    let context = tauri::generate_context!();
    #[cfg(windows)]
    let context = {
        // Disable the native rectangular shadow before WebView creation so
        // outer bounds already match the frameless client when clipping starts.
        let mut context = context;
        for window in &mut context.config_mut().app.windows {
            if window.label == "main" {
                window.shadow = false;
            }
        }
        context
    };
    #[cfg(windows)]
    {
        use saver::preview::Launch;
        let mut args = std::env::args_os().skip(1);
        let flag = args.next().unwrap_or_default();
        let parent = args.next();
        match Launch::parse(
            &flag.to_string_lossy(),
            parent.as_ref().and_then(|s| s.to_str()),
        ) {
            Launch::Normal => {}
            Launch::Invalid => return,
            Launch::Preview(handle) => return saver::preview::run(context, handle),
        }
    }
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
        .manage(tidelight_platform::renderer::RenderState::default())
        // Register first so a second launch never starts capture or touches the wallpaper.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().skip(1).any(|arg| saver::requested(arg)) {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.eval("window.saverPreview?.()");
                }
            } else if !args.iter().any(|arg| arg == startup::FLAG) {
                tray::show(app);
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .arg(startup::FLAG)
                .build(),
        )
        .plugin(updates::plugin())
        .manage(updates::Updates::default())
        .manage(tray::popup::Popup::default())
        .manage(lighting::Lighting::default())
        .manage(obs::Output::default())
        .manage(remote::Remote::default())
        .manage(saver::Saver::default())
        .manage(video::Video::default())
        .manage(wallpaper::Wallpaper::default())
        .setup(|app| {
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                window_frame::install(window);
            }
            #[cfg(target_os = "linux")]
            if !saver::standalone() {
                wallpaper::recover();
            }
            app.manage(audio::Audio::new());
            if saver::standalone() {
                return Ok(());
            }
            if let Err(err) = tray::install(app.handle()) {
                eprintln!("Не удалось создать значок в трее: {err}");
            }
            startup::present(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "saver"
                && saver::standalone()
                && matches!(event, tauri::WindowEvent::Destroyed)
            {
                window.app_handle().exit(0);
                return;
            }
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
            window_frame::frame_state,
            tray::tray_sync,
            tray::popup::popup_markup,
            tray::popup::popup_ready,
            tray::popup::popup_close,
            tray::popup::popup_pin,
            tray::popup::popup_drag,
            tray::popup::popup_hover,
            tray::popup::popup_publish,
            tray::player::tray_player,
            tray::player::tray_cover,
            startup::startup,
            startup::startup_error,
            wallpaper::desktop_action,
            wallpaper::desktop_cursor,
            wallpaper::wallpaper_displays,
            wallpaper::wallpaper_mode,
            wallpaper::wallpaper_active,
            wallpaper::wallpaper_update,
            wallpaper::wallpaper_frame,
            tidelight_platform::renderer::renderer_start,
            tidelight_platform::renderer::renderer_shader,
            tidelight_platform::renderer::renderer_frame,
            tidelight_platform::renderer::renderer_stop,
            video::reference_import,
            video::video_pick,
            video::video_prepare,
            video::video_begin,
            video::video_frame,
            video::video_cancel,
            obs::obs_output,
            remote::remote_control,
            saver::saver_config,
            saver::saver_frame,
            saver::saver_close,
            lighting::lighting_connect,
            lighting::lighting_frame,
            export_preset,
            updates::update_enabled,
            updates::signed_update,
            media_sessions,
            volume::app_volume,
            media::media_control,
            media::cover_data,
            track_info,
            audio::applications,
            audio::reset_analysis,
            audio::set_sensitivity,
            audio::select_source,
            audio::spectrum
        ])
        .build(context)
        .expect("Failed to start Tidelight")
        .run(|_app, _event| {
            // Finder can reopen the running app without starting another process.
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::Reopen { .. }) {
                tray::show(_app);
            }
            if matches!(_event, tauri::RunEvent::Exit) {
                _app.state::<video::Video>().on_exit();
                #[cfg(target_os = "linux")]
                wallpaper::on_exit(_app);
            }
        });
}
