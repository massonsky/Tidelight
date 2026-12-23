use crate::{Audio, Error};
use std::{path::Path, process::Command};

pub(crate) fn base(tool: &Path) -> Command {
    let mut cmd = Command::new(tool);
    cmd.args([
        "--ignore-config",
        "--no-plugin-dirs",
        "--no-cache-dir",
        "--encoding",
        "utf-8",
    ]);
    cmd
}
pub(crate) fn request(
    tool: &Path,
    url: &str,
    download: Option<(Audio, bool)>,
    ffmpeg_dir: Option<&Path>,
) -> Command {
    let mut cmd = base(tool);
    cmd.args(["--no-playlist", "--playlist-items", "1"]);
    if let Some(dir) = ffmpeg_dir {
        cmd.arg("--ffmpeg-location").arg(dir);
    }
    if let Some((audio, tags)) = download {
        const PROGRESS: &str = "download:PROGRESS:%(progress.{status,downloaded_bytes,total_bytes,total_bytes_estimate,speed,eta})j";
        const PROCESS: &str = "postprocess:PROCESS:%(progress.{status})j";
        const FILE: &str = "after_move:FILE:%(.{filepath,id,title,artist,extractor_key})j";
        cmd.args(["--no-simulate", "--no-overwrites", "-o", "media.%(ext)s"])
            .args(["--newline", "--progress", "--progress-delta", "0.5"])
            .args([
                "--progress-template",
                PROGRESS,
                "--progress-template",
                PROCESS,
            ])
            .args(["--print", FILE]);
        match audio {
            Audio::BestAvailable => {
                cmd.args(["-f", "bestaudio", "--fixup", "never"]);
            }
            Audio::Mp3 { kbps } => {
                cmd.args([
                    "-f",
                    "bestaudio/best",
                    "-x",
                    "--audio-format",
                    "mp3",
                    "--audio-quality",
                ])
                .arg(format!("{kbps}K"));
                if tags {
                    cmd.arg("--embed-metadata");
                }
            }
        }
    } else {
        cmd.arg("-J");
    }
    cmd.arg("--").arg(url);
    cmd
}

pub(crate) fn validate(
    url: &str,
    domains: &[String],
    audio: Audio,
    tags: bool,
) -> Result<(), Error> {
    if url.contains('\\') || url.trim() != url || url.chars().any(char::is_control) {
        return Err(Error::InvalidUrl);
    }
    let parsed = url::Url::parse(url).map_err(|_| Error::InvalidUrl)?;
    let host = parsed.host_str().ok_or(Error::InvalidUrl)?;
    if !matches!(parsed.scheme(), "https" | "http")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || !url
            .to_ascii_lowercase()
            .starts_with(&format!("{}://", parsed.scheme()))
        || (!domains.is_empty() && !domains.iter().any(|d| host.eq_ignore_ascii_case(d)))
    {
        return Err(Error::InvalidUrl);
    }
    match audio {
        Audio::BestAvailable if tags => Err(Error::InvalidOptions("metadata requires MP3")),
        Audio::Mp3 { kbps }
            if !matches!(
                kbps,
                32 | 40 | 48 | 56 | 64 | 80 | 96 | 112 | 128 | 160 | 192 | 224 | 256 | 320
            ) =>
        {
            Err(Error::InvalidOptions("MP3 bitrate"))
        }
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn one_literal_url() {
        let url = "https://example.org/песня?q=a b&title=\"quoted\"";
        let cmd = request(
            Path::new("yt-dlp"),
            url,
            Some((Audio::Mp3 { kbps: 192 }, true)),
            None,
        );
        let args: Vec<_> = cmd.get_args().map(|s| s.to_str().unwrap()).collect();
        assert!(args.ends_with(&["192K", "--embed-metadata", "--", url]));
        assert!(args.starts_with(&["--ignore-config", "--no-plugin-dirs"]));
        assert!(args.windows(2).any(|p| p == ["-o", "media.%(ext)s"]));
        assert!(args.windows(2).any(|p| p == ["--playlist-items", "1"]));
    }
}
