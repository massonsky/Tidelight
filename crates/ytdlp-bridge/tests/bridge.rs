use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::OnceLock,
    time::{Duration, Instant},
};
use tempfile::{tempdir, TempDir};
use ytdlp_bridge::{Audio, CancelHandle, Client, ClientBuilder, Error, Job, Stage, ToolStatus};

fn fake() -> &'static Path {
    static EXE: OnceLock<PathBuf> = OnceLock::new();
    EXE.get_or_init(|| {
        let path = std::env::current_exe().unwrap().with_file_name(format!(
            "fake-ytdlp-{}{}",
            std::process::id(),
            std::env::consts::EXE_SUFFIX
        ));
        assert!(Command::new("rustc")
            .args(["--edition=2021", "tests/fixtures/fake.rs", "-o"])
            .arg(&path)
            .status()
            .unwrap()
            .success());
        path
    })
}
fn setup() -> (TempDir, ClientBuilder) {
    let root = tempdir().unwrap();
    let builder = Client::builder()
        .yt_dlp(fake())
        .root(root.path())
        .ffmpeg_dir(root.path())
        .allowed_domains(["example.org"]);
    (root, builder)
}
fn url(case: &str) -> String {
    format!("https://example.org/{case}")
}

#[test]
fn api_contract() {
    fn shared<T: Clone + Send + Sync>() {}
    fn movable<T: Send>() {}
    shared::<Client>();
    shared::<CancelHandle>();
    movable::<Job<()>>();
    let client = Client::builder()
        .allowed_domains(["example.org"])
        .build()
        .unwrap();
    for input in [
        "--exec",
        "file:///music",
        "https://example.org.evil/test",
        "http://me@example.org/",
        "https://example.org/\n",
    ] {
        assert!(matches!(
            client.probe(input).start(),
            Err(Error::InvalidUrl)
        ));
    }
    assert!(matches!(
        client.download(url("a")).metadata(true).start(),
        Err(Error::InvalidOptions(_))
    ));
    assert!(matches!(
        client
            .download(url("a"))
            .audio(Audio::Mp3 { kbps: 0 })
            .start(),
        Err(Error::InvalidOptions(_))
    ));
}
#[test]
fn probe_and_tools() {
    let (_root, b) = setup();
    let c = b.build().unwrap();
    let report = c.check().run().unwrap();
    assert!(matches!(report.yt_dlp, ToolStatus::Available(_)));
    assert_eq!(
        report.missing_for(Audio::Mp3 { kbps: 192 }),
        ["ffmpeg", "ffprobe"]
    );
    let info = c.probe(url("track")).run().unwrap();
    assert_eq!(info.title.as_deref(), Some("Песня \"№1\""));
    assert_eq!(info.duration, None);
    assert_eq!(info.formats.len(), 1);
    assert!(matches!(
        c.download(url("a")).audio(Audio::Mp3 { kbps: 192 }).run(),
        Err(Error::MissingTool("ffmpeg"))
    ));
    for case in ["list", "multi"] {
        assert!(matches!(
            c.download(url(case)).run(),
            Err(Error::PlaylistNotAllowed)
        ));
    }
    assert!(matches!(
        c.probe(url("bad")).run(),
        Err(Error::ProtocolError)
    ));
    assert!(matches!(
        c.probe(url("long")).run(),
        Err(Error::OutputLimit)
    ));
}
#[test]
fn invalid_results_are_not_published() {
    let (root, b) = setup();
    let c = b.build().unwrap();
    let outside = root.path().join("media.opus");
    fs::write(&outside, "safe").unwrap();
    for case in [
        "empty",
        "twice",
        "outside",
        "missing",
        #[cfg(unix)]
        "symlink",
    ] {
        assert!(
            matches!(c.download(url(case)).run(), Err(Error::InvalidOutput)),
            "{case}"
        );
    }
    let err = c.download(url("fail")).run().unwrap_err();
    assert!(matches!(err, Error::ProcessFailed { code: Some(9), .. }));
    assert!(!format!("{err:?}").contains("secret"));
    assert_eq!(fs::read_to_string(outside).unwrap(), "safe");
    assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
}
#[tokio::test]
async fn progress_and_unique_files() {
    let (root, b) = setup();
    let c = b.root(root.path().join("Моя музыка")).build().unwrap();
    let a = c.download(url("progress")).start().unwrap();
    let updates = a.progress();
    let b = c.clone().download(url("spam")).start().unwrap();
    let mut seen = false;
    while let Some(p) = updates.recv().await {
        if p.stage == Stage::Downloading && p.downloaded_bytes == Some(512) {
            seen = true;
            assert_eq!(p.total_bytes, None);
        }
    }
    assert!(seen);
    let a = a.wait_async().await.unwrap();
    let b = b.wait_async().await.unwrap();
    assert_ne!(a.path, b.path);
    assert!(a.path.is_absolute());
    assert_eq!(a.size, 4);
    assert_eq!(fs::read(b.path).unwrap(), b"data");
}
fn started(root: &Path) {
    let t = Instant::now();
    while !fs::read_dir(root)
        .unwrap()
        .flatten()
        .any(|d| d.path().join("started").exists())
    {
        assert!(t.elapsed() < Duration::from_secs(8));
        std::thread::sleep(Duration::from_millis(20));
    }
}
#[test]
fn cancellation_and_drop_stop_the_tree() {
    let (root, b) = setup();
    let c = b.concurrency(1).build().unwrap();
    let job = c.download(url("hang")).start().unwrap();
    started(root.path());
    assert!(matches!(
        c.clone().probe(url("a")).start(),
        Err(Error::Busy)
    ));
    let now = Instant::now();
    job.cancel_handle().cancel();
    assert!(matches!(job.wait(), Err(Error::Cancelled)));
    assert!(now.elapsed() < Duration::from_secs(5));
    let job = c.download(url("hang")).start().unwrap();
    started(root.path());
    let updates = job.progress();
    drop(job);
    while updates.recv_blocking().is_some() {}
    assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
}
#[test]
fn deadline_includes_preflight() {
    let (root, b) = setup();
    let c = b
        .download_timeout(Duration::from_millis(200))
        .build()
        .unwrap();
    assert!(matches!(
        c.download(url("delay")).run(),
        Err(Error::Timeout)
    ));
    assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
}
