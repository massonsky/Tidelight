// A visual idle surface only. Never disable the OS lock screen, grab input
// or alter power policy. The controller keeps its previous window state.
use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
#[cfg(target_os = "linux")]
mod linux;
#[cfg(any(windows, test))]
pub mod preview;

#[derive(Default)]
pub struct Saver {
    scene: Mutex<Value>,
    delay: Mutex<u32>,
    epoch: AtomicU64,
    opening: AtomicBool,
    initialized: AtomicBool,
}
pub fn requested(arg: &str) -> bool {
    arg == "--screensaver" || (cfg!(windows) && arg.eq_ignore_ascii_case("/s"))
}
pub fn standalone() -> bool {
    static LAUNCH: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *LAUNCH.get_or_init(|| {
        std::env::args_os()
            .skip(1)
            .any(|a| a.to_str().is_some_and(requested))
    })
}

fn show(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<Saver>();
    if state.opening.swap(true, Ordering::AcqRel) {
        return Ok(());
    }
    let result = if app.get_webview_window("saver").is_some() {
        Ok(())
    } else {
        WebviewWindowBuilder::new(app, "saver", WebviewUrl::App("index.html#saver".into()))
            .title("Tidelight")
            .decorations(false)
            .fullscreen(true)
            .skip_taskbar(true)
            .focused(true)
            .build()
            .map(|_| ())
            .map_err(|e| e.to_string())
    };
    state.opening.store(false, Ordering::Release);
    result
}
fn close(app: &AppHandle) {
    if let Some(view) = app.get_webview_window("saver") {
        let _ = view.destroy();
    }
}

#[cfg(windows)]
fn idle() -> Option<Duration> {
    use windows::Win32::{
        System::SystemInformation::GetTickCount,
        UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
    };
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    unsafe {
        GetLastInputInfo(&mut info)
            .as_bool()
            .then(|| Duration::from_millis(GetTickCount().wrapping_sub(info.dwTime) as u64))
    }
}
#[cfg(target_os = "macos")]
fn idle() -> Option<Duration> {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(source: i32, event: u32) -> f64;
    }
    // Combined session state, any input event.
    Duration::try_from_secs_f64(unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }).ok()
}
#[cfg(not(target_os = "linux"))]
fn watch(timeout: Duration, mut sample: impl FnMut(bool) -> bool) -> Option<()> {
    while sample(idle()? >= timeout) {}
    Some(())
}
#[cfg(target_os = "linux")]
use linux::watch;

#[derive(PartialEq, Debug)]
enum Edge {
    Start,
    End,
    Same,
}
fn edge(previous: &mut bool, idle: bool) -> Edge {
    match (std::mem::replace(previous, idle), idle) {
        (false, true) => Edge::Start,
        (true, false) => Edge::End,
        _ => Edge::Same,
    }
}
fn monitor(app: AppHandle, epoch: u64, minutes: u32) {
    let current = || app.state::<Saver>().epoch.load(Ordering::Acquire) == epoch;
    let mut previous = false;
    let mut failed = false;
    let result = watch(Duration::from_secs(u64::from(minutes) * 60), |idle| {
        if !current() {
            return false;
        }
        match edge(&mut previous, idle) {
            Edge::Start => {
                if show(&app).is_err() {
                    failed = true;
                    return false;
                }
                if !current() {
                    close(&app);
                    return false;
                }
            }
            Edge::End => close(&app),
            Edge::Same => {}
        }
        std::thread::sleep(Duration::from_millis(if idle { 300 } else { 1000 }));
        current()
    });
    if (result.is_none() || failed) && current() {
        close(&app);
        if let Some(controller) = app.get_webview_window("main") {
            let _ = controller.eval("window.saverUnavailable?.()");
        }
    }
}

#[tauri::command]
pub async fn saver_config(
    window: WebviewWindow,
    state: State<'_, Saver>,
    scene: Value,
    minutes: u32,
    preview: bool,
) -> Result<bool, String> {
    if window.label() != "main"
        || !matches!(minutes, 0 | 1 | 3 | 5 | 10 | 15 | 30 | 60)
        || !scene.is_object()
    {
        return Err("Некорректные настройки заставки".into());
    }
    *state.scene.lock().unwrap() = scene;
    let app = window.app_handle().clone();
    let initial = !state.initialized.swap(true, Ordering::AcqRel);
    if !standalone() {
        let mut delay = state.delay.lock().unwrap();
        if *delay != minutes {
            let epoch = state.epoch.fetch_add(1, Ordering::AcqRel) + 1;
            *delay = minutes;
            if minutes > 0 {
                let owner = app.clone();
                std::thread::Builder::new()
                    .name("screen-idle".into())
                    .spawn(move || monitor(owner, epoch, minutes))
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    if preview || (initial && standalone()) {
        tauri::async_runtime::spawn_blocking(move || show(&app))
            .await
            .map_err(|e| e.to_string())??;
    }
    Ok(standalone())
}
#[tauri::command]
pub fn saver_frame(
    window: WebviewWindow,
    state: State<Saver>,
    audio: State<crate::audio::Audio>,
) -> Option<Value> {
    if window.label() != "saver" {
        return None;
    }
    let (levels, bins, features) = audio.visuals();
    Some(
        json!({"scene":*state.scene.lock().unwrap(),"levels":levels,"bins":bins,"features":features}),
    )
}
#[tauri::command]
pub async fn saver_close(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "saver" {
        return Err("Недоступно в этом окне".into());
    }
    window.destroy().map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dismiss_does_not_relaunch_until_next_idle() {
        let mut previous = false;
        let actions =
            [false, false, true, true, true, false, true].map(|idle| edge(&mut previous, idle));
        assert_eq!(
            actions,
            [
                Edge::Same,
                Edge::Same,
                Edge::Start,
                Edge::Same,
                Edge::Same,
                Edge::End,
                Edge::Start
            ]
        );
    }
    #[test]
    fn launch_requires_explicit_flag() {
        assert!(requested("--screensaver"));
        assert!(!requested("--autostart"));
        assert!(!requested("file--screensaver"));
        assert!(!requested("/p"));
        assert_eq!(requested("/S"), cfg!(windows));
    }
}
