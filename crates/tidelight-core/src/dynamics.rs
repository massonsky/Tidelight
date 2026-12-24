//! Online estimates for visuals, computed from spectrum and periodicity.
//! Voice and song structure are cues, not isolated stems or ground truth.
use crate::{Spectrum, BANDS, HOP, RATE};

const SECOND: usize = RATE / HOP;
const BLOCK: usize = 2 * SECOND;

/// Stable codes shared with web/rhythm.js.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(u8)]
pub enum Section {
    #[default]
    Silence,
    Intro,
    Verse,
    Buildup,
    Drop,
    Chorus,
    Outro,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Dynamics {
    pub energy: f32,
    pub contrast: f32,
    pub voice: f32,
    pub percussion: f32,
    pub section: Section,
}

#[derive(Default)]
pub(crate) struct Tracker {
    pub cues: Dynamics,
    fast: f32,
    slow: f32,
    peak: f32,
    last: Spectrum,
    silent: usize,
    age: usize,
    hold: usize,
    previous: f32,
    rising: usize,
    signature: Spectrum,
    // Two minutes of two-second spectral summaries to find recurring hooks.
    history: [[Spectrum; 30]; 2],
    cursor: usize,
    // Distance to the matching phrase and remaining blocks before overlap.
    phrase: Option<(usize, usize)>,
}

impl Tracker {
    /// Bounded gain for the visual response only. Never change captured PCM.
    pub fn gain(&self) -> f32 {
        let target = (0.045 / self.peak.max(0.008)).sqrt().clamp(0.65, 2.4);
        let blend = (self.age.saturating_sub(SECOND / 4) as f32 / SECOND as f32).min(1.);
        1. + blend * (target - 1.)
    }

    pub fn update(&mut self, power: &[f32; 7], bins: &Spectrum, periodicity: f32, low_power: f32) {
        let rms = power[5].sqrt() / crate::N as f32;
        let active = rms > 0.0003;
        if active {
            self.silent = 0;
        } else {
            self.silent += 1;
            if self.silent >= SECOND * 2 {
                if self.age > 0 {
                    *self = Self::default();
                }
                return;
            }
        }
        self.peak = rms.max(self.peak * 0.997);
        let energy = if active {
            (rms / self.peak.max(0.006)).sqrt()
        } else {
            0.
        };
        self.fast += 0.14 * (energy - self.fast);
        self.slow += 0.008 * (energy - self.slow);
        self.cues.energy = self.fast;
        self.cues.contrast = (self.fast - self.slow).abs();

        let flux = bins
            .iter()
            .zip(self.last)
            .map(|(x, y)| (x - y).max(0.))
            .sum::<f32>();
        self.last = *bins;
        let attack = (flux * 0.16).min(1.);
        self.cues.percussion = attack.max(self.cues.percussion * 0.79);
        // Midrange alone also lights up on continuous broadband noise.
        // Gate on periodic structure and retain pitched syllables during attacks.
        let share = (power[2] + 0.35 * power[3]) / power[5].max(1e-9);
        // The smoothed detector also raises chance correlations in noise.
        // Suppress that floor while keeping full response at 0.75.
        let pitched = ((periodicity - 0.38) / (0.75 - 0.38)).clamp(0., 1.);
        let voice =
            (share * 2.).min(1.) * pitched * energy.sqrt() * (1. - 0.3 * self.cues.percussion);
        let rate = if voice > self.cues.voice { 0.45 } else { 0.20 };
        self.cues.voice += (voice - self.cues.voice) * rate;
        if self.silent >= SECOND / 2 {
            self.phrase = None;
            self.cues.section = Section::Silence;
            return;
        }
        if !active && self.age == 0 {
            return;
        }
        if self.cues.section == Section::Silence {
            self.hold = 0;
        }
        self.age += 1;
        for (x, y) in self.signature.iter_mut().zip(bins) {
            *x += y / BLOCK as f32;
        }
        self.hold = self.hold.saturating_sub(1);
        if self.age.is_multiple_of(BLOCK) {
            self.summarize();
        }
        if self.age < BLOCK * 2 {
            self.cues.section = Section::Intro;
        } else if self.hold == 0 {
            let bass = (power[0] + power[1]) / power[5].max(1e-9);
            if self.fast > self.slow + 0.23
                && self.fast > 0.64
                && bass > 0.4
                && low_power > 0.12 * power[5]
            {
                self.cues.section = Section::Drop;
                self.hold = SECOND * 2;
            } else if self.rising >= 2 {
                self.cues.section = Section::Buildup;
            } else if self.age > SECOND * 20 && self.fast < 0.25 && self.slow < 0.45 {
                self.cues.section = Section::Outro;
            } else {
                self.cues.section = Section::Verse;
            }
        }
    }

    fn distance(&self, offset: usize) -> f32 {
        let idx = (self.cursor + 60 - offset) % 60;
        self.history[idx / 30][idx % 30]
            .iter()
            .zip(&self.signature)
            .map(|(a, b)| (a - b).abs())
            .sum::<f32>()
            / BANDS as f32
    }

    fn returning_pattern(&self) -> Option<(usize, usize)> {
        // Follow a returning multi-block phrase at the same offset. Stop
        // before comparing the phrase with its own current occurrence.
        if let Some((offset, left)) = self.phrase {
            if left > 0 && self.distance(offset) < 0.045 {
                return Some((offset, left - 1));
            }
        }
        // A hook must first disappear. The nearest match rules out a
        // continuous bed or a short loop, even after the ring buffer wraps.
        let mut contrast = 0;
        let available = (self.age / BLOCK - 1).min(60);
        for mut offset in 1..=available {
            let distance = self.distance(offset);
            if distance < 0.045 {
                if offset < 6 || contrast < 2 {
                    return None;
                }
                // Align to the beginning of a sustained opening sound.
                while offset < available && self.distance(offset + 1) < 0.045 {
                    offset += 1;
                }
                return Some((offset, offset - 1));
            }
            if distance > 0.07 {
                contrast += 1;
            }
        }
        None
    }

    fn summarize(&mut self) {
        self.rising = if self.fast > self.previous + 0.065 {
            self.rising + 1
        } else {
            0
        };
        self.previous = self.fast;
        self.phrase = if self.hold == 0
            && self.age >= 8 * BLOCK
            && self.fast > 0.62
            && self.signature.iter().filter(|v| **v > 0.25).count() >= 6
        {
            self.returning_pattern()
        } else {
            None
        };
        if self.phrase.is_some() {
            self.cues.section = Section::Chorus;
            self.hold = BLOCK;
        }
        self.history[self.cursor / 30][self.cursor % 30] = self.signature;
        self.cursor = (self.cursor + 1) % 60;
        self.signature.fill(0.);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn feed(t: &mut Tracker, n: usize, band: usize, amplitude: f32, shape: f32) {
        let mut power = [0.; 7];
        power[band] = (amplitude * crate::N as f32).powi(2);
        power[5] = power[band];
        let bins = std::array::from_fn(|i| if i % 3 == 0 { shape } else { 0. });
        for _ in 0..n {
            t.update(&power, &bins, 1., power[0] + power[1]);
        }
    }

    #[test]
    fn separates_attack_sustain_and_silence() {
        let mut t = Tracker::default();
        feed(&mut t, 1, 2, 0.01, 1.);
        assert!(t.cues.percussion > 0.9);
        assert_eq!(t.gain(), 1.);
        assert_eq!(t.cues.section, Section::Intro);
        feed(&mut t, 5 * SECOND, 2, 0.01, 1.);
        assert!(t.cues.percussion < 0.01 && t.cues.voice > 0.9 && t.gain() > 1.5);
        assert_eq!(t.cues.section, Section::Verse);
        feed(&mut t, SECOND / 2, 1, 0., 0.);
        assert_eq!(t.cues.section, Section::Silence);
        feed(&mut t, SECOND * 2, 1, 0., 0.);
        assert_eq!(t.gain(), 1.);
        assert_eq!(t.cues.energy, 0.);
        feed(&mut t, SECOND, 1, 0.05, 0.2);
        assert_eq!(t.cues.section, Section::Intro);
        assert_eq!(t.cues.voice, 0.);
    }

    #[test]
    fn rising_energy_bass_return_and_repeated_signature() {
        let mut t = Tracker::default();
        feed(&mut t, BLOCK, 2, 0.1, 0.8);
        feed(&mut t, BLOCK, 2, 0.001, 0.1);
        feed(&mut t, BLOCK, 2, 0.003, 0.2);
        feed(&mut t, BLOCK, 2, 0.008, 0.3);
        assert_eq!(t.cues.section, Section::Buildup);
        feed(&mut t, SECOND / 2, 1, 0.15, 0.7);
        assert_eq!(t.cues.section, Section::Drop);
        feed(&mut t, 3 * BLOCK - SECOND / 2, 2, 0.06, 0.4);
        feed(&mut t, BLOCK, 2, 0.1, 0.8);
        assert_eq!(t.cues.section, Section::Chorus);
    }

    #[test]
    fn recurring_hook_requires_a_break_and_survives_history_wrap() {
        let mut t = Tracker::default();
        // A stationary bed and a four-second loop should never retrigger.
        for i in 0..130 {
            let shape = if i >= 64 && i % 2 == 1 { 0.35 } else { 0.75 };
            feed(&mut t, BLOCK, 2, 0.1, shape);
            assert_ne!(t.cues.section, Section::Chorus);
        }
        // A three-block hook returns after a contrasting passage.
        for shape in [1., 1., 0.55] {
            feed(&mut t, BLOCK, 2, 0.1, shape);
        }
        feed(&mut t, 6 * BLOCK, 2, 0.1, 0.1);
        for shape in [1., 1., 0.55] {
            feed(&mut t, BLOCK, 2, 0.1, shape);
            assert_eq!(t.cues.section, Section::Chorus);
        }
        feed(&mut t, BLOCK, 2, 0.1, 0.18);
        assert_eq!(t.cues.section, Section::Verse);
    }

    #[test]
    fn bass_return_requires_low_frequency_support() {
        for (share, expected) in [(0.01, Section::Verse), (0.4, Section::Drop)] {
            let mut t = Tracker::default();
            feed(&mut t, BLOCK, 2, 0.1, 0.9);
            feed(&mut t, 3 * BLOCK, 2, 0.001, 0.1);
            let total = (crate::N as f32 * 0.12).powi(2);
            for _ in 0..SECOND / 2 {
                t.update(
                    &[0., total, 0., 0., 0., total, 0.],
                    &[0.5; BANDS],
                    1.,
                    total * share,
                );
            }
            assert_eq!(t.cues.section, expected);
        }
    }
}
