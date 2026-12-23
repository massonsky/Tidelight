<div align="center">
  <img src="src-tauri/icons/128x128.png" width="72" alt="">
  <h1>Tidelight</h1>
  <p><strong>A desktop music visualizer for the audio already playing on your computer.</strong><br>
  Watch smoke pulse with the bass and a 32-band spectrum bend into 3D and 4D shapes.</p>
  <p>
    <a href="#first-listen">First listen</a> ·
    <a href="#effects">Effects</a> ·
    <a href="#controls">Controls</a> ·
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

## Effects

| [![Smoke controls over a red and violet sunset gradient](docs/media/smoke.webp)](docs/media/smoke.webp) | [![Glass material controls floating over a wireframe sphere](docs/media/glass.webp)](docs/media/glass.webp) |
|:---|:---|
| **Smoke** · Tune beat sensitivity, pulse strength, drift speed and color smoothing. | **Liquid Glass** · Adjust transparency, blur, refraction and how the glass follows the pointer. |

**Start with a preset.** Press **S** and pick one of nine genres. Try Ambient for slow movement or Drum & Bass for faster changes. Choose **Сохранить как…** (Save as) to keep your own mix of motion, color, equalizer and glass settings locally.

| Layer | What you can try | Recording |
|---|---|---|
| 2D spectrum | Bars, Mirror, Orbit, Wave, Echo | [Watch in 2D](equalizers.mp4) |
| 3D and 4D projections | Sphere, Spiral, Tunnel, Tesseract, Clifford Torus | [Watch in motion](spatial.mp4) |
| Color | Ocean, Beat, Gradient, Glow, Sunset, Spectrum | [Explore the palettes](glass-2.mp4) |
| Setup | Select a player, load a preset and recolor a sphere | [Follow the walkthrough](combos.mp4) |

## Controls

| Key | Action |
|---|---|
| **M** / **S** | Open audio sources / effect settings |
| **E** | Cycle through the ten equalizers and the smoke-only view |
| **C** / **1–6** | Cycle colors / select a color mode directly |
| **←** / **→** | Shift the hue |
| **Space** | Pause or resume the visualization while the music keeps playing |
| **F11** / **Esc** | Toggle fullscreen / dismiss an open panel or exit fullscreen |
| **H** | Show or hide keyboard shortcuts |

## Build from source

Install [Rust stable and Cargo](https://rustup.rs/) and Git. The [web interface](web/) ships as static HTML, CSS and JavaScript. No Node.js or npm step is required.

### Platform setup

Follow the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system.

**Linux · Debian / Ubuntu**

```sh
sudo apt update
sudo apt install build-essential pkg-config curl wget file libssl-dev \
  libwebkit2gtk-4.1-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev
```

Run the app in a desktop session with PipeWire or PulseAudio for playback capture.

**Windows** — Install Visual Studio Build Tools with **Desktop development with C++**, the WebView2 Runtime and the Rust MSVC toolchain.

**macOS** — Install the Xcode Command Line Tools with `xcode-select --install`. Allow system audio capture if prompted.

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
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

## How sound becomes motion

The [Rust audio analyzer](src-tauri/src/audio.rs) processes playback locally. It applies a Hann window to 2,048 samples, runs an FFT and groups the spectrum into 32 bands. A separate beat signal drives the pulse. The [animation loop](web/light.js) smooths the attack and release so the smoke keeps drifting between kicks.

The [WebGL shader](web/shader.js) draws the smoke, the [equalizer](web/equalizer.js) draws the spectrum, and the [glass shader](web/lens.js) refracts both layers beneath the controls. A [Canvas fallback](web/fallback.js) keeps the background moving when WebGL is unavailable.
