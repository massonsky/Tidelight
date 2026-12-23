use windows::{
    core::{w, Result, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, RECT, WPARAM},
        UI::WindowsAndMessaging::*,
    },
};

// Explorer hosts the icon view and wallpaper on separate layers. On newer
// desktops the icon view is a direct child of Progman, on older ones it
// belongs to a top-level WorkerW with a second WorkerW underneath.
pub fn place(hwnd: HWND) -> Result<()> {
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
        let mut bounds = RECT::default();
        GetClientRect(host, &mut bounds)?;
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
            0,
            0,
            bounds.right,
            bounds.bottom,
            SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
    }
}
