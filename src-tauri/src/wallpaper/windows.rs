use std::sync::atomic::{AtomicBool, Ordering};
use windows::Win32::{
    Foundation::HANDLE,
    System::{
        Power::{
            PowerSettingRegisterNotification, PowerSettingUnregisterNotification,
            DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, HPOWERNOTIFY, POWERBROADCAST_SETTING,
        },
        SystemServices::GUID_CONSOLE_DISPLAY_STATE,
    },
};

static ASLEEP: AtomicBool = AtomicBool::new(false);

// Windows owns the event buffer for this callback. Only the display-state
// DWORD is relevant. A dim display stays active.
unsafe extern "system" fn display_changed(
    _: *const std::ffi::c_void,
    kind: u32,
    data: *const std::ffi::c_void,
) -> u32 {
    if kind == PBT_POWERSETTINGCHANGE && !data.is_null() {
        let event = unsafe { &*data.cast::<POWERBROADCAST_SETTING>() };
        if event.PowerSetting == GUID_CONSOLE_DISPLAY_STATE && event.DataLength >= 4 {
            ASLEEP.store(event.Data[0] == 0, Ordering::Relaxed);
        }
    }
    0
}
pub struct DisplayEvents {
    token: usize,
    _callback: Box<DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS>,
}
// SAFETY: the callback has no thread-local context. Its only shared state
// is the static atomic. The allocation stays pinned until unregistration.
unsafe impl Send for DisplayEvents {}
impl DisplayEvents {
    pub fn subscribe() -> Self {
        ASLEEP.store(false, Ordering::Relaxed);
        let mut callback = Box::new(DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS {
            Callback: Some(display_changed),
            Context: std::ptr::null_mut(),
        });
        let mut token = std::ptr::null_mut();
        let result = unsafe {
            PowerSettingRegisterNotification(
                &GUID_CONSOLE_DISPLAY_STATE,
                DEVICE_NOTIFY_CALLBACK,
                HANDLE(std::ptr::from_mut(callback.as_mut()).cast()),
                &mut token,
            )
        };
        Self {
            token: if result.is_ok() { token as usize } else { 0 },
            _callback: callback,
        }
    }
}
impl Drop for DisplayEvents {
    fn drop(&mut self) {
        if self.token != 0 {
            let _ = unsafe { PowerSettingUnregisterNotification(HPOWERNOTIFY(self.token as _)) };
        }
    }
}

use windows::{
    core::{w, Result, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::Gdi::ScreenToClient,
        System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS},
        UI::WindowsAndMessaging::*,
    },
};

// Explorer hosts the icon view and wallpaper on separate layers. On newer
// desktops the icon view is a direct child of Progman, on older ones it
// belongs to a top-level WorkerW with a second WorkerW underneath.
pub fn place(hwnd: HWND, screen: &tauri::Monitor) -> Result<()> {
    unsafe {
        let progman = FindWindowW(w!("Progman"), PCWSTR::null())?;
        let _ = SendMessageTimeoutW(
            progman,
            0x052c,
            WPARAM(0xd),
            LPARAM(1),
            SMTO_ABORTIFHUNG,
            1000,
            None,
        );
        let mut worker = None;
        let host =
            if let Ok(child) = FindWindowExW(Some(progman), None, w!("WorkerW"), PCWSTR::null()) {
                FindWindowExW(Some(progman), None, w!("SHELLDLL_DefView"), PCWSTR::null())?;
                child
            } else {
                loop {
                    let candidate = FindWindowExW(None, worker, w!("WorkerW"), PCWSTR::null())?;
                    worker = Some(candidate);
                    if FindWindowExW(worker, None, w!("SHELLDLL_DefView"), PCWSTR::null()).is_ok() {
                        break FindWindowExW(None, worker, w!("WorkerW"), PCWSTR::null())?;
                    }
                }
            };
        let mut origin = POINT {
            x: screen.position().x,
            y: screen.position().y,
        };
        ScreenToClient(host, &mut origin).ok()?;
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
        SetWindowLongPtrW(
            hwnd,
            GWL_STYLE,
            ((style & !WS_POPUP.0) | WS_CHILD.0) as isize,
        );
        // The previous parent of a top-level window can legitimately be null.
        let _ = SetParent(hwnd, Some(host));
        if GetParent(hwnd)? != host {
            return Err(windows::core::Error::from_thread());
        }
        SetWindowPos(
            hwnd,
            Some(HWND_BOTTOM),
            origin.x,
            origin.y,
            screen.size().width as i32,
            screen.size().height as i32,
            SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
    }
}

// Compare only the active application with this monitor. Never suspend for
// Explorer's desktop itself or a maximized window on a different monitor.
pub fn power(hwnd: HWND) -> serde_json::Value {
    unsafe {
        let mut power = SYSTEM_POWER_STATUS::default();
        let battery = GetSystemPowerStatus(&mut power).is_ok()
            && (power.ACLineStatus == 0 || power.SystemStatusFlag != 0);
        let active = GetForegroundWindow();
        let mut a = RECT::default();
        let mut b = RECT::default();
        let mut class = [0u16; 128];
        let len = GetClassNameW(active, &mut class);
        let shell = matches!(
            String::from_utf16_lossy(&class[..len as usize]).as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd"
        );
        let valid = !shell
            && active != hwnd
            && GetWindowRect(hwnd, &mut a).is_ok()
            && GetWindowRect(active, &mut b).is_ok();
        let full = valid
            && b.left <= a.left
            && b.top <= a.top
            && b.right >= a.right
            && b.bottom >= a.bottom;
        let covered = valid
            && b.left <= a.left + 80
            && b.top <= a.top + 80
            && b.right >= a.right - 80
            && b.bottom >= a.bottom - 80;
        serde_json::json!({"locked":ASLEEP.load(Ordering::Relaxed),"battery":battery,"full":full,"covered":covered})
    }
}
