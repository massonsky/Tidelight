// Offline desktop export. Only a native picker can set the local input path.
// One frame is outstanding at a time. FFmpeg never receives a shell command.
use base64::prelude::*;
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc, Mutex, Weak,
    },
};
use tauri::Manager;
use tempfile::TempPath;
use tidelight_core::{Analyzer, HOP};

const EXTENSIONS: &[&str] = &["wav", "flac", "mp3", "m4a", "aac", "ogg", "opus"];
const FORMAT_LIST: &str = "wav,flac,mp3,mov,mp4,m4a,3gp,3g2,mj2,aac,ogg";

type WorkerSlot = Mutex<Weak<Mutex<Workers>>>;

#[derive(Default)]
pub struct Video {
    input: Mutex<Option<PathBuf>>,
    sequence: AtomicU32,
    current: Mutex<Option<Arc<Export>>>,
}

// A worker queued by an old WebView must never address the next encoder.
// Reserve a slot before spawning, so cancellation also covers startup.
#[derive(Default)]
struct Export {
    id: u32,
    job: Mutex<Option<Job>>,
    workers: WorkerSlot,
    closed: AtomicBool,
}

impl Export {
    fn stop(&self) {
        self.closed.store(true, Ordering::Release);
        interrupt(&self.workers);
        self.job.lock().unwrap().take();
    }

    fn begin(
        &self,
        path: &Path,
        dir: &Path,
        format: &str,
        fps: u8,
        sensitivity: u8,
    ) -> Result<Value, String> {
        let mut active = self.job.lock().unwrap();
        let mut registered = self.workers.lock().unwrap();
        if self.closed.load(Ordering::Acquire) {
            return Err("Экспорт отменён".into());
        }
        if active.is_some() {
            return Err("Экспорт уже запущен".into());
        }
        let mut job = Job::start(path, dir, format, fps, sensitivity)?;
        *registered = Arc::downgrade(&job.workers);
        drop(registered);
        let frame = job.next()?.ok_or("Нет аудиоданных")?;
        *active = Some(job);
        Ok(frame)
    }

    fn frame(&self, index: u64, jpeg: &str) -> Result<Value, String> {
        let mut active = self.job.lock().unwrap();
        let job = active.as_mut().ok_or("Экспорт остановлен")?;
        job.push(index, jpeg)?;
        match job.next()? {
            Some(frame) => Ok(frame),
            None => {
                self.closed.store(true, Ordering::Release);
                active.take().unwrap().finish()
            }
        }
    }
}

impl Video {
    pub fn active(&self) -> bool {
        self.current.lock().unwrap().is_some()
    }

    fn reserve(&self) -> Result<u32, String> {
        let mut current = self.current.lock().unwrap();
        if current.is_some() {
            return Err("Экспорт уже запущен".into());
        }
        let id = self.sequence.fetch_add(1, Ordering::Relaxed);
        *current = Some(Arc::new(Export {
            id,
            ..Export::default()
        }));
        Ok(id)
    }

    fn lookup(&self, id: Option<u32>) -> Option<Arc<Export>> {
        self.current
            .lock()
            .unwrap()
            .as_ref()
            .filter(|run| id.is_none_or(|id| run.id == id))
            .cloned()
    }

    fn release(&self, run: &Arc<Export>) {
        let mut current = self.current.lock().unwrap();
        if current.as_ref().is_some_and(|c| Arc::ptr_eq(c, run)) {
            current.take();
        }
    }

    pub fn on_exit(&self) {
        if let Some(run) = self.lookup(None) {
            run.stop();
            self.release(&run);
        }
    }
}

struct Process(Child);
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn ffmpeg() -> Command {
    let mut cmd = Command::new("ffmpeg");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.args(["-nostdin", "-hide_banner", "-loglevel", "error", "-xerror"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}
fn input(cmd: &mut Command, path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || !path.is_file()
        || !path
            .extension()
            .and_then(|p| p.to_str())
            .is_some_and(|ext| EXTENSIONS.iter().any(|e| e.eq_ignore_ascii_case(ext)))
    {
        return Err("Выберите локальный аудиофайл".into());
    }
    cmd.args([
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        FORMAT_LIST,
        "-i",
    ])
    .arg(path);
    Ok(())
}

fn decoder(path: &Path) -> Result<Process, String> {
    let mut decode = ffmpeg();
    input(&mut decode, path)?;
    decode
        .args([
            "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "f32le", "pipe:1",
        ])
        .stdout(Stdio::piped());
    Ok(Process(
        decode
            .spawn()
            .map_err(|e| format!("Нужен FFmpeg в PATH · {e}"))?,
    ))
}

// Match the live 16-band, 5 Hz meter envelopes without transferring PCM
// to the WebView. Ignore the last incomplete bin, never truncate long tracks.
fn fingerprint(path: &Path) -> Result<Vec<u8>, String> {
    use std::io::{BufReader, ErrorKind};
    const MAX: usize = 10 * 60 * 5 * 16;
    let mut process = decoder(path)?;
    let mut stream = BufReader::new(process.0.stdout.take().unwrap());
    let mut dsp = Analyzer::new();
    let mut data = Vec::new();
    let mut pcm = [0; HOP * 4];
    loop {
        let mut frame = [0.0f32; 16];
        for _ in 0..12 {
            match stream.read_exact(&mut pcm) {
                Ok(()) => {}
                Err(e) if e.kind() == ErrorKind::UnexpectedEof => {
                    if !process.0.wait().map_err(|e| e.to_string())?.success() {
                        return Err("Не удалось прочитать аудиофайл".into());
                    }
                    if data.len() < 60 * 16 {
                        return Err("Выберите трек длительностью от 12 секунд".into());
                    }
                    return Ok(data);
                }
                Err(e) => return Err(e.to_string()),
            }
            if data.len() >= MAX {
                return Err("Выберите трек до 10 минут".into());
            }
            dsp.update(&pcm, 50);
            for (v, pair) in frame
                .iter_mut()
                .zip(dsp.spectrum().as_chunks::<2>().0.iter())
            {
                *v += pair[0] + pair[1];
            }
        }
        data.extend(frame.map(|v| (v * (255. / 24.)).round() as u8));
    }
}

// Keep file selection isolated from the video export job and its input.
#[tauri::command]
pub async fn reference_import(window: tauri::WebviewWindow) -> Result<Option<Value>, String> {
    main_view(&window)?;
    let Some(path) = pick(window).await? else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        let name = path
            .file_stem()
            .ok_or("Выберите аудиофайл")?
            .to_string_lossy();
        let data = fingerprint(&path)?;
        Ok(Some(
            json!({"name":name,"packed":BASE64_STANDARD.encode(data)}),
        ))
    })
    .await
    .map_err(|_| "Ошибка анализа трека")?
}

// The render job owns the pipes. Keep the process handles reachable even
// while a worker is blocked on pipe I/O or FFmpeg is flushing the container.
struct Workers {
    decoder: Process,
    encoder: Process,
    cancelled: bool,
}

fn interrupt(slot: &WorkerSlot) {
    let current = slot.lock().unwrap().upgrade();
    if let Some(current) = current {
        let mut workers = current.lock().unwrap();
        workers.cancelled = true;
        let _ = workers.decoder.0.kill();
        let _ = workers.encoder.0.kill();
    }
}

struct Job {
    workers: Arc<Mutex<Workers>>,
    audio: ChildStdout,
    images: Option<ChildStdin>,
    temp: TempPath,
    output: PathBuf,
    dsp: Analyzer,
    sensitivity: u8,
    fps: u8,
    frames: u64,
    eof: bool,
}
impl Job {
    fn start(
        path: &Path,
        dir: &Path,
        format: &str,
        fps: u8,
        sensitivity: u8,
    ) -> Result<Self, String> {
        if !matches!(fps, 30 | 60) || sensitivity > 100 {
            return Err("Некорректные параметры видео".into());
        }
        let codec: &[&str] = match format {
            "mp4" => &[
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
            ],
            "webm" => &[
                "-c:v",
                "libvpx-vp9",
                "-row-mt",
                "1",
                "-cpu-used",
                "4",
                "-crf",
                "28",
                "-b:v",
                "0",
                "-c:a",
                "libopus",
                "-b:a",
                "160k",
            ],
            _ => return Err("Выберите MP4 или WebM".into()),
        };
        let mut decoder = decoder(path)?;
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let temp = tempfile::Builder::new()
            .prefix(".Tidelight-")
            .suffix(".part")
            .tempfile_in(dir)
            .map_err(|e| e.to_string())?
            .into_temp_path();
        let output = dir.join(format!(
            "{}.{}",
            temp.file_stem()
                .unwrap()
                .to_string_lossy()
                .trim_start_matches('.'),
            format
        ));
        let mut encode = ffmpeg();
        encode.args([
            "-f",
            "image2pipe",
            "-framerate",
            &fps.to_string(),
            "-c:v",
            "mjpeg",
            "-i",
            "pipe:0",
        ]);
        input(&mut encode, path)?;
        encode
            .args([
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map_metadata",
                "-1",
                "-map_chapters",
                "-1",
                "-af",
                "asetpts=N/SR/TB",
                "-pix_fmt",
                "yuv420p",
            ])
            .args(codec)
            .args(["-f", format, "-y"])
            .arg(&temp)
            .stdin(Stdio::piped());
        let mut encoder = Process(encode.spawn().map_err(|e| e.to_string())?);
        let audio = decoder.0.stdout.take().unwrap();
        let images = encoder.0.stdin.take();
        Ok(Self {
            workers: Arc::new(Mutex::new(Workers {
                decoder,
                encoder,
                cancelled: false,
            })),
            audio,
            images,
            temp,
            output,
            dsp: Analyzer::new(),
            sensitivity,
            fps,
            frames: 0,
            eof: false,
        })
    }

    fn wait_for(&self, encoder: bool) -> Result<bool, String> {
        loop {
            {
                let mut workers = self.workers.lock().unwrap();
                if workers.cancelled {
                    return Err("Экспорт отменён".into());
                }
                let child = if encoder {
                    &mut workers.encoder
                } else {
                    &mut workers.decoder
                };
                if let Some(status) = child.0.try_wait().map_err(|e| e.to_string())? {
                    return Ok(status.success());
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
    }

    // Send both 60 Hz analysis hops for a 30 fps frame. Zero pad only the
    // very last analysis window. The output audio comes from the file itself.
    fn next(&mut self) -> Result<Option<Value>, String> {
        let mut hops = Vec::new();
        for _ in 0..60 / self.fps {
            if self.eof {
                break;
            }
            let mut pcm = [0; HOP * 4];
            let mut used = 0;
            while used < pcm.len() {
                let n = self
                    .audio
                    .read(&mut pcm[used..])
                    .map_err(|e| e.to_string())?;
                if n == 0 {
                    self.eof = true;
                    if !self.wait_for(false)? {
                        return Err("FFmpeg не смог прочитать аудиофайл".into());
                    }
                    break;
                }
                used += n;
            }
            if used == 0 {
                break;
            }
            self.dsp.update(&pcm, self.sensitivity);
            hops.push(self.dsp.frame());
        }
        if hops.is_empty() {
            return Ok(None);
        }
        Ok(Some(json!({"index":self.frames,"hops":hops})))
    }
    fn push(&mut self, index: u64, jpeg: &str) -> Result<(), String> {
        if index != self.frames || jpeg.len() > 12 * 1024 * 1024 {
            return Err("Неверный кадр".into());
        }
        let bytes = BASE64_STANDARD.decode(jpeg).map_err(|e| e.to_string())?;
        if !bytes.starts_with(&[255, 216]) || !bytes.ends_with(&[255, 217]) {
            return Err("Ожидается кадр JPEG".into());
        }
        self.images
            .as_mut()
            .unwrap()
            .write_all(&bytes)
            .map_err(|_| "FFmpeg остановлен. Проверьте кодеки и место на диске")?;
        self.frames += 1;
        Ok(())
    }
    fn finish(mut self) -> Result<Value, String> {
        self.images.take();
        if !self.wait_for(true)? {
            return Err("Ошибка FFmpeg. Проверьте кодеки и место на диске".into());
        }
        // Serialize the last cancellation check with publishing the file.
        let workers = self.workers.lock().unwrap();
        if workers.cancelled {
            return Err("Экспорт отменён".into());
        }
        self.temp
            .persist_noclobber(&self.output)
            .map_err(|e| e.to_string())?;
        Ok(json!({"file":self.output,"frames":self.frames}))
    }
}

fn main_view(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Недоступно в этом окне".into());
    }
    Ok(())
}

// GTK must use the Tauri main context. Do not start a second GTK loop.
#[cfg(target_os = "linux")]
async fn pick(window: tauri::WebviewWindow) -> Result<Option<PathBuf>, String> {
    use gtk::prelude::*;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let owner = parent.gtk_window().ok();
            gtk::glib::MainContext::default().spawn_local(async move {
                let dialog = gtk::FileChooserNative::new(
                    Some("Выберите аудиофайл"),
                    owner.as_ref(),
                    gtk::FileChooserAction::Open,
                    Some("Открыть"),
                    Some("Отмена"),
                );
                dialog.set_modal(true);
                let filter = gtk::FileFilter::new();
                filter.set_name(Some("Аудио"));
                for ext in EXTENSIONS {
                    filter.add_pattern(&format!("*.{ext}"));
                    filter.add_pattern(&format!("*.{}", ext.to_uppercase()));
                }
                dialog.add_filter(filter);
                let result = if dialog.run_future().await == gtk::ResponseType::Accept {
                    dialog.filename()
                } else {
                    None
                };
                let _ = tx.send(result);
            });
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}

#[cfg(not(target_os = "linux"))]
async fn pick(window: tauri::WebviewWindow) -> Result<Option<PathBuf>, String> {
    Ok(rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .add_filter("Аудио", EXTENSIONS)
        .pick_file()
        .await
        .map(|file| file.path().to_owned()))
}

#[tauri::command]
pub async fn video_pick(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Video>,
) -> Result<Option<String>, String> {
    main_view(&window)?;
    let Some(path) = pick(window).await? else {
        return Ok(None);
    };
    let name = path
        .file_name()
        .ok_or("Выберите аудиофайл")?
        .to_string_lossy()
        .into_owned();
    *state.input.lock().unwrap() = Some(path);
    Ok(Some(name))
}

#[tauri::command]
pub fn video_prepare(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Video>,
) -> Result<u32, String> {
    main_view(&window)?;
    state.reserve()
}

#[tauri::command]
pub async fn video_begin(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Video>,
    id: u32,
    format: String,
    fps: u8,
    sensitivity: u8,
) -> Result<Value, String> {
    main_view(&window)?;
    let path = state
        .input
        .lock()
        .unwrap()
        .clone()
        .ok_or("Выберите аудиофайл")?;
    let dir = window.path().download_dir().map_err(|e| e.to_string())?;
    let run = state.lookup(Some(id)).ok_or("Экспорт остановлен")?;
    tauri::async_runtime::spawn_blocking(move || run.begin(&path, &dir, &format, fps, sensitivity))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn video_frame(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Video>,
    id: u32,
    index: u64,
    jpeg: String,
) -> Result<Value, String> {
    main_view(&window)?;
    let run = state.lookup(Some(id)).ok_or("Экспорт остановлен")?;
    let worker = run.clone();
    let result = tauri::async_runtime::spawn_blocking(move || worker.frame(index, &jpeg))
        .await
        .map_err(|e| e.to_string())??;
    if result.get("file").is_some() {
        state.release(&run);
    }
    Ok(result)
}
#[tauri::command]
pub async fn video_cancel(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Video>,
    id: Option<u32>,
) -> Result<(), String> {
    main_view(&window)?;
    if let Some(run) = state.lookup(id) {
        let worker = run.clone();
        tauri::async_runtime::spawn_blocking(move || worker.stop())
            .await
            .map_err(|e| e.to_string())?;
        state.release(&run);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delayed_requests_cannot_take_the_next_export() {
        let state = Video::default();
        let first = state.reserve().unwrap();
        assert!(state.reserve().is_err());
        let old = state.lookup(Some(first)).unwrap();
        old.stop();
        state.release(&old);
        let next = state.reserve().unwrap();
        let new = state.lookup(Some(next)).unwrap();
        assert_ne!(first, next);
        assert!(state.lookup(Some(first)).is_none());
        // A scheduled worker retains only the obsolete export handle.
        let path = Path::new("unused");
        assert_eq!(
            old.begin(path, path, "mp4", 30, 50).unwrap_err(),
            "Экспорт отменён"
        );
        assert!(old.frame(0, "").is_err());
        old.stop();
        state.release(&old);
        assert!(Arc::ptr_eq(&state.lookup(None).unwrap(), &new));
        assert!(!new.closed.load(Ordering::Acquire));
        state.on_exit();
        assert!(!state.active());
        assert!(new.closed.load(Ordering::Acquire));
    }

    #[test]
    fn reject_remote_or_playlist_input_and_invalid_options() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("list.m3u");
        std::fs::write(&file, b"").unwrap();
        assert!(input(&mut ffmpeg(), &file).is_err());
        assert!(input(&mut ffmpeg(), Path::new("https://example.org/a.mp3")).is_err());
        assert!(Job::start(&file, dir.path(), "anything", 30, 40).is_err());
        assert!(Job::start(&file, dir.path(), "mp4", 55, 40).is_err());
    }

    // Plain digital silence for a fractional last hop, no recording required.
    #[test]
    #[ignore = "needs FFmpeg, ffprobe, x264, AAC, VP9 and Opus"]
    fn containers_and_cancellation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("тест 1.wav");
        let bytes = 2 * (HOP * 12 + 125) as u32;
        let mut wav = b"RIFF".to_vec();
        wav.extend((36 + bytes).to_le_bytes());
        wav.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        wav.extend(48000u32.to_le_bytes());
        wav.extend(96000u32.to_le_bytes());
        wav.extend(b"\x02\0\x10\0data");
        wav.extend(bytes.to_le_bytes());
        wav.resize(44 + bytes as usize, 0);
        std::fs::write(&path, wav).unwrap();
        assert!(fingerprint(&path).unwrap_err().contains("12 секунд"));
        let long = dir.path().join("long.wav");
        let mut silent = std::fs::read(&path).unwrap();
        let bytes = 2 * 48000u32 * 12 + 200;
        silent[4..8].copy_from_slice(&(36 + bytes).to_le_bytes());
        silent[40..44].copy_from_slice(&bytes.to_le_bytes());
        silent.resize(44 + bytes as usize, 0);
        std::fs::write(&long, silent).unwrap();
        assert_eq!(fingerprint(&long).unwrap(), vec![0; 60 * 16]);
        let jpeg = ffmpeg()
            .args([
                "-f",
                "lavfi",
                "-i",
                "color=c=teal:s=96x64",
                "-frames:v",
                "1",
                "-threads",
                "1",
                "-c:v",
                "mjpeg",
                "-f",
                "image2pipe",
                "pipe:1",
            ])
            .stdout(Stdio::piped())
            .output()
            .unwrap();
        assert!(jpeg.status.success());
        let data = BASE64_STANDARD.encode(jpeg.stdout);
        for (format, fps, video, audio) in [("mp4", 30, "h264", "aac"), ("webm", 60, "vp9", "opus")]
        {
            let mut job = Job::start(&path, dir.path(), format, fps, 50).unwrap();
            let mut count = 0;
            let mut hops = 0;
            while let Some(frame) = job.next().unwrap() {
                assert_eq!(frame["index"], count);
                hops += frame["hops"].as_array().unwrap().len();
                job.push(count, &data).unwrap();
                count += 1;
            }
            assert_eq!(hops, 13);
            assert_eq!(count, if fps == 30 { 7 } else { 13 });
            let file = job.output.clone();
            let result = job.finish().unwrap();
            assert_eq!(result["frames"], count);
            let probe = Command::new("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-count_frames",
                    "-show_streams",
                    "-show_format",
                    "-of",
                    "json",
                ])
                .arg(file)
                .output()
                .unwrap();
            assert!(probe.status.success());
            let info: Value = serde_json::from_slice(&probe.stdout).unwrap();
            let streams = &info["streams"];
            assert_eq!(streams[0]["codec_name"], video);
            assert_eq!(streams[0]["nb_read_frames"], count.to_string());
            assert_eq!(streams[0]["r_frame_rate"], format!("{fps}/1"));
            assert_eq!(streams[1]["codec_name"], audio);
            assert_eq!(streams[1]["sample_rate"], "48000");
            let seconds = info["format"]["duration"]
                .as_str()
                .unwrap()
                .parse::<f64>()
                .unwrap();
            assert!((seconds - 0.203).abs() < 0.045);
        }
        let mut job = Job::start(&path, dir.path(), "webm", 30, 50).unwrap();
        let temp = job.temp.to_path_buf();
        let output = job.output.clone();
        assert!(job.push(1, &data).is_err());
        assert!(job.push(0, "").is_err());
        job.push(0, &data).unwrap();
        // Hold the pipe open to keep FFmpeg waiting for the next JPEG.
        // An interrupt must work without acquiring the render job mutex.
        let pipe = job.images.take().unwrap();
        let state = Arc::new(Export::default());
        *state.workers.lock().unwrap() = Arc::downgrade(&job.workers);
        let slot = state.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        let thread = std::thread::spawn(move || {
            let _active = slot.job.lock().unwrap();
            tx.send(()).unwrap();
            assert_eq!(job.finish().unwrap_err(), "Экспорт отменён");
            tx.send(()).unwrap();
        });
        rx.recv().unwrap();
        interrupt(&state.workers);
        let stopped = rx.recv_timeout(std::time::Duration::from_secs(5));
        drop(pipe);
        thread.join().unwrap();
        stopped.unwrap();
        assert!(!temp.exists() && !output.exists() && path.exists());
    }
}

#[cfg(all(test, target_os = "linux"))]
mod recordings;
#[cfg(test)]
mod sync;
