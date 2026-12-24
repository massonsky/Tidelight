// Headless regression for the real export job. Only the WebView is replaced:
// two HD JPEGs indicate whether the analyzer saw speech at each video tick.
use super::*;

fn run(cmd: &mut Command) -> Vec<u8> {
    let out = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    out.stdout
}

fn speech(path: &Path, length: &str) {
    // A non-integral frame count and a different sample rate exercise both
    // resamplers and the last partial hop. No generated or downloaded audio.
    let recording = std::env::var_os("TIDELIGHT_TEST_SPEECH")
        .unwrap_or_else(|| "/usr/share/sounds/alsa/Front_Center.wav".into());
    run(ffmpeg()
        .args(["-stream_loop", "-1", "-i"])
        .arg(recording)
        .args([
            "-t",
            length,
            "-ar",
            if path.extension().is_some_and(|e| e == "opus") {
                "48000"
            } else {
                "44100"
            },
            "-ac",
            "2",
        ])
        .arg(path));
}

fn marker(color: &str, (w, h): (u32, u32)) -> String {
    BASE64_STANDARD.encode(run(ffmpeg().args([
        "-f",
        "lavfi",
        "-i",
        &format!("color=c={color}:s={w}x{h}"),
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-c:v",
        "mjpeg",
        "-f",
        "image2pipe",
        "pipe:1",
    ])))
}

// Preserve the container time origin, including encoder delay and pre-skip.
fn samples(file: &Path) -> Vec<f32> {
    run(ffmpeg().args(["-copyts", "-i"]).arg(file).args([
        "-map",
        "0:a:0",
        "-af",
        "aresample=8000:first_pts=0",
        "-ac",
        "1",
        "-f",
        "f32le",
        "pipe:1",
    ]))
    .as_chunks::<4>()
    .0
    .iter()
    .map(|v| f32::from_le_bytes(*v))
    .collect()
}

fn lag(source: &[f32], encoded: &[f32], second: usize) -> i32 {
    const RATE: usize = 8000;
    let start = second * RATE;
    let a = &source[start..start + 2 * RATE];
    let energy = a.iter().step_by(4).map(|v| v * v).sum::<f32>();
    let mut best = (0., 0);
    // Scan ±100 ms. Decimate the dot product, keeping sample-accurate offsets.
    for shift in -800..=800i32 {
        let pos = start.checked_add_signed(shift as isize).unwrap();
        let b = &encoded[pos..pos + a.len()];
        let (mut dot, mut norm) = (0., 0.);
        for k in (0..a.len()).step_by(4) {
            dot += a[k] * b[k];
            norm += b[k] * b[k];
        }
        let score = dot / (energy * norm).sqrt();
        if score > best.0 {
            best = (score, shift);
        }
    }
    assert!(best.0 > 0.90, "weak match at {second}s: {best:?}");
    best.1
}

fn verify_video(file: &Path, fps: u8, (w, h): (u32, u32), markers: &[bool]) -> f64 {
    let probe = run(Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:frame=best_effort_timestamp_time",
            "-of",
            "json",
        ])
        .arg(file));
    let info: Value = serde_json::from_slice(&probe).unwrap();
    assert_eq!(info["streams"][0]["width"], w);
    assert_eq!(info["streams"][0]["height"], h);
    let frames = info["frames"].as_array().unwrap();
    assert_eq!(frames.len(), markers.len());
    let timestamp = |i: usize| {
        frames[i]["best_effort_timestamp_time"]
            .as_str()
            .unwrap()
            .parse::<f64>()
            .unwrap()
    };
    let first = timestamp(0);
    for i in 0..frames.len() {
        let error = timestamp(i) - first - i as f64 / fps as f64;
        assert!(error.abs() <= 0.0011, "frame {i} drifted by {error} s");
    }
    let gray = run(ffmpeg().args(["-copyts", "-i"]).arg(file).args([
        "-map",
        "0:v:0",
        "-vf",
        "crop=2:2",
        "-fps_mode",
        "passthrough",
        "-pix_fmt",
        "gray",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        "pipe:1",
    ]));
    assert_eq!(gray.len(), markers.len() * 4);
    for (i, &marker) in markers.iter().enumerate() {
        assert_eq!(gray[i * 4] > 128, marker, "incorrect visual at frame {i}");
    }
    first
}

#[test]
#[ignore = "needs ALSA speech files, FFmpeg, ffprobe, x264, AAC, VP9 and Opus"]
fn minute_of_hd_speech() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("speech.wav");
    speech(&file, "60.137");
    for (format, fps, size) in [("mp4", 30, (1920, 1080)), ("webm", 60, (1280, 720))] {
        let hops = check_export(&file, dir.path(), format, fps, size, &[1, 29, 57]);
        assert_eq!(hops, 3609);
    }
}

// Measure against the decoded sample stream used for analysis. Compressed
// sources may report an encoder priming offset in their container timestamps.
fn decoded(path: &Path) -> (usize, Vec<f32>) {
    let mut child = decoder(path).unwrap();
    let mut pcm = Vec::new();
    child
        .0
        .stdout
        .take()
        .unwrap()
        .read_to_end(&mut pcm)
        .unwrap();
    assert!(child.0.wait().unwrap().success());
    (
        pcm.len() / 4,
        pcm.as_chunks::<4>()
            .0
            .iter()
            .step_by(6)
            .map(|v| f32::from_le_bytes(*v))
            .collect(),
    )
}

fn check_export(
    file: &Path,
    dir: &Path,
    format: &str,
    fps: u8,
    size: (u32, u32),
    points: &[usize],
) -> usize {
    let (count, source) = decoded(file);
    let images = [marker("0x18354c", size), marker("0x67efe0", size)];
    let state = Video::default();
    let id = state.reserve().unwrap();
    let run = state.lookup(Some(id)).unwrap();
    let mut frame = run.begin(file, dir, format, fps, 50).unwrap();
    assert!(run.frame(1, &images[0]).is_err());
    let mut markers = Vec::new();
    let mut hops = 0;
    while frame.get("file").is_none() {
        assert_eq!(frame["index"], markers.len());
        let group = frame["hops"].as_array().unwrap();
        hops += group.len();
        let active = group.iter().any(|hop| hop[0][5].as_f64().unwrap() > 0.25);
        frame = run
            .frame(markers.len() as u64, &images[active as usize])
            .unwrap();
        markers.push(active);
    }
    assert_eq!(frame["frames"], markers.len());
    let output = PathBuf::from(frame["file"].as_str().unwrap());
    assert!(run.begin(file, dir, format, fps, 50).is_err());
    state.release(&run);
    assert!(!state.active());
    assert_eq!(hops, count.div_ceil(HOP));
    assert_eq!(markers.len(), hops.div_ceil(60 / fps as usize));
    assert!(markers.windows(2).filter(|p| p[0] != p[1]).count() > count / 48000);
    let first = verify_video(&output, fps, size, &markers);
    let encoded = samples(&output);
    let shifts: Vec<_> = points.iter().map(|s| lag(&source, &encoded, *s)).collect();
    eprintln!("{file:?} -> {format} {size:?}: {} frames, first PTS {first}s, audio lags {shifts:?} at 8 kHz, length delta {} samples",markers.len(),encoded.len() as i64-source.len() as i64);
    assert!(encoded.len().abs_diff(source.len()) <= 8000 / fps as usize);
    for &offset in &shifts {
        assert!((offset as f64 / 8000. - first).abs() < 1. / fps as f64);
        assert!(offset.abs_diff(shifts[0]) <= 8, "drift exceeds 1 ms");
    }
    hops
}

#[test]
#[ignore = "requires ALSA speech, FFmpeg with input codecs and ffprobe"]
fn supported_audio_inputs() {
    let dir = tempfile::tempdir().unwrap();
    for ext in EXTENSIONS {
        let file = dir.path().join(format!("голос 1.{ext}"));
        speech(&file, "6.137");
        for (format, fps) in [("mp4", 30), ("webm", 60)] {
            check_export(&file, dir.path(), format, fps, (160, 90), &[1, 4]);
        }
    }
}

#[test]
#[ignore = "long export with ALSA speech, FFmpeg and ffprobe"]
fn three_minute_hd_export() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("speech.flac");
    speech(&file, "180.137");
    for (format, fps, size) in [("mp4", 30, (1920, 1080)), ("webm", 60, (1280, 720))] {
        let hops = check_export(
            &file,
            dir.path(),
            format,
            fps,
            size,
            &[1, 30, 60, 90, 120, 150, 177],
        );
        assert_eq!(hops, 10809);
    }
}
