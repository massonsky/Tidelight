# ytdlp-bridge

A standalone Rust library for **one media URL at a time**. Inspect track metadata, keep the best separate audio stream, or convert to MP3. The caller supplies the URL. Identifying the audio currently playing in a browser or a desktop player belongs to the host application.

## Install

Use Rust stable. From Tidelight's `src-tauri/Cargo.toml` the local dependency would be:

```toml
[dependencies]
ytdlp-bridge = { path = "../crates/ytdlp-bridge" }
```

Install [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) separately. For MP3 install [FFmpeg and FFprobe](https://ffmpeg.org/download.html) together. Keep the programs on a trusted PATH or configure absolute paths. Update them with the same package manager used to install them. Some sites require [additional JavaScript components](https://github.com/yt-dlp/yt-dlp/wiki/EJS). The environment check reports Deno separately and leaves EJS unverified.

From this directory, run the first command to print tool versions. The other commands take a URL for media you have permission to access.

```sh
cargo run --example probe
cargo run --example probe -- "$URL"
cargo run --example save_audio -- "$URL"
cargo run --example save_mp3 -- "$URL"
```

## Inspect a track

```rust
use ytdlp_bridge::{Client, Error, MediaInfo};

fn inspect(url: &str) -> Result<MediaInfo, Error> {
    Client::new("./music")?.probe(url).run()
}
```

[MediaInfo](src/model.rs) includes the source ID, title, track, artists, album, duration in seconds, thumbnail URL, page URL, uploader, dates, genres, tags and formats. Missing fields stay optional. A thumbnail URL is a reference to the cover, not downloaded artwork. Probing may contact the media server but creates no audio file.

## Save audio

```rust
use ytdlp_bridge::{Audio, Client, DownloadedFile, Error};

async fn save(client: &Client, url: &str) -> Result<DownloadedFile, Error> {
    let job = client.download(url)
        .audio(Audio::Mp3 { kbps: 192 })
        .metadata(true)
        .start()?;
    job.wait_async().await
}
```

For blocking callers use `client.download(url).run()?`. The default `Audio::BestAvailable` requires a separate audio stream and keeps its container. Adding tags requires MP3. The MP3 profile can also extract audio from a combined stream. Every download runs a preflight probe and rejects playlists and multi-video results.

* `Client::builder()` accepts `root`, `yt_dlp`, `ffmpeg_dir`, `allowed_domains`, `concurrency`, `probe_timeout` and `download_timeout`. Call `build()?` to finish.
* Clones share two slots by default. A full client returns `Error::Busy` immediately. Checks and standalone probes have 30 seconds. Downloads have 15 minutes total including preflight.
* `job.progress()` returns a single-slot stream of the latest snapshot. Use `recv_blocking()` or `recv().await` until `None`. An unknown total stays `None`. See the [Tokio example](examples/save_mp3.rs).
* `job.cancel_handle().cancel()` signals the worker. Call `wait()` or `wait_async().await` to observe cleanup. Dropping a job requests cancellation without waiting. Publication is the commit point. After success the caller owns the absolute path.
* Only HTTP(S) URLs are accepted. The optional exact-host list checks the initial URL only. For untrusted input isolate the external tools, restrict outbound traffic including redirects and internal networks, and enforce disk quotas. Avoid logging the returned metadata and URLs.

## Design and verification

We considered [youtube_dl](https://docs.rs/youtube_dl/) and [yt-dlp](https://docs.rs/yt-dlp/). Direct invocation gives this crate control over the exact argument list, bounded pipe readers, one deadline and atomic publication. [process-wrap](https://docs.rs/process-wrap/) manages Unix process groups and Windows Job Objects. [async-channel](https://docs.rs/async-channel/) supports both waiting styles. Tokio is a development dependency only.

Each job writes into a private temporary directory under the output root. A successful exit, one matching source ID and one nonempty regular file are required. Publication uses a unique hard link followed by cleanup of the temporary name. Choose a filesystem supporting hard links. The bridge checks the output path and file type, without decoding the audio on every download.

The Linux loopback test passed with yt-dlp 2026.03.17 and 2026.12.12 and FFmpeg 8.0.1. It serves a generated two-second 900 Hz M4A, compares the original bytes, then checks the converted MP3 codec, duration and title with FFprobe. No external streaming service is needed. Site support depends on the installed extractor and the media.

```sh
cargo fmt --check
cargo clippy --locked --all-targets --all-features -- -D warnings
cargo test --locked
cargo build --locked --examples
python3 tests/local_media.py
```

The ordinary Rust tests use a [stand-in executable](tests/fixtures/fake.rs). It emits records such as `PROGRESS:{"downloaded_bytes":512,"total_bytes":null}` and `FILE:{"id":"track","filepath":"media.opus"}`. These tests also simulate failures after output, excessive logs, invalid paths, simultaneous requests and a stuck child.
