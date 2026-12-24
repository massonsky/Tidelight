use super::frame;
use gio::{
    glib::{self, variant::ToVariant},
    BusType, DBusCallFlags,
};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tauri::AppHandle;

const ID: &str = "app.tidelight.desktop";
const UNAVAILABLE: &str = "Для живого фона в Linux нужна KDE Plasma 6 с Qt WebEngine";
type Previous = BTreeMap<u32, String>;

fn script(js: &str) -> Result<String, String> {
    let bus =
        gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>).map_err(|_| UNAVAILABLE)?;
    let response = bus
        .call_sync(
            Some("org.kde.plasmashell"),
            "/PlasmaShell",
            "org.kde.PlasmaShell",
            "evaluateScript",
            Some(&(js,).to_variant()),
            None,
            DBusCallFlags::NO_AUTO_START,
            4000,
            None::<&gio::Cancellable>,
        )
        .map_err(|_| UNAVAILABLE)?;
    Ok(response
        .child_value(0)
        .str()
        .unwrap_or_default()
        .trim()
        .to_owned())
}

fn snapshot() -> Result<Previous, String> {
    let result=script("var state={}; for(const d of desktopsForActivity(currentActivity())) if(d.screen>=0) state[d.id]=d.wallpaperPlugin; print(JSON.stringify(state))")?;
    let state: Previous = serde_json::from_str(&result).map_err(|_| UNAVAILABLE)?;
    if state.is_empty() {
        return Err("Нет активных рабочих столов".into());
    }
    Ok(state)
}

fn switch(previous: &Previous, restore: bool) -> Result<(), String> {
    // Only touch the desktops we saved. Respect wallpapers changed by the
    // user while Tidelight was running.
    let result = script(&format!(
        r#"
        var saved={}, restoring={}, ok=true;
        for(const d of desktops()) {{
            const original=saved[d.id];
            if(!original) continue;
            const from=restoring ? "{ID}" : original;
            const to=restoring ? original : "{ID}";
            if(d.wallpaperPlugin===from) {{
                d.wallpaperPlugin=to;
                if(d.wallpaperPlugin!==to) ok=false;
            }}
        }}
        print(ok ? "ok" : "error");
    "#,
        serde_json::to_string(previous).unwrap(),
        restore
    ))?;
    if result != "ok" {
        return Err("Plasma не приняла смену обоев".into());
    }
    Ok(())
}

fn write(path: &Path, data: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data)
        .and_then(|_| fs::rename(tmp, path))
        .map_err(|e| e.to_string())
}

fn install(runtime: &Path) -> Result<(), String> {
    // Some distributions package the QML bindings separately from Qt.
    if let Ok(output) = std::process::Command::new("qtpaths6")
        .args(["--query", "QT_INSTALL_QML"])
        .output()
    {
        let root = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
        let extra = std::env::var_os("QML_IMPORT_PATH").unwrap_or_default();
        if output.status.success()
            && !std::iter::once(root)
                .chain(std::env::split_paths(&extra))
                .any(|base| base.join("QtWebEngine/qmldir").is_file())
        {
            return Err("Установите модуль Qt WebEngine для QML (qml6-module-qtwebengine)".into());
        }
    }
    let plugin = glib::user_data_dir().join("plasma/wallpapers").join(ID);
    let ui = plugin.join("contents/ui");
    fs::create_dir_all(&ui).map_err(|e| e.to_string())?;
    write(&ui.join("main.qml"), include_bytes!("main.qml"))?;
    write(
        &plugin.join("metadata.json"),
        include_bytes!("metadata.json"),
    )?;
    write(
        &runtime.join("scene.html"),
        include_bytes!(concat!(env!("OUT_DIR"), "/scene.html")),
    )
}

#[derive(Default)]
struct Publisher {
    last: Vec<u8>,
    sampled: Option<Instant>,
    battery: bool,
    locked: bool,
}

fn on_battery(supplies: &Path) -> bool {
    fs::read_dir(supplies)
        .into_iter()
        .flatten()
        .flatten()
        .any(|entry| {
            fs::read_to_string(entry.path().join("type")).is_ok_and(|kind| kind.trim() == "Battery")
                && fs::read_to_string(entry.path().join("status"))
                    .is_ok_and(|status| status.trim() == "Discharging")
        })
}

// Read only the existing screen locker. Never start it or change its policy.
fn locked() -> bool {
    gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>)
        .and_then(|bus| {
            bus.call_sync(
                Some("org.freedesktop.ScreenSaver"),
                "/ScreenSaver",
                "org.freedesktop.ScreenSaver",
                "GetActive",
                None,
                None,
                DBusCallFlags::NO_AUTO_START,
                150,
                None::<&gio::Cancellable>,
            )
        })
        .is_ok_and(|result| result.get::<(bool,)>() == Some((true,)))
}
impl Publisher {
    fn publish(&mut self, path: &Path, app: &AppHandle, scene: &Value) -> Result<(), String> {
        if self
            .sampled
            .is_none_or(|last| last.elapsed() >= Duration::from_secs(2))
        {
            self.sampled = Some(Instant::now());
            self.battery = on_battery(Path::new("/sys/class/power_supply"));
            let next = locked();
            if self.locked && next {
                return Ok(());
            }
            self.locked = next;
        } else if self.locked {
            return Ok(());
        }
        let payload = frame(
            app,
            serde_json::json!({
                "scene":scene,"power":{"battery":self.battery,"locked":self.locked}
            }),
            false,
        );
        let data = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
        if data != self.last {
            write(path, &data)?;
            self.last = data;
        }
        Ok(())
    }
    fn interval(&self, scene: &Value) -> Duration {
        Duration::from_millis(if self.locked {
            500
        } else if scene["paused"] == true {
            150
        } else if self.battery && scene["desktop"]["eco"] != false {
            66
        } else {
            33
        })
    }
}

pub struct Running {
    previous: Previous,
    backup: PathBuf,
    updates: mpsc::Sender<Option<Value>>,
    worker: Option<thread::JoinHandle<()>>,
    _lock: fs::File,
}
impl Running {
    pub fn update(&self, scene: Value) {
        let _ = self.updates.send(Some(scene));
    }
    pub fn stop(&mut self) -> Result<(), String> {
        switch(&self.previous, true)?;
        let _ = self.updates.send(None);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
        let _ = fs::remove_file(glib::user_runtime_dir().join("tidelight/state.json"));
        let _ = fs::remove_file(&self.backup);
        Ok(())
    }
}

fn backup_path() -> PathBuf {
    glib::user_config_dir()
        .join(ID)
        .join("previous-wallpapers.json")
}
fn acquire() -> Result<fs::File, String> {
    let path = backup_path();
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let file = fs::File::create(path.with_extension("lock")).map_err(|e| e.to_string())?;
    file.try_lock()
        .map_err(|_| "Фон уже запущен в другом окне Tidelight")?;
    Ok(file)
}
fn restore_backup(path: &Path) -> Result<(), String> {
    if path.exists() {
        let saved = fs::read(path).map_err(|e| e.to_string())?;
        let previous: Previous = serde_json::from_slice(&saved).map_err(|e| e.to_string())?;
        switch(&previous, true)?;
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
pub fn recover() {
    if backup_path().exists() {
        if let Ok(_lock) = acquire() {
            let _ = restore_backup(&backup_path());
        }
    }
}

pub fn start(app: &AppHandle, mut scene: Value) -> Result<Running, String> {
    let lock = acquire()?;
    let backup = backup_path();
    restore_backup(&backup)?;
    let previous = snapshot()?;
    let runtime = glib::user_runtime_dir().join("tidelight");
    fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
    install(&runtime)?;
    let actions = runtime.join("actions.ini");
    let mut event = fs::read_to_string(&actions).unwrap_or_default();
    let state = runtime.join("state.json");
    let mut publisher = Publisher::default();
    publisher.publish(&state, app, &scene)?;
    write(&backup, &serde_json::to_vec(&previous).unwrap())?;
    if let Err(e) = switch(&previous, false) {
        let _ = restore_backup(&backup);
        return Err(e);
    }
    let (updates, rx) = mpsc::channel();
    let app = app.clone();
    let worker = thread::spawn(move || loop {
        match rx.recv_timeout(publisher.interval(&scene)) {
            Ok(Some(next)) => scene = next,
            Ok(None) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
        if let Ok(next) = fs::read_to_string(&actions) {
            if next != event {
                event = next;
                if let Some((_, action)) = event
                    .lines()
                    .find_map(|line| line.strip_prefix("event=")?.split_once(':'))
                {
                    let handle = app.clone();
                    let action = action.to_owned();
                    let _ = app.run_on_main_thread(move || super::dispatch(&handle, &action));
                }
            }
        }
        let _ = publisher.publish(&state, &app, &scene);
    });
    Ok(Running {
        previous,
        backup,
        updates,
        worker: Some(worker),
        _lock: lock,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn locked_and_battery_publish_less_often() {
        let mut publisher = Publisher::default();
        let mut scene = serde_json::json!({"desktop":{"eco":true}});
        let active = publisher.interval(&scene);
        publisher.battery = true;
        let battery = publisher.interval(&scene);
        assert!(battery > active);
        scene["desktop"]["eco"] = Value::Bool(false);
        assert_eq!(publisher.interval(&scene), active);
        publisher.locked = true;
        assert!(publisher.interval(&scene) > battery);
    }
}
