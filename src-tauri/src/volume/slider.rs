use super::player::{percent, set_level, volume_label};
use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM},
        System::{Com::*, Variant::VARIANT},
        UI::{Accessibility::*, WindowsAndMessaging::*},
    },
};

struct Candidates {
    owner: u32,
    title: Option<String>,
    windows: Vec<HWND>,
    yandex_music: bool,
}
unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> BOOL {
    // EnumWindows calls synchronously with our stack-owned Candidates.
    let list = &mut *(param.0 as *mut Candidates);
    let mut pid = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if list.owner != pid {
        return true.into();
    }
    // The Electron player can keep its main window hidden in the tray.
    // Ignore untitled helper windows in the same process.
    if list.yandex_music {
        if GetWindowTextLengthW(hwnd) == 0 {
            return true.into();
        }
    } else if !IsWindowVisible(hwnd).as_bool() {
        return true.into();
    }
    if let Some(title) = &list.title {
        let mut caption = [0u16; 1024];
        let len = GetWindowTextW(hwnd, &mut caption);
        if len <= 0
            || !String::from_utf16_lossy(&caption[..len as usize])
                .to_lowercase()
                .contains(title)
        {
            return true.into();
        }
    }
    list.windows.push(hwnd);
    true.into()
}

pub(super) struct Slider {
    range: IUIAutomationRangeValuePattern,
    min: f64,
    max: f64,
}

impl Slider {
    // Called on the existing MTA worker, never on Tidelight's UI thread.
    pub fn find(pid: u32, exe: &str, title: &str) -> Option<Self> {
        let browser = matches!(
            exe,
            "chrome.exe"
                | "msedge.exe"
                | "firefox.exe"
                | "browser.exe"
                | "opera.exe"
                | "brave.exe"
                | "vivaldi.exe"
        );
        let title = title.trim().to_lowercase();
        // Never operate on a different browser tab just because it has audio controls.
        if browser && title.chars().count() < 3 {
            return None;
        }
        let mut list = Candidates {
            owner: pid,
            title: browser.then_some(title),
            windows: Vec::new(),
            yandex_music: matches!(
                exe,
                "яндекс музыка.exe"
                    | "яндекс.музыка.exe"
                    | "yandex music.exe"
                    | "yandexmusic.exe"
                    | "yandex-music.exe"
            ),
        };
        unsafe {
            EnumWindows(Some(collect), LPARAM(std::ptr::addr_of_mut!(list) as isize)).ok()?;
            // Electron can own more than one titled window. Require a single
            // matching control across them, even with a mini-player open.
            if list.windows.is_empty() || (!list.yandex_music && list.windows.len() != 1) {
                return None;
            }
            let ui: IUIAutomation2 =
                CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).ok()?;
            ui.SetConnectionTimeout(300).ok()?;
            ui.SetTransactionTimeout(300).ok()?;
            let filter = ui
                .CreatePropertyCondition(
                    UIA_ControlTypePropertyId,
                    &VARIANT::from(UIA_SliderControlTypeId.0),
                )
                .ok()?;
            let mut found = None;
            for hwnd in list.windows {
                let root = ui.ElementFromHandle(hwnd).ok()?;
                let items = root.FindAll(TreeScope_Descendants, &filter).ok()?;
                for i in 0..items.Length().ok()? {
                    let node = items.GetElement(i).ok()?;
                    let name = node.CurrentName().ok()?.to_string();
                    let named = volume_label(&name)
                        || (name.is_empty()
                            && volume_label(&node.CurrentAutomationId().ok()?.to_string()));
                    if !named || !node.CurrentIsEnabled().ok()?.as_bool() {
                        continue;
                    }
                    if found.is_some() {
                        return None;
                    }
                    let range: IUIAutomationRangeValuePattern =
                        node.GetCurrentPatternAs(UIA_RangeValuePatternId).ok()?;
                    if range.CurrentIsReadOnly().ok()?.as_bool() {
                        return None;
                    }
                    let min = range.CurrentMinimum().ok()?;
                    let max = range.CurrentMaximum().ok()?;
                    percent(min, max, range.CurrentValue().ok()?)?;
                    found = Some(Self { range, min, max });
                }
            }
            found
        }
    }

    pub fn level(&self, requested: Option<u8>) -> Option<u8> {
        unsafe {
            if let Some(n) = requested {
                return set_level(
                    self.min,
                    self.max,
                    n,
                    |value| self.range.SetValue(value).ok(),
                    || self.range.CurrentValue().ok(),
                    |ms| std::thread::sleep(std::time::Duration::from_millis(ms)),
                );
            }
            percent(self.min, self.max, self.range.CurrentValue().ok()?)
        }
    }
}
