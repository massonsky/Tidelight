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
- **Windows** uses the Explorer desktop layer. **macOS** uses desktop-level windows. Both create a separate wallpaper view per monitor and keep the desktop controls on the primary screen. Both integrations are experimental.

Open **S → Живые обои** before switching to wallpaper mode. **Одна сцена** repeats your current settings on each screen. **Разные пресеты** lets you select a monitor and assign a saved preset. **Панорама** spreads the WebGL scene and equalizer across the monitor arrangement, including vertical layouts. It shares a clock across views and renders only the visible tile on each display. Audio capture and beat detection remain shared. Windows and macOS automatically reposition the wallpaper and controls after confirming a stable monitor layout. The controller checks every three seconds. Presets follow uniquely named displays. Identically named displays use position as a fallback. KDE refreshes the layout of active wallpaper views and leaves the wallpaper selection for new desktops to Plasma.

Set **Параллакс** to zero to disable pointer motion. Desktop wallpapers target 30 fps and slow down during silence. Battery saving targets 15 fps when the battery is discharging on Linux or Windows, or Low Power Mode is active on macOS. A covered display can drop to 6 fps. Automatic pause uses full-screen windows on KDE and Windows and window occlusion on macOS. Full-screen video may trigger the same pause as a game. Disable **Пауза при полноэкранной игре** to keep the scene moving in that case. Windows listens for display power events. KDE checks the session lock. Exact behavior depends on the compositor.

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

### Pin the desktop mini-player

Open **Мини-плеер** from the tray and use the pin beside the close button. The panel stays above other windows when you move away or switch applications. Drag the track area to reposition it. Use the pin again to restore automatic dismissal, or close the panel with **Esc** or **×**. Pinning lasts until the panel closes. Window placement depends on the desktop compositor.

## Rhythm and movement

Open **M** while capturing audio to see the estimated song section and tempo. Once bass hits form a stable pattern, Tidelight anticipates the next beat to time smoke pulses, color changes and equalizer transitions. With an irregular rhythm, the visualizer follows detected hits directly. Adaptive sensitivity affects only the visuals.

Desktop, Android and live wallpapers share the Rust analyzer. The vocal-range cue combines midrange energy with short-term periodicity to reduce the response to broadband noise. A drop needs a surge of energy with low bass. A chorus needs a spectral pattern that returns after a contrasting passage. Instruments can resemble a voice, and a repeated passage may be labeled as a chorus.

## Now playing

Select **S → Dynamic Island** to move the island left, center or right and toggle compact track notifications. Hover over the seek bar to preview a time. **U** hides both the island and the lower controls until you press it again.

When multiple media sessions are available, open **M** and choose a player to control. Selecting a player leaves manual capture alone and directs the transport and volume controls to the chosen player. In Auto capture mode the visualizer also follows that player. Selecting a new desktop capture source clears the player override. The favorite button appears when Android advertises a writable heart rating or macOS Music exposes a favorite flag via Automation.

### Artwork themes and offline recognition

Open **S → Стекло → Тема** to tint the interface using the current artwork. Choose a soft or saturated tint, or return to classic glass. This preference is independent of the smoke and equalizer palette. The tray player and desktop controls receive the same target colors. Missing artwork uses the ocean palette.

Open **M → Локальное распознавание** and enable matching. You can build a private library in three ways.

| Action | How it works |
|---|---|
| **Запомнить 12 с** | Select a capture source, type a label or accept the session title, then play the passage. |
| **Запомнить трек** | Start capture at the beginning of the song. Keep the visualizer visible. Select **Сохранить трек** after at least 12 seconds. The app also saves when the session title changes after 12 seconds, or at the ten-minute limit. |
| **Из файла…** | On desktop, choose a local audio file lasting 12 seconds to 10 minutes. FFmpeg must be in PATH. Leave the label blank to use the filename. No live capture is needed to import. |

Only the captured portion can match. Hiding the window, changing capture sources, or losing the audio stream interrupts live learning. Select a saved entry to delete it with **Удалить запись**. Use **Очистить** twice to erase the entire library. Disabling matching keeps the data on this device. The library retains the latest 32 labels and spectral fingerprints. Existing 12-second entries still work.

After roughly six seconds of a familiar passage the island can show its label when the media session has no title. Local matching stores no audio or source paths and calls no online catalog. It cannot identify an unregistered track. Time stretching, competing audio, or a different recording may prevent a match. Run `node tests/recognition-bench.cjs` to measure lookup time on synthetic meter readings for 32 ten-minute references. The [offline speech test](docs/VERIFICATION.md#local-recognition) checks matching under gain changes, uneven polling and similar but unregistered sequences.

### Local lyrics

Open **M → Текст песни → Открыть LRC…** for the current track. Choose **По строкам** for one line or **Караоке** for word highlighting and a preview of the next line. Enhanced LRC word timestamps determine when each highlight moves. Regular LRC files advance one line at a time. Positive timing adjustment brings the text forward. The timeline and lyrics follow the reported playback speed. If a playing session stops reporting its position for three seconds, the timeline stops advancing and the lyrics hide until the next position update. Font, size, placement and display mode are saved locally.

Use a UTF-8 file up to 512 KB. The player must report its playback position. Tidelight keeps the lyrics in memory, clears them on track or session changes and never sends them to the wallpaper or a remote service.

Lyrics adapt to the brightness behind both lines, including the equalizer and full-screen effects. A translucent backdrop helps on mixed backgrounds. Where the WebView reports a preference for higher contrast, karaoke uses white text on black and underlines the active word.

Android opens the system document picker without requesting access to your entire library. Some providers list `.lrc` files as generic documents, so the picker shows all file types. Cancelling keeps the current lyrics. If the song changes while you choose a file, open the picker again for the new song.

### Choosing a source

For a single desktop app, open **M** and select its process. If it exits, Tidelight waits for a unique match and reconnects without switching to the system mix. Linux also checks the process name because several apps can share a group ID. If the panel says **Выберите процесс**, choose the intended instance. Selecting **Без звука** cancels automatic reconnection.

Press **M → Авто** (Auto) to follow the playing media session. Tidelight matches its process or application name to an audio stream, falling back to system output when the match is ambiguous. **В приоритет** gives one app priority among simultaneous players. Auto mode and the preferred player persist across restarts. Choose **Без звука** to stop audio capture. Cover mode can still read session artwork.

[See the Dynamic Island in action](island-split.mp4). Move the pointer to reveal both glass controls. Hover over the top capsule for playback and volume. In fullscreen, window controls are hidden. In windowed mode, a second glass capsule detaches to the right with minimize, maximize and close controls. [Move the window](move-window.mp4) by dragging the visualization background, track artwork, or title. Click the track to open sound sources. Double-click the logo or waveform to maximize or restore the window. Double-click the background to toggle fullscreen. The mini equalizer appears after you select a sound source and follows the main equalizer palette, including custom colors and cover transitions.

[Control playback from the island](playback.mp4). Hover over the track to pause, resume, or skip to the previous or next track. Click or drag the timeline to seek. The player determines which controls are available. **Space** still pauses the visualization independently.

[Adjust application volume](app-volume.mp4) with the slider or scroll anywhere over the island. Click the speaker to mute or restore the previous level. The control targets the matched application, so browser tabs sharing its audio process can change together. If no application can be identified, Tidelight leaves system volume untouched.

Linux uses `pactl` with PulseAudio or PipeWire-Pulse and follows child audio processes belonging to the selected app. If the stream is unavailable, click the message in the volume row to choose a source. On Windows, Tidelight follows audio sessions from the selected process and verified descendants running the same executable. This includes players that move playback to a child process. It uses a uniquely identifiable, writable player volume slider exposed through UI Automation (English or Russian labels). For supported browsers, the window title must include the track title. Otherwise the slider controls the application in the Windows volume mixer, where 100% leaves the player’s internal level unchanged. In the expanded island, **Плеер** marks the internal slider. The smaller **Микшер** line gives the independent Windows app level. A range indicates multiple streams at different levels. If **Микшер** is the main label, the slider controls those streams directly. Mute uses the application audio session. On macOS, Music and Spotify use Automation and mute by setting the player volume to zero. The previous level is remembered while Tidelight is running.

Click the track or press **M** to see the cover, player, title, artist, album, playback time and available metadata. **Скопировать ссылку** copies the track URL when one is available. Browser playback can share a single audio stream across tabs.

| Platform | Session source |
|---|---|
| Linux | MPRIS over the desktop session bus |
| Windows | Global System Media Transport Controls (SMTC). Standard session properties usually omit the track URL. |
| macOS | Music and Spotify via Automation. For system-wide Now Playing including browsers, optionally point `TIDELIGHT_MEDIAREMOTE_DIR` to a trusted directory containing [mediaremote-adapter.pl and MediaRemoteAdapter.framework](https://github.com/ungive/mediaremote-adapter). |

[Watch the cover transition](cover-palette.mp4) · Press **7** to select **Обложка**. Tidelight samples the artwork locally and blends its dominant hue and accent into the smoke. Choose **В цвет дыма** for a matching equalizer. Fixed palettes keep their own colors. The mode reads system media sessions even when audio capture is off. Missing or unreadable artwork fades to ocean tones.

The player determines which fields are available. Remote artwork loads over HTTPS. For optional online metadata, install [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) on PATH and enable **Дополнять данные по ссылке через yt-dlp**. Tidelight probes supported public track links without downloading audio or searching by title. This option is off by default.

## Effects

**Choose a scene.** Open **S → Сцена** or press **V** to move forward and **Shift+V** to go back. Smoke stays selected on first launch. The WebGL renderer also offers Nebula, Liquid Metal, Aurora, Singularity, Ocean, Plasma, Particles, Silk, Fractal and Vinyl. Vinyl spins the current artwork or a two-tone label when no cover is available. Custom presets and live wallpapers remember the selection.

![Tidelight scene gallery in landscape format](docs/media/scene-gallery.webp)

<sub>Smoke · Nebula · Liquid Metal<br>
Aurora · Singularity · Ocean<br>
Plasma · Particles · Silk<br>
Fractal · Vinyl · Aurora blending into Plasma</sub>

[View the portrait gallery](docs/media/scene-gallery-portrait.webp) · Both galleries use the offscreen wgpu renderer with fixed audio levels. The WebView adds blur, spectrum and glass layers during playback.

**Steady camera.** Camera motion starts off. Enable **S → Сцена → Покачивание камеры** for full-frame movement and cinematic zoom. With motion off, Ocean keeps its horizon level while the waves and light respond to the music. The setting applies across scenes and persists independently of presets. Liquid post-processing and wallpaper pointer parallax have separate controls.

**Cinematic Mode.** Open **S → Cinema и память треков** to enable automatic direction. Choose a minimum interval of 8, 16 (default) or 32 seconds. A new section must persist for 1.25 seconds, or 3 seconds for silence. Once the silence cue has played for 3 seconds, sustained music can bring the spectrum back without waiting out the full interval. The director then waits for the next beat when tempo is reliable. The live label shows the active cue and the earliest possible switch. Open **Как меняются сцены** to see the full sequence of assignments. Use **Выключить** on the Scene tab to return to manual control.

A new title or artist resets the timer when the player supplies both fields. Cinema and karaoke also distinguish recordings with the same title and artist when the player reports different recording IDs or track numbers. Late album and artwork updates leave the timer running and preserve loaded lyrics. Saved scene memory still uses title, artist and album.

The estimated intro starts with smoke. Verses bring in Silk and an orbit, builds use Particles and a helix, drops use Singularity and a tunnel, and choruses use Aurora and a sphere. The outro fades back to smoke. The classifier listens to the current signal, so quiet breaks can resemble an outro. Reduced motion disables camera travel and shape morphs. Selecting a background or equalizer shape manually exits this mode. In panorama mode, a monitor waking during a transition joins the shared scene and equalizer blend at its current position. Individual wallpaper presets take precedence.

**Remember a song.** Enable **Запоминать настройки треков** in the same panel. Edit the visuals or click **Запомнить сейчас**. The app keeps up to 128 configurations locally, including the Cinematic toggle. Matching uses normalized title, artist and album. Title and artist are required. A match overrides preset rules. If settings are open, recall waits until you close them. A manual change takes priority for the rest of the recording. If the album arrives after you save, Tidelight carries your edits to the full song entry. **Забыть трек** removes the current entry. **Очистить память треков** clears all entries. Both features default to off.

**Авто · по фразам** cycles through the ten new scenes. It estimates phrases from groups of 32 beats and can transition earlier at a detected drop or chorus. Without a stable beat, it cycles every 18 seconds of active audio. Silence and reduced motion suspend automatic switching. When WebGL is unavailable, the app uses the Canvas smoke fallback.

| [![Smoke controls over a red and violet sunset gradient](docs/media/smoke.webp)](docs/media/smoke.webp) | [![Glass material controls floating over a wireframe sphere](docs/media/glass.webp)](docs/media/glass.webp) |
|:---|:---|
| **Smoke** · Tune beat sensitivity, pulse strength, drift speed and color smoothing. | **Liquid Glass** · Adjust transparency, blur, refraction and how the glass follows the pointer. |

**Shader Studio.** Open **S → Shader Studio · WGSL**. Try **Кольца**, **Вуаль** or **Импульс**, then choose **Применить в wgpu** or press Ctrl/⌘ + Enter. The editor stores a local draft. Running a draft always requires an explicit action. **Вернуть сцену** restores the built-in background. An invalid edit leaves the previous working shader active. Switch between the last four valid drafts without recompiling them while wgpu stays active.

Write the body of a WGSL function returning an RGB `vec3f`. Its inputs are centered, aspect-corrected coordinates `p`, scene time `time`, four audio levels `bands`, pulse `beat`, volume envelope `energy`, hue in turns `hue` and the middle artwork color `tint`. The function signature occupies line 1 in compiler diagnostics. The editor accepts up to 8192 UTF-8 bytes of straight-line code. Use `select` for conditional colors. Blocks, arrays, attributes and discard are disabled. This changes only the main wgpu view, including Android. Wallpaper, screensaver, video export and gallery previews continue to use the built-in WebGL scenes.

**Screensaver.** Use **S → Заставка → Показать заставку** for a full-screen preview without the HUD. Select a delay to start it automatically while the desktop app runs. The default is off. Keyboard, mouse, touch or loss of focus dismiss it. The saver uses one display and leaves the system lock and sleep policies in place. It receives the active spectrum when capture is already running.

On Linux, automatic idle detection requires the compositor’s `ext-idle-notify-v1` on Wayland or the XScreenSaver extension and libXss on X11. Windows and macOS use system idle time. Manual mode is available with `tidelight --screensaver`. The Windows archive contains `Tidelight.scr`. Extract the whole archive to one directory. Windows uses `/s` for fullscreen and `/p HWND` for the miniature in Screen Saver Settings. The miniature reads saved visual preferences at startup without starting playback capture or the tray. Its placement and lifecycle still need verification in Windows. The macOS app keeps its own idle mode.

**Native macOS screen saver (experimental).** The [separate Metal module](apps/macos-saver) runs without Tauri, audio capture or access to playback metadata. Choose one of eleven scenes or use Automatic for a four-second transition every 24 seconds. Five palettes are available. Preferences are independent of the desktop app. The [build and verification guide](docs/RELEASE.md#native-macos-screen-saver) describes the two architectures and signing status. Host compatibility still needs verification.

On Android, open **Заставка → Открыть системные настройки** and select Tidelight in the system screensaver picker if available. Android controls when the dream starts. The service uses the saved scene and can follow existing playback capture. It starts no capture, requests no new permissions and shows no track metadata.

**Sync a WLED strip (desktop).** Enable [WLED UDP Realtime](https://kno.wled.ge/interfaces/udp-realtime/) on the controller’s default UDP port 21324. Open **S → Подсветка WLED** and enter its private IPv4 address on the same subnet. Set the LED count (1–490), brightness, starting corner and direction. **По периметру** follows the edges of the frame. **Весь кадр** sends one averaged color to the whole strip. Click **Включить подсветку** to start each session.

Tidelight samples the main scene and spectrum after full-screen effects and before drawing the glass controls. It never reads the desktop. With effects off, it combines the background and spectrum directly, applying spectrum brightness where the WebView supports canvas filters. Perimeter mode follows the visible window proportions and excludes the enlarged background margin. The WLED panel shows the average time spent copying and sampling the scene and calculating RGB values over 15 updates. It excludes IPC, UDP delivery and controller response time. WebGL and wgpu are supported. The output is limited to 15 updates per second, or 5 with reduced motion. Transmission stops when the main view is paused, hidden or no longer rendering. The DRGB packet requests a two-second timeout. UDP provides no confirmation of delivery.

**Pair a phone (desktop).** On a trusted private Wi-Fi network, open **S → Пульт на телефоне**, select the computer’s LAN IPv4 address and click **Включить пульт**. Open the displayed HTTP address in the phone browser and tap **Подключиться**. Confirm **Разрешить** on the computer only when the six digits match. Use the phone to control playback, volume, animation, scene, equalizer shape and color mode. Player controls depend on the active media session.

If the connection drops, leave the phone page open. Requests time out after five seconds. The paired controller checks the connection again after delays of 1, 2, 4 and 8 seconds. It never resends a playback or volume action automatically. If the controls stay hidden, tap **Подключиться** to check the existing session. If the phone cannot confirm disconnection, switch off the remote on the computer.

Playback and volume buttons use a counter that changes with the track or volume target. If the phone reports a change, check the current track and tap again. Tidelight discards the old command.

The listener is off by default and accepts a single device on the selected private subnet. Open the link within three minutes and approve the request within one minute. The session ends after two hours or when either side disconnects using the stop button. If you reload the phone page, restart pairing on the computer. Commands and the session token travel over **unencrypted HTTP**. Avoid shared or public networks and port forwarding. No artwork, track metadata or application list is sent.

**Export a video (desktop).** Install FFmpeg on the application’s `PATH` with H.264 (libx264) and AAC for MP4 or VP9 (libvpx-vp9) and Opus for WebM. Open **S → Экспорт видео**, choose a local WAV, FLAC, MP3, M4A, AAC, OGG or Opus file you have permission to use, then choose 720p or 1080p at 30 or 60 fps. **Экспорт в загрузки** writes a new file to Downloads. Keep Tidelight open until the output path appears. **Отменить** interrupts FFmpeg even while a frame is pending. Wait for cleanup before starting a new export. A completed file stays in Downloads.

The export uses a separate WebGL scene and a 60 Hz analysis clock. It includes the selected background, equalizer, color settings, modulation and Cinematic Mode. Full-window effects require WebGL 2. The current cover palette is captured at start. Vinyl uses its procedural label. The video omits controls, lyrics and player metadata. The soundtrack comes only from the selected file. Frames pass through high-quality JPEG before final encoding, and rendering can take longer than playback.

**Stream a transparent spectrum to OBS (desktop).** Choose an audio source and equalizer shape, then open **S → Прозрачный эквалайзер для OBS → Запустить передачу**. Copy the complete URL including `#obs` to an OBS Browser Source on this computer. Set the width and height to your video resolution. The read-only loopback endpoint shares the spectrum, analysis features and visual parameters, including palette colors. The overlay omits the background, HUD, cover, title and audio. Configure audio separately in OBS. **Остановить передачу** closes the listener. Restarting creates a new URL. In Cinematic Mode the overlay fades away in sections without a spectrum.

**Mix full-window effects.** Open **S → Эффекты** (Effects) to combine liquid distortion, blur, bloom, film grain, RGB shift and a vignette. Press **F** to compare the processed scene with the original. The filters affect the smoke and spectrum together while the controls stay sharp. This pass requires WebGL 2.

**Start with a preset.** Press **S** and pick one of nine genres. Try Ambient for slow movement or Drum & Bass for faster changes. Choose **Сохранить как…** (Save as) to keep your own mix of motion, color, equalizer, glass and scene effects locally.

**Reaction presets.** Choose **S → Реакция слоёв на звук → Набор** to apply six starting points for gentle movement, bass, vocals, percussion, rhythmic color or lighting. Each changes only audio bindings. Select **Без привязок** to clear them or **Отменить** to undo the last replacement. Edit a binding and choose **Сохранить набор** to store up to 64 custom sets locally. The bindings also travel with exported scenes.

**Map sound to layers.** Open **Реакция слоёв на звук** in settings. Pick one of 18 continuous parameters and one of 10 signals. For example, enable full-window effects, set bloom to 20%, then map **Свечение** to **Бит** at +35%. A strong beat can raise bloom to 55%. Negative depth reverses the change. Choose **Без привязки** to remove the mapping. Reduced motion disables modulation.

**Browse and share.** Open **Галерея пресетов** to preview backgrounds and geometry, star favorites or generate a random scene. Save a variation with **Сохранить как…**. **Экспорт сцены** writes a versioned `.tidelight` file to Downloads. It includes the current visual settings and mappings. Track metadata, artwork, source choices and automation rules stay local. **Импорт** validates the file (64 KiB maximum) and adds a numbered copy on name conflicts. On Android, choose the file in the system document picker. The app reads only the selected document, without retaining access. If your provider lists the scene as a generic file, select it by its `.tidelight` name.

**Automate selection.** In **Автовыбор по треку**, enter an exact album, artist or genre and select a preset. Matching ignores case and surrounding whitespace. Album takes priority, followed by artist and genre. When tags arrive in stages, only a more specific rule can replace the current match. For example, a late album match can replace a genre match. Opening settings suspends automatic selection. Editing a visual setting stops further rule changes for this recording, even with song memory disabled. Click a rule to remove it.


| Layer | What you can try | Recording |
|---|---|---|
| 2D spectrum | Bars, Mirror, Orbit, Wave, Echo | [Watch in 2D](equalizers.mp4) |
| 3D and 4D projections | Sphere, Spiral, Tunnel, Tesseract, Clifford Torus | [Watch in motion](spatial.mp4) |
| Color | Ocean, Beat, Gradient, Glow, Sunset, Spectrum, Cover | [Explore the palettes](glass-2.mp4) |
| Setup | Select a player, load a preset and recolor a sphere | [Follow the walkthrough](combos.mp4) |

## Native renderer preview

Open **S → Графика и диагностика** and select **wgpu · эксперимент** to try native rendering in the main window. Tidelight requests Vulkan on Linux and Android, DirectX 12 or Vulkan on Windows, and Metal on macOS. The default is WebGL. The choice is saved after the first successful frame. An initialization failure, timeout or bad frame switches back to the web renderer.

A native frame has a ten-second deadline. Startup and Shader Studio compilation each have twenty seconds. If a deadline expires, Tidelight switches back to the web renderer and keeps the shader draft. Select wgpu again to retry. If two previous sessions are still busy, wait for one to finish before trying again. A shader syntax error leaves the last working scene in place.

The panel reports the selected adapter, internal resolution, frame rate and mean frame preparation time. While the panel is open, wgpu shows host preparation, render and readback time, estimated IPC time, WebView layer composition and RGBA throughput in MiB/s. The IPC estimate includes scheduling and serialization outside the Rust command. WebGL timing covers CPU submission. Neither is a measurement of audio-to-display latency. Native resolution adapts to frame cost, with one frame in flight. Readback can be expensive, especially on mobile devices.

The [native renderer](crates/tidelight-renderer/) uses Naga to translate the shared GLSL scenes into WGSL during the build. The GPU pipeline stays in memory across scene and resolution changes. Equalizer geometry, glass, effects and lyrics are composed in the WebView. Live wallpapers and gallery previews keep their WebGL path.

On Vulkan adapters that expose pipeline caching, Tidelight saves one driver cache for the built-in scenes under `gpu/scenes.bin` in the app cache directory. The payload is limited to 16 MiB. The graphics panel indicates whether Tidelight saved or loaded the cache, reused an existing device, or stayed in memory. Driver changes, different shader code and damaged files trigger a rebuild. A loaded cache does not guarantee a faster start. Metal and DX12 use in-memory pipelines. Shader Studio programs are excluded from this file.

## Controls

In the sound and settings dialogs, use **Tab** to focus a list and **Alt + ↓** to open it. Type the beginning of an item name or use the arrow keys, then press **Enter** to select it. **Esc** or **Alt + ↑** closes the list without changing your selection. If a highlighted app or player disappears during a refresh, choose another item before pressing **Enter**.

| Key | Action |
|---|---|
| **M** / **S** | Open audio sources / effect settings |
| **F** | Toggle all scene effects while keeping their levels |
| **V** / **Shift+V** | Next / previous background scene |
| **E** | Cycle through the ten equalizers and the background-only view |
| **7** | Follow cover colors. Adjust the fade with **Плавность смены цветов**. |
| **C** / **1–7** | Cycle colors / select a color mode directly |
| **←** / **→** | Shift the hue |
| **Space** | Pause or resume the visualization while the music keeps playing |
| **B** | Toggle live wallpaper from the Tidelight window |
| **F11** / **Esc** | Toggle fullscreen / dismiss an open panel or exit fullscreen |
| **H** | Show or hide keyboard shortcuts |
| **U** | Hide or restore the HUD |

## Android preview

Tidelight for Android 10+ shares the [Rust analyzer](crates/tidelight-core/src/lib.rs), shaders, effects, presets and settings with the desktop app. Tap the background to reveal the controls and double-tap to pause the animation. Open **Звук → Звук устройства** and approve the Android audio and projection prompts. The source indicator turns on once the recorder starts. Choose **Без звука** or **Остановить** in the notification to end capture.

Pausing the animation leaves the audio service available to live wallpapers. Returning to the app reconnects the controls to an existing session. If Android revokes access, the indicator clears and you can tap **Звук устройства** to request access again. Tidelight never saves the projection token.

The [Android service](apps/android/src-tauri/gen/android/app/src/main/java/app/tidelight/mobile/PlaybackService.kt) reads playback audio only. It does not create a video surface, use microphone input, or save samples. Android calls the permission RECORD_AUDIO. Players may [disallow playback capture](https://developer.android.com/media/platform/av-capture). A system-wide floating player is not included in the Android preview.

The [frame scheduler](web/frame-budget.js) targets up to 60 fps in the app and 30 fps on the home screen. Sustained frame drops lower the render resolution and frame rate. Stable delivery restores quality gradually. Battery Saver, moderate or higher thermal pressure, and reduced motion cap the app at 30 fps and the wallpaper at 20 fps. The mobile shader uses two smoke layers. Wide screens show dock labels, and short landscape screens use two columns for settings.

### Android live wallpaper

Tap the wallpaper icon on the right of the Android toolbar. Confirm **Set wallpaper** in the system preview, or select Tidelight in the wallpaper chooser. To remove it, choose another wallpaper in Android settings.

The [wallpaper service](apps/android/src-tauri/gen/android/app/src/main/java/app/tidelight/mobile/LiveWallpaper.kt) uses a private, non-mirroring display to render the bundled WebGL scene into the launcher surface. It shares the smoke, color, equalizer and effects settings with the app. It pauses when hidden. The saved scene contains visual settings only.

Adjust **Живые обои → Параллакс** to control motion from wallpaper touches and launcher page swipes. Support depends on the launcher. The wallpaper animates without audio. For beat response, explicitly start **Звук устройства** and return home without removing Tidelight from recent apps. The wallpaper reads the running analyzer and never initiates capture. When capture ends, start it again in Tidelight. In **Обложка** mode the wallpaper can follow a media session even without audio capture.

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

Local package checks cover Linux x64 and a Windows x64 GNU cross-build. Windows runtime behavior and the macOS desktop builds still need verification. Per-application capture depends on the [audio backend and OS version](https://docs.rs/capture-system-or-process-audio/1.4.2/).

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

### Run the tests

Use Node.js 24 for the frontend tests. Installing `glslang-tools` enables offline compilation of the desktop and mobile scene shaders. CI requires both checks.

```sh
node --test tests/*.test.cjs
```


```sh
cargo test --locked --manifest-path crates/tidelight-core/Cargo.toml
cargo test --locked --manifest-path crates/tidelight-renderer/Cargo.toml
cargo test --locked --manifest-path crates/tidelight-platform/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

For a headless rendering check on Linux with Mesa Vulkan drivers installed, run the following in Bash. The test draws all eleven backgrounds into offscreen textures and checks their response to visual input, Vinyl artwork and texture resizing.

```sh
drivers=(/usr/share/vulkan/icd.d/lvp_icd*.json)
env -u DISPLAY -u WAYLAND_DISPLAY VK_ICD_FILENAMES="${drivers[0]}" \
  cargo test --locked --manifest-path crates/tidelight-renderer/Cargo.toml \
  --test renderer -- --include-ignored
```

## CI and releases

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on branch pushes, pull requests and manual runs. It checks JavaScript syntax, runs the Node and Rust tests, checks formatting and Clippy, then builds native installers. The Linux job also routes the ALSA noise sample and a silent stream to a private PipeWire sink. It checks system capture, application isolation, volume readback and mute. See [the headless test instructions](docs/RELEASE.md#linux-audio-regression-test).

Open **Actions → CI and release** to download a build. Each run keeps its installers for 14 days.

| Platform | Installer |
|---|---|
| Linux x64 | Debian package (`.deb`) |
| Windows x64 | NSIS installer (`.exe`) and optional screensaver archive (`.zip`) |
| macOS Apple silicon | Disk image (`.dmg`) and experimental screen saver archive (`.zip`) |
| macOS Intel | Disk image (`.dmg`) and experimental screen saver archive (`.zip`) |
| Android 10+ ARM64 | Signed release APK (`.apk`) |

### Android signing

The Android job builds with JDK 17 and NDK 28.2.13676358. It checks the APK signature, version, service permissions, Tauri plugin methods after minification, 16 KB ZIP and native library alignment, and bundled web assets. Download `installer-android-arm64` from Actions.

For updatable tagged releases, configure four GitHub Actions secrets in the repository. Set `ANDROID_KEYSTORE_BASE64` to the base64-encoded keystore, `ANDROID_KEY_ALIAS` to the signing alias, and `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD` to their respective passwords. Keep the same key across releases.

Only tag pushes use these secrets. Other builds and tags without signing credentials or a pinned certificate use a fresh test key and a filename ending in `-preview.apk`. Installing a build with a different key requires uninstalling the existing app, which clears its local settings. Incomplete signing credentials fail the tag build. Set the optional [ANDROID_SIGNER_SHA256 repository variable](docs/RELEASE.md#android-signing-continuity) to reject a replacement key or missing keystore on tag pushes.

### Signed desktop updates

Packaged builds with a pinned public key expose **S → Обновления**. Check manually or enable the optional startup check. Choosing **Установить и перезапустить** downloads the selected package, verifies the signature and signed filename, and starts installation. Save your work first. Linux may request administrator authorization for a Debian package. Android uses its own APK signing process.

Maintainers can follow the [release and migration guide](docs/RELEASE.md) to configure signing. The [Tauri updater](https://v2.tauri.app/plugin/updater/) uses a different key from the Android keystore. Stable tags starting with 1.0.0 require both a signed desktop feed and a persistently signed APK in this workflow.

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

The [Rust audio analyzer](crates/tidelight-core/src/analysis.rs) processes playback locally. It applies a Hann window to 2,048 samples, runs an FFT and groups the spectrum into 32 bands. A separate beat signal drives the pulse. The [animation loop](web/light.js) smooths the attack and release so the smoke keeps drifting between kicks.

When no live view requests a spectrum for 500 ms, Tidelight suspends FFT and beat analysis and clears the previous track's signal history. An active wallpaper, screen saver or OBS source can still request frames while the controller is hidden. Capture remains connected and continues reading samples. To stop capture itself, disconnect the source or use the Android notification. Offline video export and file recognition run independently.

The built-in GPU scenes use sub-bass for distortion, bass for pulse and mids for flow. Percussion sends out a light wave, vocal-range energy bends the shapes and treble lights up sparks. Automatic scene selection responds to drops. A captured stream that stays silent for 1.5 seconds gradually dims the background. Disconnecting capture restores ambient brightness.

The [WebGL shader](web/shader.js) draws the smoke, the [equalizer](web/equalizer.js) draws the spectrum, and the [glass shader](web/lens.js) refracts both layers beneath the controls. A [Canvas fallback](web/fallback.js) keeps the background moving when WebGL is unavailable.
