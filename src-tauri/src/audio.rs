use capture_system_or_process_audio::*;
use rustfft::{num_complex::Complex32, Fft, FftPlanner};
use std::sync::atomic::{AtomicU8, Ordering};
use std::{
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
const N: usize = 2048;
const RATE: usize = 48000;
const HOP: usize = 800;
type Levels = [f32; 7];
const BANDS: usize = 32;
type Spectrum = [f32; BANDS];
type Status = (Levels, String, Spectrum);

struct Analyzer {
    fft: Arc<dyn Fft<f32>>,
    samples: Vec<f32>,
    bins: Vec<Complex32>,
    window: Vec<f32>,
    levels: Levels,
    spectrum: Spectrum,
    edges: [usize; BANDS + 1],
    baseline: f32,
    cooldown: u8,
}
impl Analyzer {
    fn new() -> Self {
        Self {
            fft: FftPlanner::new().plan_fft_forward(N),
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
    fn update(&mut self, pcm: &[u8], sensitivity: u8) -> Levels {
        self.samples.rotate_left(HOP);
        for (dst, bytes) in self.samples[N - HOP..].iter_mut().zip(pcm.chunks_exact(4)) {
            *dst = f32::from_le_bytes(bytes.try_into().unwrap()).clamp(-1., 1.);
            if !dst.is_finite() {
                *dst = 0.;
            }
        }
        for (i, v) in self.bins.iter_mut().enumerate() {
            *v = Complex32::new(self.samples[i] * self.window[i], 0.);
        }
        self.fft.process(&mut self.bins);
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
        let scale = 4f32.powf((50. - sensitivity as f32) / 50.);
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

fn apps() -> Result<Vec<CaptureTarget>, String> {
    discover_query(&DiscoveryQuery {
        include_input_devices: false,
        include_output_devices: false,
        include_processes: false,
        ..Default::default()
    })
    .map(|catalog| catalog.applications)
    .map_err(|e| format!("Ошибка поиска источников: {e:?}"))
}

#[tauri::command]
pub async fn applications() -> Result<Vec<(String, String)>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        Ok(apps()?
            .iter()
            .map(|t| {
                (
                    t.logical_id().to_owned(),
                    format!(
                        "{} · {}",
                        t.name().map(|s| s.as_ref()).unwrap_or("Приложение"),
                        t.pid().map(|n| n.to_string()).unwrap_or_default()
                    ),
                )
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn open(source: &str) -> Result<CaptureManager, String> {
    let target = if source == "system" {
        CaptureTarget::default_output(DefaultDeviceMode::Follow)
    } else {
        apps()?
            .into_iter()
            .find(|a| a.logical_id() == source)
            .ok_or("Источник исчез. Обновите список.")?
    };
    let format = Format::new(
        SampleType::F32,
        ByteOrder::Little,
        RATE as u32,
        1,
        Layout::Known(Arc::from([Channel::Mono])),
    )
    .unwrap();
    let req = request(vec![target])
        .with_mixer_config(MixerConfig {
            silence_on_idle: true,
            ..Default::default()
        })
        .with_output_converter(Some(OutputConverterConfig::new(format, DitherMode::None)));
    CaptureManager::open(req).map_err(|e| format!("Не удалось подключить звук: {e:?}"))
}

pub struct Audio {
    sensitivity: Arc<AtomicU8>,
    tx: mpsc::Sender<String>,
    status: Arc<Mutex<Status>>,
}
impl Audio {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<String>();
        let status = Arc::new(Mutex::new(([0.; 7], String::new(), [0.; BANDS])));
        let shared = status.clone();
        let sensitivity = Arc::new(AtomicU8::new(50));
        let detector = sensitivity.clone();
        std::thread::spawn(move || {
            let mut next = rx.recv();
            'sources: while let Ok(source) = next {
                *shared.lock().unwrap() = ([0.; 7], String::new(), [0.; BANDS]);
                if source.is_empty() {
                    next = rx.recv();
                    continue;
                }
                let mut stream = match open(&source) {
                    Ok(s) => s,
                    Err(e) => {
                        shared.lock().unwrap().1 = e;
                        next = rx.recv();
                        continue;
                    }
                };
                let mut dsp = Analyzer::new();
                let mut buf = [0u8; HOP * 4];
                let mut filled = 0;
                loop {
                    match rx.try_recv() {
                        Ok(id) => {
                            next = Ok(id);
                            break;
                        }
                        Err(mpsc::TryRecvError::Disconnected) => {
                            next = Err(mpsc::RecvError);
                            break;
                        }
                        _ => (),
                    }
                    match stream.read_into(
                        &mut buf[filled * 4..],
                        HOP - filled,
                        Duration::from_millis(60),
                    ) {
                        Ok(block)
                            if !matches!(
                                block.reason,
                                PartialReason::Eof
                                    | PartialReason::Failure(_)
                                    | PartialReason::Cancelled
                            ) =>
                        {
                            filled += block.frames;
                            if filled == HOP || block.frames == 0 {
                                buf[filled * 4..].fill(0);
                                let levels = dsp.update(&buf, detector.load(Ordering::Relaxed));
                                {
                                    let mut status = shared.lock().unwrap();
                                    status.0 = levels;
                                    status.2 = dsp.spectrum;
                                }
                                filled = 0;
                                if block.frames == 0 {
                                    std::thread::sleep(Duration::from_millis(10));
                                }
                            }
                        }
                        other => {
                            *shared.lock().unwrap() = (
                                [0.; 7],
                                format!("Захват завершён: {:?}", other.map(|v| v.reason)),
                                [0.; BANDS],
                            );
                            stream.stop(Stop::Abort);
                            stream.wait_cleanup(Duration::from_secs(1));
                            next = rx.recv();
                            continue 'sources;
                        }
                    }
                }
                stream.stop(Stop::Abort);
                stream.wait_cleanup(Duration::from_secs(1));
            }
        });
        Self {
            tx,
            status,
            sensitivity,
        }
    }
}

#[tauri::command]
pub fn set_sensitivity(value: u8, state: tauri::State<Audio>) {
    state.sensitivity.store(value.min(100), Ordering::Relaxed);
}
#[tauri::command]
pub fn select_source(source: String, state: tauri::State<Audio>) -> Result<(), String> {
    state.tx.send(source).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn spectrum(state: tauri::State<Audio>) -> Status {
    state.status.lock().unwrap().clone()
}

#[cfg(test)]
mod tests {
    use super::*;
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
            let detected = (0..3).any(|_| analyzer.update(&pcm, sensitivity)[6] > 0.5);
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
                a.update(&pcm, 50);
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
                pulse |= a.update(&pcm, 50)[6] > 0.5;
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
    #[test]
    #[ignore = "requires isolated playback of a 900 Hz tone"]
    fn playback() {
        let engine = Audio::new();
        let list = apps().unwrap();
        for app in &list {
            println!("{:?} {:?}", app.name(), app.pid());
        }
        for src in [
            "system".to_string(),
            list.first()
                .map(|v| v.logical_id().to_string())
                .unwrap_or_default(),
        ] {
            assert!(!src.is_empty());
            engine.tx.send(src).unwrap();
            std::thread::sleep(Duration::from_millis(1200));
            let result = engine.status.lock().unwrap().clone();
            println!("{result:?}");
            assert!(result.0[2] > 0.3);
        }
        engine.tx.send(String::new()).unwrap();
        std::thread::sleep(Duration::from_millis(500));
        assert_eq!(engine.status.lock().unwrap().0, [0.; 7]);
    }
}
