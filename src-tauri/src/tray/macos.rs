use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSEventMask};
use std::{cell::Cell, ptr::NonNull};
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
        let remainder = Cell::new(0.0_f64);
        let handler = RcBlock::new(move |ptr: NonNull<NSEvent>| {
            // SAFETY: AppKit lends the event to this callback until it returns.
            let event = unsafe { ptr.as_ref() };
            if event.windowNumber() == number {
                let dy = event.scrollingDeltaY();
                if event.hasPreciseScrollingDeltas() {
                    let total = remainder.get() + dy;
                    let steps = (total / 20.).trunc();
                    remainder.set(total - steps * 20.);
                    super::wheel(&app, steps as i32 * 120);
                } else if dy != 0. {
                    super::wheel(&app, dy.signum() as i32 * 120);
                }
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
