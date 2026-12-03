//! Pens and pinching on Linux. WebKitGTK reports every pointer as a mouse, so the page cannot
//! tell a pen from a mouse, or its eraser from its tip, and it gets no pen pressure. GTK does
//! know; this passes it on to the page (read by web/penbridge.js). Only fixed words and numbers
//! made here are ever sent into the page, never text taken from a device.

use gtk::gdk::{AxisUse, InputSource};
use gtk::glib::Propagation;
use gtk::prelude::*;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

/// How far the fingers must spread or close (as a part of their first distance) to be a pinch.
const PINCH_THRESHOLD: f64 = 0.05;

fn kind_of(event: &gtk::gdk::Event) -> &'static str {
    match event.source_device().map(|device| device.source()) {
        Some(InputSource::Pen) => "pen",
        Some(InputSource::Eraser) => "eraser",
        _ => "mouse",
    }
}

/// How hard the pen presses, in thousandths. None for a mouse or a device without the axis.
fn pressure_of(event: &gtk::gdk::Event, kind: &str) -> Option<u16> {
    if kind == "mouse" {
        return None;
    }
    let value = event.axis(AxisUse::Pressure)?;
    value.is_finite().then(|| (value.clamp(0.0, 1.0) * 1000.0).round() as u16)
}

/// Runs a short script in the page. Failing only means the pen behaves as a mouse.
fn run(page: &tauri::WebviewWindow, script: String) {
    if let Err(error) = page.eval(script) {
        eprintln!("could not pass on pen input: {error}");
    }
}

/// What the page was last told.
#[derive(Default, PartialEq, Clone, Copy)]
struct Told {
    kind: &'static str,
    pressure: Option<u16>,
}

fn tell(page: &tauri::WebviewWindow, last: &RefCell<Told>, event: &gtk::gdk::Event, always: bool) {
    let kind = kind_of(event);
    let now = Told { kind, pressure: pressure_of(event, kind) };
    // Movement only reports a change; a press repeats it, because a page that was loaded since
    // the last report knows nothing yet.
    if last.replace(now) == now && !always {
        return;
    }
    let pressure = now.pressure.map_or_else(|| "null".to_string(), |p| format!("{p}/1000"));
    run(page, format!("window.scalenoteNativePen = \"{kind}\"; window.scalenoteNativePressure = {pressure};"));
}

/// Tells the page about two fingers pinching: the step ("start" or "change"), how much the
/// fingers have spread, the point between them, and the width that point is measured in (the
/// page may be zoomed, so its own units differ).
fn pinch(page: &tauri::WebviewWindow, gesture: &gtk::GestureZoom, step: &'static str, scale: f64) {
    let Some((x, y)) = gesture.bounding_box_center() else { return };
    let Some(width) = gesture.widget().map(|widget| widget.allocated_width()) else { return };
    if !(scale.is_finite() && x.is_finite() && y.is_finite()) {
        return;
    }
    run(
        page,
        format!("window.dispatchEvent(new CustomEvent(\"scalenote-pinch\", {{ detail: {{ step: \"{step}\", scale: {scale:.4}, x: {x:.1}, y: {y:.1}, width: {width} }} }}));"),
    );
}

/// Watches the window's pointer events. GTK runs these handlers before the web view's own, so
/// the page learns about the device before it gets the event itself.
pub fn watch(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let page = window.clone();
    window.with_webview(move |webview| {
        let view = webview.inner();
        let last = Rc::new(RefCell::new(Told::default()));
        let (to, seen) = (page.clone(), last.clone());
        view.connect_button_press_event(move |_, event| {
            tell(&to, &seen, event, true);
            Propagation::Proceed
        });
        let (to, seen) = (page.clone(), last.clone());
        view.connect_motion_notify_event(move |_, event| {
            tell(&to, &seen, event, false);
            Propagation::Proceed
        });

        // Two fingers on a touch screen (or a pinch on a touchpad). The gesture only watches: it
        // takes nothing from the web view, and the page ignores it when the web view passed the
        // fingers on by itself. It reports once they really spread or close, so that scrolling
        // with two fingers is not taken for a pinch.
        let zoom = gtk::GestureZoom::new(&view);
        zoom.set_propagation_phase(gtk::PropagationPhase::Capture);
        let pinching = Rc::new(Cell::new(false));
        let started = pinching.clone();
        zoom.connect_begin(move |_, _| started.set(false));
        let to = page.clone();
        zoom.connect_scale_changed(move |gesture, scale| {
            if pinching.get() {
                pinch(&to, gesture, "change", scale);
            } else if (scale - 1.0).abs() > PINCH_THRESHOLD {
                pinching.set(true);
                pinch(&to, gesture, "start", scale);
            }
        });
        // A GTK3 gesture lives only as long as someone holds it: the view keeps it.
        view.connect_destroy(move |_| {
            let _ = &zoom;
        });
    })
}
