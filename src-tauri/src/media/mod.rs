//! Playback discovery and optional metadata lookup, independent of the WebView.
use serde_json::{json, Value};
use std::time::Duration;
use url::Url;

#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod platform;
#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;

mod transport;

pub fn sessions() -> Result<Vec<Value>, String> {
    let mut rows = platform::sessions()?;
    for row in &mut rows {
        row["transportKey"] = json!(transport::key(row));
    }
    Ok(rows)
}

#[tauri::command]
pub async fn media_control(
    id: String,
    key: String,
    action: String,
    position: Option<f64>,
) -> Result<(), String> {
    tidelight_platform::media::check_request(&action, position)?;
    tauri::async_runtime::spawn_blocking(move || platform::control(&id, &key, &action, position))
        .await
        .map_err(|_| "Не удалось управлять плеером")?
}

const MAX_COVER: usize = 4 * 1024 * 1024;

fn image(bytes: &[u8]) -> Option<String> {
    use base64::prelude::*;
    if bytes.len() > MAX_COVER {
        return None;
    }
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return None;
    };
    Some(format!(
        "data:image/{mime};base64,{}",
        BASE64_STANDARD.encode(bytes)
    ))
}

fn artwork_url(src: &str) -> Option<Url> {
    let url = Url::parse(src).ok()?;
    let host = url.domain()?;
    let cdns = [
        "i.scdn.co",
        "image-cdn-ak.spotifycdn.com",
        "ytimg.com",
        "googleusercontent.com",
        "mzstatic.com",
        "avatars.yandex.net",
        "sndcdn.com",
        "dzcdn.net",
        "lastfm.freetls.fastly.net",
    ];
    (url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && cdns.iter().any(|cdn| {
            host == *cdn
                || host
                    .strip_suffix(cdn)
                    .is_some_and(|prefix| prefix.ends_with('.'))
        }))
    .then_some(url)
}

#[tauri::command]
pub async fn cover_data(src: String) -> Option<String> {
    let url = artwork_url(&src)?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(6))
        .build()
        .ok()?;
    let mut response = client.get(url).send().await.ok()?;
    if !response.status().is_success()
        || response
            .content_length()
            .is_some_and(|n| n > MAX_COVER as u64)
    {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_COVER {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    image(&bytes)
}

// Probe only an exact public item supplied by a session. Do not run a title
// search, pass through credentials, or send local media paths to extractors.
fn public_item(raw: &str) -> Option<String> {
    let mut url = Url::parse(raw).ok()?;
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let host = url.host_str()?;
    let path = url.path();
    let mut video = None;
    let allowed = match host {
        "youtube.com" | "www.youtube.com" | "music.youtube.com" | "m.youtube.com"
            if path == "/watch" =>
        {
            video = url
                .query_pairs()
                .find(|(k, _)| k == "v")
                .map(|(_, v)| v.into_owned());
            video.as_ref().is_some_and(|id| {
                !id.is_empty()
                    && id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
            })
        }
        "youtu.be" => path.len() > 1,
        "open.spotify.com" => path.starts_with("/track/"),
        "music.yandex.ru" | "music.yandex.com" | "music.yandex.kz" | "music.yandex.by" => {
            path.contains("/track/")
        }
        "soundcloud.com" | "www.soundcloud.com" => path.trim_matches('/').contains('/'),
        "www.deezer.com" | "deezer.com" => path.contains("/track/"),
        h if h.ends_with(".bandcamp.com") => path.starts_with("/track/"),
        _ => false,
    };
    if !allowed {
        return None;
    }
    url.set_fragment(None);
    url.set_query(None);
    if let Some(v) = video {
        url.query_pairs_mut().append_pair("v", &v);
    }
    Some(url.into())
}

pub fn enrich(link: &str) -> Result<Value, String> {
    use ytdlp_bridge::{Client, Error};
    let url = public_item(link).ok_or("Для этой ссылки доступны только данные плеера")?;
    let client = Client::builder()
        .probe_timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| "Ошибка настройки yt-dlp")?;
    let track = client.probe(url).run().map_err(|e| match e {
        Error::MissingTool(_) => "yt-dlp не найден в PATH",
        Error::Timeout => "yt-dlp не ответил за 12 секунд",
        _ => "yt-dlp не получил дополнительных данных",
    })?;
    Ok(json!(track))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cover_proxy_only_accepts_artwork_hosts() {
        assert!(artwork_url("https://i.ytimg.com/vi/test/default.jpg").is_some());
        for src in [
            "https://notytimg.com/",
            "http://i.scdn.co/x",
            "https://i.scdn.co:8000/",
            "https://i.scdn.co@localhost/",
            "https://i.scdn.co.example.org/",
            "file:///tmp/a",
        ] {
            assert!(artwork_url(src).is_none());
        }
    }

    #[test]
    fn exact_track_only() {
        assert_eq!(
            public_item("https://music.youtube.com/watch?v=a_Z-1&list=abc#t=0").as_deref(),
            Some("https://music.youtube.com/watch?v=a_Z-1")
        );
        for bad in [
            "file:///song.mp3",
            "http://localhost/test",
            "https://music.yandex.ru/album/123",
            "https://youtube.com.evil/watch?v=1",
            "https://user@youtu.be/test",
        ] {
            assert!(public_item(bad).is_none());
        }
    }
}
