use tauri::{
    image::Image,
    menu::{IconMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Manager, WebviewWindow, Wry,
};

pub struct Player {
    pub(super) target: std::sync::Mutex<Option<String>>,
    menu: Menu<Wry>,
    previous: MenuItem<Wry>,
    play: MenuItem<Wry>,
    next: MenuItem<Wry>,
    volume: Submenu<Wry>,
    level: MenuItem<Wry>,
    mute: MenuItem<Wry>,
}

pub fn append(app: &AppHandle, menu: &Menu<Wry>) -> tauri::Result<()> {
    let item = |id, label, enabled| MenuItem::with_id(app, id, label, enabled, None::<&str>);
    let track = IconMenuItem::with_id(
        app,
        "now-playing",
        "Нет активного трека",
        false,
        None,
        None::<&str>,
    )?;
    let previous = item("tray:media:previous", "Предыдущий трек", false)?;
    let play = item("tray:media:play", "Воспроизвести", false)?;
    let next = item("tray:media:next", "Следующий трек", false)?;
    let volume = Submenu::new(app, "Громкость", false)?;
    let level = item("tray:level:", "Громкость недоступна", false)?;
    let mute = item("tray:media:mute", "Отключить звук", true)?;
    volume.append_items(&[
        &level,
        &item("tray:media:up", "Громче (+5%)", true)?,
        &item("tray:media:down", "Тише (−5%)", true)?,
        &mute,
    ])?;
    menu.append_items(&[
        &track,
        &previous,
        &play,
        &next,
        &volume,
        &PredefinedMenuItem::separator(app)?,
    ])?;
    app.manage(Player {
        target: Default::default(),
        menu: menu.clone(),
        previous,
        play,
        next,
        volume,
        level,
        mute,
    });
    Ok(())
}

#[tauri::command]
pub fn tray_player(
    window: WebviewWindow,
    target: String,
    playing: bool,
    controls: [bool; 3],
    volume: Option<u8>,
    backend: Option<String>,
    muted: bool,
) -> tauri::Result<()> {
    if window.label() != "main" {
        return Ok(());
    }
    let Some(player) = window.try_state::<Player>() else {
        return Ok(());
    };
    // Drop actions during a partial menu update, including a failed update.
    // A level-only update must not interrupt a wheel gesture.
    {
        let mut current = player.target.lock().unwrap();
        if current.as_ref() != Some(&target) {
            *current = None;
        }
    }
    player.play.set_text(if playing {
        "Приостановить трек"
    } else {
        "Воспроизвести"
    })?;
    player.previous.set_enabled(controls[0])?;
    player.play.set_enabled(controls[1])?;
    player.next.set_enabled(controls[2])?;
    player.volume.set_enabled(volume.is_some())?;
    let label = match backend.as_deref() {
        Some("player") => "Громкость плеера",
        Some("mixer") => "Микшер Windows",
        _ => "Громкость",
    };
    player.level.set_text(match volume {
        Some(_) if muted => "Звук выключен".to_owned(),
        Some(level) => format!("{label} · {level}%"),
        None => "Громкость недоступна".to_owned(),
    })?;
    player.mute.set_text(if muted {
        "Включить звук"
    } else {
        "Отключить звук"
    })?;
    *player.target.lock().unwrap() = Some(target);
    Ok(())
}

#[tauri::command]
pub fn tray_cover(
    window: WebviewWindow,
    title: String,
    rgba: Option<Vec<u8>>,
) -> tauri::Result<()> {
    if window.label() != "main" {
        return Ok(());
    }
    if let Some(player) = window.try_state::<Player>() {
        #[cfg(target_os = "linux")]
        super::linux::set_tooltip(window.app_handle(), &title, rgba.as_deref());
        let icon = rgba
            .filter(|p| p.len() == 32 * 32 * 4)
            .map(|p| Image::new_owned(p, 32, 32));
        let text = if title.is_empty() {
            "Нет активного трека".to_owned()
        } else {
            title
                .chars()
                .take(100)
                .collect::<String>()
                .replace('&', "&&")
                .replace(['\0', '\n', '\r', '\t'], " ")
        };
        // GTK exports custom icon rows to DBusMenu when inserted. Updating
        // just their label/image leaves stale metadata in the panel.
        let row = IconMenuItem::with_id(
            &window,
            "now-playing",
            text,
            !title.is_empty(),
            icon,
            None::<&str>,
        )?;
        player.menu.prepend(&row)?;
        player.menu.remove_at(1)?;
    }
    Ok(())
}
