// The controller owns capture. Background renderers receive only visual
// settings, island display data and the spectrum, never PCM.
mod clock;
#[cfg(any(windows, target_os = "macos", test))]
mod topology;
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
pub struct Wallpaper(Mutex<Option<platform::Running>>, Mutex<clock::Clock>);

#[tauri::command]
pub fn wallpaper_displays(app: AppHandle) -> Result<Vec<Value>, String> {
    let displays = app.available_monitors().map_err(|e| e.to_string())?;
    Ok(describe(&app, &displays))
}

fn describe(app: &AppHandle, displays: &[tauri::Monitor]) -> Vec<Value> {
    let primary = app.primary_monitor().ok().flatten();
    displays.iter()
        .map(|d| {
            let name = d.name().map_or("", String::as_str);
            let unique =
                !name.is_empty() && displays.iter().filter(|s| s.name() == d.name()).count() == 1;
            let pos = d.position();
            let size = d.size();
            let id = if unique {
                format!("screen:{name}")
            } else {
                format!("screen:{}:{}:{}", name, pos.x, pos.y)
            };
            let main=primary.as_ref().is_some_and(|m|m.position()==pos && m.name()==d.name());
            json!({"id":id,"name":name,"x":pos.x,"y":pos.y,"w":size.width,"h":size.height,"scale":d.scale_factor(),"primary":main})
        })
        .collect()
}

fn needs_spectrum(scene: &Value, power: &Value) -> bool {
    scene["paused"] != true
        && power["locked"] != true
        && (power["full"] != true || scene["desktop"]["suspend"] == false)
}

fn frame(app: &AppHandle, mut data: Value, islands: bool) -> Value {
    let active = !islands && needs_spectrum(&data["scene"], &data["power"]);
    let audio = app.state::<Audio>();
    let (levels, bins, features) = if active {
        audio.visuals()
    } else {
        #[cfg(not(target_os = "linux"))]
        {
            audio.peek_visuals()
        }
        #[cfg(target_os = "linux")]
        {
            Default::default()
        }
    };
    if !islands && data["scene"]["desktop"]["layout"] == "span" {
        data["clock"] =
            app.state::<Wallpaper>()
                .1
                .lock()
                .unwrap()
                .snapshot(&data["scene"], &levels, &features);
    }
    data["levels"] = json!(levels);
    data["bins"] = json!(bins);
    data["features"] = json!(features);
    data
}

#[cfg(test)]
mod power_tests {
    use super::*;

    #[test]
    fn idle_wallpapers_do_not_keep_analysis_awake() {
        let mut scene = json!({});
        assert!(needs_spectrum(&scene, &Value::Null));
        assert!(needs_spectrum(
            &scene,
            &json!({"battery":true,"covered":true})
        ));
        assert!(!needs_spectrum(&scene, &json!({"full":true})));
        scene["desktop"] = json!({"suspend":false});
        assert!(needs_spectrum(&scene, &json!({"full":true})));
        assert!(!needs_spectrum(&scene, &json!({"locked":true})));
        scene["paused"] = json!(true);
        assert!(!needs_spectrum(&scene, &Value::Null));
    }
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
                *state.1.lock().unwrap() = clock::Clock::default();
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
pub async fn wallpaper_update(app: AppHandle, scene: Value) -> Result<(), String> {
    // Creating a WebView may synchronously call the main thread. Do not
    // perform layout changes or wait on the mode lock from a UI callback.
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Wallpaper>();
        let mut active = state.0.lock().map_err(|_| "Не удалось обновить фон")?;
        if let Some(running) = active.as_mut() {
            if scene["desktop"]["layout"] != "span" {
                *state.1.lock().unwrap() = clock::Clock::default();
            }
            #[cfg(target_os = "linux")]
            running.update(scene);
            #[cfg(not(target_os = "linux"))]
            running.update(&app, scene)?;
        }
        Ok(())
    })
    .await
    .map_err(|_| "Не удалось обновить фон")?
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
pub fn wallpaper_frame(app: AppHandle, window: tauri::WebviewWindow) -> Option<Value> {
    #[cfg(not(target_os = "linux"))]
    {
        let mut data = app
            .state::<Wallpaper>()
            .0
            .try_lock()
            .ok()?
            .as_ref()
            .map(|r| json!({"scene":r.scene}))?;
        if window.label().starts_with("wallpaper-") {
            platform::environment(&window, &mut data);
        }
        Some(frame(&app, data, window.label() == "islands"))
    }
    #[cfg(target_os = "linux")]
    {
        let _ = (app, window);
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
