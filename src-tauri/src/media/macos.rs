use serde_json::{json, Value};
use std::process::Command;

// Optional MediaRemote adapter covers browsers and the system Now Playing panel.
// The built-in fallback only queries running players via their scripting APIs.
pub fn sessions() -> Result<Vec<Value>, String> {
    if let Some(root) = std::env::var_os("TIDELIGHT_MEDIAREMOTE_DIR").map(std::path::PathBuf::from)
    {
        let output = Command::new("/usr/bin/perl")
            .arg(root.join("mediaremote-adapter.pl"))
            .arg(root.join("MediaRemoteAdapter.framework"))
            .args(["get", "--now"])
            .output()
            .map_err(|_| "Не удалось запустить MediaRemote")?;
        if !output.status.success() {
            return Err("Проверьте установку MediaRemote".into());
        }
        let mut data: Value =
            serde_json::from_slice(&output.stdout).map_err(|_| "Нет ответа MediaRemote")?;
        if data.is_null() {
            return Ok(vec![]);
        }
        // JavaScript numbers cannot distinguish adjacent 64-bit library IDs.
        if data["persistentID"].is_number() {
            data["persistentID"] = Value::String(data["persistentID"].to_string());
        }
        let art = data["artworkData"]
            .take()
            .as_str()
            .filter(|s| s.len() < 6_000_000)
            .map(|s| {
                format!(
                    "data:{};base64,{s}",
                    data["artworkMimeType"].as_str().unwrap_or("image/jpeg")
                )
            });
        let controls = json!({"play":supported(&data,0)||supported(&data,2),
            "pause":supported(&data,1)||supported(&data,2),"previous":supported(&data,5),
            "next":supported(&data,4),"seek":data["duration"].is_number()});
        let app = &data["bundleIdentifier"];
        return Ok(vec![
            json!({"controls":controls,"id":app,"app":app,"player":app,"playing":data["playing"],"title":data["title"],
            "artist":data["artist"],"album":data["album"],"duration":data["duration"],"position":data["elapsedTimeNow"],"rate":data["playbackRate"],
            "url":data["contentItemIdentifier"],"art":art,"metadata":data}),
        ]);
    }
    let output = Command::new("/usr/bin/osascript")
        .args(["-l", "JavaScript", "-e", include_str!("players.js")])
        .output()
        .map_err(|_| "Не удалось запустить Apple Events")?;
    serde_json::from_slice(&output.stdout)
        .map_err(|_| "Проверьте разрешение автоматизации Music и Spotify".into())
}

fn supported(data: &Value, code: i64) -> bool {
    data["supportedCommands"].as_array().is_none_or(|commands| {
        commands
            .iter()
            .any(|v| v["id"] == code && v["enabled"] == true)
    })
}

pub fn control(id: &str, key: &str, action: &str, position: Option<f64>) -> Result<(), String> {
    use super::transport;
    let row = sessions()?
        .into_iter()
        .find(|r| r["id"] == id)
        .ok_or(transport::STALE)?;
    let seconds = transport::validate(&row, key, action, position)?;
    let result = if let Some(root) =
        std::env::var_os("TIDELIGHT_MEDIAREMOTE_DIR").map(std::path::PathBuf::from)
    {
        let data = &row["metadata"];
        let mut cmd = Command::new("/usr/bin/perl");
        cmd.arg(root.join("mediaremote-adapter.pl"))
            .arg(root.join("MediaRemoteAdapter.framework"));
        if action == "seek" {
            cmd.arg("seek")
                .arg(((seconds * 1e6).round() as i64).to_string());
        } else {
            if (action == "play" && row["playing"] == true)
                || (action == "pause" && row["playing"] == false)
            {
                return Ok(());
            }
            let code = match action {
                "play" if supported(data, 0) => "0",
                "pause" if supported(data, 1) => "1",
                "play" | "pause" => "2",
                "next" => "4",
                "previous" => "5",
                _ => return Err(transport::DENIED.into()),
            };
            cmd.args(["send", code]);
        }
        cmd.output()
    } else {
        if !matches!(id, "Music" | "Spotify") {
            return Err(transport::STALE.into());
        }
        Command::new("/usr/bin/osascript")
            .args([
                "-l",
                "JavaScript",
                "-e",
                include_str!("players.js"),
                id,
                action,
                &seconds.to_string(),
                &row["metadata"]["id"].to_string(),
            ])
            .output()
    };
    if result.is_ok_and(|out| out.status.success()) {
        Ok(())
    } else {
        Err("Плеер не выполнил команду".into())
    }
}
