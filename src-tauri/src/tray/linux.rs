use gio::{
    glib::{variant::ToVariant, Variant, VariantDict},
    BusType, DBusMessage, DBusMessageFlags, DBusMessageType, DBusSendMessageFlags,
};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Manager};

// AppIndicator owns the icon and DBusMenu. Extend just this item's messages on
// the shared GIO connection, before the panel reads the initial properties.
const ITEM: &str = "org.kde.StatusNotifierItem";
const PROPERTIES: &str = "org.freedesktop.DBus.Properties";
const ID: &str = "tray-icon tray app tidelight";
const PATH: &str = "/org/ayatana/NotificationItem/tray_icon_tray_app_tidelight";

struct Tooltip {
    bus: gio::DBusConnection,
    value: Arc<Mutex<Variant>>,
    path: Arc<OnceLock<String>>,
}

fn tooltip(title: &str, rgba: Option<&[u8]>) -> Variant {
    // StatusNotifierItem uses network-order ARGB, including for the tooltip.
    let mut icons = Vec::new();
    if let Some(pixels) = rgba.filter(|p| p.len() == 32 * 32 * 4) {
        let (rgba, _) = pixels.as_chunks::<4>();
        let argb: Vec<u8> = rgba.iter().flat_map(|&[r, g, b, a]| [a, r, g, b]).collect();
        icons.push((32i32, 32i32, argb));
    }
    let title = title
        .chars()
        .take(180)
        .collect::<String>()
        .replace(['\0', '\n', '\r', '\t'], " ");
    let (heading, detail) = if title.trim().is_empty() {
        ("Tidelight", "Нет активного трека")
    } else {
        (title.as_str(), "Tidelight")
    };
    ("", icons, heading, detail).to_variant()
}

pub fn set_tooltip(app: &AppHandle, title: &str, rgba: Option<&[u8]>) {
    if let Some(tip) = app.try_state::<Tooltip>() {
        *tip.value.lock().unwrap() = tooltip(title, rgba);
        let path = tip.path.get().map_or(PATH, String::as_str);
        let _ = tip.bus.emit_signal(None, path, ITEM, "NewToolTip", None);
    }
}

// GetAll replies don't carry a path. Require both the tray ID and its own menu.
fn with_tooltip(
    message: &DBusMessage,
    tip: &Mutex<Variant>,
    path: &OnceLock<String>,
) -> Option<DBusMessage> {
    if message.signature().as_str() != "a{sv}" {
        return None;
    }
    let body = message.body()?;
    let dict = VariantDict::new(Some(&body.child_value(0)));
    if dict.lookup::<String>("Id").ok()?? != ID {
        return None;
    }
    let menu = dict.lookup_value("Menu", None)?;
    let item = menu.str()?.strip_suffix("/Menu")?;
    if !item.starts_with("/org/ayatana/NotificationItem/") {
        return None;
    }
    // The indicator library normalizes punctuation in object paths.
    path.get_or_init(|| item.to_owned());
    dict.insert_value("ToolTip", &tip.lock().unwrap());
    dict.insert_value("ItemIsMenu", &false.to_variant());
    let copy = message.copy().ok()?;
    copy.set_body(&Variant::tuple_from_iter([dict.end()]));
    Some(copy)
}

#[derive(Debug, PartialEq)]
enum Action {
    Open(Option<[i32; 4]>),
    Play,
    Wheel(i32),
}
fn action(method: &str, body: &Variant) -> Option<Action> {
    match method {
        "Activate" => {
            let (x, y) = body.get::<(i32, i32)>()?;
            let point =
                ((x, y) != (0, 0) && x.unsigned_abs() < 1_000_000 && y.unsigned_abs() < 1_000_000)
                    .then_some([x, y, 0, 0]);
            Some(Action::Open(point))
        }
        "SecondaryActivate" if body.is::<(i32, i32)>() => Some(Action::Play),
        "XAyatanaSecondaryActivate" if body.is::<(u32,)>() => Some(Action::Play),
        "Scroll" => {
            let (delta, axis) = body.get::<(i32, String)>()?;
            (axis == "vertical" && delta != 0).then_some(Action::Wheel(delta))
        }
        _ => None,
    }
}
fn property(body: &Variant, tip: &Mutex<Variant>) -> Option<Variant> {
    let (iface, key) = body.get::<(String, String)>()?;
    if iface != ITEM {
        return None;
    }
    let value = match key.as_str() {
        "ToolTip" => tip.lock().unwrap().clone(),
        "ItemIsMenu" => false.to_variant(),
        _ => return None,
    };
    Some((value,).to_variant())
}

pub fn install(app: &AppHandle) {
    if let Some(settings) = gtk::Settings::default() {
        use gtk::prelude::ObjectExt;
        settings.set_property("gtk-menu-images", true);
    }
    let Ok(bus) = gio::bus_get_sync(BusType::Session, None::<&gio::Cancellable>) else {
        return;
    };
    let tip = Arc::new(Mutex::new(tooltip("", None)));
    let path = Arc::new(OnceLock::new());
    app.manage(Tooltip {
        path: path.clone(),
        bus: bus.clone(),
        value: tip.clone(),
    });
    let app = app.clone();
    bus.add_filter(move |bus, message, incoming| {
        if !incoming && message.message_type() == DBusMessageType::MethodReturn {
            return with_tooltip(message, &tip, &path).or_else(|| Some(message.clone()));
        }
        if !incoming
            || message.message_type() != DBusMessageType::MethodCall
            || message.path().as_deref() != Some(path.get().map_or(PATH, String::as_str))
        {
            return Some(message.clone());
        }
        let (Some(iface), Some(method), Some(body)) =
            (message.interface(), message.member(), message.body())
        else {
            return Some(message.clone());
        };
        let reply = if iface == ITEM {
            let Some(event) = action(&method, &body) else {
                return Some(message.clone());
            };
            let handle = app.clone();
            let target = super::media_target(&handle);
            let _ = app.run_on_main_thread(move || match event {
                Action::Open(point) => {
                    // SNI coordinates can be logical, while Tauri expects physical pixels.
                    let pointer = handle
                        .cursor_position()
                        .ok()
                        .filter(|p| p.x != 0. || p.y != 0.)
                        .map(|p| [p.x as i32, p.y as i32, 0, 0]);
                    super::popup::open_at(&handle, pointer.or(point));
                }
                Action::Play => super::dispatch(&handle, "tray:media:play", target),
                Action::Wheel(delta) => super::wheel(&handle, delta, target),
            });
            message.new_method_reply()
        } else if iface == PROPERTIES && method == "Get" {
            let Some(value) = property(&body, &tip) else {
                return Some(message.clone());
            };
            let reply = message.new_method_reply();
            reply.set_body(&value);
            reply
        } else {
            return Some(message.clone());
        };
        if !message
            .flags()
            .contains(DBusMessageFlags::NO_REPLY_EXPECTED)
        {
            let _ = bus.send_message(&reply, DBusSendMessageFlags::NONE);
        }
        None
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use gio::glib::variant::ObjectPath;

    #[test]
    fn clicks_and_scroll_leave_context_menu_to_host() {
        let point = (-145, 33).to_variant();
        assert_eq!(
            action("Activate", &point),
            Some(Action::Open(Some([-145, 33, 0, 0])))
        );
        assert_eq!(
            action("Activate", &(0, 0).to_variant()),
            Some(Action::Open(None))
        );
        assert_eq!(action("SecondaryActivate", &point), Some(Action::Play));
        assert_eq!(
            action("XAyatanaSecondaryActivate", &(9u32,).to_variant()),
            Some(Action::Play)
        );
        assert_eq!(action("ContextMenu", &point), None);
        assert_eq!(
            action("Scroll", &(-120, "vertical").to_variant()),
            Some(Action::Wheel(-120))
        );
        assert_eq!(action("Scroll", &(120, "horizontal").to_variant()), None);
        assert_eq!(action("Activate", &("bad",).to_variant()), None);
    }

    #[test]
    fn cover_is_network_order_and_cleared_on_track_loss() {
        let data = [1, 2, 3, 4].repeat(1024);
        let value = tooltip("Song — Artist", Some(&data));
        assert_eq!(value.type_().as_str(), "(sa(iiay)ss)");
        let icons = value
            .child_value(1)
            .get::<Vec<(i32, i32, Vec<u8>)>>()
            .unwrap();
        assert_eq!(icons[0], (32, 32, [4, 1, 2, 3].repeat(1024)));
        assert_eq!(value.child_value(2).str(), Some("Song — Artist"));
        let empty = tooltip("", None);
        assert_eq!(empty.child_value(1).n_children(), 0);
        assert_eq!(empty.child_value(2).str(), Some("Tidelight"));
    }

    #[test]
    fn property_updates_preserve_menu_and_only_extend_our_item() {
        let tip = Mutex::new(tooltip("Сейчас играет", None));
        let path = OnceLock::new();
        let reply = DBusMessage::new();
        reply.set_message_type(DBusMessageType::MethodReturn);
        reply.set_reply_serial(42);
        let menu = ObjectPath::try_from(format!("{PATH}/Menu")).unwrap();
        for id in ["other", ID] {
            let dict = VariantDict::new(None);
            dict.insert_value("Id", &id.to_variant());
            dict.insert_value("Menu", &menu.to_variant());
            reply.set_body(&Variant::tuple_from_iter([dict.end()]));
            let updated = with_tooltip(&reply, &tip, &path);
            if id != ID {
                assert!(updated.is_none());
                continue;
            }
            let updated = updated.unwrap();
            assert_eq!(updated.reply_serial(), 42);
            let result = VariantDict::new(Some(&updated.body().unwrap().child_value(0)));
            assert_eq!(result.lookup_value("Menu", None), Some(menu.to_variant()));
            assert_eq!(result.lookup::<bool>("ItemIsMenu").unwrap(), Some(false));
            let direct = property(&(ITEM, "ToolTip").to_variant(), &tip).unwrap();
            assert_eq!(direct.type_().as_str(), "(v)");
            assert_eq!(
                result.lookup_value("ToolTip", None),
                direct.child_value(0).as_variant()
            );
        }
    }
}
