use super::MISSING;
use windows::{
    core::Interface,
    Win32::{Media::Audio::*, System::Com::*},
};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}

pub fn volume(
    pid: Option<u32>,
    _app: &str,
    level: Option<u8>,
    muted: Option<bool>,
) -> Result<(u8, bool), String> {
    let pid = pid.ok_or(MISSING)?;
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
        let mut peak = None;
        let mut silent = true;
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
                if session.GetProcessId().ok() != Some(pid)
                    || session.GetState().ok() == Some(AudioSessionStateExpired)
                {
                    continue;
                }
                let v: ISimpleAudioVolume = session.cast().map_err(|_| MISSING)?;
                if let Some(n) = level {
                    v.SetMasterVolume(f32::from(n) / 100., std::ptr::null())
                        .map_err(|_| MISSING)?;
                }
                if let Some(m) = muted {
                    v.SetMute(m, std::ptr::null()).map_err(|_| MISSING)?;
                }
                let n = (v.GetMasterVolume().map_err(|_| MISSING)? * 100.).round() as u8;
                peak = Some(n.max(peak.unwrap_or(0)));
                silent &= v.GetMute().map_err(|_| MISSING)?.as_bool();
            }
        }
        Ok((peak.ok_or(MISSING)?, silent))
    }
}
