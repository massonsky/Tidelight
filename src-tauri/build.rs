fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        // Plasma loads a self-contained copy of the same renderer, without a
        // web server, external resources or the Tauri IPC bridge.
        println!("cargo:rerun-if-changed=../web");
        let mut page = std::fs::read_to_string("../web/index.html").unwrap();
        for entry in std::fs::read_dir("../web").unwrap().flatten() {
            let path = entry.path();
            let name = entry.file_name();
            let name = name.to_str().unwrap();
            let (tag, element) = match path.extension().and_then(|s| s.to_str()) {
                Some("js") => (format!(r#"<script src="{name}"></script>"#), "script"),
                Some("css") => (format!(r#"<link rel="stylesheet" href="{name}">"#), "style"),
                _ => continue,
            };
            let text = std::fs::read_to_string(path).unwrap();
            page = page.replace(&tag, &format!("<{element}>{text}</{element}>"));
        }
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        std::fs::write(out.join("scene.html"), page).unwrap();
    }
    tauri_build::build()
}
