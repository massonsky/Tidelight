//! A beat clock in analysis hops. No wall clock or allocation on the audio path.
use crate::{HOP, RATE};

const HZ: f32 = RATE as f32 / HOP as f32;
const HISTORY: usize = 7;

#[derive(Default, Clone, Copy, Debug, PartialEq)]
pub struct Tempo {
    pub bpm: f32,
    pub phase: f32,
    pub confidence: f32,
}

impl Tempo {
    /// Project the beat onto the frame's presentation time.
    pub fn phase_after(&self, latency: std::time::Duration) -> f32 {
        (self.phase + latency.as_secs_f32() * self.bpm / 60.).fract()
    }

    pub fn next_beat_ms(&self) -> Option<f32> {
        (self.bpm > 0.).then(|| (1. - self.phase) * 60_000. / self.bpm)
    }
}

#[derive(Default)]
pub(crate) struct BeatClock {
    intervals: [u16; HISTORY],
    count: usize,
    age: Option<u16>,
    period: f32,
    agreement: f32,
}

impl BeatClock {
    pub fn tick(&mut self, onset: bool) {
        let Some(age) = self.age else {
            if onset {
                self.age = Some(0);
            }
            return;
        };
        let interval = age + 1;
        if interval > 120 {
            *self = Self::default();
            self.age = onset.then_some(0);
            return;
        }
        self.age = Some(interval);
        // Reject early retriggers and reacquire after a long gap.
        if !onset || interval < 18 {
            return;
        }
        self.age = Some(0);
        if interval > 60 && self.period == 0. {
            return;
        }
        self.intervals.rotate_right(1);
        self.intervals[0] = interval;
        self.count = (self.count + 1).min(HISTORY);
        if self.count < 3 {
            return;
        }

        // Keep the raw intervals so a sustained half-time change can replace
        // the previous tempo. Treat isolated double gaps as missing kicks.
        let mut sorted = self.intervals;
        sorted[..self.count].sort_unstable();
        let median = f32::from(sorted[self.count / 2]);
        if median > 60. {
            self.period = 0.;
            self.agreement = 0.;
            return;
        }
        let mut sum = 0.;
        let mut matches = 0;
        for &raw in &sorted[..self.count] {
            let mut d = f32::from(raw);
            if d > median * 1.75 {
                d *= 0.5;
            }
            if (d - median).abs() <= median * 0.10 {
                matches += 1;
                sum += d;
            }
        }
        self.agreement = matches as f32 / self.count.max(5) as f32;
        self.period = if matches >= 3 && matches * 2 > self.count {
            sum / matches as f32
        } else {
            0.
        };
    }

    pub fn estimate(&self) -> Tempo {
        if self.period == 0. {
            return Tempo::default();
        }
        let elapsed = f32::from(self.age.unwrap_or_default()) / self.period;
        if elapsed >= 2. {
            return Tempo::default();
        }
        Tempo {
            bpm: 60. * HZ / self.period,
            phase: elapsed.fract(),
            confidence: self.agreement * (2. - elapsed).min(1.),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn gap(clock: &mut BeatClock, n: usize) {
        for i in 1..=n {
            clock.tick(i == n);
        }
    }
    #[test]
    fn predicts_and_expires() {
        let mut c = BeatClock::default();
        c.tick(true);
        for _ in 0..6 {
            gap(&mut c, 30);
        }
        gap(&mut c, 60);
        for _ in 0..15 {
            c.tick(false);
        }
        let t = c.estimate();
        assert_eq!(t.bpm, 120.);
        assert_eq!(t.next_beat_ms(), Some(250.));
        assert_eq!(
            t.phase_after(std::time::Duration::from_millis(300)),
            1.1_f32.fract()
        );
        for _ in 0..110 {
            c.tick(false);
        }
        assert_eq!(c.estimate(), Tempo::default());
    }

    #[test]
    fn adapts_to_tempo_changes_and_ignores_retriggers() {
        let mut c = BeatClock::default();
        c.tick(true);
        for _ in 0..7 {
            gap(&mut c, 12);
            gap(&mut c, 18);
        }
        assert_eq!(c.estimate().bpm, 120.);
        for _ in 0..7 {
            gap(&mut c, 40);
        }
        assert_eq!(c.estimate().bpm, 90.);
        for _ in 0..7 {
            gap(&mut c, 20);
        }
        assert_eq!(c.estimate().bpm, 180.);
    }
}
