//! Match the native hit-test and paint region to the transparent WebView.
// CSS clamp(14px, 3vmin, 26px) in physical pixels. Round the full
// diameter once so fractional scaling can use odd-sized regions.
#[cfg(any(windows, test))]
fn diameter(width: i32, height: i32, dpi: f64, square: bool) -> i32 {
    if square {
        return 0;
    }
    let radius = (0.03 * f64::from(width.min(height))).clamp(14. * dpi, 26. * dpi);
    (2. * radius).round() as i32
}

// Use the very same mode flags for the WebView and the Windows hit-test region.
// Maximize, restore and F11 can change them without a resize.
#[tauri::command]
pub fn frame_state(window: tauri::WebviewWindow) -> tauri::Result<(bool, bool)> {
    sync(&window)
}

fn sync(window: &tauri::WebviewWindow) -> tauri::Result<(bool, bool)> {
    let full = window.is_fullscreen()?;
    let maximized = window.is_maximized()?;
    #[cfg(windows)]
    if window.label() == "main" && !window.is_minimized()? {
        native::apply(window, full || maximized)?;
    }
    Ok((full, maximized))
}

#[cfg(windows)]
pub fn install(window: tauri::WebviewWindow) {
    use tauri::{Manager, WindowEvent};
    window.manage(native::Cache::default());
    let _ = sync(&window);
    let view = window.clone();
    window.on_window_event(move |event| {
        if matches!(
            event,
            WindowEvent::Resized(_)
                | WindowEvent::ScaleFactorChanged { .. }
                | WindowEvent::Focused(true)
        ) {
            let _ = sync(&view);
        }
    });
}

#[cfg(windows)]
mod native {
    use std::sync::Mutex;
    use tauri::Manager;
    use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn, HRGN};

    #[derive(Default)]
    pub(super) struct Cache(Mutex<Option<(i32, i32, i32)>>);

    fn rounded(w: i32, h: i32, diameter: i32) -> HRGN {
        unsafe { CreateRoundRectRgn(0, 0, w + 1, h + 1, diameter, diameter) }
    }

    pub(super) fn apply(view: &tauri::WebviewWindow, square: bool) -> tauri::Result<()> {
        let hwnd = view.hwnd()?;
        let size = view.outer_size()?;
        let (w, h) = (size.width as i32, size.height as i32);
        if w <= 0 || h <= 0 {
            return Ok(());
        }
        let diameter = super::diameter(w, h, view.scale_factor()?, square);
        let Some(cache) = view.try_state::<Cache>() else {
            return Ok(());
        };
        // Removing the region once is sufficient at any fullscreen size.
        let shape = Some(if square { (0, 0, 0) } else { (w, h, diameter) });
        let mut last = cache.0.lock().unwrap();
        if *last == shape {
            return Ok(());
        }
        let region = if square {
            None
        } else {
            let r = rounded(w, h, diameter);
            if r.is_invalid() {
                return Ok(());
            }
            Some(r)
        };
        // SetWindowRgn can itself send WM_WINDOWPOSCHANGED. Never hold a
        // lock across it, and only invalidate our own cache entry on failure.
        *last = shape;
        drop(last);
        unsafe {
            if SetWindowRgn(hwnd, region, true) == 0 {
                let mut last = cache.0.lock().unwrap();
                if *last == shape {
                    *last = None;
                }
                if let Some(r) = region {
                    let _ = DeleteObject(r.into());
                }
            }
        }
        Ok(())
    }

    #[test]
    fn native_region_keeps_edges_and_excludes_all_four_corners() {
        use windows::Win32::{
            Foundation::RECT,
            Graphics::Gdi::{GetRgnBox, PtInRegion},
        };
        // Only allocate a GDI region. No HWND, desktop or display is needed.
        for (w, h, dpi) in [
            (320, 240, 1.),
            (401, 301, 1.25),
            (1650, 1275, 1.5),
            (2160, 3840, 2.),
        ] {
            let r = rounded(w, h, super::diameter(w, h, dpi, false));
            assert!(!r.is_invalid());
            let mut bounds = RECT::default();
            let inside = unsafe {
                GetRgnBox(r, &mut bounds);
                let hits = [
                    (0, 0),
                    (0, h - 1),
                    (w - 1, 0),
                    (w - 1, h - 1),
                    (w / 2, 0),
                    (w / 2, h - 1),
                    (0, h / 2),
                    (w - 1, h / 2),
                    (w / 2, h / 2),
                ]
                .map(|(x, y)| PtInRegion(r, x, y).as_bool());
                let _ = DeleteObject(r.into());
                hits
            };
            assert_eq!(
                (bounds.left, bounds.top, bounds.right, bounds.bottom),
                (0, 0, w, h)
            );
            assert_eq!(
                inside,
                [false, false, false, false, true, true, true, true, true]
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corners_follow_css_limits_and_per_monitor_scale() {
        for (w, h, dpi, expected) in [
            (320, 240, 1., 28),
            (1100, 850, 1., 51),
            (1920, 1080, 1., 52),
            (400, 300, 1.25, 35),
            (1650, 1275, 1.5, 77),
            (3840, 2160, 2., 104),
        ] {
            assert_eq!(diameter(w, h, dpi, false), expected);
            assert_eq!(diameter(h, w, dpi, false), expected);
            assert_eq!(diameter(w, h, dpi, true), 0);
        }
    }
}
