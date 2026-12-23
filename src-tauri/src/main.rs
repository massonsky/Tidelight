#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
fn main() {
    tauri::Builder::default()
        .manage(audio::Audio::new())
        .invoke_handler(tauri::generate_handler![
            audio::applications,
            audio::set_sensitivity,
            audio::select_source,
            audio::spectrum
        ])
        .run(tauri::generate_context!())
        .expect("Failed to start Tidelight");
}
