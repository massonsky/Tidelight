use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
pub mod player;
pub mod popup;
#[cfg(any(target_os = "macos", test))]
mod scroll;
#[cfg(windows)]
mod windows;

// Snapshot before dispatching to another thread. Never block a mouse hook
// on an in-progress menu update or redirect its tick to a newer player.
fn media_target(app: &AppHandle) -> Option<String> {
    let player = app.try_state::<player::Player>()?;
    let target = player.target.try_lock().ok()?;
    target.clone()
}

fn wheel(app: &AppHandle, delta: i32, target: Option<String>) {
    if delta != 0 {
        dispatch(
            app,
            &format!("tray:wheel:{}", delta.clamp(-1200, 1200)),
            target,
        );
    }
}

pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

type Choices = Vec<(String, String)>;

struct Controls {
    pause: MenuItem<tauri::Wry>,
    groups: [Submenu<tauri::Wry>; 4],
}

// AppIndicator keeps the original menu on Linux. Update its children in
// place and keep stable IDs even when application discovery changes order.
fn sync_group(
    app: &AppHandle,
    menu: &Submenu<tauri::Wry>,
    kind: &str,
    rows: Choices,
    selected: &str,
) -> tauri::Result<()> {
    let items = menu.items()?;
    let mut existing = items.iter().filter_map(|item| item.as_check_menuitem());
    for (index, (key, label)) in rows.into_iter().enumerate() {
        let id = format!("tray:{kind}:{key}");
        let checked = key == selected;
        let text = label
            .replace('&', "&&")
            .replace(['\0', '\n', '\r', '\t'], " ");
        match existing.next() {
            Some(item) if item.id().as_ref() == id => {
                if kind == "source" && item.text()? != text {
                    item.set_text(&text)?;
                }
                if item.is_checked()? != checked {
                    item.set_checked(checked)?;
                }
            }
            old => {
                if old.is_some() {
                    menu.remove_at(index)?;
                }
                let option = CheckMenuItem::with_id(app, id, text, true, checked, None::<&str>)?;
                menu.insert(&option, index)?;
            }
        }
    }
    for item in existing {
        menu.remove(item)?;
    }
    Ok(())
}

#[tauri::command]
pub fn tray_sync(
    window: tauri::WebviewWindow,
    paused: bool,
    groups: Vec<(String, Choices, String)>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Ok(());
    }
    let app = window.app_handle();
    let Some(controls) = app.try_state::<Controls>() else {
        return Ok(());
    };
    controls
        .pause
        .set_text(if paused {
            "Продолжить анимацию"
        } else {
            "Пауза анимации"
        })
        .map_err(|e| e.to_string())?;
    for (kind, rows, selected) in groups {
        let index = match kind.as_str() {
            "preset" => 0,
            "source" => 1,
            "overlay" => 2,
            "color" => 3,
            _ => continue,
        };
        sync_group(app, &controls.groups[index], &kind, rows, &selected)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn forward(app: &AppHandle, id: &str) {
    dispatch(app, id, media_target(app));
}

fn action_script(id: &str, target: Option<&str>) -> Option<String> {
    let action = id.strip_prefix("tray:")?;
    // Preset names and application IDs are data, including quotes and punctuation.
    let value = serde_json::to_string(action).unwrap();
    let args = if action.starts_with("media:") || action.starts_with("wheel:") {
        format!("{value},{}", serde_json::to_string(target?).unwrap())
    } else {
        value
    };
    Some(format!("window.trayAction?.({args})"))
}

fn dispatch(app: &AppHandle, id: &str, target: Option<String>) {
    if let (Some(script), Some(window)) = (
        action_script(id, target.as_deref()),
        app.get_webview_window("main"),
    ) {
        let _ = window.eval(script);
    }
}

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Открыть Tidelight", true, None::<&str>)?;
    let mini = MenuItem::with_id(app, "mini", "Мини-плеер", true, None::<&str>)?;
    let desktop = MenuItem::with_id(
        app,
        "tray:wallpaper:",
        "Включить / выключить фон",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "tray:pause:", "Пауза анимации", true, None::<&str>)?;
    let presets = Submenu::new(app, "Пресеты", true)?;
    let sound = Submenu::new(app, "Источник звука", true)?;
    let eq = Submenu::new(app, "Эквалайзер", true)?;
    let colors = Submenu::new(app, "Режим цвета", true)?;
    sound.append(&PredefinedMenuItem::separator(app)?)?;
    sound.append(&MenuItem::with_id(
        app,
        "tray:refresh:",
        "Обновить список",
        true,
        None::<&str>,
    )?)?;
    let menu = Menu::new(app)?;
    player::append(app, &menu)?;
    menu.append_items(&[
        &open,
        &mini,
        &desktop,
        &pause,
        &PredefinedMenuItem::separator(app)?,
        &presets,
        &sound,
        &eq,
        &colors,
        &PredefinedMenuItem::separator(app)?,
        &quit,
    ])?;
    app.manage(Controls {
        pause,
        groups: [presets, sound, eq, colors],
    });
    #[cfg(target_os = "linux")]
    linux::install(app);
    let _icon = TrayIconBuilder::with_id("tidelight")
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip("Tidelight")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|icon, event| {
            match &event {
                TrayIconEvent::Enter { rect, .. } => {
                    let p = rect.position.to_physical::<i32>(1.);
                    let size = rect.size.to_physical::<u32>(1.);
                    popup::enter(
                        icon.app_handle(),
                        [p.x, p.y, size.width as i32, size.height as i32],
                    );
                }
                TrayIconEvent::Leave { .. } => popup::leave(icon.app_handle()),
                TrayIconEvent::Click { .. } if !popup::pinned(icon.app_handle()) => {
                    popup::dismiss(icon.app_handle())
                }
                _ => {}
            }
            #[cfg(windows)]
            match &event {
                TrayIconEvent::Enter { rect, .. } => {
                    let origin = rect.position.to_physical::<i32>(1.);
                    let size = rect.size.to_physical::<u32>(1.);
                    let app = icon.app_handle().clone();
                    windows::enter(
                        [
                            origin.x,
                            origin.y,
                            origin.x + size.width as i32,
                            origin.y + size.height as i32,
                        ],
                        move |delta| {
                            // Keep the native callback independent of WebView latency.
                            let handle = app.clone();
                            let target = media_target(&handle);
                            tauri::async_runtime::spawn(async move {
                                wheel(&handle, delta, target);
                            });
                        },
                    );
                }
                TrayIconEvent::Leave { .. } => windows::leave(),
                _ => {}
            }
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                #[cfg(target_os = "linux")]
                popup::open(icon.app_handle());
                #[cfg(not(target_os = "linux"))]
                show(icon.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "mini" => popup::open(app),
            "open" | "now-playing" => show(app),
            "quit" => app.exit(0),
            id => forward(app, id),
        })
        .build(app)?;
    #[cfg(target_os = "macos")]
    macos::install(&_icon);
    Ok(())
}

// AppIndicator can create an icon even without a panel to display it.
// Keep the normal close behavior if there is no way to restore the window.
pub fn available(app: &AppHandle) -> bool {
    if app.tray_by_id("tidelight").is_none() {
        return false;
    }
    #[cfg(target_os = "linux")]
    {
        use gio::{glib::variant::ToVariant, BusType, DBusCallFlags};
        let Ok(bus) = gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>) else {
            return false;
        };
        let reply = bus.call_sync(
            Some("org.kde.StatusNotifierWatcher"),
            "/StatusNotifierWatcher",
            "org.freedesktop.DBus.Properties",
            "Get",
            Some(
                &(
                    "org.kde.StatusNotifierWatcher",
                    "IsStatusNotifierHostRegistered",
                )
                    .to_variant(),
            ),
            None,
            DBusCallFlags::NO_AUTO_START,
            400,
            None::<&gio::Cancellable>,
        );
        reply
            .ok()
            .and_then(|v| v.child_value(0).as_variant())
            .and_then(|v| v.get::<bool>())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "linux"))]
    true
}

#[cfg(test)]
mod tests {
    use super::action_script;

    #[test]
    fn media_dispatch_requires_the_original_target() {
        for action in ["media:next", "media:mute", "wheel:-120"] {
            let id = format!("tray:{action}");
            assert!(action_script(&id, None).is_none());
            assert_eq!(
                action_script(&id, Some("1-2-1-0")).unwrap(),
                format!(r#"window.trayAction?.("{action}","1-2-1-0")"#)
            );
        }
        assert_eq!(
            action_script("tray:preset:a:b", None).unwrap(),
            r#"window.trayAction?.("preset:a:b")"#
        );
    }
}
