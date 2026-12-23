use super::{image, transport, MAX_COVER};
use gio::{
    glib::{variant::ToVariant, Variant},
    BusType, DBusCallFlags, DBusConnection,
};
use serde_json::{json, Value};
use std::{collections::HashMap, io::Read};
use url::Url;

const BUS: &str = "org.freedesktop.DBus";
const PREFIX: &str = "org.mpris.MediaPlayer2.";
const PLAYER: &str = "org.mpris.MediaPlayer2.Player";
const ROOT: &str = "org.mpris.MediaPlayer2";
type Props = HashMap<String, Variant>;

fn call(bus: &DBusConnection, name: &str, method: &str, args: Option<Variant>) -> Option<Variant> {
    let (path, interface) = if name == BUS {
        ("/org/freedesktop/DBus", BUS)
    } else {
        ("/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties")
    };
    bus.call_sync(
        Some(name),
        path,
        interface,
        method,
        args.as_ref(),
        None,
        DBusCallFlags::NO_AUTO_START,
        500,
        None::<&gio::Cancellable>,
    )
    .ok()?
    .try_child_value(0)
}

fn value(v: &Variant) -> Value {
    if let Some(s) = v.str() {
        return json!(s);
    }
    if v.type_().as_str() == "v" {
        return value(&v.child_value(0));
    }
    if v.is_container() {
        return Value::Array(v.iter().take(128).map(|s| value(&s)).collect());
    }
    serde_json::from_str(&v.print(false)).unwrap_or(Value::Null)
}

fn cover(raw: &str) -> Option<String> {
    if raw.starts_with("data:image/") && raw.len() < MAX_COVER * 2 {
        return Some(raw.to_owned());
    }
    let url = Url::parse(raw).ok()?;
    if url.scheme() == "https" {
        return Some(raw.to_owned());
    }
    let path = url.to_file_path().ok()?;
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > MAX_COVER as u64 {
        return None;
    }
    let mut buf = Vec::new();
    std::fs::File::open(path)
        .ok()?
        .take(MAX_COVER as u64 + 1)
        .read_to_end(&mut buf)
        .ok()?;
    image(&buf)
}

fn session(bus: &DBusConnection, name: &str, with_art: bool) -> Option<Value> {
    let properties = |interface: &str| {
        call(bus, name, "GetAll", Some((interface,).to_variant()))?.get::<Props>()
    };
    let player = properties(PLAYER)?;
    let status = player.get("PlaybackStatus")?.str()?;
    if status == "Stopped" {
        return None;
    }
    let fields = player.get("Metadata")?.get::<Props>()?;
    let mut data = serde_json::Map::new();
    for (k, v) in fields {
        data.insert(k, value(&v));
    }
    let mut meta = Value::Object(data);
    let root = properties(ROOT).unwrap_or_default();
    let pid = call(
        bus,
        BUS,
        "GetConnectionUnixProcessID",
        Some((name,).to_variant()),
    )
    .and_then(|v| v.get::<u32>());
    let app = name.strip_prefix(PREFIX)?.split('.').next()?;
    let label = root.get("Identity").and_then(Variant::str).unwrap_or(app);
    let desktop = root
        .get("DesktopEntry")
        .and_then(Variant::str)
        .unwrap_or(app);
    let position = player
        .get("Position")
        .and_then(Variant::get::<i64>)
        .map(|n| n as f64 / 1e6);
    let art = meta["mpris:artUrl"]
        .as_str()
        .filter(|_| with_art)
        .and_then(cover);
    if art.as_ref().is_some_and(|s| s.starts_with("data:")) {
        meta.as_object_mut()?.remove("mpris:artUrl");
    }
    let can = |key: &str| {
        player
            .get(key)
            .and_then(Variant::get::<bool>)
            .unwrap_or(false)
    };
    let enabled = can("CanControl");
    let controls = json!({"play":enabled && can("CanPlay"),"pause":enabled && can("CanPause"),
        "previous":enabled && can("CanGoPrevious"),"next":enabled && can("CanGoNext"),
        "seek":enabled && can("CanSeek") && position.is_some()});
    let duration = meta["mpris:length"].as_f64().map(|n| n / 1e6);
    Some(
        json!({"controls":controls,"id":name,"player":label,"app":desktop,"pid":pid,"playing":status=="Playing",
        "title":meta["xesam:title"],"artist":meta["xesam:artist"],"album":meta["xesam:album"],
        "url":meta["xesam:url"],"art":art,"duration":duration,"position":position,"metadata":meta}),
    )
}

pub fn control(id: &str, key: &str, action: &str, position: Option<f64>) -> Result<(), String> {
    use gio::glib::variant::ObjectPath;
    if !id.starts_with(PREFIX) || !gio::dbus_is_name(id) {
        return Err(transport::STALE.into());
    }
    let bus = gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>)
        .map_err(|_| "D-Bus недоступен")?;
    let owner = || {
        call(&bus, BUS, "GetNameOwner", Some((id,).to_variant())).and_then(|v| v.get::<String>())
    };
    let target = owner().ok_or(transport::STALE)?;
    let row = session(&bus, id, false).ok_or(transport::STALE)?;
    let seconds = transport::validate(&row, key, action, position)?;
    if owner().as_ref() != Some(&target) {
        return Err(transport::STALE.into());
    }
    let (method, args) = match action {
        "play" => ("Play", None),
        "pause" => ("Pause", None),
        "previous" => ("Previous", None),
        "next" => ("Next", None),
        "seek" => {
            let path = row["metadata"]["mpris:trackid"]
                .as_str()
                .filter(|id| *id != "/org/mpris/MediaPlayer2/TrackList/NoTrack")
                .and_then(|id| ObjectPath::try_from(id).ok());
            if let Some(path) = path {
                (
                    "SetPosition",
                    Some((path, (seconds * 1e6).round() as i64).to_variant()),
                )
            } else {
                let delta = seconds - row["position"].as_f64().ok_or(transport::DENIED)?;
                ("Seek", Some(((delta * 1e6).round() as i64,).to_variant()))
            }
        }
        _ => return Err(transport::DENIED.into()),
    };
    bus.call_sync(
        Some(&target),
        "/org/mpris/MediaPlayer2",
        PLAYER,
        method,
        args.as_ref(),
        None,
        DBusCallFlags::NO_AUTO_START,
        1800,
        None::<&gio::Cancellable>,
    )
    .map(|_| ())
    .map_err(|_| "Плеер не выполнил команду".into())
}

pub fn sessions() -> Result<Vec<Value>, String> {
    let bus = gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>)
        .map_err(|_| "Сеанс D-Bus недоступен")?;
    let names = call(&bus, BUS, "ListNames", None)
        .and_then(|v| v.get::<Vec<String>>())
        .ok_or("Не удалось получить список MPRIS")?;
    Ok(names
        .iter()
        .filter(|n| n.starts_with(PREFIX))
        .take(16)
        .filter_map(|name| session(&bus, name, true))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mpris_values_preserve_numbers_and_artist_lists() {
        assert_eq!(value(&181000000_i64.to_variant()), json!(181000000));
        let artists = vec!["First", "Second"].to_variant();
        assert_eq!(value(&artists), json!(["First", "Second"]));
        assert_eq!(
            value(&Variant::from_variant(&artists)),
            json!(["First", "Second"])
        );
    }
}
