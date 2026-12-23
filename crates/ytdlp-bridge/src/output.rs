use crate::{job::Context, Audio, DownloadedFile, Error, MediaInfo};
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tempfile::TempDir;

#[derive(Deserialize)]
struct Record {
    filepath: PathBuf,
    id: String,
}

pub(crate) fn publish(
    dir: &TempDir,
    root: &Path,
    json: &str,
    info: MediaInfo,
    audio: Audio,
    ctx: &Context,
) -> Result<DownloadedFile, Error> {
    let record: Record = serde_json::from_str(json).map_err(|_| Error::ProtocolError)?;
    if record.id != info.id {
        return Err(Error::InvalidOutput);
    }
    let raw = record.filepath;
    let ext = raw
        .extension()
        .and_then(|s| s.to_str())
        .filter(|s| s.len() <= 12 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
        .ok_or(Error::InvalidOutput)?
        .to_owned();
    if matches!(ext.as_str(), "part" | "tmp" | "ytdl")
        || (matches!(audio, Audio::Mp3 { .. }) && ext != "mp3")
    {
        return Err(Error::InvalidOutput);
    }
    let name = format!("media.{ext}");
    let src = dir.path().join(&name);
    // Only the fixed leaf in this private directory may be published.
    let absolute_leaf = raw.is_absolute()
        && raw.file_name() == src.file_name()
        && raw.parent().and_then(|p| p.canonicalize().ok()).as_deref() == Some(dir.path());
    if raw != Path::new(&name) && !absolute_leaf {
        return Err(Error::InvalidOutput);
    }
    let meta = fs::symlink_metadata(&src).map_err(|_| Error::InvalidOutput)?;
    if !meta.is_file() || meta.len() == 0 || src.canonicalize()? != src {
        return Err(Error::InvalidOutput);
    }
    let unique = dir
        .path()
        .file_name()
        .ok_or(Error::InvalidOutput)?
        .to_string_lossy();
    let path = root.join(format!(
        "track-{}.{ext}",
        unique.trim_start_matches(".job-")
    ));
    ctx.check()?;
    // Atomic no-clobber publication. TempDir removes the private link.
    fs::hard_link(&src, &path)?;
    Ok(DownloadedFile {
        path,
        size: meta.len(),
        extension: ext,
        source_id: record.id,
        info,
    })
}
