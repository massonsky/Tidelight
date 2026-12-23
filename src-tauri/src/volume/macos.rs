use super::MISSING;
use std::{process::Command, sync::Mutex};

// Spotify exposes soundVolume but no independent mute control. Keep each
// player's last non-muted level until it is restored or changed externally.
static RESTORE: Mutex<[Option<u8>; 2]> = Mutex::new([None, None]);

pub fn volume(
    _pid: Option<u32>,
    app: &str,
    level: Option<u8>,
    muted: Option<bool>,
) -> Result<(u8, bool), String> {
    let (name, index) = match app {
        "Music" | "com.apple.Music" => ("Music", 0),
        "Spotify" | "com.spotify.client" => ("Spotify", 1),
        _ => return Err(MISSING.into()),
    };
    let mut levels = RESTORE.lock().map_err(|_| MISSING)?;
    let saved = &mut levels[index];
    let script = r#"function run(args) {
        const app=Application(args[0]);
        if (!app.running()) throw Error('Unavailable');
        const old=app.soundVolume();
        if(args[1]!=='') app.soundVolume=Number(args[1]);
        return JSON.stringify([old,app.soundVolume()]);
    }"#;
    let value = if muted == Some(true) {
        Some(0)
    } else {
        level.or_else(|| if muted == Some(false) { *saved } else { None })
    };
    let output = Command::new("/usr/bin/osascript")
        .args([
            "-l",
            "JavaScript",
            "-e",
            script,
            name,
            &value.map(|v| v.to_string()).unwrap_or_default(),
        ])
        .output()
        .map_err(|_| MISSING)?;
    let [before, after]: [u8; 2] = serde_json::from_slice(&output.stdout).map_err(|_| MISSING)?;
    if muted == Some(true) {
        *saved = Some(before);
    } else if after != 0 || muted == Some(false) {
        *saved = None;
    }
    Ok((saved.unwrap_or(after), saved.is_some()))
}
