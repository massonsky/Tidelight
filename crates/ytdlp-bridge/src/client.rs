use crate::{
    command,
    job::{self, Context},
    output,
    runner::{self, Mode},
    Audio, DownloadedFile, Environment, Error, Job, MediaInfo, Stage, ToolStatus,
};
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::{atomic::AtomicUsize, Arc},
    time::Duration,
};

#[derive(Clone)]
pub struct Client(Arc<Config>);
struct Config {
    root: PathBuf,
    yt_dlp: Option<PathBuf>,
    ffmpeg_dir: Option<PathBuf>,
    domains: Vec<String>,
    concurrency: usize,
    slots: Arc<AtomicUsize>,
    probe_timeout: Duration,
    download_timeout: Duration,
}
pub struct ClientBuilder(Config);
impl ClientBuilder {
    pub fn root(mut self, path: impl Into<PathBuf>) -> Self {
        self.0.root = path.into();
        self
    }
    pub fn yt_dlp(mut self, path: impl Into<PathBuf>) -> Self {
        self.0.yt_dlp = Some(path.into());
        self
    }
    pub fn ffmpeg_dir(mut self, path: impl Into<PathBuf>) -> Self {
        self.0.ffmpeg_dir = Some(path.into());
        self
    }
    /// Exact hosts only. This is not a network sandbox for redirects or CDNs.
    pub fn allowed_domains(mut self, hosts: impl IntoIterator<Item = impl Into<String>>) -> Self {
        self.0.domains = hosts.into_iter().map(Into::into).collect();
        self
    }
    pub fn concurrency(mut self, limit: usize) -> Self {
        self.0.concurrency = limit;
        self
    }
    pub fn probe_timeout(mut self, value: Duration) -> Self {
        self.0.probe_timeout = value;
        self
    }
    pub fn download_timeout(mut self, value: Duration) -> Self {
        self.0.download_timeout = value;
        self
    }
    pub fn build(mut self) -> Result<Client, Error> {
        let c = &mut self.0;
        if c.concurrency == 0
            || c.probe_timeout.is_zero()
            || c.download_timeout.is_zero()
            || c.root.as_os_str().is_empty()
        {
            return Err(Error::InvalidOptions(
                "root, concurrency and deadlines must be nonempty",
            ));
        }
        c.root = std::path::absolute(&c.root)?;
        for path in [&mut c.yt_dlp, &mut c.ffmpeg_dir].into_iter().flatten() {
            *path = std::path::absolute(&*path)?;
        }
        Ok(Client(Arc::new(self.0)))
    }
}

impl Client {
    pub fn new(root: impl Into<PathBuf>) -> Result<Self, Error> {
        Self::builder().root(root).build()
    }
    pub fn builder() -> ClientBuilder {
        ClientBuilder(Config {
            root: PathBuf::from("."),
            yt_dlp: None,
            ffmpeg_dir: None,
            domains: vec![],
            concurrency: 2,
            slots: Arc::default(),
            probe_timeout: Duration::from_secs(30),
            download_timeout: Duration::from_secs(900),
        })
    }
    pub fn check(&self) -> Request<Environment> {
        Request::new(self, None, self.0.probe_timeout, check)
    }
    pub fn probe(&self, url: impl Into<String>) -> Request<MediaInfo> {
        Request::new(self, Some(url.into()), self.0.probe_timeout, probe)
    }
    pub fn download(&self, url: impl Into<String>) -> Request<DownloadedFile> {
        Request::new(self, Some(url.into()), self.0.download_timeout, download)
    }
}

pub struct Request<T> {
    client: Client,
    url: Option<String>,
    audio: Audio,
    tags: bool,
    timeout: Duration,
    execute: fn(&Request<T>, &Context) -> Result<T, Error>,
}
impl<T: Send + 'static> Request<T> {
    fn new(
        client: &Client,
        url: Option<String>,
        timeout: Duration,
        execute: fn(&Self, &Context) -> Result<T, Error>,
    ) -> Self {
        Self {
            client: client.clone(),
            url,
            audio: Audio::default(),
            tags: false,
            timeout,
            execute,
        }
    }
    pub fn start(self) -> Result<Job<T>, Error> {
        let c = &self.client.0;
        if let Some(url) = &self.url {
            command::validate(url, &c.domains, self.audio, self.tags)?;
        }
        job::launch(c.slots.clone(), c.concurrency, self.timeout, move |ctx| {
            (self.execute)(&self, ctx)
        })
    }
    pub fn run(self) -> Result<T, Error> {
        self.start()?.wait()
    }
}
impl Request<DownloadedFile> {
    pub fn audio(mut self, profile: Audio) -> Self {
        self.audio = profile;
        self
    }
    pub fn metadata(mut self, enabled: bool) -> Self {
        self.tags = enabled;
        self
    }
}

impl Config {
    fn tool(&self, name: &'static str) -> Result<PathBuf, Error> {
        let path = match name {
            "yt-dlp" => self.yt_dlp.clone(),
            "ffmpeg" | "ffprobe" => self
                .ffmpeg_dir
                .as_ref()
                .map(|dir| dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX))),
            _ => None,
        };
        runner::tool(name, path.as_deref())
    }
    fn version(&self, name: &'static str, ctx: &Context) -> Result<String, Error> {
        let path = self.tool(name)?;
        let mut cmd = if name == "yt-dlp" {
            command::base(&path)
        } else {
            Command::new(path)
        };
        cmd.arg(if name.starts_with("ff") {
            "-version"
        } else {
            "--version"
        });
        let line = runner::run(cmd, Mode::Version, ctx, name)?;
        if name.starts_with("ff") && !line.starts_with(&format!("{name} version ")) {
            return Err(Error::IncompatibleTool(name));
        }
        Ok(line)
    }
}
fn check(req: &Request<Environment>, ctx: &Context) -> Result<Environment, Error> {
    ctx.stage(Stage::Checking);
    let inspect = |name| match req.client.0.version(name, ctx) {
        Ok(s) => Ok(ToolStatus::Available(s)),
        Err(Error::MissingTool(_)) => Ok(ToolStatus::Missing),
        Err(Error::IncompatibleTool(_) | Error::ProcessFailed { .. }) => {
            Ok(ToolStatus::Incompatible)
        }
        Err(e) => Err(e),
    };
    Ok(Environment {
        yt_dlp: inspect("yt-dlp")?,
        ffmpeg: inspect("ffmpeg")?,
        ffprobe: inspect("ffprobe")?,
        deno: inspect("deno")?,
        ejs: ToolStatus::Unverified,
    })
}

fn inspect(tool: &Path, url: &str, ctx: &Context) -> Result<MediaInfo, Error> {
    ctx.stage(Stage::Probing);
    let text = runner::run(
        command::request(tool, url, None, None),
        Mode::Probe,
        ctx,
        "yt-dlp",
    )?;
    let data: serde_json::Value = serde_json::from_str(&text).map_err(|_| Error::ProtocolError)?;
    if matches!(data["_type"].as_str(), Some("playlist" | "multi_video"))
        || data["entries"].is_array()
    {
        return Err(Error::PlaylistNotAllowed);
    }
    let info: MediaInfo = serde_json::from_value(data).map_err(|_| Error::ProtocolError)?;
    if info.id.is_empty() {
        return Err(Error::ProtocolError);
    }
    Ok(info)
}
fn probe(req: &Request<MediaInfo>, ctx: &Context) -> Result<MediaInfo, Error> {
    inspect(
        &req.client.0.tool("yt-dlp")?,
        req.url.as_deref().unwrap(),
        ctx,
    )
}
fn download(req: &Request<DownloadedFile>, ctx: &Context) -> Result<DownloadedFile, Error> {
    let c = &req.client.0;
    let yt = c.tool("yt-dlp")?;
    let url = req.url.as_deref().unwrap();
    let info = inspect(&yt, url, ctx)?;
    let ffmpeg_dir = if matches!(req.audio, Audio::Mp3 { .. }) {
        c.version("ffmpeg", ctx)?;
        c.version("ffprobe", ctx)?;
        c.ffmpeg_dir.as_deref()
    } else {
        None
    };
    ctx.check()?;
    std::fs::create_dir_all(&c.root)?;
    let root = c.root.canonicalize()?;
    let mut builder = tempfile::Builder::new();
    builder.prefix(".job-").rand_bytes(16);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o700));
    }
    let dir = builder.tempdir_in(&root)?;
    let mut cmd = command::request(&yt, url, Some((req.audio, req.tags)), ffmpeg_dir);
    cmd.current_dir(dir.path());
    ctx.stage(Stage::Downloading);
    let file = runner::run(cmd, Mode::Download, ctx, "yt-dlp")?;
    output::publish(&dir, &root, &file, info, req.audio, ctx)
}
