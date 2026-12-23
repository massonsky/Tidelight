use capture_system_or_process_audio::*;
use std::sync::atomic::{AtomicU8, Ordering};
use std::{
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
use tidelight_core::{Analyzer, Levels, Spectrum, BANDS, HOP, RATE};
type Status = (Levels, String, Spectrum);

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
    tauri::async_runtime::spawn_blocking(|| {
        Ok(apps()?
            .iter()
            .map(|t| {
                serde_json::json!({
                    "id":t.logical_id(),
                    "name":t.name().map(|s|s.as_ref()).unwrap_or("Приложение"),
                    "app":t.app_id().map(|s|s.as_ref()),
                    "pid":t.pid()
                })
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
    pub fn visuals(&self) -> (Levels, Spectrum) {
        let data = self.status.lock().unwrap();
        (data.0, data.2)
    }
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
                                    status.2 = dsp.spectrum();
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
