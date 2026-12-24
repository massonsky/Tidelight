# Tidelight roadmap

Check off a feature once implemented and verified. Record device checks separately. Version headings are milestones, not published tags. Keep desktop and Android working throughout. Run checks without starting graphical sessions.

## v0.1.1 · Windows stability

- [x] Match localized Yandex Music sessions, handle player volume ranges and pin writes to the displayed control. Cover the 40% to 100% case in tests.
- [x] Distinguish player and mixer in the tray and invalidate stale popup controls after a failed write.
- [x] [Check delayed volume readback](VERIFICATION.md#volume-and-island-controls) after a single Windows player write. Cancel queued player changes on failure. Reject stale media controls in the popup and wallpaper islands.
- [x] Follow Windows audio from the selected application root through verified same-image children. Bind requests to process creation time without JavaScript precision loss. [Test process reuse and small volume changes](VERIFICATION.md#volume-and-island-controls) with fixtures. Cross-check Windows GNU tests with Clippy.
- [x] Keep inertial wheel events and held slider input bound to the original volume control. Restore the last confirmed popup level after release. Test stale and rounded values.
- [x] Protect native tray wheel gestures across app and backend changes. Accumulate Windows precision wheel units and [test the player handoff at 100%](VERIFICATION.md#volume-and-island-controls).
- [x] [Show Windows app mixer attenuation alongside player volume](VERIFICATION.md#volume-and-island-controls) in the main island, popup and desktop snapshots. Preserve the full mixer range for multiple active streams. Cancel a held mute press on a changed target or external mute update.
- [ ] Verify player readback, wheel, mute, dragging, tray minimize and restore with Yandex Music on Windows. Test both UI Automation and mixer fallback.
- [x] Test the Windows clipping diameter against CSS limits, portrait, landscape, 100%, 125%, 150% and 200% scaling and square fullscreen regions.
- [x] [Synchronize native clipping and WebView controls](VERIFICATION.md#window-mode-transitions) after F11, maximize, restore, focus and visibility changes. Suppress the Windows shadow before window creation. Check rapid toggles, failed transitions and delayed replies without a graphical session.
- [ ] Check native clipping and shadows on Windows at mixed DPI, including resize, maximize, F11 and restore.

## v0.2.0 · Audio analysis

- [x] [Recover manual capture](VERIFICATION.md#manual-source-recovery) after a player restart. Wait on ambiguous matches, retain explicit transport selection and reject unrelated Linux clients sharing a cgroup. Exercise live discovery and capture across two player processes.
- [x] Verify system and per-process capture on private Linux PipeWire. Selecting the silent process kept all 32 bands at zero while the other process played the ALSA noise sample. Switching back recovered signal. Disconnect cleared the frame. Read back 40%, mute, unmute and 100% on the target stream, with a second stream at 63% and unchanged sink volume. This covers the Linux mixer only.

- [x] Estimate BPM, beat phase and confidence. Predict the next beat and compensate for rendering latency.
- [x] Normalize visual sensitivity adaptively. Estimate energy, dynamics, vocal-range activity, percussion, silence, intro, verse, buildup, drop and chorus.
- [x] Add a [streaming annotation evaluator](VERIFICATION.md#annotated-audio) and CI tests. Measure short speech, a pause and broadband noise. The original mean on noise exceeded the speech response.
- [x] Reduce noise response with normalized autocorrelation at 8 kHz. Verify eight recorded announcements against noise at two levels in the Linux CI test. Keep singing and structure evaluation open.
- [x] Reject false drops and choruses on 36-second loops of eight ALSA announcements and a noise recording. Test a returning phrase past the two-minute history limit. [Results](VERIFICATION.md#annotated-audio).
- [x] [Measure speech under recorded background noise](VERIFICATION.md#speech-under-background-noise) with eight announcements. At equal RMS the revised Rust voice cue crossed 0.5 on 79 of 377 active frames, up from 34, with no hits in 52 quiet frames. Include the regression test in Linux CI.
- [ ] Evaluate vocal and section estimates against annotated recordings. Sustained midrange instruments and repeated backing patterns can cause false positives.
- [x] Map sub-bass to distortion, bass to pulse, percussion to light waves, mids to flow, vocal-range activity to shape, highs to sparks, drops to automatic scene changes and sustained silence to a fade. Independently varied eight shader inputs across all 11 built-in scenes on offscreen Vulkan. JS tests cover drop transitions, silence and recovery.
- [x] Verify matching desktop byte and Android float analysis, tempo changes, missed beats, quiet passages and stream resets in automated tests.
- [ ] Measure capture-to-display timing on hardware. The current projection uses FFT centering, half the IPC round trip, frame duration and an attack allowance.

## v0.3.0 · Scenes

- [x] Nebula (volumetric clouds), Liquid Metal (reflection and refraction), Aurora (layered lights), Singularity (lensing), Ocean (water).
- [x] Plasma (arcs), Particles (reactive structures), Silk (translucent ribbons), Fractal (continuous zoom), Vinyl (spinning cover).
- [x] Blend scenes on estimated phrase boundaries and preserve existing visualizations.
- [x] Render and inspect the [landscape](media/scene-gallery.webp) and [portrait](media/scene-gallery-portrait.webp) galleries. Add atmospheric shading, drifting clouds and stars to Ocean.
- [ ] Verify visual quality, transition timing and GPU frame time on physical desktop and mobile displays. Automated tests cover shader compilation, scene selection, beat counting, interruption and artwork races.

## v0.4.0 · Island and lyrics

- [x] Animate artwork changes and cover glow, show the live spectrum, volume expansion, seek previews and compact track notifications.
- [x] Switch active players, expose supported favorite actions, choose position and hide the HUD completely.
- [x] [Reject stale transport commands](VERIFICATION.md#volume-and-island-controls) after a player change during a local press, seek or queued native tray event. Bind fractional trackpad movement to the original volume target.
- [x] Pin and drag the separate tray mini-player without a second visualizer or audio capture. Keep Android free of floating overlays.
- [ ] Measure pinned idle power, check desktop compositor placement and validate favorite actions with supported players on physical devices.
- [x] Support optional local LRC, line and word timing, fading, highlighting, karaoke, adaptive contrast, typography and placement.
- [x] Use Android's document picker for LRC files. Bind the picker to the current track on both platforms and reject malformed UTF-8. [Verify streamed documents and optimized Android callbacks](VERIFICATION.md#lrc-document-import).
- [x] Bind Linux media controls to the player’s D-Bus owner and track, compensate for delayed session scans and [test karaoke against VLC positions](VERIFICATION.md#linux-media-sessions-and-karaoke).
- [x] Share a position clock between LRC and the controller timeline. Account for per-player sampling delays on Linux and Windows, Android playback state and the macOS Music and Spotify scripting path. [Simulate varying speed, callback delay and session stalls](VERIFICATION.md#linux-media-sessions-and-karaoke).
- [x] Sample the two-line lyric area after rendering the equalizer and effects on WebGL and wgpu. Switch text colors and add a local backdrop for mixed brightness. [Check 72 rendered regions](VERIFICATION.md#karaoke-contrast) in Linux CI.
- [ ] Verify file selection, lyric readability over high-contrast scenes and visible sync against live playback on devices. Measure readback cost and the effect of font smoothing and transitions on physical screens.

## v0.5.0 · Scene editor

- [x] Apply six reaction presets independently of scene and palette. Save local sets, remove them, clear bindings and undo a replacement.

- [x] Edit background, geometry, post-processing and audio mappings per parameter. Include bloom, chromatic aberration, grain and liquid distortion.
- [x] Preview animated presets, favorite, randomize, browse user creations and import/export validated .tidelight files.
- [x] Select presets by artist, album or genre.
- [x] [Resolve late metadata](VERIFICATION.md#late-metadata) in priority order, retain manual settings and keep the current recording's phrase clock and island notification stable.
- [x] Check schema, collision handling, invalid and oversized files, rule priority, picker and export wiring, route persistence and decay. Linux release executable and Android ARM64 preview built from the shared web assets. 74 JS tests passed, 9 core and 16 desktop Rust tests passed, 2 ignored. Clippy passed for Linux, core and Android ARM64.
- [x] Use the Android system document picker, bound reads from providers with unknown file size and report the saved Downloads name. Test the [desktop writer and Android reader together](VERIFICATION.md#scene-file-exchange).
- [ ] Check the native file picker and Downloads round trip on devices, including Android content providers. Inspect card readability and GPU cost. Miniatures preview the background and geometry without the full-window effects pass. The gallery is local.

## v0.6.0 · Wallpaper

- [x] Stop hidden wallpaper polling and discard replies from before a visibility change. Restore a paused scene on wake and skip glass animation while suspended. [Repeat 100 simulated visibility cycles](VERIFICATION.md#wallpaper-visibility) on each desktop transport and test Android still-frame restoration.
- [x] Persist monitor assignments, apply individual presets and project the WebGL background and equalizer onto a shared panorama. Synchronize time, color, rotation and automatic scene changes in Rust.
- [x] Add pointer parallax and Android wallpaper touch and page offsets. Respect reduced motion.
- [x] Add desktop power and visibility policies, a low-motion idle fade after silence and slower frame polling. Windows listens for display power and checks foreground bounds, Plasma filters tasks by screen and observes session locking, macOS checks occlusion and Low Power Mode. Android uses wallpaper visibility and the existing thermal and power policy.
- [x] Verify 82 JS tests including tile seams, per-display preset fallback, shared clock, power budgets and shader compilation. 18 desktop and 9 core Rust tests passed, two ignored. QML lint, Rust Clippy, Linux release executable and Android ARM64 preview packaging passed. Windows wallpaper module checked against the MSVC target using a separate compile harness with audio and tray stubs.
- [x] Refresh native wallpaper windows on stable topology changes. Detect primary display, DPI, monitor order, size and origin. Keep per-monitor presets by ID and retry on a failed change. Tests cover adding and removing displays, restoring previous bounds, transient empty layouts and stopping while a refresh is pending. KDE only refreshes existing wallpaper views.
- [x] Suspend live FFT and tempo analysis after 500 ms without consumers across desktop and Android. [Verify idle and recovery](VERIFICATION.md#live-audio-standby) on private PipeWire plus paused OBS and simulated WebView visibility changes.
- [x] [Compare rendered panorama tiles](VERIFICATION.md#panorama-edges-and-scene-galleries) against full landscape and portrait frames for all 11 scenes and one transition. Scale the smoke blur from a shared desktop radius across mixed-DPI views.
- [ ] Validate suspend and wake with physical displays and full-screen games. A session lock on KDE is only a proxy for display sleep. Measure actual GPU and battery use, check mixed DPI, screen changes, parallax and edge continuity with blur. Check native window placement and primary display changes on Windows and macOS.

## v0.7.0 · Native renderer

- [x] Separate capture inputs and analysis in tidelight-core, share native scene rendering in tidelight-renderer and Tauri render commands, preset envelope and media request checks in tidelight-platform. Device acquisition, file sinks and transport implementations stay platform-specific.
- [x] Add an opt-in wgpu background renderer for desktop and Android with Vulkan, DX12 and Metal. Compile shared GLSL to WGSL at build time and cache the pipeline and bindings in memory. Adapt resolution and show adapter, FPS and frame preparation latency. Keep WebGL for wallpapers and previews, and WebView composition for the equalizer, effects, HUD and lyrics.
- [x] Render all 11 scenes on headless Mesa Vulkan (llvmpipe) with coverage of audio response, cover reuse, row padding and resizing. Check WGSL translation to HLSL and MSL. The renderer crate passed cargo check for Windows x64 MSVC and both macOS architectures. Built the Linux executable and signed Android ARM64 preview. 85 JavaScript and 32 Rust tests passed, two desktop tests ignored. Added the offscreen test to Linux CI.
- [x] Cache four recently used Shader Studio pipelines per GPU device. Tested reuse, reset, eviction and recovery after invalid input on offscreen Vulkan.
- [x] Persist the built-in Vulkan pipeline cache in the app cache directory on compatible desktop and Android adapters. Limit the payload to 16 MiB, replace it atomically and validate the adapter, driver, shader sources and checksum. Test renderer recreation, damaged cache recovery, adapter changes, file size limits and Unix access restrictions. Display cache status in graphics diagnostics.
- [x] [Recover from delayed renderer jobs](VERIFICATION.md#renderer-recovery). Bound shader compilation and startup waits in the WebView. Disconnect active GPU jobs without waiting on the driver lock. Test fallback, delayed replies, retry limits and replacement device isolation on headless Mesa Vulkan.
- [x] [Break down frame time](VERIFICATION.md#frame-timing) on demand and check the native byte layout across Rust and JavaScript with and without row padding.
- [ ] Verify Tauri presentation, fallback and sustained frame delivery on physical GPUs. Measure IPC overhead, actual display latency and battery impact on Android. Test Metal and DX12 on hardware and confirm the full Windows and macOS bundles in CI. The native path currently copies pixels into the WebView. Measure cold and warm startup times on physical Vulkan adapters.

## v0.8.0 · Cinematic mode

- [x] [Distinguish same-title recordings](VERIFICATION.md#linux-media-sessions-and-karaoke) in Cinema and karaoke using native IDs or track numbers when available. Keep late album and artwork updates separate from track changes. Exercise seek and two playlist changes in isolated VLC.

- [x] [Restart the cue timer at a track boundary](VERIFICATION.md#gapless-cinema). Discard stale spectrum responses, clear native output immediately and synchronize wallpaper cue history without rewinding the scene clock.

- [x] [Hold cinematic cues](VERIFICATION.md#cinema-and-reactions) for 8, 16 or 32 seconds during music, allow a return from silence after its three-second fade window, filter brief drops, display cue assignments and timing, and exit from the Scene tab. Keep camera motion opt-in across desktop, Android, wallpaper and export.

- [x] Direct smoke, geometry, particles, spatial transitions, 3D equalizer and fade through the six song sections.
- [x] Remember per-track visual choices for repeat playback. Opt-in local storage holds 128 edited configurations, with exact song recall above artist, album and genre rules and a per-song or full clear action.
- [x] Reset DSP history on gapless song changes. Checked all six cues, transient rejection, reduced motion, manual fallback and recall with 91 JS tests and 33 Rust tests, including offscreen Vulkan. Two desktop tests ignored. Built Linux and verified a test-signed ARM64 APK.
- [x] Share Cinematic Mode cue selection, transition time, camera and spectrum morph progress across panorama tiles. [Exercise a late join and pause](VERIFICATION.md#panorama-cues) with mixed update rates. Keep individual presets independent.
- [x] Serialize Android wallpaper saves and retain the last visual snapshot when a preview request overlaps a visibility change.
- [ ] Check cue timing and synchronization across physical monitors and Android WebViews with real playback. Sections are estimates. The Canvas fallback keeps smoke and changes the spectrum, light and zoom.

## v0.9.0 · Integrations

- [x] Transparent equalizer as an opt-in desktop OBS Browser Source. Tested read-only routing, an embedded page and live visual state over loopback. Alpha compositing and timing in OBS still need a graphical check.
- [x] Desktop MP4 and WebM export with user-selected audio. Reuse the WebGL scene and 60 Hz Rust analyzer with a separate render clock and FFmpeg. Added a Linux CI test for muxing, the last partial hop, cancellation, stream types, frame counts and timing. Local FFmpeg and ffprobe checks passed using digital silence and test frames. 96 JS tests and 22 desktop Rust tests passed including the separate video integration test. Two desktop tests need a virtual sink. Rebuilt the Linux binary and ARM64 preview.
- [x] Test [one-minute HD exports on Linux](VERIFICATION.md#hd-export-and-cancellation) from recorded speech. Verified every MP4 and WebM frame timestamp and marker, partial final hop, decoded sample alignment at three positions and cancellation while FFmpeg waits on its input pipe. Added this regression to Linux CI.
- [x] Reserve an export ID before encoder startup. Reject late frames and cancellation for a previous export. Test the seven audio formats in both containers and [three-minute HD speech exports](VERIFICATION.md#hd-export-and-cancellation) on Linux. Add all three timing tests to Linux CI.
- [x] Enable the same four FFmpeg regressions on Linux, Windows and both macOS runners using [one speech fixture](RELEASE.md#desktop-video-regression-tests). Require every named test to run. Hosted results remain pending.
- [ ] Verify the native picker, WebView frame readback, prolonged HD encoding and audio sync with real files on all three desktop systems. Export omits lyrics and uses the procedural Vinyl label. The Android build does not expose desktop export.
- [x] Paired browser remote for one phone on a trusted private IPv4 subnet. Explicit desktop approval, timed sessions and disconnect controls. Tested loopback pairing, control dispatch, expiry, rejected requests and both UI flows with simulated DOMs. HTTP is unencrypted.
- [x] Test [remote playback on loopback](VERIFICATION.md#remote-playback-on-loopback) with console VLC. Bind playback and volume actions to the current track and volume target. Reject stale commands after a change.
- [x] Recover from lost phone responses with status checks only. Prioritize desktop disconnect and approval over polling. [Test the embedded controller and Rust server together](VERIFICATION.md#remote-playback-on-loopback) and check that desktop packages contain the current phone page.
- [ ] Check phone browsers and host firewall behavior on physical LANs. Verify actual media commands against each desktop player.
- [x] Opt-in WLED DRGB lighting for the visible desktop scene and equalizer. Tested edge order, reversal, whole-frame averaging, smoothing, opt-in, pause and a 490-LED packet on loopback.
- [x] [Send rendered scene colors to a loopback UDP receiver](VERIFICATION.md#wled-scene-sampling). Match LED distribution to the viewport, crop background overscan, retain fractional smoothing and discard previous connection packets. Report average sample preparation time in the WLED panel.
- [x] Share the processed frame with WLED and karaoke contrast before HUD refraction. Test ordering, the direct scene fallback and paused HUD redraws.
- [ ] Check a physical strip and GPU readback cost at 15 Hz with effects on and off. The sender is inactive while the main view is hidden.
- [x] Local integration checkpoint. 101 JavaScript tests and 42 distinct Rust tests passed, including FFmpeg, TCP and UDP loopback and headless Vulkan. Two virtual-sink desktop tests were not run. Linux and Android ARM64 Clippy passed. Built Linux and a fresh test-signed ARM64 APK and verified its alignment, signature and shared assets. No GUI, real LAN or physical strip was used. CI changes are local.
- [x] Add a full-screen visual screensaver with opt-in desktop idle detection (Wayland, X11, Windows, macOS), manual preview, standalone CLI, Windows /s and Android DreamService. Check startup flags, one launch per idle period, dismissal events and Android settings routing. Verified the service registration and permission in a test-signed ARM64 APK. Windows CI stages a separate .scr archive.
- [x] Implement Windows `/p HWND` and `/p:HWND` in a dedicated child WebView. Read visual settings without writes, tray, controller, or audio. Check launch parsing, host resizing and loss, JS storage and IPC isolation. Cross-build x64 with MinGW and verify the archive against both the executable and loader.
- [x] Implement the native macOS screen saver source, Metal shader generator, configuration sheet, frame scheduler and packaging steps for Apple Silicon and Intel. Check all 77 native frame packets on offscreen Vulkan and compile the C frame code for both Apple targets. See [verification scope](VERIFICATION.md#macos-screen-saver).
- [ ] Exercise idle and resume, lock/sleep and focus behavior on live systems. Desktop targets one screen. Verify embedded preview placement, scaling and closure in Windows Control Panel. Build and validate the macOS .saver bundle with Xcode on both architectures. Verify Metal rendering, configuration persistence and dismissal in the system host. Verify the .scr artifact on Windows and Android DreamService on hardware.
- [x] Add WGSL Shader Studio for desktop and Android wgpu with local drafts, bounded function bodies, compiler diagnostics, three examples and rollback on invalid edits. Tested all three examples, audio uniforms, rollback and reset on headless Mesa Vulkan. The main view is the only target. 106 JS tests passed. Built Linux and signed an ARM64 preview.
- [x] Add [offline compilation](VERIFICATION.md#offline-shader-compilation) for the fullscreen vertex stage, scene fragment stage and three Studio examples to desktop CI. Check compiled container headers. Linux passed locally. Windows SDK and Xcode runs are pending.
- [ ] Validate on DX12, Metal and mobile Vulkan. Check typing and editing on a device.
- [x] Artwork themes independent of smoke colors, with a shared glass tint, reduced-motion handling, classic reset and synchronized secondary controls.
- [x] Experimental on-device matching for user-labeled 12-second excerpts when session titles are unavailable. Tested synthetic meter readings, offsets, gain, silence, capture interruption, ambiguous labels and failed writes.
- [x] Extend recognition to 32 local references up to ten minutes each. Add long live learning on desktop and Android, desktop file import using FFmpeg and the shared analyzer, backward-compatible storage, individual removal and offset matching at 100 ms intervals. Tested import duration limits and digital silence, quota failure, title changes, gain variation, interrupted capture and conflicting labels.
- [x] Headless load probe (tests/recognition-bench.cjs) matched all 32 generated spectral fixtures. A local Node run across 224 lookups measured 3.42 ms median and 4.24 ms p95. Also passed 122 JavaScript tests and 35 distinct desktop Rust tests including the separate FFmpeg integration. Two virtual-sink tests were skipped.
- [x] Weight live spectrum readings by elapsed time, attenuate broadband changes and refine promising offsets by ±50 ms. The [recorded speech test](VERIFICATION.md#local-recognition) passed 1,728 combinations of capture timing, gain and source order. The Linux workflow now runs this test.
- [x] Preserve fingerprint timing across short WebView stalls. Exclude unreliable differences from both sides of the match and reject sparse queries. Repeat the full speech matrix with a polling interruption for 3,456 cases in total.
- [x] [Track Android capture lifecycle](VERIFICATION.md#android-capture-lifecycle) across startup failure, cancellation, service loss, pause and WebView recreation. The Java session checks, 136 JavaScript tests and optimized ARM64 APK inspection passed.
- [ ] Measure recognition on independent music recordings and mobile hardware. Verify the native picker and capture lifecycle. Only registered passages can be identified offline.
- [x] Optional automatic desktop startup checks and user-confirmed installation. Pin the key at build time and verify signed versioned package names. Test the four-target release feed with a disposable key, reject modified input and check the UI confirmation path.
- [x] [Rehearse signed downloads](RELEASE.md#rehearse-desktop-updates) with the Tauri updater on loopback. Clear outdated install offers after a failed refresh. Require all four real desktop packages in the CI rehearsal.
- [x] Add optional Android signing certificate pinning on tag builds. [Rehearse matching, replaced and missing keys](VERIFICATION.md#android-signing-rehearsal) on the built ARM64 APK before the CI signing step.
- [ ] Configure owner signing credentials and test upgrades on packaged installations. Unattended installation is disabled. Android uses standard APK signing.

## v1.0.0 · Release readiness

- [x] Build and inspect the Linux DEB and Android ARM64 preview from a [clean source snapshot](VERIFICATION.md#clean-source-builds). Verify all 340 input files remained unchanged. Run 155 frontend tests and the Android capture session checks.
- [x] Share version validation between CI and local package instructions. Verify desktop Cargo inheritance, reject conflicting Android or desktop versions and tag mismatches, and inspect the Windows installer with the resolved version.
- [x] Document setup, migration and signing in [RELEASE.md](RELEASE.md). Add static markup checks and CI checks for native installer metadata.
- [x] Local headless checkpoint. 112 JavaScript and 48 distinct Rust tests passed including Vulkan offscreen, FFmpeg, loopback and signing. Two additional desktop tests require a virtual sink. Verified amd64 Debian package metadata and ARM64 preview APK signature, alignment, service declarations and web assets. Version remains 0.1.0.
- [x] Cross-compiled the full x64 Windows desktop app on Linux with MinGW. Windows GNU Clippy passed for all targets. Verified the unsigned NSIS installer against the built executable and WebView2Loader.dll, accounting for Tauri's bundle marker. Rebuilt and checked the Linux amd64 Debian package and Android ARM64 test APK. 113 JS tests, 32 desktop tests and five renderer tests passed including isolated scene responses and cache eviction. The FFmpeg integration test passed separately and is included in the total. Two virtual-sink tests remain excluded.
- [x] Rust-only cross-check and Clippy passed for both macOS architectures using Darwin headers from Zig and the capture dependency’s documentation mode. This excludes its Objective-C bridge, linking and DMG packaging. CI now requests both app and DMG, checks the app identifier, audio and automation usage descriptions, CPU architecture and links to CoreAudio and ScreenCaptureKit.
- [x] Clean local source snapshot passed 116 JS tests and UI markup checks. Included tracked and untracked project sources without generated build directories or root video clips. All seven Rust manifests had lockfiles. Linux desktop tests passed (34 with three ignored by default), plus Clippy on Linux and Windows GNU.
- [x] Linux desktop regression run on Ubuntu 26.04 with WirePlumber 0.5.13. All 37 distinct tests passed across 34 default tests, one FFmpeg export test and two [private PipeWire tests](RELEASE.md#linux-audio-regression-test). Clippy passed with warnings denied. The Ubuntu 24.04 hosted job still needs verification.
- [x] Compare the packaged Linux binary against the release build, allowing the Tauri bundle marker. Verify launcher and icon paths. Inspect the merged Android manifest, optimized Tauri plugin callbacks and ARM64 load segments in the signed APK. [Local positive and negative checks](VERIFICATION.md#package-content-checks) passed.
- [x] Record per-platform package digests and commit IDs. Check downloaded bytes before signing and again at publication. Test stable and preview asset selection locally.
- [x] Check both HTML pages and all 57 scripts and styles in the signed Android APK’s Rust library as well as the raw wallpaper resources. Reject a stale binary despite a fresh Cargo cache.
- [x] Compare all 57 top-level JavaScript and CSS sources with embedded Tauri resources in Linux and Windows release binaries. Reject a modified source. Apply the check to both Mac app bundles in CI.
- [ ] Confirm both macOS runners can attach the DMG read-only and compare its app contents with the update bundle. This step is configured in CI and still requires macOS.
- [x] Keep [live source lists](VERIFICATION.md#live-source-lists) open during discovery, retain the highlighted app or session by ID and prevent accidental selection when an entry disappears. Check keyboard behavior with simulated events.
- [ ] Verify live accessibility, performance and compatibility. Validate hosted CI artifacts for Windows, Linux, both macOS architectures and Android. No hosted build or tag was started here.
- [x] Record [local package checks, SHA-256 hashes and outstanding device limitations](VERIFICATION.md). Repeat verification on the final signed artifacts before publication.
