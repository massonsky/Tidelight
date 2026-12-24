// Observe inactivity in the current session. Never acquire input, inhibit
// locking, create a surface or change compositor settings.
use std::time::Duration;
use wayland_client::{
    delegate_noop,
    globals::{registry_queue_init, GlobalListContents},
    protocol::{wl_registry::WlRegistry, wl_seat::WlSeat},
    Connection, Dispatch, QueueHandle,
};
use wayland_protocols::ext::idle_notify::v1::client::{
    ext_idle_notification_v1::{Event, ExtIdleNotificationV1},
    ext_idle_notifier_v1::ExtIdleNotifierV1,
};
struct Idle(bool);
delegate_noop!(Idle: ignore WlSeat);
delegate_noop!(Idle: ignore ExtIdleNotifierV1);
impl Dispatch<WlRegistry, GlobalListContents> for Idle {
    fn event(
        _: &mut Self,
        _: &WlRegistry,
        _: wayland_client::protocol::wl_registry::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}
impl Dispatch<ExtIdleNotificationV1, ()> for Idle {
    fn event(
        state: &mut Self,
        _: &ExtIdleNotificationV1,
        event: Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        state.0 = matches!(event, Event::Idled);
    }
}

pub fn watch(timeout: Duration, mut sample: impl FnMut(bool) -> bool) -> Option<()> {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        let conn = Connection::connect_to_env().ok()?;
        let (globals, mut queue) = registry_queue_init::<Idle>(&conn).ok()?;
        let handle = queue.handle();
        let seat: WlSeat = globals.bind(&handle, 1..=1, ()).ok()?;
        let notifier: ExtIdleNotifierV1 = globals.bind(&handle, 1..=1, ()).ok()?;
        let notification =
            notifier.get_idle_notification(timeout.as_millis() as u32, &seat, &handle, ());
        let mut state = Idle(false);
        loop {
            queue.roundtrip(&mut state).ok()?;
            if !sample(state.0) {
                break;
            }
        }
        notification.destroy();
        notifier.destroy();
        return Some(());
    }
    let x = x11_dl::xlib::Xlib::open().ok()?;
    let saver = x11_dl::xss::Xss::open().ok()?;
    // The display belongs exclusively to this worker. The info structure
    // contains only integer fields and Xlib writes it on successful queries.
    unsafe {
        let display = (x.XOpenDisplay)(std::ptr::null());
        if display.is_null() {
            return None;
        }
        let root = (x.XDefaultRootWindow)(display);
        let mut info = std::mem::MaybeUninit::uninit();
        let result = loop {
            if (saver.XScreenSaverQueryInfo)(display, root, info.as_mut_ptr()) == 0 {
                break None;
            }
            if !sample(u128::from(info.assume_init_ref().idle) >= timeout.as_millis()) {
                break Some(());
            }
        };
        (x.XCloseDisplay)(display);
        result
    }
}
