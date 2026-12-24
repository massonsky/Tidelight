use super::{image, transport, MAX_COVER};
use serde_json::{json, Value};
use std::time::Instant;
use windows::{
    Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionMediaProperties as Properties,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    },
    Storage::Streams::DataReader,
};

fn cover(props: &Properties) -> Option<String> {
    let stream = props.Thumbnail().ok()?.OpenReadAsync().ok()?.join().ok()?;
    let size = usize::try_from(stream.Size().ok()?).ok()?;
    if size == 0 || size > MAX_COVER {
        return None;
    }
    let input = stream.GetInputStreamAt(0).ok()?;
    let reader = DataReader::CreateDataReader(&input).ok()?;
    if reader.LoadAsync(size as u32).ok()?.join().ok()? as usize != size {
        return None;
    }
    let mut bytes = vec![0; size];
    reader.ReadBytes(&mut bytes).ok()?;
    image(&bytes)
}

pub fn sessions() -> Result<Vec<Value>, String> {
    let manager = Manager::RequestAsync()
        .and_then(|op| op.join())
        .map_err(|_| "Медиасессии Windows недоступны")?;
    let current = manager.GetCurrentSession().ok();
    let sessions = manager
        .GetSessions()
        .map_err(|_| "Не удалось прочитать SMTC")?;
    let rows = sessions
        .into_iter()
        .enumerate()
        .filter_map(|(index, s)| session(&s, index, current.as_ref(), true))
        .collect();
    Ok(transport::timestamped(rows, Instant::now()))
}

fn session(
    s: &Session,
    index: usize,
    current: Option<&Session>,
    with_art: bool,
) -> Option<(Value, Instant)> {
    let state = s.GetPlaybackInfo().ok()?;
    let status = state.PlaybackStatus().ok()?;
    if status != Status::Playing && status != Status::Paused {
        return None;
    }
    let props = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
    let app = s.SourceAppUserModelId().ok()?.to_string();
    let line = s.GetTimelineProperties().ok();
    let start = line
        .as_ref()
        .and_then(|v| v.StartTime().ok())
        .map_or(0, |t| t.Duration);
    let duration = line
        .as_ref()
        .and_then(|v| v.EndTime().ok())
        .map(|t| (t.Duration - start) as f64 / 1e7);
    let playing = status == Status::Playing;
    let mut position = line
        .as_ref()
        .and_then(|v| v.Position().ok())
        .map(|t| (t.Duration - start) as f64 / 1e7);
    let rate = state.PlaybackRate().and_then(|r| r.Value()).unwrap_or(1.);
    if playing {
        if let (Some(pos), Some(updated)) =
            (&mut position, line.and_then(|v| v.LastUpdatedTime().ok()))
        {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?
                .as_secs_f64();
            let delta = now + 11644473600. - updated.UniversalTime as f64 / 1e7;
            if (0.0..86400.).contains(&delta) {
                *pos += delta * rate;
            }
        }
    }
    let sampled = Instant::now();
    let controls=state.Controls().ok().map(|c|{
            let toggle=c.IsPlayPauseToggleEnabled().unwrap_or(false);
            json!({"play":toggle || c.IsPlayEnabled().unwrap_or(false),
                "pause":toggle || c.IsPauseEnabled().unwrap_or(false),
                "next":c.IsNextEnabled().unwrap_or(false),"previous":c.IsPreviousEnabled().unwrap_or(false),
                "seek":c.IsPlaybackPositionEnabled().unwrap_or(false)})
        });
    let genres: Vec<String> = props
        .Genres()
        .ok()
        .into_iter()
        .flatten()
        .map(|g| g.to_string())
        .collect();
    Some((
        json!({"id":format!("{app}:{index}"),"player":app,"app":app,"preferred":current==Some(s),
            "playing":playing,"rate":rate,"title":props.Title().ok()?.to_string(),"artist":props.Artist().ok().map(|s|s.to_string()),
            "album":props.AlbumTitle().ok().map(|s|s.to_string()),"position":position,"duration":duration,"art":with_art.then(||cover(&props)).flatten(),"controls":controls,
            "metadata":{"subtitle":props.Subtitle().ok().map(|s|s.to_string()),"genres":genres,
            "albumArtist":props.AlbumArtist().ok().map(|s|s.to_string()),"trackNumber":props.TrackNumber().ok(),
            "albumTrackCount":props.AlbumTrackCount().ok(),"sourceAppUserModelId":app,
            "playbackType":props.PlaybackType().and_then(|v|v.Value()).ok().map(|v|v.0)}
        }),
        sampled,
    ))
}

pub fn control(id: &str, key: &str, action: &str, position: Option<f64>) -> Result<(), String> {
    let index = id
        .rsplit_once(':')
        .and_then(|(_, v)| v.parse::<u32>().ok())
        .ok_or(transport::STALE)?;
    let s = Manager::RequestAsync()
        .and_then(|op| op.join())
        .and_then(|m| m.GetSessions())
        .and_then(|list| list.GetAt(index))
        .map_err(|_| transport::STALE)?;
    let (row, _) = session(&s, index as usize, None, false).ok_or(transport::STALE)?;
    if row["id"] != id {
        return Err(transport::STALE.into());
    }
    let seconds = transport::validate(&row, key, action, position)?;
    let op = match action {
        "previous" => s.TrySkipPreviousAsync(),
        "next" => s.TrySkipNextAsync(),
        "seek" => {
            let start = s
                .GetTimelineProperties()
                .and_then(|t| t.StartTime())
                .map_err(|_| transport::DENIED)?;
            s.TryChangePlaybackPositionAsync(
                start
                    .Duration
                    .saturating_add((seconds * 1e7).round() as i64),
            )
        }
        "play" | "pause" => {
            let play = action == "play";
            if row["playing"] == play {
                return Ok(());
            }
            let c = s
                .GetPlaybackInfo()
                .and_then(|p| p.Controls())
                .map_err(|_| transport::DENIED)?;
            if play && c.IsPlayEnabled().unwrap_or(false) {
                s.TryPlayAsync()
            } else if !play && c.IsPauseEnabled().unwrap_or(false) {
                s.TryPauseAsync()
            } else {
                s.TryTogglePlayPauseAsync()
            }
        }
        _ => return Err(transport::DENIED.into()),
    };
    if op.and_then(|a| a.join()).unwrap_or(false) {
        Ok(())
    } else {
        Err("Плеер не выполнил команду".into())
    }
}
