// Only per-application controls. Never substitute an output device for a missing stream.
use serde_json::{json, Value};

#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod platform;
#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;

const MISSING: &str = "Громкость приложения недоступна";

#[tauri::command]
pub async fn app_volume(
    pid: Option<u32>,
    app: String,
    level: Option<u8>,
    muted: Option<bool>,
) -> Result<Value, String> {
    if level.is_some_and(|v| v > 100) {
        return Err("Громкость должна быть от 0 до 100%".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let (level, muted) = platform::volume(pid.filter(|p| *p != 0), &app, level, muted)?;
        Ok(json!({"level":level,"muted":muted}))
    })
    .await
    .map_err(|_| MISSING)?
}
