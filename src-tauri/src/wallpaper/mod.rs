// The controller owns capture. Background renderers receive only visual
// settings, island display data and the spectrum, never PCM.
use crate::audio::Audio;
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[cfg(target_os = "linux")]
#[path = "plasma.rs"]
mod platform;
#[cfg(target_os = "linux")]
pub use platform::recover;
#[cfg(any(target_os = "macos", target_os = "windows"))]
#[path = "native.rs"]
mod platform;

#[derive(Default)]
pub struct Wallpaper(Mutex<Option<platform::Running>>);

fn frame(app: &AppHandle, scene: &Value) -> Value {
    let (levels, bins) = app.state::<Audio>().visuals();
    json!({"scene":scene,"levels":levels,"bins":bins})
}

#[tauri::command]
pub fn wallpaper_active(state: State<Wallpaper>) -> bool {
    state.0.try_lock().map_or(true, |active| active.is_some())
}

#[tauri::command]
pub async fn wallpaper_mode(app: AppHandle, scene: Option<Value>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Wallpaper>();
        let mut active = state.0.lock().unwrap();
        if let Some(scene) = scene {
            if active.is_none() {
                *active = Some(platform::start(&app, scene)?);
            }
        } else if let Some(running) = active.as_mut() {
            running.stop()?;
            *active = None;
        }
        Ok(())
    })
    .await
    .map_err(|_| "Не удалось изменить фон")?
}

#[tauri::command]
pub fn wallpaper_update(state: State<Wallpaper>, scene: Value) {
    if let Ok(mut active) = state.0.try_lock() {
        if let Some(running) = active.as_mut() {
            running.update(scene);
        }
    }
}

#[cfg(target_os = "linux")]
pub fn on_exit(app: &AppHandle) {
    if let Some(mut running) = app.state::<Wallpaper>().0.lock().unwrap().take() {
        if let Err(error) = running.stop() {
            eprintln!("{error}");
        }
    }
}

#[tauri::command]
pub fn wallpaper_frame(app: AppHandle) -> Option<Value> {
    #[cfg(not(target_os = "linux"))]
    {
        app.state::<Wallpaper>()
            .0
            .try_lock()
            .ok()?
            .as_ref()
            .map(|r| frame(&app, &r.scene))
    }
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        None
    }
}

// Only forward known UI actions. Never evaluate a command from the desktop.
pub fn dispatch(app: &AppHandle, action: &str) {
    let kind = action.split(':').next().unwrap_or_default();
    match kind {
        "sound" | "tune" | "wallpaper" | "full" | "open" => crate::tray::show(app),
        "pause" | "eq-next" | "color" | "play-track" | "next-track" | "previous-track"
        | "scrub" | "app-volume" | "app-mute" | "wheel" => {}
        _ => return,
    }
    if let Some(main) = app.get_webview_window("main") {
        let value = serde_json::to_string(action).unwrap();
        let _ = main.eval(format!("window.wallpaperAction?.({value})"));
    }
}

#[tauri::command]
pub fn desktop_action(window: tauri::WebviewWindow, action: String) {
    if window.label() == "islands"
        || window.label() == "tray-popup"
            && matches!(
                action.split(':').next(),
                Some(
                    "app-mute"
                        | "previous-track"
                        | "next-track"
                        | "play-track"
                        | "wheel"
                        | "app-volume"
                        | "scrub"
                        | "sound"
                )
            )
    {
        dispatch(window.app_handle(), &action);
    }
}

#[tauri::command]
pub fn desktop_cursor(
    window: tauri::WebviewWindow,
    interactive: Option<bool>,
) -> Option<(f64, f64)> {
    if window.label() != "islands" {
        return None;
    }
    if let Some(active) = interactive {
        window.set_ignore_cursor_events(!active).ok()?;
    }
    let p = window.cursor_position().ok()?;
    let origin = window.inner_position().ok()?;
    let scale = window.scale_factor().ok()?;
    Some((
        (p.x - f64::from(origin.x)) / scale,
        (p.y - f64::from(origin.y)) / scale,
    ))
}
