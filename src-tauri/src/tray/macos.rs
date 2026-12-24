use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSEventMask};
use std::{cell::RefCell, ptr::NonNull, time::Instant};
use tauri::{tray::TrayIcon, Wry};

// A local monitor needs no global input permissions. The status button
// owns a separate window, so scrolls in the visualizer itself are ignored.
pub fn install(icon: &TrayIcon<Wry>) {
    let app = icon.app_handle().clone();
    let _ = icon.with_inner_tray_icon(move |inner| {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let Some(window) = inner
            .ns_status_item()
            .and_then(|s| s.button(mtm))
            .and_then(|b| b.window())
        else {
            return;
        };
        let number = window.windowNumber();
        let gesture = RefCell::new(super::scroll::Gesture::default());
        let handler = RcBlock::new(move |ptr: NonNull<NSEvent>| {
            // SAFETY: AppKit lends the event to this callback until it returns.
            let event = unsafe { ptr.as_ref() };
            if event.windowNumber() == number {
                let dy = event.scrollingDeltaY();
                let target = super::media_target(&app);
                let delta = gesture.borrow_mut().tick(
                    Instant::now(),
                    target.as_deref(),
                    dy,
                    event.hasPreciseScrollingDeltas(),
                );
                super::wheel(&app, delta, target);
            }
            ptr.as_ptr()
        });
        // SAFETY: the monitor returns the original event and AppKit retains
        // the copied block for the lifetime of the app's single tray icon.
        unsafe {
            let _ = NSEvent::addLocalMonitorForEventsMatchingMask_handler(
                NSEventMask::ScrollWheel,
                &handler,
            );
        }
    });
}
