use serde_json::Value;
use tauri::{
    utils::config::BackgroundThrottlingPolicy, AppHandle, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

#[cfg(windows)]
#[path = "windows.rs"]
mod windows;

pub struct Running {
    #[cfg(windows)]
    _display_events: windows::DisplayEvents,
    views: Vec<WebviewWindow>,
    screens: Vec<tauri::Monitor>,
    islands: WebviewWindow,
    pub scene: Value,
}
impl Running {
    pub fn update(&mut self, app: &AppHandle, scene: Value) -> Result<(), String> {
        let incoming = &scene["desktop"]["displays"];
        if !super::topology::same(&self.scene["desktop"]["displays"], incoming) {
            let screens = app.available_monitors().map_err(|e| e.to_string())?;
            if !super::topology::same(&Value::Array(super::describe(app, &screens)), incoming) {
                return Err("Конфигурация экранов меняется".into());
            }
            super::topology::reconcile(
                &mut self.views,
                &self.screens,
                &screens,
                |i, screen| create_view(app, i, screen),
                attach,
                || place_islands(&self.islands),
                |view| {
                    let _ = view.destroy();
                },
            )?;
            self.screens = screens;
        }
        self.scene = scene;
        Ok(())
    }
    pub fn stop(&mut self) -> Result<(), String> {
        let _ = self.islands.destroy();
        let mut result = Ok(());
        for view in self.views.drain(..) {
            if let Err(e) = view.destroy() {
                result = Err(e.to_string());
            }
        }
        result
    }
}

pub fn start(app: &AppHandle, scene: Value) -> Result<Running, String> {
    let screens = app.available_monitors().map_err(|e| e.to_string())?;
    if screens.is_empty() {
        return Err("Нет доступных экранов".into());
    }
    if !super::topology::same(
        &Value::Array(super::describe(app, &screens)),
        &scene["desktop"]["displays"],
    ) {
        return Err("Конфигурация экранов меняется".into());
    }
    let mut views = Vec::new();
    let result = (|| {
        for (i, screen) in screens.iter().enumerate() {
            views.push(create_view(app, i, screen)?);
        }
        create_islands(app)
    })();
    match result {
        Ok(islands) => Ok(Running {
            #[cfg(windows)]
            _display_events: windows::DisplayEvents::subscribe(),
            views,
            screens,
            islands,
            scene,
        }),
        Err(error) => {
            for view in views {
                let _ = view.destroy();
            }
            Err(error)
        }
    }
}
fn create_view(
    app: &AppHandle,
    index: usize,
    screen: &tauri::Monitor,
) -> Result<WebviewWindow, String> {
    let view = WebviewWindowBuilder::new(
        app,
        format!("wallpaper-{index}"),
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
        .and_then(|_| attach(&view, screen));
    if let Err(err) = result {
        let _ = view.destroy();
        return Err(err);
    }
    Ok(view)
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
    let screen = view
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("Нет основного экрана")?;
    attach(view, &screen)
}

#[cfg(windows)]
fn attach(view: &WebviewWindow, screen: &tauri::Monitor) -> Result<(), String> {
    let hwnd = view.hwnd().map_err(|e| e.to_string())?;
    windows::place(hwnd, screen)
        .map_err(|_| "Не удалось найти слой рабочего стола Explorer".to_string())?;
    view.show().map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
fn attach(view: &WebviewWindow, screen: &tauri::Monitor) -> Result<(), String> {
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

pub fn environment(view: &WebviewWindow, data: &mut Value) {
    let index = view
        .label()
        .strip_prefix("wallpaper-")
        .and_then(|id| id.parse::<usize>().ok())
        .unwrap_or(0);
    let screen = &data["scene"]["desktop"]["displays"][index];
    if let (Ok(cursor), Some(width), Some(height)) = (
        view.cursor_position(),
        screen["w"].as_f64(),
        screen["h"].as_f64(),
    ) {
        let u = (cursor.x - screen["x"].as_f64().unwrap_or_default()) / width;
        let v = (cursor.y - screen["y"].as_f64().unwrap_or_default()) / height;
        if data["scene"]["desktop"]["layout"] == "span"
            || ((0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v))
        {
            data["pointer"] = serde_json::json!([u, v]);
        } else {
            data["pointer"] = serde_json::json!([0.5, 0.5]);
        }
    }
    #[cfg(windows)]
    if let Ok(hwnd) = view.hwnd() {
        data["power"] = windows::power(hwnd);
    }
    #[cfg(target_os = "macos")]
    if let (Some(_), Ok(raw)) = (objc2::MainThreadMarker::new(), view.ns_window()) {
        // Synchronous Tauri window commands run on the application thread.
        let ns = unsafe { &*raw.cast::<objc2_app_kit::NSWindow>() };
        let hidden = !ns
            .occlusionState()
            .contains(objc2_app_kit::NSWindowOcclusionState::Visible);
        let power = objc2_foundation::NSProcessInfo::processInfo();
        let battery = power.isLowPowerModeEnabled();
        data["power"] = serde_json::json!({"battery":battery,"full":hidden,"covered":hidden});
    }
}
