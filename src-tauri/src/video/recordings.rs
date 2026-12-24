// Exercise the desktop importer and Android float capture format together.
// Only meters and fingerprints cross the process boundary to the JS matcher.
use super::*;

#[test]
#[ignore = "requires alsa-utils recordings, FFmpeg and Node"]
fn match_recordings() {
    const CLIPS: [&str; 8] = [
        "Front_Center",
        "Front_Left",
        "Front_Right",
        "Rear_Center",
        "Rear_Left",
        "Rear_Right",
        "Side_Left",
        "Side_Right",
    ];
    let dir = tempfile::tempdir().unwrap();
    let mut cases = Vec::new();
    for (id, order) in [
        [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 4, 6],
        [2, 6, 4, 0, 7, 3, 1, 5, 0, 3, 6, 1],
        [7, 5, 3, 6, 2, 0, 4, 1, 6, 3, 0, 5],
        [4, 2, 1, 7, 6, 5, 0, 3, 2, 5, 1, 4],
        [3, 1, 4, 2, 0, 6, 7, 5, 1, 6, 0, 4],
        [6, 3, 2, 4, 7, 1, 5, 0, 4, 5, 1, 2],
    ]
    .iter()
    .enumerate()
    {
        let path = dir.path().join(format!("{id}.wav"));
        let mut join = ffmpeg();
        for &idx in order {
            join.arg("-i")
                .arg(format!("/usr/share/sounds/alsa/{}.wav", CLIPS[idx]));
        }
        assert!(join
            .args(["-filter_complex", "concat=n=12:v=0:a=1"])
            .arg(&path)
            .status()
            .unwrap()
            .success());
        let packed = BASE64_STANDARD.encode(fingerprint(&path).unwrap());
        let mut capture = decoder(&path).unwrap();
        let mut pcm = vec![];
        capture
            .0
            .stdout
            .take()
            .unwrap()
            .read_to_end(&mut pcm)
            .unwrap();
        assert!(capture.0.wait().unwrap().success());
        let mut probes = vec![];
        for (offset_ms, gain) in [
            (137, 1.),
            (2149, 0.5),
            (5251, 0.25),
            (8675, 0.7),
            (3412, 0.8),
            (7083, 0.4),
        ] {
            let mut analyzer = Analyzer::new();
            let mut meters = vec![];
            for hop in pcm[offset_ms * 48 * 4..]
                .as_chunks::<{ HOP * 4 }>()
                .0
                .iter()
                .take(421)
            {
                let (samples, _) = hop.as_chunks::<4>();
                let samples = std::array::from_fn(|i| f32::from_le_bytes(samples[i]) * gain);
                analyzer.update_mono(&samples, 50);
                meters.push(analyzer.spectrum());
            }
            assert_eq!(meters.len(), 421);
            probes.push(meters);
        }
        cases.push(
            json!({"reference":{"name":format!("Sequence {id}"),"packed":packed},"probes":probes}),
        );
    }
    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../tests/recognition-recordings.cjs"
        ))
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    serde_json::to_writer(node.stdin.take().unwrap(), &cases).unwrap();
    assert!(node.wait().unwrap().success());
}
