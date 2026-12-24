# Tidelight release and migration guide

See [build instructions](../README.md) for prerequisites and [the roadmap](ROADMAP.md) for remaining device tests. Milestone names do not change the installed version. Current local builds still report 0.1.0.

## Moving an existing installation

1. Export important scenes with **S → Экспорт сцены** before changing builds. Keep your original LRC files and copy any local shader draft separately. A version 1 `.tidelight` file carries one scene. It excludes recognition labels, captured audio, remote sessions, system permissions and general preferences.
2. Close the old desktop process using the tray exit action. Closing the window can leave it running. Install the build for the same platform and architecture. Keep the application identifier and WebView data directory intact to retain local settings. For Android, an upgrade requires the same package name and signing key with a compatible version code. Uninstalling a preview clears its data.
3. Verify the active preset, source and output device. Use **Импорт** to restore a saved scene if needed. Check the preferred player, startup setting and wallpaper assignments before leaving the application unattended. Android playback capture requires fresh consent.
4. To roll back, exit the application and reinstall a previously verified package. Keep the scene backups until you have checked compatibility. A previous release may ignore newer settings. Android can reject downgrades.

## Signing and distribution

From the repository root, run `python3 .github/scripts/release_assets.py version` with Python 3.11 or later. Desktop Tauri inherits the version from `src-tauri/Cargo.toml`. Keep the Android Cargo and Tauri manifests in sync when bumping versions. CI also checks that a release tag matches the resulting `vX.Y.Z` before scheduling native builds.

Use a numeric version such as `1.0.0` or a prerelease such as `1.0.0-rc.1`. The release pipeline excludes build metadata suffixes. Each packaging job writes a platform JSON file with the Git commit and SHA-256 of its packages. Both the update rehearsal and publication compare these values with the downloaded artifacts before signing. Publication checks the inputs again and lists only public assets in `SHA256SUMS.txt`. A mismatch requires a fresh build. These records travel with the artifacts and detect transfer or staging errors. Trust in the update still depends on the pinned public key.

Run `python3 .github/scripts/test_release_assets.py` to exercise release selection locally. The tests only construct the GitHub CLI arguments and never publish.

Create a dedicated [Tauri signing key](https://v2.tauri.app/plugin/updater/) on a trusted machine. Keep encrypted backups outside the checkout. Put the contents of the public key file in the GitHub Actions variable `TIDELIGHT_UPDATE_PUBLIC_KEY`. Put the private key file contents and password in the secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Use the separate [Android signing secrets](../README.md#android-signing). Keep release tags restricted to trusted commits.

The public key is compiled into the desktop application. The private key is scoped to the release signing step. A stable tagged release with a configured key signs the Debian package, Windows NSIS installer and two macOS app archives. The release helper verifies all four signatures and filenames before writing `latest.json`. The public feed points to the matching version under `massonsky/Tidelight`. Forks must change the repository in both the client and feed helper. Prereleases do not replace the stable feed.

An application built without a pinned key requires a manual upgrade to enter the signed channel. Losing the private key also requires a manual migration. Windows and macOS screen saver archives are distributed separately. Windows publisher credentials, Apple Developer ID signing and notarization are separate from updater signatures.

## Android signing continuity

To protect existing installations from accidental key changes, use a trusted, persistently signed release APK and run the Android SDK command below.

```sh
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs previous-release.apk
```

Copy the **Signer #1 certificate SHA-256 digest** into the optional GitHub Actions repository variable `ANDROID_SIGNER_SHA256`. Use the certificate digest from a trusted release. The public key digest, APK file checksum and disposable preview certificate are unsuitable. The checker accepts 64 hex digits or 32 colon-separated bytes. With this variable set, tag pushes require the matching signing certificate. Other builds still use disposable keys. An intentional signer rotation needs a separate migration and device test.

After building the unsigned ARM64 APK, run `VERSION=$(python3 .github/scripts/release_assets.py version) bash .github/scripts/test-android-signing.sh` on Linux with JDK 17 and the Android build environment. The rehearsal creates two disposable keys, uses a temporary output directory and requires no production credentials.

## Check packaged contents

Run the installer verifier on the matching build host before moving the release binaries. The Linux check compares executable bytes after Tauri sets the DEB marker. The macOS check uses a temporary read-only mount with automatic opening and browsing disabled. It compares the disk image contents with the app used to create the update archive and detaches on exit.

```sh
VERSION=0.1.0 bash .github/scripts/check-installer.sh linux-x64 src-tauri/target/release/bundle/deb/*.deb
```

The Android packaging job uses Python 3 and `$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer`. Keep the generated `tauri.properties` from the same build. After signing, it validates the merged manifest, Tauri plugin methods and runtime annotations, ZIP alignment, native ELF segment alignment and web assets. To repeat the manifest, plugin and ELF checks on an existing ARM64 package, export `ANDROID_HOME` and run the following from the repository root.

```sh
VERSION=0.1.0 python3 .github/scripts/check-android.py dist/Tidelight-0.1.0-android-arm64-preview.apk
```

## Rehearse desktop updates

Run the following from the checkout on Linux with the desktop build dependencies, Python 3 and Tauri CLI 2.11.3. The script needs permission to bind a temporary loopback port. It makes private copies of the inputs, creates a disposable key and removes the test directory on exit. It never invokes an installer.

```sh
VERSION=0.1.0 bash .github/scripts/test-updates.sh \
  src-tauri/target/release/bundle/deb/*.deb \
  src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/*.exe
```

The arguments are the DEB, Windows installer, Intel macOS app archive and Apple Silicon app archive in that order. Local runs substitute small test files for missing trailing arguments. GitHub Actions requires all four files from the build matrix before publication. The rehearsal uses the numeric portion of prerelease versions in a temporary feed. It does not publish to the stable channel.

Tauri's mock runtime reads the manifest through the updater plugin. The test checks each production URL before redirecting the package request to the local HTTP server. It verifies the downloaded package, signed filename and rejection of changed bytes. Production builds retain their pinned HTTPS endpoint. Run the signed installation and restart checks separately.

## Inspect a local Windows cross-build

With the Rust Windows GNU target, x64 MinGW tools and NSIS available on Linux, use these commands to build and inspect the package without running it. The verification script uses Python and 7-Zip.

```sh
cargo tauri build --ci --target x86_64-pc-windows-gnu --bundles nsis -- --locked
export TIDELIGHT_RELEASE_DIR=src-tauri/target/x86_64-pc-windows-gnu/release
VERSION=$(python3 .github/scripts/release_assets.py version) || exit 1
export VERSION
python3 .github/scripts/package-saver.py --mingw
bash .github/scripts/check-installer.sh windows-x64 "$TIDELIGHT_RELEASE_DIR"/bundle/nsis/*.exe
```

The GNU executable needs the adjacent WebView2Loader DLL. Distribute the installer so both files are present. The script checks the packaged application against the build output with the NSIS bundle marker applied and compares the dynamic loader byte for byte. The native Windows CI build uses MSVC with a statically linked loader. Verify signed publisher builds separately if binary signing is added.

### Screen saver checks on Windows

The MinGW archive includes the matching WebView2 loader. Keep it beside `Tidelight.scr`. Native MSVC CI uses the statically linked loader and packages only the screen saver. The packaging script validates the x64 PE headers and compares each archived file against the release directory.

On an authorized Windows test device, select a distinctive scene, then open Screen Saver Settings with Tidelight already running in the tray. Confirm the miniature shows that scene, stays inside the monitor rectangle, leaves keyboard focus in Settings and creates no new tray icon. Change DPI or move Settings between displays. Change screen savers and close Settings. Confirm the preview process exits and the original app remains available. Repeat with the main app closed. Check fullscreen separately with `/s`.

## Native macOS screen saver

Build on a Mac with Rust, Xcode and the Metal toolchain. Choose `macos-arm64` for Apple Silicon or `macos-x64` for Intel. Run from the repository root.

```sh
VERSION=$(python3 .github/scripts/release_assets.py version) || exit 1
export VERSION
bash .github/scripts/package-macos-saver.sh macos-arm64
```

The script generates Metal source from the shared scene shader, compiles a Metal library, links an Objective-C ScreenSaverView bundle and checks the principal class symbol, architecture and frameworks. It applies an ad hoc signature, archives `Tidelight.saver` and verifies the extracted copy. This signature is for build validation. Developer ID signing and notarization remain outstanding. Do not bypass macOS security checks to install the module.

On an authorized Mac with a trusted build, check the small preview and fullscreen, all eleven fixed scenes, all five palettes, saving and cancelling the sheet, and the automatic transition from Vinyl back to Smoke. Confirm that the system regains control on dismissal, the animation stops and no desktop app launches. Check both architectures and external displays. If Metal initialization fails, the module displays a static gradient.

On a Linux host with Mesa Vulkan, `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json bash .github/scripts/test-saver.sh` runs the portable frame test. Adjust the ICD filename for the local Mesa package. This covers scene packets and WGSL rendering only.

## Linux audio regression test

Install `dbus-daemon`, `pipewire`, `pipewire-pulse`, `wireplumber`, `pulseaudio-utils`, `alsa-utils` `ffmpeg` and Node 24 alongside the Linux build dependencies. From the repository root run

```sh
env -u DISPLAY -u WAYLAND_DISPLAY -u DBUS_SESSION_BUS_ADDRESS -u SESSION_MANAGER \
  dbus-run-session -- bash .github/scripts/test-playback.sh
```

The script starts private PipeWire and Pulse compatibility sockets, loads only WirePlumber routing policy and checks that the test sink is the only output. RTKit may report an unavailable system bus because the test deliberately isolates it. The fixture uses the ALSA sample in `/usr/share/sounds/alsa/Noise.wav`. It verifies that changing one stream leaves the second stream and sink volume unchanged. The capture test switches from the system mix to a silent process, then to the sample player and finally disconnects. Each Rust invocation must report one pass. The fixture restarts the sample player, repeats the capture test and passes both process catalogs to the Node recovery tests. The control client stays connected across the restart. The script stops its own processes and removes temporary state on exit.

## Linux media session regression test

Run `bash .github/scripts/test-mpris.sh` from the repository root as a regular user. Install the desktop build dependencies, Rust, Node 24, FFmpeg, `alsa-utils`, `dbus-daemon`, `vlc-bin` and `vlc-plugin-base`. The script starts a private D-Bus daemon and console VLC with dummy audio and video disabled. It pairs the ALSA speech sample and the app icon with two playlist items sharing title, artist and album. It checks transport commands and passes their MPRIS identifiers and positions to the JavaScript karaoke tests. Allow a temporary HTTP listener on 127.0.0.1 for paired remote playback and stale-command checks. It cleans up the private processes and files on exit.

## Desktop video regression tests

Install the desktop build dependencies, FFmpeg and ffprobe. Use a build with FLAC, MP3, AAC, Vorbis, libopus, libx264 and libvpx-vp9 encoders. The script uses the ALSA speaker-test recording at `/usr/share/sounds/alsa/Front_Center.wav` by default. On Windows (Git Bash) and macOS, set `TIDELIGHT_TEST_SPEECH` to the absolute native path of the same WAV file. All desktop CI jobs download a copy from the Ubuntu check job. The fixture is separate from the installer artifacts.

Run from the repository root without a display.

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml video::tests::
bash .github/scripts/test-video.sh
```

The first command checks session ownership and input validation. The script checks cancellation and renders small containers for every supported input and HD markers for one and three minutes. It checks frame timestamps, decoded markers and audio alignment. A missing named test fails the job even if Cargo exits successfully. For device acceptance, also export through the native picker with the WebView visible, interrupt during setup and encoding, and immediately start another job. Confirm the original recording remains unchanged and that only the successful job publishes a file.

## Before publication

- Check version consistency and tag matching in the workflow. Check that the artifacts come from the release commit. Download them together with `SHA256SUMS.txt` and verify using `sha256sum -c SHA256SUMS.txt` on Linux.
- Exercise the installer, migration, tray restore, quit and uninstall on each OS. Test a signed upgrade from the previous stable build. Verify that a changed package is rejected. Check installer authorization prompts and restart behavior. Perform these steps in a separate, authorized device test.
- Exercise keyboard-only navigation, screen readers, reduced motion, high contrast, small screens and touch targets. The static markup check only verifies control labels, IDs, dialog names and references.
- Measure frame times, memory and battery use on real devices with WebGL and wgpu, playback and silence, wallpapers and a hidden window. Include mixed-DPI and multiple monitors. Check recovery after suspend, permission revocation and GPU context loss.
- Record the commit, OS and device, artifact hashes, failures and any known limitations in the release notes. Use the per-platform checklist in [ROADMAP.md](ROADMAP.md). Local headless checks do not establish device compatibility.
