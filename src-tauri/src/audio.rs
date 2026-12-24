use capture_system_or_process_audio::*;
use std::sync::atomic::{AtomicU8, Ordering};
use std::{
    sync::{mpsc, Arc, Mutex},
    time::{Duration, Instant},
};
use tidelight_core::{capture::LiveAnalyzer, Features, Levels, Spectrum, HOP, RATE};
type Status = (Levels, String, Spectrum, Features);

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
pub async fn applications() -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(apps()?.iter().map(application_info).collect()))
        .await
        .map_err(|e| e.to_string())?
}

fn application_info(t: &CaptureTarget) -> serde_json::Value {
    serde_json::json!({
        "id":t.logical_id(),
        "name":t.name().map(|s|s.as_ref()).unwrap_or("Приложение"),
        // Linux can derive the same app ID for unrelated clients in a shared cgroup.
        "matchName":cfg!(target_os = "linux"),
        "app":t.app_id().map(|s|s.as_ref()),
        "pid":t.pid(),
        // FILETIME exceeds JavaScript's exact integer range.
        "generation":t.process_start_time().map(|n| n.to_string())
    })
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

#[derive(Default)]
struct CaptureState {
    live: LiveAnalyzer,
    discard_hop: bool,
    error: String,
}
type StreamFrame = Arc<Mutex<CaptureState>>;

pub struct Audio {
    sensitivity: Arc<AtomicU8>,
    tx: mpsc::Sender<(String, StreamFrame)>,
    current: Arc<Mutex<StreamFrame>>,
}
impl Audio {
    fn select(&self, source: String) -> Result<(), String> {
        // A late read or error from the previous worker can only mutate its
        // old frame, even if the same application is selected again.
        let mut current = self.current.lock().unwrap();
        *current = StreamFrame::default();
        self.tx
            .send((source, current.clone()))
            .map_err(|e| e.to_string())
    }

    fn reset_track(&self) {
        let current = self.current.lock().unwrap();
        let mut state = current.lock().unwrap();
        state.live.reset_track();
        // A read may already contain samples from before the boundary.
        state.discard_hop = true;
    }

    fn snapshot(&self) -> Status {
        let source = self.current.lock().unwrap().clone();
        let mut state = source.lock().unwrap();
        let (levels, bins, features) = state.live.request(Instant::now());
        (levels, state.error.clone(), bins, features)
    }

    pub fn visual_reader(&self) -> impl Fn() -> (Levels, Spectrum, Features) + Send + 'static {
        let current = self.current.clone();
        move || {
            let source = current.lock().unwrap().clone();
            let mut data = source.lock().unwrap();
            data.live.request(Instant::now())
        }
    }

    // The overlay can reuse an active monitor's spectrum, but it must not
    // prevent sleep when every wallpaper is suspended.
    #[cfg(not(target_os = "linux"))]
    pub fn peek_visuals(&self) -> (Levels, Spectrum, Features) {
        let source = self.current.lock().unwrap().clone();
        let mut state = source.lock().unwrap();
        state
            .live
            .active(Instant::now())
            .map(|dsp| dsp.frame())
            .unwrap_or_default()
    }

    pub fn visuals(&self) -> (Levels, Spectrum, Features) {
        let data = self.snapshot();
        (data.0, data.2, data.3)
    }
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<(String, StreamFrame)>();
        let sensitivity = Arc::new(AtomicU8::new(50));
        let detector = sensitivity.clone();
        std::thread::spawn(move || {
            let mut next = rx.recv();
            'sources: while let Ok((source, shared)) = next {
                if source.is_empty() {
                    next = rx.recv();
                    continue;
                }
                let mut stream = match open(&source) {
                    Ok(s) => s,
                    Err(e) => {
                        shared.lock().unwrap().error = e;
                        next = rx.recv();
                        continue;
                    }
                };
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
                                {
                                    let mut state = shared.lock().unwrap();
                                    if state.discard_hop {
                                        state.discard_hop = false;
                                    } else if let Some(dsp) = state.live.active(Instant::now()) {
                                        dsp.update(&buf, detector.load(Ordering::Relaxed));
                                    }
                                }
                                filled = 0;
                                if block.frames == 0 {
                                    std::thread::sleep(Duration::from_millis(10));
                                }
                            }
                        }
                        other => {
                            {
                                let mut state = shared.lock().unwrap();
                                state.live.reset_track();
                                state.error =
                                    format!("Захват завершён: {:?}", other.map(|v| v.reason));
                            }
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
            current: Arc::default(),
            sensitivity,
        }
    }
}

#[tauri::command]
pub fn reset_analysis(state: tauri::State<Audio>) {
    state.reset_track();
}

#[tauri::command]
pub fn set_sensitivity(value: u8, state: tauri::State<Audio>) {
    state.sensitivity.store(value.min(100), Ordering::Relaxed);
}
#[tauri::command]
pub fn select_source(source: String, state: tauri::State<Audio>) -> Result<(), String> {
    state.select(source)
}
#[tauri::command]
pub fn spectrum(state: tauri::State<Audio>) -> Status {
    state.snapshot()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tidelight_core::BANDS;
    #[test]
    fn track_change_clears_all_readers_before_the_next_hop() {
        let (tx, rx) = mpsc::channel();
        let engine = Audio {
            tx,
            sensitivity: Arc::default(),
            current: Arc::default(),
        };
        engine.select("system".into()).unwrap();
        let (_, stream) = rx.recv().unwrap();
        let reader = engine.visual_reader();
        reader();
        {
            let mut state = stream.lock().unwrap();
            let dsp = state.live.active(Instant::now()).unwrap();
            let mut impulse = [0; HOP * 4];
            impulse[..4].copy_from_slice(&0.9_f32.to_le_bytes());
            for _ in 0..4 {
                dsp.update(&impulse, 50);
            }
        }
        assert_ne!(reader(), Default::default());
        engine.reset_track();
        assert_eq!(reader(), Default::default());
        assert_eq!(engine.snapshot(), Status::default());
        assert!(stream.lock().unwrap().discard_hop);
        engine.select("other".into()).unwrap();
        assert!(!rx.recv().unwrap().1.lock().unwrap().discard_hop);
    }

    #[test]
    fn changing_source_detaches_late_audio_and_errors() {
        let (tx, rx) = mpsc::channel();
        let engine = Audio {
            tx,
            sensitivity: Arc::default(),
            current: Arc::default(),
        };
        engine.select("system".into()).unwrap();
        let (_, old) = rx.recv().unwrap();
        let reader = engine.visual_reader();
        reader();
        assert!(old.lock().unwrap().live.active(Instant::now()).is_some());
        engine.select(String::new()).unwrap();
        engine.select("system".into()).unwrap();
        old.lock().unwrap().error = "stale".into();
        assert_eq!(reader(), Default::default());
        assert_eq!(engine.snapshot(), Status::default());
    }

    #[test]
    #[ignore = "requires the private PipeWire fixture in test-playback.sh"]
    fn playback() {
        use std::time::Instant;
        let engine = Audio::new();
        let list = apps().unwrap();
        let source = |key| {
            let pid = std::env::var(key).unwrap().parse().unwrap();
            list.iter()
                .find(|app| app.pid() == Some(pid))
                .unwrap_or_else(|| panic!("missing {key} ({pid})"))
                .logical_id()
        };
        let target = source("TIDELIGHT_TEST_PID");
        let control = source("TIDELIGHT_CONTROL_PID");
        assert_ne!(target, control);
        if let Some(path) = std::env::var_os("TIDELIGHT_TEST_CATALOG") {
            let catalog: Vec<_> = list.iter().map(application_info).collect();
            std::fs::write(path, serde_json::to_vec(&catalog).unwrap()).unwrap();
        }
        for src in ["system", control, target] {
            engine.select(src.to_string()).unwrap();
            if src == control {
                // Confirm the worker consumed frames, not just an empty initial snapshot.
                std::thread::sleep(Duration::from_millis(500));
                engine.reset_track();
                for _ in 0..20 {
                    std::thread::sleep(Duration::from_millis(50));
                    let result = engine.snapshot();
                    assert!(result.1.is_empty(), "{src}: {}", result.1);
                    assert_eq!(result.2, [0.; BANDS]);
                }
                assert!(!engine.current.lock().unwrap().lock().unwrap().discard_hop);
                continue;
            }
            let deadline = Instant::now() + Duration::from_secs(5);
            loop {
                std::thread::sleep(Duration::from_millis(50));
                let result = engine.snapshot();
                assert!(result.1.is_empty(), "{src}: {}", result.1);
                if result.0[2] > 0.3 {
                    break;
                }
                assert!(Instant::now() < deadline, "{src}: {result:?}");
            }
        }
        // The real capture keeps draining without a surface. Wake it via the
        // same reader used by OBS, without selecting or reopening the source.
        std::thread::sleep(Duration::from_millis(800));
        let reader = engine.visual_reader();
        assert_eq!(reader(), Default::default());
        let deadline = Instant::now() + Duration::from_secs(5);
        while reader().0[2] <= 0.3 {
            assert!(
                Instant::now() < deadline,
                "signal did not recover after standby"
            );
            std::thread::sleep(Duration::from_millis(50));
        }
        engine.select(String::new()).unwrap();
        std::thread::sleep(Duration::from_millis(500));
        assert_eq!(engine.snapshot(), Status::default());
    }
}
