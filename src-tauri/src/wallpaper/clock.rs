// A single monotonic transport per virtual desktop. It integrates speed once
// even if monitors run at different refresh rates or one renderer is hidden.
use serde_json::{json, Value};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tidelight_core::{Features, Levels, Section};

// All panorama tiles sample one decision. A newly visible tile can reconstruct
// the in-flight blend without having observed the preceding beat or section.
#[derive(Default)]
struct Director {
    from: u8,
    to: u8,
    pending: u8,
    held: f64,
    age: f64,
    waiting: f64,
    phase: Option<f32>,
    elapsed: f64,
    duration: f64,
    kick: f64,
}

impl Director {
    fn update(&mut self, f: &Features, kick: f32, dt: f64, interval: f64) {
        let next = (f[7] as u8).min(Section::Outro as u8);
        let phase = (f[2] >= 0.6 && f[0] > 0.).then_some(f[1]);
        let beat = self.phase.zip(phase).is_some_and(|(a, b)| a - b > 0.5);
        self.phase = phase;
        self.kick += (f64::from(kick) - self.kick) * (1. - (-dt * 7.).exp());
        if self.duration == 0. {
            self.from = next;
            self.to = next;
            self.duration = 1.;
            self.elapsed = 1.;
        }
        // Mirror the minimum hold, classifier debounce and beat gate in cinematic.js.
        self.age += dt;
        if self.pending != next {
            self.pending = next;
            self.held = 0.;
            self.waiting = 0.;
        }
        self.held += dt;
        self.elapsed = (self.elapsed + dt).min(self.duration);
        let stable = if next == Section::Silence as u8 {
            3.
        } else {
            1.25
        };
        let hold = if self.to == Section::Silence as u8 {
            3.
        } else {
            interval
        };
        let ready = next != self.to && self.age >= hold && self.held >= stable;
        self.waiting = if ready { self.waiting + dt } else { 0. };
        let period = 60. / f64::from(f[0].max(1.));
        if ready && (beat || phase.is_none() || self.waiting >= period.min(1.5)) {
            self.from = self.to;
            self.to = next;
            self.elapsed = 0.;
            self.age = 0.;
            self.waiting = 0.;
            self.duration = if phase.is_some() {
                (4. * period).clamp(1.6, 3.)
            } else {
                2.4
            };
        }
    }

    fn snapshot(&self, paused: bool) -> Value {
        json!({"from": self.from, "to": self.to, "elapsed": self.elapsed,
            "duration": self.duration, "kick": self.kick, "paused": paused})
    }
}

#[derive(Default)]
pub struct Clock {
    last: Option<Instant>,
    director: Option<Director>,
    revision: u64,
    seconds: f64,
    color: f64,
    angle: f64,
    record: f64,
    step: f64,
    turn: f64,
    kick: bool,
    quiet: f64,
    idle: f64,
    previous_phase: Option<f32>,
    section: u8,
    beats: u8,
    phrase: f64,
    scene: u8,
}

impl Clock {
    pub fn snapshot(&mut self, scene: &Value, levels: &Levels, features: &Features) -> Value {
        let now = Instant::now();
        let dt = self
            .last
            .replace(now)
            .map_or(0., |last| now.duration_since(last).as_secs_f64().min(0.25));
        let mut values = self.advance(scene, levels, features, dt);
        values["at"] = json!(SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis());
        values
    }
    fn advance(&mut self, s: &Value, l: &Levels, f: &Features, dt: f64) -> Value {
        let paused = s["paused"] == true;
        let revision = s["direction"]["revision"].as_u64().unwrap_or(0);
        if revision != self.revision {
            self.revision = revision;
            self.director = None;
            self.previous_phase = None;
            self.phrase = 0.;
            self.beats = 0;
            self.section = 0;
        }
        if s["cinematic"] != true {
            self.director = None;
        } else if !paused && (self.director.is_some() || f[7] > 0.) {
            let interval = match s["direction"]["interval"].as_u64() {
                Some(8) => 8.,
                Some(32) => 32.,
                _ => 16.,
            };
            self.director
                .get_or_insert_with(Director::default)
                .update(f, l[6], dt, interval);
        }
        let auto = s["scene"] == 11;
        if !auto || self.scene == 0 {
            self.scene = if auto { 1 } else { 0 };
            self.beats = 0;
            self.phrase = 0.;
        }
        let mut speed = 0.;
        let mut color_rate = 0.;
        let mut rpm = 0.;
        let mut angular = 0.;
        if s["paused"] != true {
            self.quiet = if l[5] < 0.02 { self.quiet + dt } else { 0. };
            self.idle += ((self.quiet > 2.) as u8 as f64 - self.idle) * (1. - (-dt * 0.8).exp());
            let factor = |id: &str, span: f64, base: f64| {
                let r = &s["routes"][id];
                let signal = match r["source"].as_str().unwrap_or_default() {
                    "sub" => l[0],
                    "bass" => l[1],
                    "mid" => l[2],
                    "presence" => l[3],
                    "high" => l[4],
                    "energy" => l[5],
                    "beat" => l[6],
                    "voice" => f[5],
                    "percussion" => f[6],
                    "contrast" => f[4],
                    _ => 0.,
                };
                (base + f64::from(signal) * r["amount"].as_f64().unwrap_or_default() * span / 100.)
                    .clamp(0., span)
            };
            let rate = factor("speed", 3., s["tuning"]["speed"].as_f64().unwrap_or(1.));
            let smooth = factor("smooth", 1., s["tuning"]["smooth"].as_f64().unwrap_or(0.5));
            let velocity = f64::from(0.33 + 0.35 * l[2] + 0.28 * l[5] + 1.4 * l[6] + 0.12 * f[5])
                * (1. - self.idle * 0.78);
            speed = velocity * rate;
            color_rate = velocity / 10_f64.powf(smooth - 0.5);
            angular = factor(
                "rotation",
                2.5,
                s["appearance"]["rotation"].as_f64().unwrap_or(100.) / 100.,
            ) * f64::from(0.85 + 0.55 * l[1]);
            self.seconds += dt * speed;
            self.color += dt * color_rate;
            self.angle += dt * angular;
            rpm = rate * std::f64::consts::PI * 10. / 9.;
            self.record += dt * rpm;
            if l[6] < 0.24 {
                self.kick = false;
            }
            if l[6] > 0.44 && !self.kick {
                self.kick = true;
                if s["mode"] == 1 {
                    self.step += 0.153;
                }
            }
            self.turn += (self.step - self.turn)
                * (1. - (-dt / (0.065 * 10_f64.powf(2. * smooth - 1.))).exp());
            if auto {
                let section = f[7] as u8;
                let phase = (f[2] >= 0.6 && f[0] > 0.).then_some(f[1]);
                if section == 0 {
                    self.beats = 0;
                    self.phrase = 0.;
                } else {
                    self.phrase += dt;
                    if self
                        .previous_phase
                        .zip(phase)
                        .is_some_and(|(a, b)| a - b > 0.5)
                    {
                        self.beats += 1;
                    }
                    if self.beats >= 32
                        || (phase.is_none() && self.phrase >= 18.)
                        || (section == 4 && self.section != 4 && self.phrase > 2.)
                        || (section == 5 && self.section != 5 && self.beats >= 8)
                    {
                        self.scene = self.scene % 10 + 1;
                        self.phrase = 0.;
                        self.beats = 0;
                    }
                }
                self.previous_phase = phase;
                self.section = section;
            }
        }
        let mut snapshot = json!({"seconds":self.seconds,"speed":speed,"color":self.color,"colorRate":color_rate,
            "record":self.record,"rpm":rpm,"angle":self.angle,"angular":angular,"turn":self.turn,"auto":self.scene});
        if let Some(director) = &self.director {
            snapshot["cue"] = director.snapshot(paused);
        }
        snapshot
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn panorama_clock_uses_one_phase_and_freezes_on_pause() {
        let mut clock = Clock::default();
        let mut scene = json!({"scene":11,"tuning":{"speed":1.0},"routes":{"speed":{"source":"bass","amount":50}}});
        let mut levels = [0.; 7];
        levels[1] = 1.;
        let mut f = [0.; 8];
        f[7] = 2.;
        let start = clock.advance(&scene, &levels, &f, 1.);
        assert!((start["seconds"].as_f64().unwrap() - 0.825).abs() < 0.001);
        scene["paused"] = json!(true);
        let frozen = clock.advance(&scene, &levels, &f, 10.);
        assert_eq!(start["seconds"], frozen["seconds"]);
        assert_eq!(frozen["speed"], 0.);
        scene["paused"] = json!(false);
        clock.advance(&scene, &levels, &f, 2.);
        f[7] = 4.;
        assert_eq!(clock.advance(&scene, &levels, &f, 0.1)["auto"], 2);
    }

    #[test]
    fn track_boundary_resets_cues_without_rewinding_the_wallpaper() {
        let mut clock = Clock::default();
        let mut scene = json!({"cinematic":true,"direction":{"interval":32,"revision":0}});
        let levels = [0.; 7];
        let mut features = [0.; 8];
        features[7] = 5.;
        clock.advance(&scene, &levels, &features, 1.);
        features[7] = 1.;
        assert_eq!(
            clock.advance(&scene, &levels, &features, 2.)["cue"]["to"],
            5
        );
        let time = clock.seconds;
        scene["direction"]["revision"] = json!(1);
        assert_eq!(
            clock.advance(&scene, &levels, &features, 0.1)["cue"]["to"],
            1
        );
        assert!(clock.seconds > time);
        features[7] = 4.;
        assert_eq!(
            clock.advance(&scene, &levels, &features, 2.)["cue"]["to"],
            1
        );
    }

    #[test]
    fn silence_does_not_hide_resumed_music_for_a_full_interval() {
        let mut director = Director::default();
        let mut features = [0.; 8];
        for (section, dt, expected) in [
            (2, 0., 2),
            (0, 33., 0),
            (4, 0.5, 0),
            (0, 3., 0),
            (3, 1., 0),
            (3, 0.3, 3),
            (4, 12., 3),
        ] {
            features[7] = section as f32;
            director.update(&features, 0., dt, 32.);
            assert_eq!(director.to, expected);
        }
    }

    #[test]
    fn panorama_cue_rejects_flicker_waits_for_beat_and_freezes() {
        let mut clock = Clock::default();
        let mut scene = json!({"cinematic":true});
        let levels = [0.; 7];
        let mut f = [120., 0.1, 1., 0., 0., 0., 0., 2.];
        let start = clock.advance(&scene, &levels, &f, 0.);
        assert_eq!(start["cue"]["to"], 2);
        f[7] = 0.;
        clock.advance(&scene, &levels, &f, 0.1);
        assert_eq!(clock.advance(&scene, &levels, &f, 0.9)["cue"]["to"], 2);
        f[7] = 4.;
        assert_eq!(clock.advance(&scene, &levels, &f, 1.5)["cue"]["to"], 2);
        f[7] = 3.;
        clock.advance(&scene, &levels, &f, 13.1);
        f[1] = 0.95;
        assert_eq!(clock.advance(&scene, &levels, &f, 0.4)["cue"]["to"], 2);
        f[1] = 0.05;
        let cue = &clock.advance(&scene, &levels, &f, 0.05)["cue"];
        assert_eq!(cue["from"], 2);
        assert_eq!(cue["to"], 3);
        assert_eq!(cue["duration"], 2.);
        let partial = clock.advance(&scene, &levels, &f, 0.4);
        scene["paused"] = json!(true);
        f[7] = 4.;
        let frozen = clock.advance(&scene, &levels, &f, 5.);
        assert_eq!(frozen["cue"]["elapsed"], partial["cue"]["elapsed"]);
        assert_eq!(frozen["cue"]["paused"], true);
        scene["paused"] = json!(false);
        scene["direction"] = json!({"interval":8});
        assert_eq!(clock.advance(&scene, &levels, &f, 7.5)["cue"]["to"], 3);
        f[1] = 0.99;
        clock.advance(&scene, &levels, &f, 0.1);
        f[1] = 0.01;
        let drop = clock.advance(&scene, &levels, &f, 0.05);
        assert_eq!(drop["cue"]["from"], 3);
        assert_eq!(drop["cue"]["to"], 4);
        scene["cinematic"] = json!(false);
        assert!(clock.advance(&scene, &levels, &f, 0.1).get("cue").is_none());
    }
}
