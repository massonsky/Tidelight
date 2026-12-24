use super::MISSING;
use windows::{
    core::{Interface, PWSTR},
    Win32::{
        Foundation::{CloseHandle, FILETIME},
        Media::Audio::*,
        System::{Com::*, Diagnostics::ToolHelp::*, Threading::*},
    },
};

fn process(pid: u32) -> Option<(u64, String)> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let [mut created, mut exit, mut kernel, mut user] = [FILETIME::default(); 4];
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let result = GetProcessTimes(handle, &mut created, &mut exit, &mut kernel, &mut user)
            .and_then(|_| {
                QueryFullProcessImageNameW(
                    handle,
                    PROCESS_NAME_FORMAT(0),
                    PWSTR(buffer.as_mut_ptr()),
                    &mut length,
                )
            });
        let _ = CloseHandle(handle);
        result.ok()?;
        let time = (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime);
        let path = String::from_utf16(&buffer[..length as usize])
            .ok()?
            .to_lowercase();
        (!path.is_empty()).then_some((time, path))
    }
}

fn parent_ids() -> std::collections::HashMap<u32, u32> {
    let mut parents = std::collections::HashMap::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return parents;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut valid = Process32FirstW(snapshot, &mut entry).is_ok();
        while valid {
            parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
            valid = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    parents
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}

pub fn volume(
    pid: Option<u32>,
    generation: Option<u64>,
    title: &str,
    level: Option<u8>,
    muted: Option<bool>,
    backend: Option<&str>,
) -> Result<serde_json::Value, String> {
    let pid = pid.ok_or(MISSING)?;
    let (started, path) = process(pid).ok_or(MISSING)?;
    if Some(started) != generation {
        return Err(MISSING.into());
    }
    let exe = path.rsplit('\\').next().ok_or(MISSING)?;
    let parents = parent_ids();
    // COM references are created, used and released on this blocking thread.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(|_| MISSING)?;
        let _apartment = Apartment;
        let devices: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|_| MISSING)?;
        let outputs = devices
            .EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
            .map_err(|_| MISSING)?;
        let mut active = Vec::new();
        let mut idle = Vec::new();
        for i in 0..outputs.GetCount().map_err(|_| MISSING)? {
            let Ok(sessions) = outputs
                .Item(i)
                .and_then(|d| d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
                .and_then(|m| m.GetSessionEnumerator())
            else {
                continue;
            };
            for j in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(session) = sessions
                    .GetSession(j)
                    .and_then(|s| s.cast::<IAudioSessionControl2>())
                else {
                    continue;
                };
                let Ok(stream) = session.GetProcessId() else {
                    continue;
                };
                if !super::player::owns_stream(pid, started, &path, stream, &parents, process) {
                    continue;
                }
                let group = match session.GetState() {
                    Ok(s) if s == AudioSessionStateActive => &mut active,
                    Ok(s) if s == AudioSessionStateInactive => &mut idle,
                    _ => continue,
                };
                group.push(session.cast::<ISimpleAudioVolume>().map_err(|_| MISSING)?);
            }
        }
        if active.is_empty() {
            if idle.len() != 1 {
                return Err(MISSING.into());
            }
            active = idle;
        }

        // Never redirect a player drag to the mixer if the control disappeared.
        let player = match backend {
            Some("player") => Some(
                super::slider::Slider::find(pid, exe, title)
                    .ok_or("Регулятор плеера недоступен")?,
            ),
            None if level.is_none() && muted.is_none() => {
                super::slider::Slider::find(pid, exe, title)
            }
            Some("mixer") => None,
            _ => return Err(MISSING.into()),
        };
        let player_level = player
            .map(|s| s.level(level).ok_or("Регулятор плеера недоступен"))
            .transpose()?;
        let mut mixer = super::player::MixerLevels::default();
        for v in active {
            if let Some(n) = level.filter(|_| player_level.is_none()) {
                v.SetMasterVolume(f32::from(n) / 100., std::ptr::null())
                    .map_err(|_| MISSING)?;
            }
            if let Some(m) = muted {
                v.SetMute(m, std::ptr::null()).map_err(|_| MISSING)?;
            }
            let n = (v.GetMasterVolume().map_err(|_| MISSING)? * 100.).round() as u8;
            mixer.add(n, v.GetMute().map_err(|_| MISSING)?.as_bool());
        }
        mixer.report(player_level).ok_or_else(|| MISSING.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    #[test]
    fn windows_process_tree_matches_only_live_children() {
        // Run only this test in the child and hold it on a pipe while the
        // parent queries the real process snapshot. Neither process needs audio.
        const CHILD: &str = "TIDELIGHT_VOLUME_TEST_CHILD";
        if std::env::var_os(CHILD).is_some() {
            std::io::stdin().read_line(&mut String::new()).unwrap();
            return;
        }
        let pid = std::process::id();
        let (started, path) = process(pid).unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .arg("windows_process_tree_matches_only_live_children")
            .env(CHILD, "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let parents = parent_ids();
        let matches =
            super::super::player::owns_stream(pid, started, &path, child.id(), &parents, process);
        drop(child.stdin.take());
        assert!(child.wait().unwrap().success());
        assert!(matches);
        assert!(volume(Some(pid), Some(started + 1), "", None, None, None).is_err());
    }
}
