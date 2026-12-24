use super::{image, transport, MAX_COVER};
use gio::{
    glib::{variant::ToVariant, Variant},
    BusType, DBusCallFlags, DBusConnection,
};
use serde_json::{json, Value};
use std::{collections::HashMap, io::Read, time::Instant};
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

fn owner(bus: &DBusConnection, name: &str) -> Option<String> {
    call(bus, BUS, "GetNameOwner", Some((name,).to_variant()))?.get::<String>()
}

// Pin all reads to the same D-Bus connection, even if the public player
// name moves to a replacement process during the scan.
fn session(
    bus: &DBusConnection,
    name: &str,
    target: &str,
    with_art: bool,
) -> Option<(Value, Instant)> {
    let properties = |interface: &str| {
        call(bus, target, "GetAll", Some((interface,).to_variant()))?.get::<Props>()
    };
    let player = properties(PLAYER)?;
    let sampled = Instant::now();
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
        Some((target,).to_variant()),
    )
    .and_then(|v| v.get::<u32>());
    let app = name.strip_prefix(PREFIX)?.split('.').next()?;
    let label = root.get("Identity").and_then(Variant::str).unwrap_or(app);
    let desktop = root
        .get("DesktopEntry")
        .and_then(Variant::str)
        .unwrap_or(app);
    let rate = player.get("Rate").and_then(Variant::get::<f64>);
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
    Some((
        json!({"controls":controls,"id":name,"busOwner":target,"player":label,"app":desktop,"pid":pid,"playing":status=="Playing",
        "title":meta["xesam:title"],"artist":meta["xesam:artist"],"album":meta["xesam:album"],
        "url":meta["xesam:url"],"art":art,"duration":duration,"position":position,"rate":rate,"metadata":meta}),
        sampled,
    ))
}

pub fn control(id: &str, key: &str, action: &str, position: Option<f64>) -> Result<(), String> {
    use gio::glib::variant::ObjectPath;
    if !id.starts_with(PREFIX) || !gio::dbus_is_name(id) {
        return Err(transport::STALE.into());
    }
    let bus = gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>)
        .map_err(|_| "D-Bus недоступен")?;
    let target = owner(&bus, id).ok_or(transport::STALE)?;
    let (row, _) = session(&bus, id, &target, false).ok_or(transport::STALE)?;
    let seconds = transport::validate(&row, key, action, position)?;
    if owner(&bus, id).as_ref() != Some(&target) {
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
    let rows: Vec<_> = names
        .iter()
        .filter(|n| n.starts_with(PREFIX))
        .take(16)
        .filter_map(|name| session(&bus, name, &owner(&bus, name)?, true))
        .collect();
    Ok(transport::timestamped(rows, Instant::now()))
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

    #[test]
    #[ignore = "needs the private bus and dummy VLC instance in test-mpris.sh"]
    fn vlc_session() {
        use std::time::{Duration, Instant};
        let root = std::env::var("XDG_RUNTIME_DIR").unwrap();
        assert!(root.starts_with("/tmp/tidelight-mpris."));
        assert_eq!(
            std::env::var("DBUS_SESSION_BUS_ADDRESS").unwrap(),
            format!("unix:path={root}/bus")
        );
        let pid = std::env::var("TIDELIGHT_VLC_PID")
            .unwrap()
            .parse::<u32>()
            .unwrap();
        fn wait(pid: u32, check: impl Fn(&Value) -> bool) -> Value {
            let deadline = Instant::now() + Duration::from_secs(6);
            loop {
                let mut rows = crate::media::sessions().unwrap();
                rows.retain(|row| row["pid"] == pid);
                if let Some(row) = rows.iter().find(|row| check(row)) {
                    return row.clone();
                }
                if Instant::now() > deadline {
                    for row in &mut rows {
                        row["art"] = json!(row["art"].as_str().map(str::len));
                    }
                    panic!("VLC did not reach expected state: {rows:?}");
                }
                std::thread::sleep(Duration::from_millis(60));
            }
        }
        let first = wait(pid, |r| {
            r["title"] == "Проверка" && r["playing"] == true && r["art"].is_string()
        });
        assert_eq!(first["artist"], json!(["Tidelight"]));
        assert_eq!(first["album"], "MPRIS regression");
        assert_eq!(first["duration"], 60.);
        assert_eq!(
            first["art"],
            image(include_bytes!("../../icons/128x128.png")).unwrap()
        );
        let id = first["id"].as_str().unwrap();
        let key = first["transportKey"].as_str().unwrap();
        assert!(id.starts_with("org.mpris.MediaPlayer2.vlc"));
        assert_eq!(
            Url::parse(first["url"].as_str().unwrap())
                .unwrap()
                .to_file_path()
                .unwrap(),
            std::path::Path::new(&root).join("test 1.flac")
        );
        control(id, key, "pause", None).unwrap();
        let paused = wait(pid, |r| r["playing"] == false);
        assert_eq!(paused["transportKey"], key);
        assert!(control(id, key, "seek", Some(61.)).is_err());
        control(id, key, "seek", Some(17.25)).unwrap();
        let near = |r: &Value| {
            r["position"]
                .as_f64()
                .is_some_and(|p| (p - 17.25).abs() < 0.2)
        };
        let sought = wait(pid, near);
        control(id, key, "play", None).unwrap();
        let playing = wait(pid, |r| {
            r["playing"] == true && r["position"].as_f64().is_some_and(|p| p > 17.4)
        });
        let mut replacement = playing.clone();
        replacement["busOwner"] = json!(":1.99999");
        assert_eq!(
            control(id, &transport::key(&replacement), "pause", None).unwrap_err(),
            transport::STALE
        );
        // Exercise the paired HTTP server with the isolated player. The
        // WebView binding between the two is tested separately in Node.
        let phone = crate::remote::tests::TestPhone::pair();
        phone.bind(1);
        let send = |action: &str, revision: u32, expected: &str| {
            let command = format!("media:{action}@{revision}");
            assert_eq!(
                phone.request(&format!("control/{command}"))["status"],
                "ready"
            );
            let message = phone.receive();
            assert_eq!(message, command);
            let (kind, _) = message
                .strip_prefix("media:")
                .unwrap()
                .split_once('@')
                .unwrap();
            control(id, expected, kind, None).unwrap();
        };
        send("next", 1, key);
        let second = wait(pid, |r| {
            r["title"] == first["title"]
                && r["playing"] == true
                && r["metadata"]["mpris:trackid"].is_string()
                && r["metadata"]["mpris:trackid"] != first["metadata"]["mpris:trackid"]
        });
        assert_eq!(second["artist"], first["artist"]);
        assert_eq!(second["album"], first["album"]);
        let next_key = second["transportKey"].as_str().unwrap();
        assert_ne!(key, next_key);
        assert_eq!(
            control(id, key, "pause", None).unwrap_err(),
            transport::STALE
        );
        phone.bind(2);
        assert_eq!(phone.request("control/media:play@1")["status"], "stale");
        std::thread::sleep(Duration::from_millis(110));
        send("previous", 2, next_key);
        assert_eq!(phone.request("stop")["status"], "closed");
        let previous = wait(pid, |r| r["url"] == first["url"] && r["playing"] == true);
        let snapshots = [&sought, &playing, &second, &previous].map(|row| {
            json!({
                "position":row["position"],"duration":row["duration"],"rate":row["rate"],
                "playing":row["playing"],"positionAgeMs":row["positionAgeMs"],
                "id":row["id"],"transportKey":row["transportKey"],
                "title":row["title"],"artist":row["artist"],"album":row["album"],
                "metadata":{"mpris:trackid":row["metadata"]["mpris:trackid"]}
            })
        });
        let path = std::path::Path::new(&root).join("snapshots.json");
        std::fs::write(path, serde_json::to_vec(&snapshots).unwrap()).unwrap();
    }
}
