// Control Panel launches a separate process even if the visualizer is in
// the tray. Never forward its parent handle to the single-instance plugin.
#[derive(Debug, PartialEq)]
pub enum Launch {
    Normal,
    Invalid,
    Preview(usize),
}

impl Launch {
    pub fn parse(flag: &str, next: Option<&str>) -> Self {
        let (action, inline) = flag.split_once(':').unwrap_or((flag, ""));
        if !action.eq_ignore_ascii_case("/p") {
            return Self::Normal;
        }
        let raw = if inline.is_empty() {
            next.unwrap_or_default()
        } else {
            inline
        };
        let parsed = match raw.strip_prefix("0x").or_else(|| raw.strip_prefix("0X")) {
            Some(hex) => usize::from_str_radix(hex, 16),
            None => raw.parse(),
        };
        match parsed {
            Ok(value) if value != 0 && value != usize::MAX => Self::Preview(value),
            _ => Self::Invalid,
        }
    }
}

#[derive(Debug, PartialEq)]
enum Change {
    Close,
    Keep,
    Resize(u32, u32),
}

fn change(owner: u32, size: (i32, i32), current: Option<(u32, i32, i32)>) -> Change {
    match current {
        Some((pid, w, h)) if pid == owner && w > 0 && h > 0 => {
            if size == (w, h) {
                Change::Keep
            } else {
                Change::Resize(w as u32, h as u32)
            }
        }
        _ => Change::Close,
    }
}

#[cfg(windows)]
pub fn run(mut context: tauri::Context<tauri::Wry>, handle: usize) {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    use windows::Win32::{
        Foundation::{HWND, RECT},
        UI::{
            Input::KeyboardAndMouse::EnableWindow,
            WindowsAndMessaging::{
                GetClientRect, GetParent, GetWindowLongW, GetWindowThreadProcessId, SetWindowPos,
                GWL_STYLE, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW, WS_CHILD,
            },
        },
    };

    fn host(handle: usize) -> Option<(u32, i32, i32)> {
        let hwnd = HWND(handle as _);
        let mut rect = RECT::default();
        let mut owner = 0;
        // The Control Panel preview is a child control, never a top-level
        // window. All writes below target our own child, never this handle.
        unsafe {
            if GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CHILD.0 == 0
                || GetWindowThreadProcessId(hwnd, Some(&mut owner)) == 0
            {
                return None;
            }
            GetClientRect(hwnd, &mut rect).ok()?;
        }
        Some((owner, rect.right.max(1), rect.bottom.max(1)))
    }

    fn open(app: &tauri::App, handle: usize, owner: u32) -> Result<(), Box<dyn std::error::Error>> {
        let parent = HWND(handle as _);
        let view =
            WebviewWindowBuilder::new(app, "saver-preview", WebviewUrl::App("index.html".into()))
                .parent_raw(parent)
                .decorations(false)
                .shadow(false)
                .resizable(false)
                .visible(false)
                .focused(false)
                .focusable(false)
                .skip_taskbar(true)
                .build()?;
        let child = view.hwnd()?;
        let (pid, width, height) = host(handle).ok_or("Preview host closed")?;
        unsafe {
            if pid != owner || GetParent(child)? != parent {
                return Err("Preview host changed".into());
            }
            let _ = EnableWindow(child, false);
            SetWindowPos(
                child,
                None,
                0,
                0,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW,
            )?;
        }
        let app = app.handle().clone();
        std::thread::Builder::new()
            .name("saver-preview".into())
            .spawn(move || {
                let mut size = (width, height);
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(250));
                    if app.get_webview_window("saver-preview").is_none() {
                        break;
                    }
                    match change(owner, size, host(handle)) {
                        Change::Close => break,
                        Change::Keep => continue,
                        Change::Resize(w, h) => {
                            if view.set_size(tauri::PhysicalSize::new(w, h)).is_err() {
                                break;
                            }
                            size = (w as i32, h as i32);
                        }
                    }
                }
                app.exit(0);
            })?;
        Ok(())
    }

    let Some((owner, _, _)) = host(handle) else {
        return;
    };
    context.config_mut().app.windows.clear();
    let result = tauri::Builder::default()
        .setup(move |app| {
            // Closing Control Panel during WebView creation is normal.
            // Tauri treats setup errors as panics, so exit this instance here.
            if let Err(error) = open(app, handle, owner) {
                eprintln!("Preview unavailable: {error}");
                app.handle().exit(0);
            }
            Ok(())
        })
        .run(context);
    if let Err(error) = result {
        eprintln!("Preview unavailable: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::{change, Change, Launch};
    #[test]
    fn preview_tracks_physical_size_and_stops_on_host_loss_or_reuse() {
        let update = |current| change(42, (240, 180), current);
        assert_eq!(update(Some((42, 240, 180))), Change::Keep);
        assert_eq!(update(Some((42, 360, 270))), Change::Resize(360, 270));
        assert_eq!(update(Some((7, 240, 180))), Change::Close);
        assert_eq!(update(None), Change::Close);
    }
    use super::Launch::*;
    #[test]
    fn preview_accepts_separate_or_inline_window_handles() {
        for (flag, arg) in [
            ("/P", Some("123")),
            ("/p:123", None),
            ("/p:", Some("0X7B")),
            ("/P:0x7b", None),
        ] {
            assert_eq!(Launch::parse(flag, arg), Preview(123));
        }
        assert_eq!(
            Launch::parse("/p", Some(&(usize::MAX - 1).to_string())),
            Preview(usize::MAX - 1)
        );
    }
    #[test]
    fn broken_preview_requests_never_launch_the_main_window() {
        for arg in ["", "0", "-1", "12:34", "0x", "18446744073709551616", "abc"] {
            assert_eq!(Launch::parse("/p", Some(arg)), Invalid);
        }
        assert_eq!(Launch::parse("/p", None), Invalid);
        assert_eq!(Launch::parse("/p:invalid", Some("42")), Invalid);
        for arg in [
            "/s",
            "/C:42",
            "/profile",
            "--autostart",
            "--screensaver",
            "",
        ] {
            assert_eq!(Launch::parse(arg, Some("123")), Normal);
        }
    }
}
