use serde_json::Value;
use tauri::{
    utils::config::BackgroundThrottlingPolicy, AppHandle, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

#[cfg(windows)]
#[path = "windows.rs"]
mod windows;

pub struct Running {
    view: WebviewWindow,
    islands: WebviewWindow,
    pub scene: Value,
}
impl Running {
    pub fn update(&mut self, scene: Value) {
        self.scene = scene;
    }
    pub fn stop(&mut self) -> Result<(), String> {
        let _ = self.islands.destroy();
        self.view.destroy().map_err(|e| e.to_string())
    }
}

pub fn start(app: &AppHandle, scene: Value) -> Result<Running, String> {
    let view = WebviewWindowBuilder::new(
        app,
        "wallpaper",
        WebviewUrl::App("index.html#wallpaper".into()),
    )
    .title("Tidelight Desktop")
    .decorations(false)
    .shadow(false)
    .visible(false)
    .focused(false)
    .focusable(false)
    .skip_taskbar(true)
    .visible_on_all_workspaces(true)
    .background_throttling(BackgroundThrottlingPolicy::Disabled)
    .build()
    .map_err(|e| e.to_string())?;
    let result = view
        .set_ignore_cursor_events(true)
        .map_err(|e| e.to_string())
        .and_then(|_| attach(&view));
    if let Err(err) = result {
        let _ = view.destroy();
        return Err(err);
    }
    let islands = match create_islands(app) {
        Ok(window) => window,
        Err(err) => {
            let _ = view.destroy();
            return Err(err);
        }
    };
    Ok(Running {
        view,
        islands,
        scene,
    })
}

// Desktop icons live above the wallpaper. A second transparent surface
// accepts pointer events only within the visible islands.
fn create_islands(app: &AppHandle) -> Result<WebviewWindow, String> {
    let view =
        WebviewWindowBuilder::new(app, "islands", WebviewUrl::App("index.html#islands".into()))
            .title("Tidelight Islands")
            .decorations(false)
            .shadow(false)
            .transparent(true)
            .visible(false)
            .focused(false)
            .focusable(false)
            .skip_taskbar(true)
            .always_on_bottom(true)
            .visible_on_all_workspaces(true)
            .background_throttling(BackgroundThrottlingPolicy::Disabled)
            .build()
            .map_err(|e| e.to_string())?;
    let result = view
        .set_ignore_cursor_events(true)
        .map_err(|e| e.to_string())
        .and_then(|_| place_islands(&view));
    if let Err(err) = result {
        let _ = view.destroy();
        return Err(err);
    }
    Ok(view)
}

#[cfg(windows)]
fn place_islands(view: &WebviewWindow) -> Result<(), String> {
    let screen = view
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("Нет основного экрана")?;
    view.set_position(*screen.position())
        .and_then(|_| view.set_size(*screen.size()))
        .and_then(|_| view.show())
        .map_err(|e| e.to_string())
}
#[cfg(target_os = "macos")]
fn place_islands(view: &WebviewWindow) -> Result<(), String> {
    attach(view)
}

#[cfg(windows)]
fn attach(view: &WebviewWindow) -> Result<(), String> {
    let hwnd = view.hwnd().map_err(|e| e.to_string())?;
    windows::place(hwnd)
        .map_err(|_| "Не удалось найти слой рабочего стола Explorer".to_string())?;
    view.show().map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
fn attach(view: &WebviewWindow) -> Result<(), String> {
    let screen = view
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("Нет основного экрана")?;
    view.set_position(*screen.position())
        .and_then(|_| view.set_size(*screen.size()))
        .map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel();
    let window = view.clone();
    view.run_on_main_thread(move || {
        let result = window.ns_window().and_then(|raw| {
            // AppKit requires NSWindow changes on the main thread. The view
            // owns the window until this callback has returned.
            let ns = unsafe { &*raw.cast::<objc2_app_kit::NSWindow>() };
            let level = if window.label() == "islands" {
                objc2_core_graphics::kCGDesktopIconWindowLevel
            } else {
                objc2_core_graphics::kCGDesktopWindowLevel
            };
            ns.setLevel(level as isize + 1);
            window.show()
        });
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    rx.recv()
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
