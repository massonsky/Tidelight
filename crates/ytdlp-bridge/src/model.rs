use serde::Deserialize;
use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("expected an allowed HTTP(S) media URL")]
    InvalidUrl,
    #[error("invalid options: {0}")]
    InvalidOptions(&'static str),
    #[error("only one track is supported")]
    PlaylistNotAllowed,
    #[error("missing executable: {0}")]
    MissingTool(&'static str),
    #[error("incompatible executable: {0}")]
    IncompatibleTool(&'static str),
    #[error("all client slots are occupied")]
    Busy,
    #[error("operation timed out")]
    Timeout,
    #[error("operation cancelled")]
    Cancelled,
    #[error("process failed ({code:?}): {diagnostic}")]
    ProcessFailed {
        code: Option<i32>,
        diagnostic: &'static str,
    },
    #[error("unexpected yt-dlp response")]
    ProtocolError,
    #[error("process output exceeds the configured safety limit")]
    OutputLimit,
    #[error("expected a single nonempty file in the job directory")]
    InvalidOutput,
    #[error("I/O error: {0:?}")]
    Io(std::io::ErrorKind),
}
impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error.kind())
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Audio {
    #[default]
    BestAvailable,
    Mp3 {
        kbps: u16,
    },
}

#[derive(Clone, Debug, Deserialize, serde::Serialize, Default)]
#[serde(default)]
pub struct FormatInfo {
    pub format_id: Option<String>,
    pub ext: Option<String>,
    pub acodec: Option<String>,
    pub vcodec: Option<String>,
    pub abr: Option<f64>,
    pub asr: Option<f64>,
    pub audio_channels: Option<f64>,
    pub filesize: Option<u64>,
    pub filesize_approx: Option<u64>,
}

#[derive(Clone, Debug, Deserialize, serde::Serialize)]
pub struct MediaInfo {
    pub id: String,
    pub title: Option<String>,
    pub track: Option<String>,
    pub artist: Option<String>,
    pub artists: Option<Vec<String>>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub release_year: Option<i32>,
    pub release_date: Option<String>,
    pub upload_date: Option<String>,
    pub genres: Option<Vec<String>>,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
    pub webpage_url: Option<String>,
    pub extractor_key: Option<String>,
    pub uploader: Option<String>,
    pub channel: Option<String>,
    pub description: Option<String>,
    pub license: Option<String>,
    pub tags: Option<Vec<String>>,
    #[serde(default, deserialize_with = "formats")]
    pub formats: Vec<FormatInfo>,
}
fn formats<'de, D: serde::Deserializer<'de>>(de: D) -> Result<Vec<FormatInfo>, D::Error> {
    Ok(Option::<Vec<FormatInfo>>::deserialize(de)?.unwrap_or_default())
}

#[derive(Debug)]
pub struct DownloadedFile {
    pub path: PathBuf,
    pub size: u64,
    pub extension: String,
    pub source_id: String,
    pub info: MediaInfo,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Stage {
    Checking,
    #[default]
    Probing,
    Downloading,
    Processing,
    Finished,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Progress {
    #[serde(skip)]
    pub stage: Stage,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub total_bytes_estimate: Option<u64>,
    pub speed: Option<f64>,
    pub eta: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToolStatus {
    Available(String),
    Missing,
    Incompatible,
    Unverified,
}

#[derive(Debug)]
pub struct Environment {
    pub yt_dlp: ToolStatus,
    pub ffmpeg: ToolStatus,
    pub ffprobe: ToolStatus,
    pub deno: ToolStatus,
    pub ejs: ToolStatus,
}
impl Environment {
    pub fn missing_for(&self, audio: Audio) -> Vec<&'static str> {
        let mut tools = vec![("yt-dlp", &self.yt_dlp)];
        if matches!(audio, Audio::Mp3 { .. }) {
            tools.extend([("ffmpeg", &self.ffmpeg), ("ffprobe", &self.ffprobe)]);
        }
        tools
            .into_iter()
            .filter_map(|(name, state)| {
                (!matches!(state, ToolStatus::Available(_))).then_some(name)
            })
            .collect()
    }
}
