// Only per-application controls. Never substitute an output device for a missing stream.
use serde_json::Value;

#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod platform;
#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;

#[cfg(any(windows, test))]
mod player;
#[cfg(windows)]
mod slider;

const MISSING: &str = "Громкость приложения недоступна";

#[tauri::command]
pub async fn app_volume(
    pid: Option<u32>,
    app: String,
    level: Option<u8>,
    muted: Option<bool>,
    title: Option<String>,
    backend: Option<String>,
    generation: Option<String>,
) -> Result<Value, String> {
    if level.is_some_and(|v| v > 100) {
        return Err("Громкость должна быть от 0 до 100%".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let pid = pid.filter(|p| *p != 0);
        #[cfg(windows)]
        {
            let _ = app;
            platform::volume(
                pid,
                generation.and_then(|s| s.parse().ok()),
                title.as_deref().unwrap_or_default(),
                level,
                muted,
                backend.as_deref(),
            )
        }
        #[cfg(not(windows))]
        {
            let _ = (title, backend, generation);
            let (level, muted) = platform::volume(pid, &app, level, muted)?;
            Ok(serde_json::json!({"level":level,"muted":muted}))
        }
    })
    .await
    .map_err(|_| MISSING)?
}
