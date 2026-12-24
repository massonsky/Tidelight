use super::MISSING;
use serde_json::Value;
use std::process::Command;

fn pactl(args: &[&str]) -> Result<Vec<u8>, String> {
    let out = Command::new("pactl")
        .env("LC_ALL", "C")
        .args(args)
        .output()
        .map_err(|_| "Для управления звуком нужен pactl")?;
    if !out.status.success() {
        return Err(MISSING.into());
    }
    Ok(out.stdout)
}

// Chromium exposes MPRIS from its main process but opens audio from a
// utility process. Restrict traversal to the same application, never all
// processes with the same name or all children of a launcher.
fn process(pid: u32) -> Option<(u32, String)> {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    let field = |key: &str| {
        status
            .lines()
            .find_map(|line| line.strip_prefix(key))
            .map(str::trim)
    };
    Some((field("PPid:")?.parse().ok()?, field("Name:")?.to_owned()))
}

fn belongs_to(mut stream: u32, root: u32, lookup: impl Fn(u32) -> Option<(u32, String)>) -> bool {
    if stream == root {
        return true;
    }
    if root <= 1 {
        return false;
    }
    let Some((_, name)) = lookup(root) else {
        return false;
    };
    for _ in 0..8 {
        let Some((parent, child_name)) = lookup(stream) else {
            return false;
        };
        if name != child_name || parent <= 1 {
            return false;
        }
        if parent == root {
            return true;
        }
        stream = parent;
    }
    false
}

// PulseAudio and PipeWire-Pulse expose application output as sink inputs.
// Re-resolve IDs on each write because the player may have rebuilt its stream.
fn streams(list: &Value, pid: u32) -> Vec<(u64, u8, bool)> {
    let mut matches = std::collections::HashMap::new();
    list.as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let stream_pid = item["properties"]["application.process.id"]
                .as_str()?
                .parse::<u32>()
                .ok()?;
            if !*matches
                .entry(stream_pid)
                .or_insert_with(|| belongs_to(stream_pid, pid, process))
            {
                return None;
            }
            let peak = item["volume"]
                .as_object()?
                .values()
                .filter_map(|ch| ch["value"].as_u64())
                .max()?;
            Some((
                item["index"].as_u64()?,
                ((peak.min(65536) * 100 + 32768) / 65536) as u8,
                item["mute"].as_bool()?,
            ))
        })
        .collect()
}

pub fn volume(
    pid: Option<u32>,
    _app: &str,
    level: Option<u8>,
    muted: Option<bool>,
) -> Result<(u8, bool), String> {
    let pid = pid.ok_or(MISSING)?;
    let list: Value = serde_json::from_slice(&pactl(&["--format=json", "list", "sink-inputs"])?)
        .map_err(|_| MISSING)?;
    let inputs = streams(&list, pid);
    let current = inputs
        .iter()
        .map(|s| s.1)
        .max()
        .ok_or("Нет активного аудиопотока")?;
    let silent = inputs.iter().all(|s| s.2);
    for (index, _, was_muted) in inputs {
        let id = index.to_string();
        if let Some(v) = level {
            pactl(&["set-sink-input-volume", &id, &format!("{v}%")])?;
        }
        if let Some(m) = muted.filter(|m| *m != was_muted) {
            pactl(&["set-sink-input-mute", &id, if m { "1" } else { "0" }])?;
        }
    }
    Ok((level.unwrap_or(current), muted.unwrap_or(silent)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_audio_is_scoped_to_its_own_process_tree() {
        let lookup = |pid| match pid {
            20 | 30 => Some((2, "chrome".into())),
            21 => Some((20, "chrome".into())),
            22 => Some((21, "chrome".into())),
            23 => Some((20, "other-player".into())),
            31 => Some((30, "chrome".into())),
            _ => None,
        };
        assert!(belongs_to(21, 20, lookup));
        assert!(belongs_to(22, 20, lookup));
        assert!(!belongs_to(23, 20, lookup));
        assert!(!belongs_to(31, 20, lookup));
        assert!(!belongs_to(99, 20, lookup));
    }

    #[test]
    #[ignore = "requires the private PipeWire fixture in test-playback.sh"]
    fn read_live_application_volume() {
        use std::time::{Duration, Instant};
        let runtime = std::env::var("XDG_RUNTIME_DIR").unwrap();
        assert!(runtime.starts_with("/tmp/tidelight-audio."));
        assert_eq!(
            std::env::var("PULSE_SERVER").unwrap(),
            format!("unix:{runtime}/pulse/native")
        );
        assert_eq!(pactl(&["get-default-sink"]).unwrap(), b"tidelight\n");
        let pid = |key| std::env::var(key).unwrap().parse::<u32>().unwrap();
        let target = pid("TIDELIGHT_TEST_PID");
        let control = pid("TIDELIGHT_CONTROL_PID");
        assert_ne!(target, control);
        let check = |id, expected| {
            let deadline = Instant::now() + Duration::from_secs(2);
            loop {
                let actual = volume(Some(id), "", None, None).unwrap();
                if actual == expected {
                    break;
                }
                assert!(
                    Instant::now() < deadline,
                    "{id}: {actual:?} != {expected:?}"
                );
                std::thread::sleep(Duration::from_millis(40));
            }
        };
        volume(Some(control), "", Some(63), Some(false)).unwrap();
        check(control, (63, false));
        for (level, mute, expected) in [
            (Some(40), Some(false), (40, false)),
            (None, Some(true), (40, true)),
            (None, Some(false), (40, false)),
            (Some(100), None, (100, false)),
        ] {
            volume(Some(target), "", level, mute).unwrap();
            check(target, expected);
            check(control, (63, false));
        }
    }

    #[test]
    fn selects_only_the_target_process_and_reads_channel_peak() {
        let list = serde_json::json!([
            {"index":4,"mute":true,"properties":{"application.process.id":"21"},
             "volume":{"left":{"value":32768},"right":{"value":16384}}},
            {"index":5,"mute":false,"properties":{"application.process.id":"210"},
             "volume":{"mono":{"value":65536}}},
            {"index":6,"mute":false,"properties":{"application.process.id":"21"},
             "volume":{"mono":{"value":72000}}}
        ]);
        assert_eq!(streams(&list, 21), [(4, 50, true), (6, 100, false)]);
        assert!(streams(&list, 1).is_empty());
    }
}
