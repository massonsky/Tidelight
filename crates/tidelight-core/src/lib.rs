//! Shared, platform-independent audio analysis. A hop is 1/60 s of mono PCM.
use rustfft::{num_complex::Complex32, Fft, FftPlanner};
use std::sync::Arc;
const N: usize = 2048;
pub const RATE: usize = 48000;
pub const HOP: usize = 800;
/// Sub-bass, bass, midrange, presence, treble, overall energy and kick onset.
pub type Levels = [f32; 7];
pub const BANDS: usize = 32;
pub type Spectrum = [f32; BANDS];

pub struct Analyzer {
    fft: Arc<dyn Fft<f32>>,
    samples: Vec<f32>,
    bins: Vec<Complex32>,
    scratch: Vec<Complex32>,
    window: Vec<f32>,
    levels: Levels,
    spectrum: Spectrum,
    edges: [usize; BANDS + 1],
    baseline: f32,
    cooldown: u8,
}
impl Default for Analyzer {
    fn default() -> Self {
        Self::new()
    }
}
impl Analyzer {
    pub fn spectrum(&self) -> Spectrum {
        self.spectrum
    }
    pub fn new() -> Self {
        let fft = FftPlanner::new().plan_fft_forward(N);
        Self {
            scratch: vec![Complex32::default(); fft.get_inplace_scratch_len()],
            fft,
            samples: vec![0.; N],
            bins: vec![Complex32::default(); N],
            window: (0..N)
                .map(|k| 0.5 - 0.5 * (std::f32::consts::TAU * k as f32 / N as f32).cos())
                .collect(),
            levels: [0.; 7],
            spectrum: [0.; BANDS],
            // One FFT bin per low band; gradually widen towards 16 kHz.
            edges: std::array::from_fn(|i| {
                let max_bin = 16_000. * N as f32 / RATE as f32;
                (i + 1).max(max_bin.powf(i as f32 / BANDS as f32).round() as usize)
            }),
            baseline: 0.,
            cooldown: 0,
        }
    }
    /// One complete desktop hop of little-endian IEEE 754 samples.
    pub fn update(&mut self, pcm: &[u8; HOP * 4], sensitivity: u8) -> Levels {
        self.analyze(
            pcm.chunks_exact(4)
                .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap())),
            sensitivity,
        )
    }

    /// One complete hop from Android AudioRecord (ENCODING_PCM_FLOAT).
    pub fn update_mono(&mut self, pcm: &[f32; HOP], sensitivity: u8) -> Levels {
        self.analyze(pcm.iter().copied(), sensitivity)
    }

    fn analyze(&mut self, samples: impl Iterator<Item = f32>, sensitivity: u8) -> Levels {
        self.samples.rotate_left(HOP);
        for (dst, sample) in self.samples[N - HOP..].iter_mut().zip(samples) {
            *dst = if sample.is_finite() {
                sample.clamp(-1., 1.)
            } else {
                0.
            };
        }
        for (i, v) in self.bins.iter_mut().enumerate() {
            *v = Complex32::new(self.samples[i] * self.window[i], 0.);
        }
        self.fft
            .process_with_scratch(&mut self.bins, &mut self.scratch);
        let mut energy = [0f32; 7];
        for (i, v) in self.bins.iter().enumerate().take(N / 2).skip(1) {
            let band = match i * RATE / N {
                0..60 => 0,
                60..250 => 1,
                250..2000 => 2,
                2000..8000 => 3,
                8000..16000 => 4,
                _ => break,
            };
            energy[band] += v.norm_sqr();
            energy[5] += v.norm_sqr();
        }
        for (level, range) in self.spectrum.iter_mut().zip(self.edges.windows(2)) {
            let power: f32 = self.bins[range[0]..range[1]]
                .iter()
                .map(|v| v.norm_sqr())
                .sum();
            // Map -72..-12 dB to the display range, suppressing the noise floor.
            let amplitude = power.sqrt() / N as f32;
            *level = ((amplitude.max(1e-6).log10() * 20. + 72.) / 60.).clamp(0., 1.);
        }
        // Compare fast bass onset against a moving floor, with a refractory period.
        let bass = (energy[0] + energy[1]).sqrt() / N as f32;
        self.cooldown = self.cooldown.saturating_sub(1);
        // Midpoint retains the original threshold. Keep a nonzero noise floor.
        let scale = 4f32.powf((50. - sensitivity.min(100) as f32) / 50.);
        let threshold = self.baseline * (1. + 0.6 * scale) + 0.003 * scale;
        if sensitivity > 0 && self.cooldown == 0 && bass > threshold {
            energy[6] = 1.;
            self.cooldown = 12;
        }
        self.baseline += (bass - self.baseline) * 0.063;
        for (i, power) in energy.iter().enumerate() {
            let amplitude = power.sqrt() / N as f32;
            let target = if i == 6 {
                *power
            } else {
                ((amplitude * 90.).ln_1p() / 3.).min(1.)
            };
            let level = &mut self.levels[i];
            *level += (target - *level) * if target > *level { 0.78 } else { 0.14 };
        }
        self.levels
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_and_android_agree_across_hops() {
        let (mut a, mut b) = (Analyzer::new(), Analyzer::new());
        for idx in 0..12 {
            let mono = std::array::from_fn(|i| ((i + idx * HOP) as f32 * 0.02).sin() * 0.7);
            let bytes: Vec<_> = mono.iter().flat_map(|v| v.to_le_bytes()).collect();
            assert_eq!(
                a.update(bytes.as_slice().try_into().unwrap(), 50),
                b.update_mono(&mono, 50)
            );
            assert_eq!(a.spectrum(), b.spectrum());
        }
        assert_eq!(
            a.update_mono(&[f32::NAN; HOP], 50),
            b.update_mono(&[0.; HOP], 50)
        );
    }
    #[test]
    fn quiet_kick_requires_higher_sensitivity() {
        let pcm: Vec<_> = (0..HOP)
            .flat_map(|i| {
                (0.008f32 * (std::f32::consts::TAU * i as f32 / 400.).sin()).to_le_bytes()
            })
            .collect();
        for (sensitivity, expected) in [(0, false), (50, false), (100, true)] {
            let mut analyzer = Analyzer::new();
            assert_eq!(analyzer.update(&[0; HOP * 4], sensitivity)[6], 0.);
            let detected = (0..3)
                .any(|_| analyzer.update(pcm.as_slice().try_into().unwrap(), sensitivity)[6] > 0.5);
            assert_eq!(detected, expected);
        }
    }
    #[test]
    fn spectrum_tracks_frequency_and_silence() {
        let mut a = Analyzer::new();
        assert!(a.edges.windows(2).all(|r| r[0] < r[1]));
        for bin in [2, 12, 45, 177, 530] {
            for b in 0..4 {
                let pcm: Vec<_> = (b * HOP..(b + 1) * HOP)
                    .flat_map(|i| {
                        (0.2 * (std::f32::consts::TAU * (i * bin) as f32 / N as f32).sin())
                            .to_le_bytes()
                    })
                    .collect();
                a.update(pcm.as_slice().try_into().unwrap(), 50);
            }
            let peak = a
                .spectrum
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(b.1))
                .unwrap()
                .0;
            assert!((a.edges[peak]..a.edges[peak + 1]).contains(&bin));
        }
        for _ in 0..3 {
            a.update(&[0; HOP * 4], 50);
        }
        assert_eq!(a.spectrum, [0.; BANDS]);
    }
    #[test]
    fn bands_and_decay() {
        for (band, hz) in [36., 120., 900., 4000., 12000.].into_iter().enumerate() {
            let mut a = Analyzer::new();
            let mut pulse = false;
            for b in 0..12 {
                let pcm: Vec<_> = (b * HOP..(b + 1) * HOP)
                    .flat_map(|i| {
                        (0.15 * (std::f32::consts::TAU * i as f32 * hz / RATE as f32).sin())
                            .to_le_bytes()
                    })
                    .collect();
                pulse |= a.update(pcm.as_slice().try_into().unwrap(), 50)[6] > 0.5;
            }
            assert!(a.levels[band] > 0.5 && a.levels[5] > 0.5);
            assert_eq!(pulse, band < 2);
            for i in 0..5 {
                if i != band {
                    assert!(a.levels[i] < a.levels[band]);
                }
            }
            for _ in 0..60 {
                a.update(&[0; HOP * 4], 50);
            }
            assert!(a.levels.iter().all(|x| *x < 0.001));
        }
    }
}
