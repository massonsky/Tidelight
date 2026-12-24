use std::{sync::Mutex, time::Duration};
use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

const LABEL: &str = "tray-popup";
const WIDTH: f64 = 406.;
const HEIGHT: f64 = 180.;
type Rect = [i32; 4];

#[derive(Default)]
pub struct Popup(Mutex<Hover>);
#[derive(Default)]
struct Hover {
    icon: bool,
    panel: bool,
    manual: bool,
    pinned: bool,
    ticket: u64,
}
impl Hover {
    fn update(&mut self, icon: Option<bool>, panel: Option<bool>) -> u64 {
        if let Some(v) = icon {
            self.icon = v;
        }
        if let Some(v) = panel {
            self.panel = v;
        }
        self.ticket += 1;
        self.ticket
    }
    fn toggle(&mut self) -> Option<u64> {
        if self.manual {
            return None;
        }
        self.manual = true;
        Some(self.update(Some(false), Some(false)))
    }
    fn reset(&mut self) {
        self.pinned = false;
        self.manual = false;
        self.update(Some(false), Some(false));
    }
    fn should_hide(&self, ticket: u64) -> bool {
        ticket == self.ticket && !self.icon && !self.panel && !self.pinned
    }
}
fn update(app: &AppHandle, icon: Option<bool>, panel: Option<bool>) -> u64 {
    app.state::<Popup>().0.lock().unwrap().update(icon, panel)
}
fn later(app: &AppHandle, ms: u64, task: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(ms)).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || task(&handle));
    });
}

fn position(
    [x, y, w, h]: Rect,
    [left, top, width, height]: Rect,
    scale: f64,
) -> PhysicalPosition<i32> {
    let pw = (WIDTH * scale).round() as i32;
    let ph = (HEIGHT * scale).round() as i32;
    let cx = x + w / 2;
    let cy = y + h / 2;
    let right = left + width;
    let bottom = top + height;
    let (px, py) = if (cx - left).min(right - cx) < (cy - top).min(bottom - cy) {
        (
            if cx - left < right - cx {
                x + w
            } else {
                x - pw
            },
            cy - ph / 2,
        )
    } else {
        (
            cx - pw / 2,
            if cy - top < bottom - cy {
                y + h
            } else {
                y - ph
            },
        )
    };
    PhysicalPosition::new(
        px.clamp(left, left.max(right - pw)),
        py.clamp(top, top.max(bottom - ph)),
    )
}
fn reveal(app: &AppHandle, anchor: Option<Rect>, ticket: u64, manual: bool) {
    // Building a WebView synchronously in an event callback can deadlock WebView2.
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let panel = match app.get_webview_window(LABEL) {
            Some(panel) => panel,
            None => {
                match WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("popup.html".into()))
                    .inner_size(WIDTH, HEIGHT)
                    .decorations(false)
                    .shadow(false)
                    .transparent(true)
                    .always_on_top(true)
                    .resizable(false)
                    .skip_taskbar(true)
                    .focused(false)
                    .focusable(manual)
                    .visible(false)
                    .build()
                {
                    Ok(panel) => panel,
                    Err(e) => {
                        let state = app.state::<Popup>();
                        let mut h = state.0.lock().unwrap();
                        if h.ticket == ticket {
                            h.manual = false;
                        }
                        eprintln!("Мини-плеер: {e}");
                        return;
                    }
                }
            }
        };
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if handle.state::<Popup>().0.lock().unwrap().ticket != ticket {
                return;
            }
            let point = anchor.or_else(|| {
                handle
                    .cursor_position()
                    .ok()
                    .map(|p| [p.x as i32, p.y as i32, 0, 0])
            });
            let monitor = point
                .and_then(|[x, y, ..]| handle.monitor_from_point(x as f64, y as f64).ok().flatten())
                .or_else(|| handle.primary_monitor().ok().flatten());
            if let Some(m) = monitor {
                let a = m.work_area();
                let work = [
                    a.position.x,
                    a.position.y,
                    a.size.width as i32,
                    a.size.height as i32,
                ];
                let rect = point.filter(|r| r[0] != 0 || r[1] != 0).unwrap_or([
                    work[0] + work[2] - 1,
                    work[1] + work[3] - 1,
                    0,
                    0,
                ]);
                let target = position(rect, work, m.scale_factor());
                let _ = panel.set_position(target);
            }
            let _ = panel.set_focusable(manual);
            if panel.show().is_err() {
                dismiss(&handle);
                return;
            }
            if manual {
                let _ = panel.set_focus();
            }
            let _ = panel.eval("window.showIsland?.()");
            publish_enabled(&handle, true);
            if manual {
                hide_later(&handle, ticket, 4500);
            }
        });
    });
}
fn publish_enabled(app: &AppHandle, visible: bool) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.eval(format!("window.setPopupVisible?.({visible})"));
    }
}
fn hide_later(app: &AppHandle, ticket: u64, delay: u64) {
    later(app, delay, move |app| {
        if app.state::<Popup>().0.lock().unwrap().should_hide(ticket) {
            dismiss(app);
        }
    });
}
pub fn pinned(app: &AppHandle) -> bool {
    app.state::<Popup>().0.lock().unwrap().pinned
}
pub fn enter(app: &AppHandle, rect: Rect) {
    if pinned(app) {
        return;
    }
    let ticket = update(app, Some(true), None);
    later(app, 300, move |app| {
        if app.state::<Popup>().0.lock().unwrap().ticket == ticket {
            reveal(app, Some(rect), ticket, false);
        }
    });
}
pub fn leave(app: &AppHandle) {
    hide_later(app, update(app, Some(false), None), 480);
}
pub fn open(app: &AppHandle) {
    open_at(app, None);
}
pub fn open_at(app: &AppHandle, anchor: Option<Rect>) {
    if pinned(app) {
        if let Some(panel) = app.get_webview_window(LABEL) {
            let _ = panel.set_focus();
        }
        return;
    }
    let ticket = app.state::<Popup>().0.lock().unwrap().toggle();
    if let Some(ticket) = ticket {
        reveal(app, anchor, ticket, true);
    } else {
        dismiss(app);
    }
}
pub fn dismiss(app: &AppHandle) {
    {
        let state = app.state::<Popup>();
        state.0.lock().unwrap().reset();
    }
    if let Some(panel) = app.get_webview_window(LABEL) {
        let _ = panel.hide();
        publish_enabled(app, false);
    }
}
#[tauri::command]
pub fn popup_markup() -> &'static str {
    let page = include_str!("../../../web/index.html");
    &page[page.find("<nav id=\"titlebar\"").unwrap()..page.find("</nav>").unwrap() + 6]
}
#[tauri::command]
pub fn popup_pin(window: WebviewWindow, enabled: bool) -> tauri::Result<()> {
    if window.label() != LABEL {
        return Ok(());
    }
    let app = window.app_handle();
    window.set_focusable(true)?;
    let ticket = {
        let popup = app.state::<Popup>();
        let mut h = popup.0.lock().unwrap();
        h.manual = true;
        h.pinned = enabled;
        h.update(Some(false), None)
    };
    if !enabled {
        hide_later(app, ticket, 4500);
    }
    Ok(())
}
#[tauri::command]
pub fn popup_drag(window: WebviewWindow) -> tauri::Result<()> {
    if window.label() == LABEL && pinned(window.app_handle()) {
        window.start_dragging()?;
    }
    Ok(())
}
#[tauri::command]
pub fn popup_close(window: WebviewWindow) {
    if window.label() == LABEL {
        dismiss(window.app_handle());
    }
}
#[tauri::command]
pub fn popup_ready(window: WebviewWindow) {
    if window.label() == LABEL && window.is_visible().unwrap_or(false) {
        publish_enabled(window.app_handle(), true);
    }
}
#[tauri::command]
pub fn popup_hover(window: WebviewWindow, inside: bool) {
    if window.label() != LABEL {
        return;
    }
    let app = window.app_handle();
    let ticket = update(app, None, Some(inside));
    if !inside {
        hide_later(app, ticket, 480);
    }
}
#[tauri::command]
pub fn popup_publish(window: WebviewWindow, state: serde_json::Value) {
    if window.label() == "main" {
        if let Some(panel) = window.app_handle().get_webview_window(LABEL) {
            let _ = panel.eval(format!("window.paintPopup?.({state})"));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn crossing_gap_and_drag_cancel_close() {
        let mut h = Hover::default();
        let open = h.update(Some(true), None);
        let close = h.update(Some(false), None);
        assert_ne!(open, h.ticket);
        h.update(None, Some(true));
        assert!(!h.should_hide(close));
        let end = h.update(None, Some(false));
        assert!(h.should_hide(end));
    }
    #[test]
    fn manual_click_toggles_even_after_entering_panel() {
        let mut h = Hover::default();
        let first = h.toggle().unwrap();
        assert!(h.should_hide(first));
        h.update(None, Some(true));
        assert!(!h.should_hide(first));
        assert_eq!(h.toggle(), None);
        h.reset();
        assert!(h.toggle().is_some());
        assert!(!h.should_hide(first));
    }
    #[test]
    fn pin_survives_pointer_exit_and_resets_on_close() {
        let mut h = Hover::default();
        let ticket = h.toggle().unwrap();
        h.pinned = true;
        let outside = h.update(Some(false), Some(false));
        assert!(!h.should_hide(ticket));
        assert!(!h.should_hide(outside));
        h.reset();
        assert!(!h.pinned);
        assert!(h.toggle().is_some());
    }
    #[test]
    fn stays_inside_secondary_monitor() {
        assert_eq!(
            position([-60, 1040, 24, 24], [-1920, 0, 1920, 1040], 1.5),
            PhysicalPosition::new(-609, 770)
        );
        assert_eq!(
            position([0, 200, 32, 32], [32, 0, 992, 768], 1.),
            PhysicalPosition::new(32, 126)
        );
    }
}
