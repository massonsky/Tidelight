use jni::{
    objects::{JFloatArray, JObject, JString},
    JNIEnv,
};
use std::sync::{
    atomic::{AtomicU8, Ordering},
    LazyLock, Mutex,
};
use std::time::Instant;
use tauri::{plugin::PluginHandle, Manager, State, Wry};
use tidelight_core::{capture::LiveAnalyzer, Features, Levels, Spectrum, HOP, RATE};

// Audio never enters the WebView. The foreground service owns capture and
// sends one hop at a time on its reader thread.
#[derive(Default)]
struct Audio {
    analyzer: LiveAnalyzer,
    error: String,
}
static AUDIO: LazyLock<Mutex<Audio>> = LazyLock::new(Default::default);
static SENSITIVITY: AtomicU8 = AtomicU8::new(50);

#[no_mangle]
pub extern "system" fn Java_app_tidelight_mobile_PlaybackService_samples(
    env: JNIEnv,
    _service: JObject,
    pcm: JFloatArray,
) {
    let mut audio = AUDIO.lock().unwrap();
    let Some(analyzer) = audio.analyzer.active(Instant::now()) else {
        return;
    };
    let mut samples = [0.; HOP];
    if env.get_float_array_region(&pcm, 0, &mut samples).is_ok() {
        analyzer.update_mono(&samples, SENSITIVITY.load(Ordering::Relaxed));
    }
}

#[no_mangle]
pub extern "system" fn Java_app_tidelight_mobile_PlaybackService_finished(
    mut env: JNIEnv,
    _service: JObject,
    reason: JString,
) {
    let error = env
        .get_string(&reason)
        .map(String::from)
        .unwrap_or_default();
    *AUDIO.lock().unwrap() = Audio {
        error,
        ..Default::default()
    };
}

#[no_mangle]
pub extern "system" fn Java_app_tidelight_mobile_PlaybackService_wallpaperSpectrum<'a>(
    env: JNIEnv<'a>,
    _service: JObject,
) -> JFloatArray<'a> {
    let (levels, bins, features) = spectrum_frame();
    let Ok(frame) = env.new_float_array((levels.len() + bins.len() + features.len()) as i32) else {
        return JFloatArray::default();
    };
    if env.set_float_array_region(&frame, 0, &levels).is_err()
        || env
            .set_float_array_region(&frame, levels.len() as i32, &bins)
            .is_err()
        || env
            .set_float_array_region(&frame, (levels.len() + bins.len()) as i32, &features)
            .is_err()
    {
        return JFloatArray::default();
    }
    frame
}

fn spectrum_frame() -> (Levels, Spectrum, Features) {
    let mut audio = AUDIO.lock().unwrap();
    audio.analyzer.request(Instant::now())
}

#[tauri::command]
async fn wallpaper_scene(
    scene: serde_json::Value,
    preview: bool,
    plugin: State<'_, PluginHandle<Wry>>,
) -> Result<(), String> {
    plugin
        .run_mobile_plugin_async::<serde_json::Value>(
            "wallpaperScene",
            serde_json::json!({"scene":scene,"preview":preview}),
        )
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn reset_analysis() {
    AUDIO.lock().unwrap().analyzer.reset_track();
}

#[tauri::command]
fn set_sensitivity(value: u8) {
    SENSITIVITY.store(value.min(100), Ordering::Relaxed);
}

#[tauri::command]
fn spectrum() -> (Levels, String, Spectrum, Features) {
    let mut audio = AUDIO.lock().unwrap();
    let (levels, bins, features) = audio.analyzer.request(Instant::now());
    (levels, audio.error.clone(), bins, features)
}

#[tauri::command]
async fn capture_status(plugin: State<'_, PluginHandle<Wry>>) -> Result<serde_json::Value, String> {
    plugin
        .run_mobile_plugin_async("captureStatus", serde_json::json!({}))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn select_source(
    source: String,
    capture: State<'_, PluginHandle<Wry>>,
) -> Result<(), String> {
    let command = match source.as_str() {
        "system" => "startCapture",
        "" => "stopCapture",
        _ => return Err("Неизвестный источник".into()),
    };
    if source == "system" {
        *AUDIO.lock().unwrap() = Audio::default();
    }
    capture
        .run_mobile_plugin_async::<serde_json::Value>(
            command,
            serde_json::json!({"rate": RATE, "hop": HOP}),
        )
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

async fn read_document(
    plugin: State<'_, PluginHandle<Wry>>,
    command: &'static str,
) -> Result<Option<String>, String> {
    let result: serde_json::Value = plugin
        .run_mobile_plugin_async(command, serde_json::json!({}))
        .await
        .map_err(|e| e.to_string())?;
    if result["cancelled"] == true {
        return Ok(None);
    }
    let data = result["data"].as_str().ok_or("Нет данных документа")?;
    Ok(Some(data.to_owned()))
}

#[tauri::command]
async fn import_lyrics(plugin: State<'_, PluginHandle<Wry>>) -> Result<Option<String>, String> {
    read_document(plugin, "importLyrics").await
}

#[tauri::command]
async fn import_preset(plugin: State<'_, PluginHandle<Wry>>) -> Result<Option<String>, String> {
    let data = read_document(plugin, "importPreset").await?;
    if let Some(text) = &data {
        tidelight_platform::presets::check_export(text)?;
    }
    Ok(data)
}

#[tauri::command]
async fn export_preset(
    data: String,
    plugin: State<'_, PluginHandle<Wry>>,
) -> Result<serde_json::Value, String> {
    tidelight_platform::presets::check_export(&data)?;
    plugin
        .run_mobile_plugin_async("exportPreset", serde_json::json!({"data":data}))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn media_sessions(
    known_art: String,
    preferred: Option<String>,
    plugin: State<'_, PluginHandle<Wry>>,
) -> Result<serde_json::Value, String> {
    plugin
        .run_mobile_plugin_async(
            "mediaSessions",
            serde_json::json!({"knownArt":known_art,"preferred":preferred.unwrap_or_default()}),
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_settings(plugin: State<'_, PluginHandle<Wry>>) -> Result<(), String> {
    plugin
        .run_mobile_plugin_async::<serde_json::Value>("dreamSettings", serde_json::json!({}))
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn media_access(plugin: State<'_, PluginHandle<Wry>>) -> Result<(), String> {
    plugin
        .run_mobile_plugin_async::<serde_json::Value>("mediaAccess", serde_json::json!({}))
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn media_control(
    id: String,
    key: String,
    action: String,
    position: Option<f64>,
    plugin: State<'_, PluginHandle<Wry>>,
) -> Result<(), String> {
    tidelight_platform::media::check_request(&action, position)?;
    plugin
        .run_mobile_plugin_async::<serde_json::Value>(
            "mediaControl",
            serde_json::json!({
                "id":id,"key":key,"action":action,"position":position
            }),
        )
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::mobile_entry_point]
pub fn run() {
    tauri::Builder::default()
        .manage(tidelight_platform::renderer::RenderState::default())
        .plugin(
            tauri::plugin::Builder::<Wry>::new("playback")
                .js_init_script("window.tidelightAndroid = true;")
                .setup(|app, api| {
                    app.manage(
                        api.register_android_plugin("app.tidelight.mobile", "PlaybackPlugin")?,
                    );
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            select_source,
            capture_status,
            spectrum,
            reset_analysis,
            set_sensitivity,
            tidelight_platform::renderer::renderer_start,
            tidelight_platform::renderer::renderer_shader,
            tidelight_platform::renderer::renderer_frame,
            tidelight_platform::renderer::renderer_stop,
            import_preset,
            import_lyrics,
            export_preset,
            media_sessions,
            media_access,
            wallpaper_scene,
            dream_settings,
            media_control
        ])
        .run(tauri::generate_context!())
        .expect("Tidelight Android");
}
