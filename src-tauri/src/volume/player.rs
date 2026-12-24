// Discovery groups Chromium/Electron output under its root application.
// A WASAPI session may instead belong to a renderer two or more levels down.
// Check the entire path to the selected root, never a sibling by name alone.
pub(super) fn owns_stream(
    root: u32,
    started: u64,
    path: &str,
    stream: u32,
    parents: &std::collections::HashMap<u32, u32>,
    mut inspect: impl FnMut(u32) -> Option<(u64, String)>,
) -> bool {
    if stream == root {
        return true;
    }
    let mut chain = Vec::new();
    let mut pid = stream;
    while pid != root {
        if pid == 0 || chain.contains(&pid) {
            return false;
        }
        chain.push(pid);
        let Some(&parent) = parents.get(&pid) else {
            return false;
        };
        pid = parent;
    }
    let mut previous = started;
    for pid in chain.into_iter().rev() {
        let Some((time, image)) = inspect(pid) else {
            return false;
        };
        if time < previous || image != path {
            return false;
        }
        previous = time;
    }
    true
}

// Only a named, writable volume slider is eligible. A generic range may be
// a seek bar, playback speed, equalizer gain or another unrelated control.
pub(super) fn volume_label(name: &str) -> bool {
    let name = name.trim().to_lowercase();
    // Some accessible names include the live percentage, e.g. "Громкость: 40%".
    let label = name
        .strip_suffix('%')
        .and_then(|s| {
            let prefix = s.trim_end().trim_end_matches(|c: char| c.is_ascii_digit());
            (prefix.len() < s.trim_end().len()).then(|| prefix.trim_end_matches([' ', ':', ',']))
        })
        .unwrap_or(&name);
    matches!(
        label,
        "volume"
            | "player volume"
            | "volume slider"
            | "громкость"
            | "громкость плеера"
            | "уровень громкости"
            | "изменить громкость"
            | "настройка громкости"
            | "ползунок громкости"
            | "громкость воспроизведения"
            | "volume-slider"
            | "volume-control"
            | "регулятор громкости"
    )
}

pub(super) fn percent(min: f64, max: f64, value: f64) -> Option<u8> {
    if !(max - min).is_finite() || max <= min || !(min..=max).contains(&value) {
        return None;
    }
    Some(((value - min) / (max - min) * 100.).round() as u8)
}

// UI Automation providers can acknowledge SetValue before the renderer
// publishes its new value. Never retry the write or redirect it to the mixer.
pub(super) fn set_level(
    min: f64,
    max: f64,
    requested: u8,
    write: impl FnOnce(f64) -> Option<()>,
    mut read: impl FnMut() -> Option<f64>,
    mut wait: impl FnMut(u64),
) -> Option<u8> {
    if requested > 100 || percent(min, max, min).is_none() {
        return None;
    }
    let target = match requested {
        0 => min,
        100 => max,
        n => min + (max - min) * (f64::from(n) / 100.),
    };
    // A stale 40% read is not confirmation of a 41% key press. Only
    // tolerate rounding when the provider has actually moved off the old value.
    let original = read()?;
    let previous = percent(min, max, original)?;
    if original == target {
        return Some(previous);
    }
    write(target)?;
    for delay in [0, 16, 32, 64] {
        if delay != 0 {
            wait(delay);
        }
        let raw = read()?;
        let actual = percent(min, max, raw)?;
        if raw == target
            || ((1..100).contains(&requested) && actual == requested)
            || (actual != previous
                && (1..100).contains(&requested)
                && actual.abs_diff(requested) == 1)
        {
            return Some(actual);
        }
    }
    None
}

// The player's own range and WASAPI stream levels are independent.
// Preserve the whole mixer range when one app owns multiple active streams.
#[derive(Default)]
pub(super) struct MixerLevels {
    range: Option<(u8, u8)>,
    unmuted: bool,
}

impl MixerLevels {
    pub(super) fn add(&mut self, level: u8, muted: bool) {
        let (low, high) = self.range.unwrap_or((level, level));
        self.range = Some((low.min(level), high.max(level)));
        self.unmuted |= !muted;
    }

    pub(super) fn report(&self, player: Option<u8>) -> Option<serde_json::Value> {
        let (low, high) = self.range?;
        Some(serde_json::json!({
            "level":player.unwrap_or(high),
            "muted":!self.unmuted,
            "backend":if player.is_some() { "player" } else { "mixer" },
            "mixerMin":low, "mixerMax":high,
        }))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn player_and_stream_levels_are_independent() {
        let mut mixer = super::MixerLevels::default();
        assert!(mixer.report(Some(40)).is_none());
        mixer.add(35, true);
        let player = mixer.report(Some(100)).unwrap();
        assert_eq!(player["level"], 100);
        assert_eq!(player["mixerMax"], 35);
        assert_eq!(player["muted"], true);
        mixer.add(90, false);
        let player = mixer.report(Some(40)).unwrap();
        assert_eq!(player["backend"], "player");
        assert_eq!(player["level"], 40);
        assert_eq!(player["mixerMin"], 35);
        assert_eq!(player["mixerMax"], 90);
        assert_eq!(player["muted"], false);
        let fallback = mixer.report(None).unwrap();
        assert_eq!(fallback["level"], 90);
        assert_eq!(fallback["backend"], "mixer");
    }

    use super::*;

    #[test]
    fn electron_sessions_follow_only_verified_descendants() {
        let parents = [
            (11, 10),
            (12, 11),
            (13, 10),
            (14, 13),
            (15, 10),
            (16, 15),
            (17, 10),
            (18, 17),
            (21, 20),
            (22, 23),
            (23, 22),
        ]
        .into();
        let path = r"c:\music\яндекс музыка.exe";
        let belongs = |pid| {
            owns_stream(10, 100, path, pid, &parents, |child| match child {
                11 => Some((110, path.into())),
                12 => Some((120, path.into())),
                13 => Some((100, r"d:\copy\яндекс музыка.exe".into())),
                14 | 16 | 18 => Some((130, path.into())),
                15 => Some((99, path.into())),
                17 => None,
                _ => panic!("must not inspect unrelated processes"),
            })
        };
        for pid in [10, 11, 12] {
            assert!(belongs(pid));
        }
        for pid in [0, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23] {
            assert!(!belongs(pid));
        }
    }

    #[test]
    fn player_scale_uses_the_full_range_instead_of_the_current_level() {
        assert_eq!(percent(0., 1., 0.4), Some(40));
        assert_eq!(percent(0., 100., 40.), Some(40));
        assert_eq!(percent(0., 255., 255.), Some(100));
        assert_eq!(percent(0., 0., 0.), None);
        assert_eq!(percent(0., 100., f64::NAN), None);
    }

    #[test]
    fn asynchronous_player_write_is_confirmed_without_repeating_the_write() {
        for (min, max) in [(0., 1.), (0., 100.), (-60., 0.), (0., 255.)] {
            let initial = min + (max - min) * 0.4;
            let mut values = [initial, initial, max].into_iter();
            let mut delays = Vec::new();
            let actual = set_level(
                min,
                max,
                100,
                |value| {
                    assert_eq!(value, max);
                    Some(())
                },
                || values.next(),
                |delay| delays.push(delay),
            );
            assert_eq!(actual, Some(100));
            assert_eq!(delays, [16]);
        }
    }

    #[test]
    fn one_percent_steps_require_observed_movement() {
        let mut readings = [40., 40., 41.].into_iter();
        let mut waits = Vec::new();
        assert_eq!(
            set_level(
                0.,
                100.,
                41,
                |_| Some(()),
                || readings.next(),
                |ms| waits.push(ms)
            ),
            Some(41)
        );
        assert_eq!(waits, [16]);
        assert_eq!(
            set_level(0., 100., 41, |_| Some(()), || Some(40.), |_| {}),
            None
        );
        assert_eq!(
            set_level(
                0.,
                100.,
                40,
                |_| unreachable!(),
                || Some(40.),
                |_| unreachable!()
            ),
            Some(40)
        );
        let mut endpoint = [99.8, 99.8, 100.].into_iter();
        assert_eq!(
            set_level(
                0.,
                100.,
                100,
                |n| {
                    assert_eq!(n, 100.);
                    Some(())
                },
                || endpoint.next(),
                |ms| assert_eq!(ms, 16)
            ),
            Some(100)
        );
        assert_eq!(endpoint.next(), None);
        let mut rounded = [40., 69.].into_iter();
        assert_eq!(
            set_level(
                0.,
                100.,
                70,
                |_| Some(()),
                || rounded.next(),
                |_| unreachable!()
            ),
            Some(69)
        );
    }

    #[test]
    fn unconfirmed_or_invalid_player_writes_fail_closed() {
        let mut delays = Vec::new();
        assert_eq!(
            set_level(
                0.,
                1.,
                100,
                |_| Some(()),
                || Some(0.4),
                |ms| delays.push(ms)
            ),
            None
        );
        assert_eq!(delays, [16, 32, 64]);
        assert_eq!(
            set_level(0., 1., 100, |_| None, || Some(0.4), |_| unreachable!()),
            None
        );
        assert_eq!(
            set_level(
                -f64::MAX,
                f64::MAX,
                50,
                |_| unreachable!(),
                || unreachable!(),
                |_| unreachable!()
            ),
            None
        );
    }

    #[test]
    fn only_recognizes_a_player_volume_control() {
        assert!(volume_label(" ГРОМКОСТЬ "));
        assert!(volume_label("Volume"));
        assert!(volume_label("Громкость: 40%"));
        assert!(volume_label("Уровень громкости, 100%"));
        for label in [
            "",
            "Seek",
            "Microphone volume",
            "Громкость микрофона",
            "Master Volume",
        ] {
            assert!(!volume_label(label));
        }
    }
}
