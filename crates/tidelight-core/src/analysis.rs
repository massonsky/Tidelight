use crate::{dynamics, tempo, Features, Levels, Spectrum, Tempo, BANDS, HOP, N, RATE};
use rustfft::{num_complex::Complex32, Fft, FftPlanner};
use std::sync::Arc;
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
    clock: tempo::BeatClock,
    tracker: dynamics::Tracker,
}
impl Default for Analyzer {
    fn default() -> Self {
        Self::new()
    }
}
impl Analyzer {
    /// Start a gapless track without rebuilding the FFT plan and its buffers.
    pub fn reset_track(&mut self) {
        self.samples.fill(0.);
        self.levels.fill(0.);
        self.spectrum.fill(0.);
        self.baseline = 0.;
        self.cooldown = 0;
        self.clock = tempo::BeatClock::default();
        self.tracker = dynamics::Tracker::default();
    }
    pub fn tempo(&self) -> Tempo {
        self.clock.estimate()
    }
    pub fn features(&self) -> Features {
        let t = self.tempo();
        let d = self.tracker.cues;
        [
            t.bpm,
            t.phase,
            t.confidence,
            d.energy,
            d.contrast,
            d.voice,
            d.percussion,
            d.section as u8 as f32,
        ]
    }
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
            clock: tempo::BeatClock::default(),
            tracker: dynamics::Tracker::default(),
        }
    }
    pub fn levels(&self) -> Levels {
        self.levels
    }
    pub(crate) fn analyze(
        &mut self,
        samples: impl Iterator<Item = f32>,
        sensitivity: u8,
    ) -> Levels {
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
        let periodicity = if energy[5] > (0.0003 * N as f32).powi(2) {
            periodicity(&self.samples)
        } else {
            0.
        };
        // Keep the broad bass channel for the visualizer and beat clock.
        // A section change needs evidence below typical speech formants.
        let low_power = self.bins[1..=120 * N / RATE]
            .iter()
            .map(|bin| bin.norm_sqr())
            .sum();
        self.tracker
            .update(&energy, &self.spectrum, periodicity, low_power);
        let gain = self.tracker.gain();
        // Compare fast bass onset against a moving floor, with a refractory period.
        let bass = (energy[0] + energy[1]).sqrt() / N as f32;
        self.cooldown = self.cooldown.saturating_sub(1);
        // Midpoint retains the original threshold. Keep a nonzero noise floor.
        let scale = 4f32.powf((50. - sensitivity.min(100) as f32) / 50.);
        let threshold = self.baseline * (1. + 0.6 * scale) + 0.003 * scale / gain;
        if sensitivity > 0 && self.cooldown == 0 && bass > threshold {
            energy[6] = 1.;
            self.cooldown = 12;
        }
        self.clock.tick(energy[6] > 0.);
        self.baseline += (bass - self.baseline) * 0.063;
        for (i, power) in energy.iter().enumerate() {
            let amplitude = power.sqrt() / N as f32;
            let target = if i == 6 {
                *power
            } else {
                ((amplitude * gain * 90.).ln_1p() / 3.).min(1.)
            };
            let level = &mut self.levels[i];
            *level += (target - *level) * if target > *level { 0.78 } else { 0.14 };
        }
        self.levels
    }
}

/// Peak normalized autocorrelation for periods between 2 and 12.5 ms.
/// Average to 8 kHz and difference blocks three samples apart to reject DC.
/// Compare equal-length windows anchored at the newest samples.
fn periodicity(samples: &[f32]) -> f32 {
    const STRIDE: usize = RATE / 8000;
    const LONGEST: usize = 8000 / 80;
    // Difference two short averages. A single-step difference overweights
    // high-frequency noise, masking periodic vowels under background sound.
    const SMOOTH: usize = 3;
    let mut signal = [0.; N / STRIDE - SMOOTH];
    let mut history = [0.; SMOOTH];
    for (i, chunk) in samples.rchunks_exact(STRIDE).enumerate() {
        let next = chunk.iter().sum::<f32>();
        let previous = std::mem::replace(&mut history[i % SMOOTH], next);
        if i >= SMOOTH {
            signal[i - SMOOTH] = previous - next;
        }
    }
    let reference = &signal[..signal.len() - LONGEST];
    let energy = reference.iter().map(|v| v * v).sum::<f32>();
    let mut best = 0.0f32;
    for lag in 8000 / 500..=LONGEST {
        let mut dot = 0.;
        let mut delayed = 0.;
        for (&a, &b) in reference.iter().zip(&signal[lag..]) {
            dot += a * b;
            delayed += b * b;
        }
        best = best.max(2. * dot / (energy + delayed).max(1e-12));
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gapless_reset_matches_a_fresh_analyzer() {
        let mut a = Analyzer::new();
        for _ in 0..250 {
            a.update_mono(&[0.5; HOP], 50);
        }
        a.reset_track();
        let mut fresh = Analyzer::new();
        assert_eq!(a.frame(), fresh.frame());
        for _ in 0..3 {
            a.update_mono(&[0.2; HOP], 50);
            fresh.update_mono(&[0.2; HOP], 50);
            assert_eq!(a.frame(), fresh.frame());
        }
    }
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
            assert_eq!(a.features(), b.features());
        }
        assert_eq!(
            a.update_mono(&[f32::NAN; HOP], 50),
            b.update_mono(&[0.; HOP], 50)
        );
    }
    #[test]
    fn both_capture_paths_lock_to_the_same_tempo_and_reset_on_silence() {
        let (mut desktop, mut android) = (Analyzer::new(), Analyzer::new());
        for hop in 0..240 {
            // Isolated signal-analysis fixtures, never played or exported.
            let mut samples = [0.; HOP];
            if hop % 30 == 0 && hop != 150 {
                samples[..200].fill(0.2f32);
            }
            let mut bytes = [0; HOP * 4];
            for (dst, sample) in bytes.as_chunks_mut::<4>().0.iter_mut().zip(samples) {
                dst.copy_from_slice(&sample.to_le_bytes());
            }
            desktop.update(&bytes, 50);
            android.update_mono(&samples, 50);
            assert_eq!(desktop.features(), android.features());
        }
        assert_eq!(desktop.tempo().bpm, 120.);
        for _ in 0..150 {
            desktop.update_mono(&[0.; HOP], 50);
        }
        assert_eq!(desktop.features(), Features::default());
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

#[cfg(test)]
mod recorded_voice {
    use super::*;

    const SPEECH: [&str; 8] = [
        "Front_Center",
        "Front_Left",
        "Front_Right",
        "Rear_Center",
        "Rear_Left",
        "Rear_Right",
        "Side_Left",
        "Side_Right",
    ];

    // Linux CI uses the standard alsa-utils speaker-test fixtures, decoded
    // entirely in memory. This never opens a playback or capture device.
    fn recording(name: &str) -> Vec<u8> {
        let input = std::process::Command::new("ffmpeg")
            .args(["-nostdin", "-v", "error", "-i"])
            .arg(format!("/usr/share/sounds/alsa/{name}.wav"))
            .args(["-ac", "1", "-ar", &RATE.to_string(), "-f", "f32le", "-"])
            .output()
            .unwrap();
        assert!(
            input.status.success(),
            "{}",
            String::from_utf8_lossy(&input.stderr)
        );
        input.stdout
    }

    fn measure(name: &str, gain: f32) -> (f32, f32) {
        let input = recording(name);
        let mut a = Analyzer::new();
        let mut peak = 0f32;
        let mut sum = 0.;
        let (frames, _) = input.as_chunks::<{ HOP * 4 }>();
        let n = frames.len();
        assert!(n > 0);
        for frame in frames {
            let samples = frame
                .as_chunks::<4>()
                .0
                .iter()
                .map(|bytes| f32::from_le_bytes(*bytes) * gain);
            a.analyze(samples, 50);
            let voice = a.features()[5];
            assert!((0.0..=1.0).contains(&voice));
            peak = peak.max(voice);
            sum += voice;
        }
        (sum / n as f32, peak)
    }

    #[test]
    #[ignore = "requires Linux alsa-utils samples and FFmpeg"]
    fn speech_exceeds_broadband_noise() {
        for gain in [1., 0.25] {
            let (floor, noise_peak) = measure("Noise", gain);
            println!("gain={gain} Noise mean={floor:.4} peak={noise_peak:.4}");
            assert!(noise_peak < 0.1);
            for name in SPEECH {
                let (mean, peak) = measure(name, gain);
                println!("gain={gain} {name} mean={mean:.4} peak={peak:.4}");
                assert!(mean > floor + 0.05 && peak > 0.35, "{name} gain={gain}");
            }
        }
    }

    #[test]
    #[ignore = "requires Linux alsa-utils samples and FFmpeg"]
    fn speech_with_recorded_noise() {
        fn decode(name: &str) -> Vec<f32> {
            recording(name)
                .as_chunks::<4>()
                .0
                .iter()
                .map(|x| f32::from_le_bytes(*x))
                .collect()
        }
        fn rms(samples: &[f32]) -> f32 {
            (samples.iter().map(|x| x * x).sum::<f32>() / samples.len() as f32).sqrt()
        }
        let noise = decode("Noise");
        let mut scores = [[0usize; 4]; 3];
        for name in SPEECH {
            let speech = decode(name);
            let bed: Vec<_> = noise.iter().copied().cycle().take(speech.len()).collect();
            let ratio = rms(&speech) / rms(&bed);
            for (score, gain) in scores.iter_mut().zip([0., ratio / 10f32.sqrt(), ratio]) {
                let mut analyzer = Analyzer::new();
                let mut quiet = 0;
                for (clean, background) in speech
                    .as_chunks::<HOP>()
                    .0
                    .iter()
                    .zip(bed.as_chunks::<HOP>().0)
                {
                    let mixed = std::array::from_fn(|i| (clean[i] + gain * background[i]) * 0.25);
                    assert!(mixed.iter().all(|x| x.abs() < 1.));
                    analyzer.update_mono(&mixed, 50);
                    let detected = analyzer.features()[5] >= 0.5;
                    // Label from the isolated announcement only. Ignore quiet
                    // transitions and allow 150 ms for the visual cue to decay.
                    let level = rms(clean);
                    if level >= 10f32.powf(-43. / 20.) {
                        score[0] += usize::from(detected);
                        score[1] += 1;
                    }
                    quiet = if level < 10f32.powf(-55. / 20.) {
                        quiet + 1
                    } else {
                        0
                    };
                    if quiet > 9 {
                        score[2] += usize::from(detected);
                        score[3] += 1;
                    }
                }
            }
        }
        for ((label, min_percent), [hits, active, false_hits, silent]) in
            [("clean", 25), ("+10dB", 24), ("0dB", 18)]
                .into_iter()
                .zip(scores)
        {
            println!("{label} speech={hits}/{active} false={false_hits}/{silent}");
            assert!(active >= 350 && silent >= 40);
            assert!(hits * 100 >= active * min_percent, "{label}");
            assert_eq!(false_hits, 0);
        }
    }

    #[test]
    #[ignore = "requires Linux alsa-utils samples and FFmpeg"]
    fn loops_have_no_musical_transitions() {
        use crate::Section;
        let mut total = 0;
        for name in ["Noise"].into_iter().chain(SPEECH) {
            let data = recording(name);
            assert!(!data.is_empty());
            let mut analyzer = Analyzer::new();
            let mut drops = 0;
            let mut choruses = 0;
            // Preserve partial hops at loop boundaries, as in continuous capture.
            let mut stream = data.iter().copied().cycle();
            for _ in 0..36 * RATE / HOP {
                let frame = std::array::from_fn(|_| stream.next().unwrap());
                analyzer.update(&frame, 50);
                let section = analyzer.features()[7] as u8;
                drops += usize::from(section == Section::Drop as u8);
                choruses += usize::from(section == Section::Chorus as u8);
            }
            println!("{name}: drop={drops} chorus={choruses}");
            total += drops + choruses;
        }
        assert_eq!(total, 0);
    }
}
