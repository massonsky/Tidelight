// Explorer owns the notification area. Listen only for the duration of
// a tray hover, and pass through every event outside the icon rectangle.
use std::cell::RefCell;
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    UI::WindowsAndMessaging::{
        CallNextHookEx, SetWindowsHookExW, UnhookWindowsHookEx, HHOOK, MSLLHOOKSTRUCT, WH_MOUSE_LL,
        WM_MOUSEWHEEL,
    },
};

struct Hover {
    handle: HHOOK,
    bounds: [i32; 4],
    notify: Box<dyn Fn(i32)>,
}
impl Drop for Hover {
    fn drop(&mut self) {
        // SAFETY: we own this hook and remove it on its installing thread.
        unsafe {
            let _ = UnhookWindowsHookEx(self.handle);
        }
    }
}

thread_local! {
    static HOVER: RefCell<Option<Hover>> = const { RefCell::new(None) };
}

pub fn leave() {
    HOVER.with(|slot| slot.take());
}

pub fn enter(bounds: [i32; 4], notify: impl Fn(i32) + 'static) {
    leave();
    // SAFETY: the callback lives in this executable. Windows dispatches it
    // to the thread installing the hook, which runs the tray message loop.
    if let Ok(handle) = unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(scroll), None, 0) } {
        HOVER.with(|slot| {
            slot.replace(Some(Hover {
                handle,
                bounds,
                notify: Box::new(notify),
            }))
        });
    }
}

unsafe extern "system" fn scroll(code: i32, msg: WPARAM, data: LPARAM) -> LRESULT {
    if code == 0 && msg.0 == WM_MOUSEWHEEL as usize && data.0 != 0 {
        // SAFETY: for HC_ACTION, lParam points to MSLLHOOKSTRUCT for this call.
        let event = unsafe { &*(data.0 as *const MSLLHOOKSTRUCT) };
        HOVER.with(|slot| {
            let Ok(hover) = slot.try_borrow() else { return };
            if let Some(h) = hover.as_ref() {
                let [left, top, right, bottom] = h.bounds;
                if (left..right).contains(&event.pt.x) && (top..bottom).contains(&event.pt.y) {
                    (h.notify)((event.mouseData as i32) >> 16);
                }
            }
        });
    }
    unsafe { CallNextHookEx(None, code, msg, data) }
}
