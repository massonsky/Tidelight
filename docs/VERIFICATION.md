# Tidelight local verification · 2026-12-24

**Publication status — pending device checks, native builds and release signing.** The packages below report version 0.1.0. They were built from a working tree with uncommitted changes based on `bb19b0c`. That commit alone cannot reproduce them. These hashes identify the inspected local files only. Generate new checksums from the actual release artifacts.

## Hosted baseline

On 2026-12-24 GitHub reported `master` at [bb19b0c](https://github.com/massonsky/Tidelight/commit/bb19b0ce6051409aa3e039b428a8e80159ee7d74). Its [push workflow](https://github.com/massonsky/Tidelight/actions/runs/51511255050) concluded with failure. Frontend, Android ARM64, Windows x64, Linux x64 and Intel macOS succeeded. The [Apple Silicon job](https://github.com/massonsky/Tidelight/actions/runs/51511255050/job/159193045232) was cancelled with no recorded steps or retrievable log. Publication was skipped. This run predates the local roadmap changes and provides no CI evidence for them.

## Clean source builds

Copied 340 files listed by `git ls-files --cached --others --exclude-standard` into a temporary directory, excluding root MP4 files. The copy included pending work, with no Git metadata, project build outputs or local Android configuration. The builds used installed toolchains and existing machine dependency caches with Cargo offline. All 340 source files still matched byte-for-byte after packaging.

* Linux ran `cargo tauri build --ci --bundles deb -- --locked`. The DEB passed the installer checks including the linked executable, launcher, icon, 57 web files and 55 standalone resources. Temporary DEB SHA-256 was `7d0a285586b985c176f5a0a4ab11f10994b4651f9a3c5d7d31d1671e42bfe42c`.
* Android ran `cargo tauri android build --apk --split-per-abi --target aarch64 --ci` from `apps/android`. The preview packaging script used a disposable key and passed signature, alignment, manifest, service, callback and ARM64 ELF checks. Temporary APK SHA-256 was `4de5d54bd75ee540a4ea086e787470ed8410ef0e42d35824166af442d4984306`.
* The Linux executable differed from the earlier build. Of 921 APK entries outside META-INF, only `lib/arm64-v8a/libtidelight_mobile.so` differed. These checks establish that the sources build locally. Byte-for-byte reproducibility remains unverified.

The clean copy passed UI checks, 155 JavaScript tests with GLSL validation enabled, Rust formatting and the Android capture session test. The same 155 tests passed in a separate CRLF simulation. The full preset exchange script passed in the original workspace using its Rust target directory.

After the builds, the shared version check replaced two local commands that read a missing desktop JSON field. All 11 release tests passed. Running the workflow version step locally accepted a branch and tag `v0.1.0`, rejected `v0.1.1` and left the output empty on failure. The Windows installer check passed with the resolved version. No hosted workflow ran.

## Local packages

| File | SHA-256 | Evidence |
| --- | --- | --- |
| `Tidelight_0.1.0_amd64.deb` | `db16e6b8ef31045f9542ec3e30e5a3fefa9b7118a5fbac8b68fd975495aec62a` | Debian metadata, amd64, AppIndicator dependency and executable permissions passed. |
| `Tidelight_0.1.0_x64-setup.exe` | `2ada0cc06caf2fef0586553e539309e55e80d757f9fb7ca3d2ae434bdf74d64e` | Unsigned MinGW cross-build. Verified NSIS payload against the executable and WebView2 loader. |
| `Tidelight-0.1.0-windows-x64-saver.zip` | `381a22eea83a6648f58a9780f24993468e6a0430dad474fbcd7a83152fda11f9` | Unsigned MinGW build. Checked x64 PE headers and byte parity for both Tidelight.scr and WebView2Loader.dll. |
| `Tidelight-hold-arm64-preview.apk` | `0acf5382a3b63c0e5f402f2508f2e424f5ca5feeaa0bdacfd4fdec301be258b0` | Temporary test key. APK v3 verification and 16 KB ZIP alignment passed. Package `app.tidelight.mobile`, version code 1000, arm64-v8a. |

No installer, desktop app, graphical session or emulator was started for these checks. The macOS Rust cross-check excluded the native capture bridge. There is no locally verified macOS release package.

## Late metadata

All 188 standard JavaScript tests passed. Simulated media polls with updated transport keys, album tags and cover art kept one automation key without restarting the scene cycle or triggering another island notification. A different recording with the same title and artist caused one reset.

Scene memory tests checked album details arriving both before and after the delayed write, a prior albumless preset, temporary tag loss, forgetting a track and a failed storage write. Editing with memory disabled also stopped late rules without writing song data. Tests verified that a later album rule could replace an earlier genre match, then losing the tag did not revert it. These are simulated WebView and storage events. Actual player metadata timing remains device-dependent.

## Gapless Cinema

A change in normalized title or artist starts a new cue history once both fields are available. Late album or artwork updates leave the timer alone. Album remains part of the saved scene key. When the player reports native recording identifiers or distinct track numbers, Cinema can also distinguish consecutive recordings with identical title and artist. Identical metadata with no distinguishing identifiers remains ambiguous. A numeric revision carries the reset to mirrors without sending song details.

All 179 JavaScript tests passed, including simulated Android media updates with an outstanding spectrum request and two overlapping resets. The desktop Rust tests checked immediate empty frames for both consumers, dropping the unfinished hop only on its source, and resetting panorama cues without rewinding shader time. Private PipeWire tests passed for application volume and playback capture. These checks used a virtual sink. They do not exercise a physical Android device or a live player switching songs.

## Cinema and reactions

The silence cue holds for three seconds to finish its fade. A returning section still needs 1.25 seconds of stability and the beat gate. The next musical cue restores the selected minimum interval. All 192 JavaScript tests and four Rust wallpaper clock tests passed headlessly, including a 32-second interval with a brief false start. Physical playback timing remains unverified.

The 177 JavaScript tests cover named reaction sets, undo, editing and removal, startup in silence, changing cadence, cue display and the quick exit. Both Rust wallpaper clock tests passed. The director waits at least 16 seconds by default, filters short drops and allows up to one beat of extra delay. The camera setting is independent of the cinematic toggle.

All seven renderer tests passed with Mesa software Vulkan. In a follow-up Ocean test, the renderer kept the same time, palette and aspect ratio while changing the sub-bass, voice and kick envelopes. With camera travel off, every channel stayed within 1.5 levels of the expected exposure adjustment. With travel on, more than 100 channels fell outside that tolerance. This checks geometric stability for those inputs. Live listening and physical GPU tests remain open.

## Package content checks

The Cinema build passed embedded checks for 59 web files on Linux x64, Windows x64 and Android ARM64. The Android verifier extracts the native library from the signed APK and checks Tauri assets independently of the raw files for the wallpaper and dream services. In a temporary workspace the unmodified package passed, then changes to the expected index.html and cinematic.js were both detected even with the edited script in the generated asset cache.

The local Linux x64 DEB matched the release executable with Tauri's bundle marker changed from `UNK` to `DEB`. The launcher, icon, file permissions and dependencies passed. The Windows x64 NSIS check still passed. On Android the signed preview passed the merged manifest, eleven public commands, four callbacks and ARM64 library checks. Repeating the packaging script with a fresh temporary key also passed.

Six negative probes failed as expected. A one-byte change in a temporary copy of the expected Linux executable caused the DEB check to fail. In memory, the Android verifier rejected a wallpaper permission assigned to the wrong service, a 4 KB ELF load alignment, an x86-64 machine ID, a removed activity callback annotation and a renamed media session command. These tests changed copies of verifier inputs only. They did not modify the packages listed above or test installation.

The macOS workflow verifies the disk image and compares the mounted application's Contents directory with the app used for the update archive. Neither operation has been exercised on this Linux machine.

## Android signing rehearsal

The release ARM64 build passed the Linux [signing rehearsal](RELEASE.md#android-signing-continuity) with disposable certificates. A replacement key with the same alias and subject was rejected. The missing-keystore case failed before creating a preview. Neither failure staged a package. The matching certificate passed along with the manifest, 16 KB alignment, native library and 59 embedded web files. A separate unpinned preview passed APK v3 signature verification. No production keystore or device installation was involved.

## Android capture lifecycle

The foreground service acknowledges a request after AudioRecord reports that recording started. A process-local request number prevents a delayed start from claiming another pending request. The ten-second timeout starts after Android returns consent. An existing session can be queried without reading a spectrum, starting a new recorder or asking for permission. The WebView checks on setup, return to visibility and every 1.2 seconds while paused with the audio panel closed and a source selected.

The headless Java test exercised cancellation, duplicate requests, stale completion, timeout, failed startup and restart after revocation. The Node suite passed 136 tests including paused revocation, stale status responses, failed stop, pending startup and restoration after WebView recreation. The optimized ARM64 preview contains the new captureStatus command and its Tauri runtime annotation. These tests cover the state machine, simulated bridge and packaged code. They do not exercise Android lifecycle scheduling or a real projection token.

On a device, verify the indicator during grant, denial, notification stop, screen lock and system revocation. Repeat with the animation paused and after recreating the activity. Confirm that the service disappears after stop, that a fresh capture requests consent again and that no service starts after a cancelled prompt.

## Linux regression results

Across the audio and recognition checkpoints, 38 distinct desktop Rust tests passed on Ubuntu 26.04. The default run covered 34 tests. The separate FFmpeg integration covered MP4, WebM and cancellation. The two [PipeWire tests](RELEASE.md#linux-audio-regression-test) passed on three consecutive runs with fresh private servers. The stream volume returned the requested 40% and 100% values. Mute and unmute preserved the level. A second stream remained at 63%. Its captured spectrum stayed silent while the first player ran. Switching back recovered the signal. Rust formatting, Clippy with warnings denied and static UI checks passed.

## Local recognition

The additional Rust integration test uses the desktop FFmpeg importer, the shared float analyzer and the JavaScript matcher. It builds six temporary sequences from eight ALSA speech clips. Three sequences enter the library. The remaining three use the same words in a different order. No samples are played. Run with Node 24, FFmpeg and alsa-utils on Linux.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked video::recordings::match_recordings \
  -- --ignored --exact --nocapture
```

The local run matched all 1,728 known cases and rejected all 1,728 unknown cases. Each sequence had six offsets with gains from 0.25 to 1.0, four polling intervals and twelve initial phases. Eleven phases included 3 ms timer jitter. Each case ran twice, once with continuous polling and once with all polls between 2,850 and 3,040 ms omitted. These cases reuse the same recordings and helped tune the algorithm. They measure regression behavior on speech. Independent music recordings, competing sounds and physical Android capture still require testing.

Previously, crossing two sampling boundaries discarded the entire query. Simply carrying the last reading forward still missed a known sequence at 30 Hz. The matcher now excludes differences touching a stale window from both correlation energies. It requires at least 21 of 28 usable differences. Gaps above 350 ms and source changes still reset capture. Tests cover duration weighting at the limit, resetting at 351 ms, invalid timestamps and recovery after sparse polling.

The updated run passed all 160 JavaScript tests with GLSL compilation enabled. The 32-reference probe matched all 32 labels and measured 2.88 ms median and 3.81 ms p95 over 224 queries. The local packages above were rebuilt after the timing fix.

All 123 JS tests passed with shader compilation enabled. The synthetic 32-reference probe matched all 32 labels. Median query time was 3.28 ms and p95 was 5.79 ms across 224 lookups on this host.

## Windows screen saver preview

After adding `/p`, the Linux desktop default run passed 37 tests including three new tests of preview arguments and host lifetime. The four opt-in integrations above were skipped in this run. All 124 JavaScript tests passed, including the check for read-only scene access without controller IPC. Clippy passed for Linux and Windows GNU. Verified the rebuilt packages listed above. The [Windows Control Panel test](RELEASE.md#screen-saver-checks-on-windows) still requires a graphical device.

## macOS screen saver

Generated Metal source with explicit buffer, texture and sampler slots. The shared C frame code compiled to arm64 and x86_64 Mach-O objects using Zig Darwin headers. The native frame test sent 77 packets through the actual Rust renderer on headless Mesa Vulkan. Each of eleven scenes produced a steady landscape frame, a transition and five portrait palette variants. All outputs were opaque, nonuniform and distinct. This test exercises the shader inputs and WGSL path. It does not execute the generated Metal program.

The Objective-C view, Metal library, ad hoc signature and final archives still require [Xcode verification](RELEASE.md#native-macos-screen-saver). No macOS SDK or system screen saver host was available on the Linux build machine.

## Frame timing

With native diagnostics open, the Rust command appends 12 bytes to the RGBA allocation. The footer contains TLF1 and two little-endian microsecond counts for host preparation and render with readback. WebView subtracts their sum from the invocation duration to estimate IPC and scheduling. RGBA throughput excludes the footer and input uniforms. The default response has no footer.

Mesa llvmpipe rendered Ocean at 575 × 324 and 576 × 324. Both outputs matched their uninstrumented frames byte-for-byte. Node consumed the same buffers, checked the footer, opacity and nonuniform pixels, and reused the RGBA memory. The synthetic timing test checks the breakdown with a controlled clock. Actual Tauri IPC overhead, display latency and mobile power remain unmeasured.

## Renderer recovery

The WebView tests simulated an unresponsive device start, stalled shader compiler and frame timeout during compilation. They verified that the controls unlock, the draft survives and delayed results cannot replace the fallback or a newer session. The complete JavaScript suite passed 145 tests.

The platform test retired a renderer while its lock was held and acquired another device. It also checked that a third start is refused while two retired sessions still hold their slots, then succeeds after one is released. All four platform tests and seven renderer integration tests passed, including offscreen Vulkan on Mesa llvmpipe. The replacement device kept all 561 pixels red after the old device submitted a blue frame. The replacement shader was left untouched for the final comparison.

Repeat the device isolation check from the repository root on Linux with Mesa's software Vulkan driver. Adjust the ICD path for the installed distribution.

```sh
env -u DISPLAY -u WAYLAND_DISPLAY VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json \
  cargo test --locked --manifest-path crates/tidelight-platform/Cargo.toml \
    --lib renderer::tests::late_shader_cannot_overwrite_a_replacement_device -- --exact --ignored --nocapture
```

These deadlines release the interface and disconnect workers. They cannot terminate a blocked native driver call. The tests did not simulate hardware loss, driver shutdown, device reset or live WebView presentation. Physical GPU checks remain open.

## Offline shader compilation

The renderer test translates the fullscreen vertex shader, shared scene shader and three Shader Studio examples from WGSL into HLSL and Metal source. The Metal binding layout is shared with the screen saver generator. The regular test validates both translations. Run the additional compiler test from the repository root with the platform tools available.

```sh
cargo test --manifest-path crates/tidelight-renderer/Cargo.toml --locked --lib \
  compiler::native_shader_compilers -- --exact --ignored --nocapture
```

| Host | Tool and output | Evidence |
| --- | --- | --- |
| Linux | glslangValidator, HLSL to SPIR-V | All five headers passed. Sizes in bytes were 728, 244160, 2236, 2416 and 2312. |
| Windows | Windows SDK fxc.exe on PATH, shader model 5.1 DXBC | Cross-target Clippy passed. Native compilation pending. |
| macOS | Xcode metal and metallib via xcrun, MTLB | Generated Metal source locally. Native compilation pending on both architectures. |

The compiler test uses temporary files without a graphics device. Four separate offscreen Vulkan tests passed on Mesa llvmpipe, covering scene response, Studio rollback, panorama and portrait frames, and persistent cache recovery. Physical GPU rendering and presentation remain unverified.

## Vulkan driver cache

The offscreen Vulkan test created five independent renderer instances using the same private temporary directory. The first wrote a 148-byte file on Mesa llvmpipe. The second loaded it. Changing one byte in the key and then one byte in the payload triggered two safe rebuilds. The last instance loaded the repaired file. All five images matched exactly. Separate Rust tests covered unsupported backends, driver and device changes, truncation, oversized input, symbolic links and Unix permissions.

All 125 JavaScript tests, two Rust cache unit tests, six renderer integration tests and the screen saver frame test passed. Linux and Windows GNU Clippy passed. Rebuilt the three application packages and Windows screen saver above. The UI distinguishes a loaded file from an already running GPU device. The cache test measures persistence and frame correctness. Startup speed on a physical GPU remains unmeasured. Repeat on Android after clearing the app cache and again after restarting the process, keeping adapter and scene settings fixed.

## HD export and cancellation

The [desktop CI script](../.github/scripts/test-video.sh) passed all four named FFmpeg tests on Linux in 92.70 seconds. The blocked-pipe cancellation test checked that neither a partial file nor a published file survived, and the source stayed in place. Both session ownership and invalid-input tests passed separately. Actionlint v1.7.12 accepted the workflow. Clippy checked the test modules for Linux and Windows GNU. The hosted Windows and macOS jobs have yet to run against this change.

The Linux run used FFmpeg 8.0.1 and the installed ALSA Front Center speech recording. It passed all 14 combinations of WAV, FLAC, MP3, M4A, AAC, OGG and Opus inputs with MP4 and WebM outputs at 160 × 90. Test inputs used stereo 44.1 kHz except for 48 kHz Opus. Two HD cases repeated the recording in WAV and FLAC containers. The analyzer supplied 3,609 and 10,809 hops respectively, including the last partial hop.

| Source | Output | Frames | Measured offsets at 8 kHz | Decoded length difference |
| --- | --- | ---: | --- | ---: |
| 60.137 s WAV | H.264 1920 × 1080 at 30 fps | 1,805 | 0, 0, 0 | +21 samples |
| 60.137 s WAV | VP9 1280 × 720 at 60 fps | 3,609 | 0, 0, 0 | −1 sample |
| 180.137 s FLAC | H.264 1920 × 1080 at 30 fps | 5,405 | 0, 0, 0, 0, 0, 0, 0 | +27 samples |
| 180.137 s FLAC | VP9 1280 × 720 at 60 fps | 10,809 | 0, 0, 0, 0, 0, 0, 0 | −1 sample |

The reference is the decoded 48 kHz mono analysis stream sampled every sixth sample. The test reads back every video timestamp and center marker. For the longer exports, two-second audio correlation windows start at 1, 30, 60, 90, 120, 150 and 177 seconds. Both containers started at video PTS zero. The two JPEG markers represent the visual energy threshold. This measures the export pipeline with controlled frames. Native pickers, actual WebView rendering and Windows and macOS runtime behavior still require device checks.

Each run rejected an out-of-order frame before accepting the correct frame. The cancellation test interrupted a blocked encoder during finalization and left the source intact with no temporary or final video. Separate tests covered stale requests after a new reservation and cancellation during iframe loading, reservation and frame transfer. See [reproduction commands](RELEASE.md#desktop-video-regression-tests).

## LRC document import

The ARM64 preview passed validation of 11 public commands and four annotated callbacks after R8 optimization, including `importLyrics` and `onLyrics`. Android uses a one-time content URI and a bounded UTF-8 reader. The provider does not need to report a size. No persistent URI permission is requested.

Run `bash .github/scripts/test-scenes.sh` to repeat the document checks. Java reads test streams in three-byte chunks, verifies exact 64 KiB preset and 512 KiB lyric limits, stops at one byte over each limit and rejects malformed UTF-8. The JavaScript overlay consumes the Java reader's LRC output with a simulated picker. It handles a UTF-8 BOM, Cyrillic, a four-byte character, a word boundary and the following line. Tests also cover cancellation and a track change before selection or during the read.

The standard frontend suite passed 162 tests. The isolated VLC run below passed the Rust session test and 13 lyric tests, including replay of MPRIS snapshots. The Android picker, live content providers and on-screen readability still need device checks.

## Karaoke contrast

WebGL and native wgpu now request the contrast probe after the equalizer and glass passes. The probe crops the lyric block to a 48 × 12 canvas, including the next line when visible. It reads the opaque effects layer if enabled. Otherwise it combines the overscanned scene with the visible equalizer. Browser support for the canvas brightness filter varies. The probe skips hidden lyrics, hidden documents and export frames. It normally runs at most once per 600 ms, with early refresh after a settings change or reset.

The Linux CI test uses the same offscreen scene atlas as the WLED tests. To repeat it on Linux with Mesa software Vulkan, run the following in Bash.

```bash
set -eo pipefail
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
export TIDELIGHT_SCENE_ATLAS="$(mktemp)"
drivers=(/usr/share/vulkan/icd.d/lvp_icd*.json)
VK_ICD_FILENAMES="${drivers[0]}" cargo test --manifest-path crates/tidelight-renderer/Cargo.toml \
  --locked --test renderer portrait_and_panorama -- --exact --ignored
node --test --test-isolation=none tests/lyrics.test.cjs
```

The local run covered 24 landscape and portrait frames at three vertical placements. The test simulated a nearest-sampled crop spanning 60% of the width and 20% of the height. It evaluated the normal, highlighted and dim text colors against all 9,600 original pixels in each region, including the stronger backdrop in 68 of 72 regions. At least 9,599 pixels per region reached the test target of 3:1 for all three colors. The regression check requires 99% in every region.

This estimate excludes glyph edges, shadows, radial shading, transitions and CSS filters. The atlas contains scene backgrounds only. Mock canvas tests separately check the equalizer, effects layer, readback errors, throttling and mixed brightness. Physical displays, actual WebView compositing and GPU readback cost remain unverified.

## Linux media sessions and karaoke

The same-title regression passed in console VLC with two FLAC files carrying the same title, artist, album and duration on a private D-Bus. Four recorded MPRIS snapshots drove the production recording tracker and karaoke controller in Node. Seek and resume kept the selected lyrics. Next and previous each cleared them. The Rust integration and all 16 lyric tests passed. The full standard JavaScript suite passed 182 tests. Three Rust transport tests checked command validation, including stale pause and seek requests across same-title recordings.

The Android bridge maps the player’s media ID to a temporary token. The optimized ARM64 APK built and passed package checks. Simulated Android events verified that one token change causes one reset. macOS media and transport modules compiled to Rust metadata for Intel and Apple Silicon with warnings denied. Windows x64 cross-compilation and installer checks passed. Playback with real Android, Windows and macOS players still needs testing.

The [isolated VLC test](RELEASE.md#linux-media-session-regression-test) passed three consecutive runs on Ubuntu 26.04 with VLC 3.0.23. Each run checked PID, Cyrillic title, artist, album, file URL, duration and embedded artwork. It exercised pause, seek to 17.25 seconds, resume, next and previous, including rejection of invalid seeks and stale track commands. VLC ran without display access or audio output.

All eight lyric tests passed in each integration run. Four snapshots from VLC drove the karaoke logic in a simulated DOM. Separate clock tests modelled delayed player and application scans. Actual on-screen timing still needs measurement. The standard suite passed 127 JavaScript tests with GLSL compilation and 37 desktop Rust tests with six opt-in tests skipped.

An earlier isolated VLC run passed the Rust media test and ten JavaScript tests including the snapshot replay. The subsequent standard suite passed 155 tests including a new simulated clock stress test. Across 0.5×, 1×, 1.5× and 2× rates, that test used 250 ms word markers, 180 or 370 ms sample ages, 1.1 or 1.5 second scan intervals and 2–17 ms injected callback delays. The highlighted marker advanced without skips and stayed within 25 ms of the expected boundary in this simulation. This bound excludes screen presentation and device latency.

The Windows and Linux collectors use a monotonic timestamp per player. The shared Rust test checks two players with samples 410 ms apart. Windows GNU Clippy passed. The macOS Music and Spotify scripts were exercised with simulated Apple Events. The optional MediaRemote adapter still uses its own elapsed-time estimate. A simulated Android session checked 1.5× progress between polls, drag protection, pause and the three-second projection limit. The Android package build checks the Kotlin bridge at compile time. Device timing, OS scheduling and time spent transferring data to the WebView remain unmeasured.

## Manual source recovery

The [private PipeWire fixture](RELEASE.md#linux-audio-regression-test) kept a silent control stream alive while restarting the ALSA sample player. Both clients inherited the same application ID on this host. The first recovery check exposed that an application ID alone could not distinguish them. Linux now also checks the process name. Both native playback runs and the independent volume test passed. The JavaScript controller replayed the two discovery catalogs, including an intermediate snapshot with the replacement removed. It released the old capture, skipped the control stream, and requested the new logical ID. The native test verified signal on that same ID. No real desktop player or WebView participated.

The 200 default JavaScript tests passed, including simulated discovery failure, retry cooldown, duplicate matches, startup restore, and stopping while waiting. The PipeWire catalog replay runs separately. Linux and Windows GNU Clippy passed with tests enabled. Windows and macOS application restarts still require device checks.

## Live source lists

The 196-test JavaScript run included four combobox tests using Node event targets and simulated DOM mutations. They covered reordering, removal before and after observer delivery, disabling the control, Escape, Tab, Alt+arrows, composition events, focus after selection, and scrolling outside the anchor. Real focus traversal, touch interaction and screen reader announcements still need device checks.

## Window mode transitions

The desktop UI now requests fullscreen and maximize flags in a single Tauri command. Windows applies the region with those same flags, including when a mode change produces no resize notification. The main window starts with the Windows shadow disabled. Native resize, focus and DPI changes also update the region.

Five Node tests exercise the actual chrome controller against simulated window calls. They cover restoring a maximized window after fullscreen, a stale resize response, rapid toggles, a failed toggle followed by a successful retry, visibility and focus changes, keyboard repeat and accessible labels. The full JavaScript run passed 142 tests. The Linux desktop run passed 43 tests with eight opt-in tests excluded.

The Windows-only GDI test creates regions at 100%, 125%, 150% and 200% scales and checks bounding rectangles, edges, corners and center without creating a window. It passed Windows GNU cross-compilation checks only. Native GDI execution, WebView integration, DWM shadows and transitions between real monitors are still unverified.

## Volume and island controls

The desktop tray captures the playback and volume revisions plus the playing and mute states before dispatch. Windows snapshots the target before scheduling the wheel task. Linux does so before scheduling the D-Bus event on the main thread. A delayed callback with an obsolete target is ignored. A volume level change alone leaves the gesture valid. The main island checks player and media keys across a press or seek, and checks toggle direction for play and favorite actions.

All 204 JavaScript tests passed, including native callback routing, late commands, simulated Android key and pointer holds, and two players sharing a media key. Nine Rust tray tests passed on Linux, including the portable AppKit scroll accumulator and native command serialization. Linux and Windows GNU Clippy passed. The entire Rust tray module also passed metadata-only compilation for aarch64-apple-darwin and x86_64-apple-darwin using cached dependency metadata. No macOS executable was linked. No live tray, AppKit event delivery, WebView or Android device was exercised in this run.

The latest volume run passed all 191 standard JavaScript tests with GLSL compilation, seven Rust player tests and Clippy for Linux and Windows GNU including test targets. Fixtures exercised a player change from 40% to 100% while its Windows app mixer stayed at 25%, a 25–80% mixer range, a switch to mixer-only control and removal of stale secondary labels. Both desktop and popup snapshots survived JSON serialization. The main island rejected mute clicks after a target change, a backend switch or an external mute change between press and release. These tests simulated UI Automation and stream levels. They did not run a graphical Windows player.

The tray wheel revision passed 158 JavaScript tests with GLSL compilation and eight Rust volume tests. The live Linux stream test was excluded from this run. The tray and volume scripts ran together against mocked IPC. Starting at 40%, 48 Windows deltas of 30 generated a merged request for 100% on the player. After a read returned the mixer at 100%, a reverse tick at 60 ms produced no write. A new gesture after 300 ms requested 95% on the mixer. Additional tests covered app changes, unavailable controls and partial wheel ticks. This exercises the WebView handler after event delivery. Native hook timing and Yandex Music UI Automation still require Windows.

The local package table includes the subsequent DEB, Windows NSIS and saver rebuilds and a newly signed Android preview. The clean-source comparison above predates the tray wheel change.

An earlier headless run passed all 149 JavaScript tests with GLSL compilation enabled. Simulated a popup requesting 70% and receiving 69% during a drag. Releasing applied the confirmed value, while a newer edit discarded the older response. Simulated a change from player to mixer during a wheel gesture and after a failed write. The original gesture could not adjust the mixer. A separate gesture could adjust it after a 250 ms pause. Physical touchpad timing and Yandex Music UI Automation remain unverified.

The rebuilt Linux and MinGW Windows executables contained all 57 current top-level JS and CSS files. The verifier compares decompressed Tauri resources with source bytes and finds the matching encoded bytes in the binary. A deliberately edited copy of volume.js failed verification. Android APK assets passed direct comparisons against the web sources. The macOS bundle check awaits native CI.

The Windows capture catalog reports an application root PID even when a child process owns the WASAPI session. Volume queries and writes now carry the root creation time as a decimal string. The backend checks that time against the live process and considers only the root or descendants whose parent chain is intact, follows the same executable path and has nondecreasing creation times. The UI Automation lookup uses the selected root window. The mixer still controls application mute. A supported player slider controls the internal level.

The player path reads the current value before writing. If it already equals the target, no write is required. Otherwise it writes once, reads immediately and retries reads after 16, 32 and 64 ms. Provider calls add their own latency. Endpoints require the exact range minimum or maximum. Intermediate requests allow one percentage point of rounding only after the reported percentage changes. An unconfirmed write returns an error before any mute change or mixer fallback. The player may still apply the write later. The next scan reads the current state.

The local suite passed 137 JavaScript tests and 43 default Linux desktop Rust tests with eight opt-in integrations excluded. Cases included two distinct creation times above JavaScript's safe integer limit, a grandchild renderer, a second installation with the same filename, missing and cyclic parent links, PID reuse, a delayed 40% to 41% change and a 99.8% value that rounded to 100%. Windows GNU Clippy checked all targets, including a Windows-only test that launches a second copy of the console test harness and queries the native process tree. That native test still needs a Windows runner. Live Yandex Music behavior, including the availability of a writable UI Automation slider, remains unverified.

## Signed update rehearsal

The [loopback rehearsal](RELEASE.md#rehearse-desktop-updates) passed with Cargo Tauri and the npm CLI, both 2.11.3. The final npm run used copies of the DEB and NSIS files listed above and two small placeholders for the unavailable macOS archives. The Tauri updater in a Linux mock runtime fetched the generated manifest for each target and verified all four downloads. Modified bytes failed verification. Equal versions produced no update. The production name check rejected a mismatched version and target. The test used a disposable signing key and did not install or restart anything.

The current suite passed 132 JavaScript tests with GLSL compilation and 39 desktop Rust tests. Seven opt-in tests were skipped in the default Rust run. The update rehearsal ran separately. Linux and Windows GNU Clippy passed. The CI workflow now requires four desktop packages for this test. The hosted job, production credentials and live upgrades remain unverified.

## Scene file exchange

Run `bash .github/scripts/test-scenes.sh` from the checkout on Linux with the desktop build dependencies, Node 24, Rust and a JDK (17 or newer). The test produced a scene using the editor export handler in a simulated DOM, saved it with the desktop Rust writer in a temporary directory and passed the file through the Android Java reader on a headless JVM. Three-byte chunks with unknown total length preserved the UTF-8 bytes exactly. The editor imported the resulting scene with its colors, glass controls, effects and audio mappings intact. Tests also covered cancellation, duplicate names, malformed UTF-8, BOM handling and the 65,536-byte boundary. The oversized stream stopped after byte 65,537. Twelve concurrent desktop exports preserved all twelve files.

All 132 JavaScript checks and 40 default Rust desktop tests passed. Eight Rust integrations were skipped by default, including the separate scene exchange check above. The Android ARM64 preview built and retained the picker and callback names in its minified DEX. Linux and Android ARM64 Clippy passed. Real provider permissions, Downloads behavior and native picker interaction still require device tests.

## Wallpaper visibility

Run `node --test --test-isolation=none tests/wallpaper.test.cjs tests/wall-layout.test.cjs` and `cargo test --locked --manifest-path src-tauri/Cargo.toml wallpaper::` from the repository root. Seven Rust wallpaper tests passed. The JavaScript fixtures drive the actual renderer scheduler with a simulated clock, IPC and local-file requests.

Each desktop transport ran 100 cycles of battery mode, occlusion, locking, unlocking and a minute of simulated hidden time. No polling timer remained while hidden. Each wake started one request. Replies from earlier visibility periods could not replace the current scene. The nominal 66 ms and 150 ms intervals included simulated 11 ms and 7 ms request latencies respectively. These are scheduling checks, not wall-clock measurements.

If a WebView stays visible during suspension, it checks for power changes every 450 ms. It skips new spectrum, artwork and glass work until resume. Separate tests restored a single paused frame after unlock, Plasma fullscreen exit and an Android wallpaper visibility change. Hiding the controller window alone does not hide the wallpaper.

No desktop session, wallpaper service or emulator was started. Browser visibility delivery, GPU use, battery drain and real suspend/resume timing remain unverified. A hidden view stops its own requests. The Plasma publisher may still write shared frames for other screens.

## Live audio standby

The shared analyzer tracks the last request across live consumers. With simulated requests at 0 and 400 ms, 54 of 600 incoming 60 Hz blocks remained eligible for analysis. The other 546 skipped FFT and feature extraction. The tests also checked that old peaks were cleared across an input stall. Capture stays connected and drains samples. This check measures eligibility, not CPU time or battery life.

The [private PipeWire fixture](RELEASE.md#linux-audio-regression-test) passed both stream volume and capture tests. After 800 ms without consumers, the OBS reader returned an empty frame and then recovered the live signal on the same source. A separate HTTP loopback test checked that polling a paused OBS scene did not request the analyzer. Simulated hidden and visible events stopped and restarted the controller timer even with the source dialog open. On KDE the publisher can still request frames while only the compositor knows that a fullscreen window covers the wallpaper.

Passed 12 shared Rust tests, 41 default desktop Rust tests and 133 JavaScript tests with shader compilation. Eight opt-in Rust integrations were skipped by default. The two PipeWire cases ran separately. Actual screen-off behavior, thermal and battery effects, and Android service suspension require devices.

## WLED scene sampling

Rendered all 11 backgrounds and one transition in landscape and portrait on Vulkan llvmpipe. The Node fixture fed those 24 raw RGBA frames into the production perimeter sampler. The Rust sender passed each 490-LED result through a connected UDP socket on 127.0.0.1. The receiver checked all 1,472 bytes per datagram including the DRGB header and two-second timeout. A stale connection attempted to send a black frame before each current packet. Only current colors reached the receiver. No packets went to the LAN.

The test uses the full offscreen textures directly. Separate Node tests checked the canvas crop coordinates, equalizer layering calls, a 360 × 1,080 viewport with a capped 64 × 96 readback, zero brightness, pause, hidden windows, smoothing and late failures after reconnect. The optional atlas fixture runs separately in Linux CI.

A separate test runs the real lens controller with a simulated WebGL context. It checks that WLED and lyric contrast receive one processed frame before glass, including with the HUD hidden. Redrawing cached glass on pause triggers neither consumer. With effects off, the consumers receive a signal to sample the original layers. A canvas mock checks spectrum brightness, filter reset, RGB conversion and throttling. All 175 standard JavaScript tests passed. The 24-frame UDP check uses raw Vulkan scenes and does not exercise WebView post-processing.

On hardware, compare the WLED panel's 15-sample mean in WebGL and wgpu at the same window size, with and without the spectrum. Check all four starting corners, both directions and return to the controller's previous mode after pause. The timing measures WebView work through RGB conversion. It does not include UDP delivery or LEDs responding. Browser compositing, physical strip order and sustained hardware performance remain unverified.

## Panorama edges and scene galleries

The Linux offscreen test used Mesa Vulkan (llvmpipe). For each of the eleven backgrounds and a half-blend of Aurora and Plasma, it rendered a 400 × 200 reference, a 200 × 400 reference and four 206 × 206 tiles. Each tile includes a 3% overscan margin in total. Cropping three pixels on each side leaves 200 × 200. The largest mean absolute RGB channel difference in a four-pixel strip along a seam was 0.0042 on a scale of 0 to 255. This compares shader output before CSS blur, post-processing and compositor scaling. JavaScript tests separately checked that a 200% scale viewport halves the CSS blur radius relative to a 100% viewport.

To regenerate the two README galleries on Linux, install FFmpeg with WebP support and run the following command from the checkout. Adjust the ICD filename for the local Mesa installation. The script replaces both gallery files.

```sh
VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json bash .github/scripts/scene-gallery.sh
```

## Annotated audio

Run from the project root on Linux with ALSA samples and FFmpeg installed. The example reads mono 48 kHz float PCM through stdin. No playback or audio device is needed.

```bash
set -eo pipefail
cd crates/tidelight-core
for f in Front_Center Noise; do
  ffmpeg -v error -nostdin -i "/usr/share/sounds/alsa/$f.wav" -ac 1 -ar 48000 -f f32le - |
    cargo run --quiet --locked --example evaluate -- "examples/$f.txt"
done
```

For a local recording, supply a separate text file with four space-separated columns per interval. Use start and exclusive end in integer milliseconds, voice presence (0 or 1) and section (Silence, Intro, Verse, Buildup, Drop, Chorus or Outro). Use a dash for either unknown label. For example, `1500 4500 1 Verse` marks three seconds of voice in a verse. Intervals must be sorted and disjoint. Gaps preserve analyzer state without contributing to counts. Each complete 800-sample hop is assigned by its midpoint at 60 Hz. End labels within the last complete hop. The report shows expected sections as rows and predictions as columns.

| ALSA segment | Labeled frames | Previous mean | Current mean | Current peak |
| --- | ---: | ---: | ---: | ---: |
| Front Center speech | 55 | 0.3177 | 0.3351 | 0.8577 |
| Pause between words | 16 | 0.0151 | 0.0185 | 0.0608 |
| Noise | 84 | 0.0001 | 0.0022 | 0.0367 |

Speech intervals approximate audible portions using a −43 dB silence cutoff with boundaries rounded inward. At a diagnostic threshold of 0.5 the revised cue detected 15 of 55 speech frames, up from 14. It missed 40 frames. None of the 100 negative frames passed. The renderer uses the continuous cue. Unvoiced speech may have little periodic energy and instruments can also be periodic.

Run `cargo test --locked --lib analysis::recorded_voice:: -- --include-ignored --nocapture` in the core crate to repeat the three Linux CI tests. The tests also passed with `--release`. Eight ALSA speaker announcements at full and quarter amplitude each had a mean above 0.15 and peak above 0.59, including pauses. The peak response to pure noise increased from 0.0022 to 0.0367. The noise regression limit remains 0.1.

### Speech under background noise

The detector now compares 8 kHz sample averages three steps apart. This reduces the contribution of high-frequency noise to autocorrelation. The minimum correlation for a response increased from 0.25 to 0.38. Full response still requires 0.75.

We ran the same additional test against both revisions. The test mixes each of the eight announcements with the recorded ALSA noise in memory, matching RMS over the duration of the clip and applying a common gain of 0.25. Labels come from the isolated announcement. Frames at or above −43 dBFS count as speech. Quiet frames count after 150 ms below −55 dBFS. Frames between these conditions are excluded. These labels differ from the hand-rounded intervals above.

| Speech to noise | Detected before | Detected after | False positives after |
| --- | ---: | ---: | ---: |
| Clean | 95 / 377 | 110 / 377 | 0 / 52 |
| +10 dB | 91 / 377 | 106 / 377 | 0 / 52 |
| 0 dB | 34 / 377 | 79 / 377 | 0 / 52 |

The earlier version also had zero false positives in those pauses. These samples helped tune the filter and cover one set of spoken announcements. Singing, competing instruments and independent recordings remain unverified.

### Section checks

The loop test loops each of those nine recordings independently for 36 seconds at full level. Neither drop nor chorus is present. At 60 analysis frames per second, the test covers 19,440 frames. Counts below represent time spent in a state, including its hold time.

| False label | Before | After |
| --- | ---: | ---: |
| Drop on eight speech loops | 13,352 | 0 |
| Chorus on broadband noise | 601 | 0 |

A drop requires more than 12% of measured energy in the FFT bins up to 120 Hz in addition to the existing attack and bass criteria. A returning hook requires a gap of at least 12 seconds and two contrasting two-second summaries. Subsequent blocks can extend it at the same offset. A separate spectral fixture exercises 130 blocks of sustained and alternating backgrounds before a three-block hook returns. These checks cover false activations and controlled spectral changes. They cannot establish recall on annotated songs, especially drops with little low bass.

On this Linux x64 host, five release-mode evaluator runs of 18,078 hops each took a median of 12.96 µs per hop during concurrent builds. Each run streamed 211 copies of the decoded Front Center sample via stdin, including pipe and process overhead. This measures offline CPU throughput only. Device input, rendering latency and battery use remain unmeasured.

## Remote playback on loopback

Run `cargo test --locked --manifest-path src-tauri/Cargo.toml remote::tests:: -- --include-ignored` with Node 24 and loopback sockets available. All four tests passed locally. The recovery test loads the actual embedded page over IPv4 loopback, executes its client script in Node with a mock DOM and completes the six-digit pairing exchange. The client discards the HTTP reply after Rust dispatches the play action. It recovers by polling status, disconnects and leaves exactly one command in the Rust queue. The test uses simulated timer advancement. The desktop CI matrix includes this test.

All 174 standard JavaScript tests passed, including six phone and desktop controller tests. They cover timeout, bounded retries, target changes, approval during a poll, disconnect while offline and stale responses after stopping. The Linux installer verifier accepted the current embedded controller and rejected a temporary copy of the previous page used as the expected input.

The Linux MPRIS test pairs a local HTTP client, advances console VLC to the next item and changes the remote binding. A delayed play command for the old binding returns `stale`. A fresh previous command returns VLC to the first item. This test connects the HTTP handler to MPRIS through a test adapter. Node tests cover the desktop handler and a change between pointer press and release on the phone page. All 133 JavaScript tests passed.

The tests omit the live WebView bridge, phone browser, network firewall and physical LAN. The phone receives a counter for the current binding. It does not need the player ID or track metadata.

## Required before publication

| Environment | Evidence still needed |
| --- | --- |
| Windows | Native MSVC installer. In Yandex Music set 40%, confirm the island reads 40%, raise it to 100% and read back in the player. Set the app mixer to 25% and check that changing player volume leaves it at 25%. Exercise mute, wheel and mixer fallback separately. Inspect corners at mixed DPI through maximize, F11 and restore. |
| Linux | Hosted Ubuntu 24.04 audio job. Verify tray placement, dismissal, compositor behavior and suspend recovery on supported desktops. |
| macOS | Native Apple Silicon and Intel builds, framework linkage, DMG inspection, permission prompts, capture and media controls. |
| Android | Persistent signing key, update over a prior installation, media permissions, capture lifecycle, wallpaper, document providers and sustained GPU performance. |
| All targets | Record OS, device, GPU, accessibility results, visual timing, power measurements and failures for the [open roadmap checks](ROADMAP.md). Validate real recordings and connected devices where applicable. |
| Distribution | Record the final commit, validate artifacts from that commit, test signed upgrades and verify the published checksums using the [release guide](RELEASE.md). |

## Release staging

[GitHub Actions run 51511255050](https://github.com/massonsky/Tidelight/actions/runs/51511255050) covered base commit `bb19b0ce60`. Frontend, Android, Windows, Linux and Intel macOS jobs passed. GitHub reported that it could not allocate a hosted Apple Silicon runner. The job was cancelled before compilation. The current working tree has no hosted result.

Nine local release selection tests passed. A temporary staging directory passed `sha256sum -c` using the four local packages listed above and placeholder macOS files. The isolated Tauri update test also passed with a disposable key, the local DEB and NSIS installer, and two placeholder Mac archives. No installation, native macOS validation or publication took place.

## Panorama cues

The shared desktop clock selected a cue on beat wrap after a brief interruption, held its phase while paused, transitioned to the drop and cleared the cue on exit. The JavaScript test ran two independent renderer contexts with negative display origins and different sizes. One advanced 12 frames at 30 Hz. The other joined 400 ms into a one-second transition using a snapshot 150 ms old. Both selected Silk and Singularity, matched camera zoom, light and opacity, and produced the same orbit-to-tunnel segment correspondence and progress. The test also covered pause, reduced motion and manual restoration. Projection is capped at 250 ms. Local audio smoothing, renderer scheduling, physical display refresh and compositor timing can still differ.

The Android bridge test delayed the initial write, queued a preview and changed cinematic settings during a visibility change. It observed one preview with the latest values and one final pause update without opening a second preview. It used simulated IPC. No Android Activity was launched.

All 151 JavaScript tests passed with GLSL validation enabled. The Linux desktop suite passed 44 tests with nine opt-in tests excluded. The rebuilt Linux and Windows executables each matched the complete standalone rendering document with 55 inline resources in addition to the Tauri resource checks. An edited HTML copy failed verification. Android assets matched the preview APK. No monitors, phones or graphical sessions were used.
