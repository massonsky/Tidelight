<div align="center">
  <img src="src-tauri/icons/128x128.png" width="72" alt="">
  <h1>Tidelight</h1>
  <p><strong>A music visualizer for Windows, macOS, Linux and Android.</strong><br>
  Watch smoke pulse with the bass and a 32-band spectrum bend into 3D and 4D shapes.</p>
  <p>
    <a href="#first-listen">First listen</a> ·
    <a href="#effects">Effects</a> ·
    <a href="#controls">Controls</a> ·
    <a href="#android-preview">Android</a> ·
    <a href="#build-from-source">Build from source</a>
  </p>
  <img src="docs/media/tidelight.webp" width="100%" alt="Three animated visualizers side by side, showing a turquoise spectrum ring, a wireframe sphere in sunset colors and a rotating Clifford torus">
  <p><sub>Orbit · 3D Sphere · 4D Clifford Torus &nbsp; — &nbsp; captured in Tidelight on Linux</sub></p>
</div>

## First listen

Tidelight opens with drifting smoke and audio capture off. Play a track in your browser or music player, then try this sequence. The current interface is in Russian.

1. Press **M** and choose **Вся система** (system audio) or **Выбрать приложение** (one application). If the player is missing, keep the track playing and click **↻**. The meters should start moving.
2. Close the panel with **Esc**. Press **E** three times from the default view to bring up **Orbit**, then **2** to change color on the beat.
3. Press **F11** and leave the pointer still. The controls fade away. Move the pointer to bring them back.

To return to ambient smoke, press **M** and choose **Без звука** (audio off).

## Live wallpaper

Press **B** or click **Поместить на фон** in the bottom toolbar. Tidelight minimizes and renders the scene behind your desktop icons. The wallpaper follows the selected audio source, colors, equalizer and effects. Open Tidelight from the taskbar or Dock to adjust the scene. Press **B** again or choose **Выход** in the tray to restore your wallpaper.

Move the pointer on the desktop to reveal both islands. Hover over the track for playback, seeking and per-app volume when supported. The lower island controls the visualization. **Звук** and **Настройки** open the corresponding panel in the main window.

Closing the window hides Tidelight in the system tray and keeps the wallpaper running. Use **Открыть Tidelight** to restore the window or **Включить / выключить фон** to toggle the wallpaper. On Linux without a compatible tray host, closing the window quits the app.

[Watch both desktop islands before and after hiding the main window](desktop-islands.mp4)

[Watch the desktop switch and audio-reactive equalizer on KDE Plasma](wallpaper.mp4)

- **KDE Plasma 6** uses a per-user wallpaper plugin on the screens in the current activity. Install the Qt WebEngine QML module (on Kubuntu, `qml6-module-qtwebengine`). Tidelight saves the previous wallpaper plugin for each desktop and skips desktops you changed manually. After an unexpected shutdown, reopen Tidelight to retry restoration. Other Linux desktops are currently unsupported.
- **Windows** uses the Explorer desktop layer. **macOS** uses a window at desktop level on the primary display. Both integrations are experimental.

### Quick controls in the tray

On Linux, hover over the tray icon for a system tooltip with the track title and artwork. Left-click to open the Dynamic Island, middle-click to play or pause, and right-click for the menu. Scroll to adjust the current application's volume. Tidelight uses the existing StatusNotifierItem. No Plasma extension is required.

The panel controls tooltip rendering and which clicks it forwards. If a shortcut is unavailable, choose **Мини-плеер** from the menu. On KDE Wayland, Tidelight prefers XWayland for its GTK windows when an X display is available so the island can be positioned near the tray. An explicit `GDK_BACKEND` takes precedence. With native Wayland the compositor may choose the position. Windows and macOS retain the hover popup.

The mini-player shows the cover, track, playback buttons, seek bar and per-app volume when available. Move the pointer onto the island to keep it open. Click the close button, press **Esc**, or left-click the Linux tray icon again to hide it. Choose **Открыть Tidelight** in the tray menu to restore the main window.

The top row shows the current title and artist, with cover art when the player supplies it and the desktop supports menu icons. Use the previous, play/pause and next commands without opening the main window. These controls follow the selected media session even when the window is hidden. With capture off, the tray still reads the current media session without recording audio.

Scroll over the tray icon to adjust the matched application's volume in 5% steps. The **Громкость** submenu also offers volume and mute controls for panels that do not forward wheel events. If the application has no controllable stream, system volume stays untouched.

Use the tray menu to switch presets (including your own), audio sources, equalizer shapes and color modes while the main window stays hidden. Checkmarks show the current selections. Choose **Источник звука → Обновить список** to look for a newly playing application. **Пауза анимации** freezes the visuals while the music continues. Choose **Продолжить анимацию** to resume.

### Start at login

Autostart is off by default. Opt in at the first launch, or open **S** and check **Запускать при входе в систему**. Uncheck it to remove the login item. Use the installed copy of Tidelight so the executable path stays valid.

At sign-in Tidelight starts in the tray. If the wallpaper was active when you quit, it returns with your visual settings and audio source. For per-app capture, Tidelight waits for the selected application to produce audio. Turn off wallpaper mode with **B** before quitting to start in the tray without changing the desktop. Launching Tidelight again brings the existing window to the front and keeps the current audio source and wallpaper running.

## Now playing

Press **M → Авто** (Auto) to follow the playing media session. Tidelight matches its process or application name to an audio stream, falling back to system output when the match is ambiguous. **В приоритет** gives one app priority among simultaneous players. Auto mode and the preferred player persist across restarts. Choose **Без звука** to stop audio capture. Cover mode can still read session artwork.

[See the Dynamic Island in action](island-split.mp4). Move the pointer to reveal both glass controls. Hover over the top capsule for playback and volume. In fullscreen, window controls are hidden. In windowed mode, a second glass capsule detaches to the right with minimize, maximize and close controls. [Move the window](move-window.mp4) by dragging the visualization background, track artwork, or title. Click the track to open sound sources. Double-click the logo or waveform to maximize or restore the window. Double-click the background to toggle fullscreen. The mini equalizer appears after you select a sound source and follows the main equalizer palette, including custom colors and cover transitions.

[Control playback from the island](playback.mp4). Hover over the track to pause, resume, or skip to the previous or next track. Click or drag the timeline to seek. The player determines which controls are available. **Space** still pauses the visualization independently.

[Adjust application volume](app-volume.mp4) with the slider or scroll anywhere over the island. Click the speaker to mute or restore the previous level. The control targets the matched application, so browser tabs sharing its audio process can change together. If no application can be identified, Tidelight leaves system volume untouched.

Linux uses `pactl` with PulseAudio or PipeWire-Pulse and follows child audio processes belonging to the selected app. If the stream is unavailable, click the message in the volume row to choose a source. Windows uses Core Audio sessions. On macOS, Music and Spotify use Automation and mute by setting the player volume to zero. The previous level is remembered while Tidelight is running.

Click the track or press **M** to see the cover, player, title, artist, album, playback time and available metadata. **Скопировать ссылку** copies the track URL when one is available. Browser playback can share a single audio stream across tabs.

| Platform | Session source |
|---|---|
| Linux | MPRIS over the desktop session bus |
| Windows | Global System Media Transport Controls (SMTC). Standard session properties usually omit the track URL. |
| macOS | Music and Spotify via Automation. For system-wide Now Playing including browsers, optionally point `TIDELIGHT_MEDIAREMOTE_DIR` to a trusted directory containing [mediaremote-adapter.pl and MediaRemoteAdapter.framework](https://github.com/ungive/mediaremote-adapter). |

[Watch the cover transition](cover-palette.mp4) · Press **7** to select **Обложка**. Tidelight samples the artwork locally and blends its dominant hue and accent into the smoke. Choose **В цвет дыма** for a matching equalizer. Fixed palettes keep their own colors. The mode reads system media sessions even when audio capture is off. Missing or unreadable artwork fades to ocean tones.

The player determines which fields are available. Remote artwork loads over HTTPS. For optional online metadata, install [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) on PATH and enable **Дополнять данные по ссылке через yt-dlp**. Tidelight probes supported public track links without downloading audio or searching by title. This option is off by default.

## Effects

| [![Smoke controls over a red and violet sunset gradient](docs/media/smoke.webp)](docs/media/smoke.webp) | [![Glass material controls floating over a wireframe sphere](docs/media/glass.webp)](docs/media/glass.webp) |
|:---|:---|
| **Smoke** · Tune beat sensitivity, pulse strength, drift speed and color smoothing. | **Liquid Glass** · Adjust transparency, blur, refraction and how the glass follows the pointer. |

**Mix full-window effects.** Open **S → Эффекты** (Effects) to combine liquid distortion, blur, bloom, film grain, RGB shift and a vignette. Press **F** to compare the processed scene with the original. The filters affect the smoke and spectrum together while the controls stay sharp. This pass requires WebGL 2.

**Start with a preset.** Press **S** and pick one of nine genres. Try Ambient for slow movement or Drum & Bass for faster changes. Choose **Сохранить как…** (Save as) to keep your own mix of motion, color, equalizer, glass and scene effects locally.

| Layer | What you can try | Recording |
|---|---|---|
| 2D spectrum | Bars, Mirror, Orbit, Wave, Echo | [Watch in 2D](equalizers.mp4) |
| 3D and 4D projections | Sphere, Spiral, Tunnel, Tesseract, Clifford Torus | [Watch in motion](spatial.mp4) |
| Color | Ocean, Beat, Gradient, Glow, Sunset, Spectrum, Cover | [Explore the palettes](glass-2.mp4) |
| Setup | Select a player, load a preset and recolor a sphere | [Follow the walkthrough](combos.mp4) |

## Controls

| Key | Action |
|---|---|
| **M** / **S** | Open audio sources / effect settings |
| **F** | Toggle all scene effects while keeping their levels |
| **E** | Cycle through the ten equalizers and the smoke-only view |
| **7** | Follow cover colors. Adjust the fade with **Плавность смены цветов**. |
| **C** / **1–7** | Cycle colors / select a color mode directly |
| **←** / **→** | Shift the hue |
| **Space** | Pause or resume the visualization while the music keeps playing |
| **B** | Toggle live wallpaper from the Tidelight window |
| **F11** / **Esc** | Toggle fullscreen / dismiss an open panel or exit fullscreen |
| **H** | Show or hide keyboard shortcuts |

## Android preview

Tidelight for Android 10+ shares the [Rust analyzer](crates/tidelight-core/src/lib.rs), shaders, effects, presets and settings with the desktop app. Tap the background to reveal the controls and double-tap to pause the animation. Open **Звук → Звук устройства** and approve the Android audio and projection prompts. Choose **Без звука** to stop capture.

The [Android service](apps/android/src-tauri/gen/android/app/src/main/java/app/tidelight/mobile/PlaybackService.kt) reads playback audio only. It does not create a video surface, use microphone input, or save samples. Android calls the permission RECORD_AUDIO. Players may [disallow playback capture](https://developer.android.com/media/platform/av-capture). A system-wide floating player is not included in the Android preview.

The [frame scheduler](web/frame-budget.js) targets up to 60 fps in the app and 30 fps on the home screen. Sustained frame drops lower the render resolution and frame rate. Stable delivery restores quality gradually. Battery Saver, moderate or higher thermal pressure, and reduced motion cap the app at 30 fps and the wallpaper at 20 fps. The mobile shader uses two smoke layers. Wide screens show dock labels, and short landscape screens use two columns for settings.

### Android live wallpaper

Tap the wallpaper icon on the right of the Android toolbar. Confirm **Set wallpaper** in the system preview, or select Tidelight in the wallpaper chooser. To remove it, choose another wallpaper in Android settings.

The [wallpaper service](apps/android/src-tauri/gen/android/app/src/main/java/app/tidelight/mobile/LiveWallpaper.kt) uses a private, non-mirroring display to render the bundled WebGL scene into the launcher surface. It shares the smoke, color, equalizer and effects settings with the app. It pauses when hidden. The saved scene contains visual settings only.

The wallpaper animates without audio. For beat response, explicitly start **Звук устройства** and return home without removing Tidelight from recent apps. The wallpaper reads the running analyzer and never initiates capture. When capture ends, start it again in Tidelight. In **Обложка** mode the wallpaper can follow a media session even without audio capture.

### Android media sessions

Open **Звук → Настроить доступ** and enable notification access for Tidelight. Android uses this [special access to list active media sessions](https://developer.android.com/reference/android/media/session/MediaSessionManager#getActiveSessions(android.content.ComponentName)). Tidelight does not read notification content. You can revoke access in Android settings. Track detection and playback controls also work with **Без звука** selected.

Tap the track in the top island to open the player. The [media bridge](apps/android/src-tauri/gen/android/app/src/main/java/app/tidelight/mobile/MediaBridge.kt) prioritizes playing sessions and uses the controls advertised by the selected player. The seek bar needs a known position and duration. A session or track change cancels a pending seek.

**Обложка** is the default color mode on fresh Android installs. For an existing installation, tap the color swatch and select **Обложка**. Embedded artwork and readable local artwork URIs are processed on the device. The smoke and synced equalizer fade to the artwork palette, or back to ocean colors if artwork is unavailable. A custom equalizer palette stays independent.

### Build an ARM64 debug APK

Install JDK 17, Android SDK platform 36, build tools 36, the NDK and Rust. Set `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` to the corresponding directories. From the repository root run:

```sh
rustup target add aarch64-linux-android
cargo install tauri-cli --version 2.11.3 --locked
cd apps/android
cargo tauri android build --debug --apk --target aarch64 --ci
```

The debug APK appears under `src-tauri/gen/android/app/build/outputs/apk/universal/debug/` inside `apps/android`. The checked-in Android project contains the Kotlin service and plugin. No Android Studio or emulator is required for the build.

## Build from source

Install [Rust stable and Cargo](https://rustup.rs/) and Git. The [web interface](web/) ships as static HTML, CSS and JavaScript. No Node.js or npm step is required.

### Platform setup

Follow the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system.

**Linux · Debian / Ubuntu**

```sh
sudo apt update
sudo apt install build-essential pkg-config curl wget file libssl-dev \
  pulseaudio-utils libwebkit2gtk-4.1-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev
```

Run the app in a desktop session with PipeWire or PulseAudio for playback capture.

**Windows** — Install Visual Studio Build Tools with **Desktop development with C++**, the WebView2 Runtime and the Rust MSVC toolchain.

**macOS 13.0 or later** — Install the Xcode Command Line Tools with `xcode-select --install`. Application capture uses ScreenCaptureKit. System output capture requires macOS 14.2 or later. Allow audio capture if prompted.

Linux is the tested platform for this preview. Windows and macOS builds are unverified. Per-application capture depends on the [audio backend and OS version](https://docs.rs/capture-system-or-process-audio/1.4.2/).

### Run locally

```sh
git clone https://github.com/massonsky/Tidelight.git
cd Tidelight
cargo run --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol
```

This builds the desktop app with the local web assets embedded. Run the command again after editing the frontend.

### Create a release

From the repository root, install the Tauri CLI once and build on the target operating system.

```sh
cargo install tauri-cli --version "^2" --locked
cargo tauri build
```

Look in `src-tauri/target/release/bundle/` for the platform packages. For the executable alone, run `cargo tauri build --no-bundle` and look for `tidelight` or `tidelight.exe` in `src-tauri/target/release/`.

### Run the Rust tests

```sh
cargo test --locked --manifest-path crates/tidelight-core/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

## CI and releases

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on branch pushes, pull requests and manual runs. It checks JavaScript syntax, runs the Node and Rust tests, checks formatting and Clippy, then builds native installers. The Linux job also plays a 900 Hz tone through a private PipeWire sink to test system capture, per-application capture and application volume detection.

Open **Actions → CI and release** to download a build. Each run keeps its installers for 14 days.

| Platform | Installer |
|---|---|
| Linux x64 | Debian package (`.deb`) |
| Windows x64 | NSIS installer (`.exe`) |
| macOS Apple silicon | Disk image (`.dmg`) |
| macOS Intel | Disk image (`.dmg`) |
| Android 10+ ARM64 | Signed release APK (`.apk`) |

### Android signing

The Android job builds with JDK 17 and NDK 28.2.13676358. It checks the APK signature, ZIP alignment, version, CPU architecture and bundled frame scheduler. Download `installer-android-arm64` from Actions.

For updatable tagged releases, configure four GitHub Actions secrets in the repository. Set `ANDROID_KEYSTORE_BASE64` to the base64-encoded keystore, `ANDROID_KEY_ALIAS` to the signing alias, and `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD` to their respective passwords. Keep the same key across releases.

Only tag pushes use these secrets. Other builds and tags without secrets use a fresh test key and a filename ending in `-preview.apk`. Installing a build with a different key requires uninstalling the existing app, which clears its local settings. Incomplete signing credentials fail the tag build.

### Publish a version

1. Set the same version in [Cargo.toml](src-tauri/Cargo.toml) and [Android configuration](apps/android/src-tauri/tauri.conf.json). Run `cargo check --manifest-path src-tauri/Cargo.toml` to update the lockfile. Commit the changes, including `src-tauri/Cargo.lock`, and push the release commit.
2. Once the checks pass, tag that commit with `v` followed by the exact Cargo version. For example, for version `0.1.0` run the following commands from that commit.

```sh
git tag -a v0.1.0 -m "Tidelight 0.1.0"
git push origin v0.1.0
```

Only a matching tag push publishes a [GitHub Release](https://github.com/massonsky/Tidelight/releases). All five builds must pass. The release includes generated notes, the installers and `SHA256SUMS.txt`. A version such as `0.2.0-rc.1` produces a prerelease. The publish job uses GitHub's built-in token. Windows publisher signing and macOS Developer ID signing and notarization are not configured.

## Standalone Rust library

[**ytdlp-bridge**](crates/ytdlp-bridge/) reads metadata from a supplied media URL and can save a single audio track. It has its own Cargo manifest, tests and examples. Tidelight uses the crate for optional metadata lookup. Visualization and system session discovery work without the executable.

## How sound becomes motion

The [Rust audio analyzer](crates/tidelight-core/src/lib.rs) processes playback locally. It applies a Hann window to 2,048 samples, runs an FFT and groups the spectrum into 32 bands. A separate beat signal drives the pulse. The [animation loop](web/light.js) smooths the attack and release so the smoke keeps drifting between kicks.

The [WebGL shader](web/shader.js) draws the smoke, the [equalizer](web/equalizer.js) draws the spectrum, and the [glass shader](web/lens.js) refracts both layers beneath the controls. A [Canvas fallback](web/fallback.js) keeps the background moving when WebGL is unavailable.
