//! Pens on Linux. WebKitGTK reports every pointer as a mouse, so the page cannot tell a pen
//! from a mouse, or its eraser from its tip. GTK does know which device an event came from;
//! this passes that on to the page (read by web/penbridge.js). Only one of three fixed words is
//! ever sent into the page, nothing taken from the device itself.

use gtk::gdk::InputSource;
use gtk::glib::Propagation;
use gtk::prelude::*;
use std::cell::Cell;
use std::rc::Rc;

fn kind_of(event: &gtk::gdk::Event) -> &'static str {
    match event.source_device().map(|device| device.source()) {
        Some(InputSource::Pen) => "pen",
        Some(InputSource::Eraser) => "eraser",
        _ => "mouse",
    }
}

/// Watches the window's pointer events. GTK runs these handlers before the web view's own, so
/// the page learns the device before it gets the event itself.
pub fn watch(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let page = window.clone();
    window.with_webview(move |webview| {
        let view = webview.inner();
        let last = Rc::new(Cell::new("mouse"));
        let tell = Rc::new(move |kind: &'static str, always: bool| {
            // Movement only reports a change; a press repeats it, because a page that was
            // loaded since the last report knows nothing yet.
            if last.replace(kind) == kind && !always {
                return;
            }
            if let Err(error) = page.eval(format!("window.scalenoteNativePen = \"{kind}\";")) {
                eprintln!("could not pass on the pen type: {error}");
            }
        });
        let on_press = tell.clone();
        view.connect_button_press_event(move |_, event| {
            on_press(kind_of(event), true);
            Propagation::Proceed
        });
        view.connect_motion_notify_event(move |_, event| {
            tell(kind_of(event), false);
            Propagation::Proceed
        });
    })
}
