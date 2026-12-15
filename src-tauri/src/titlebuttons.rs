//! Bigger window buttons on Linux (0.8.9). The window's title bar is drawn by GTK, and its
//! minimise, maximise and close buttons are only about 24 pixels wide in many desktop themes,
//! which is hard to hit with a finger. Other apps draw bigger ones. This asks GTK for a 44 pixel
//! target with a little room between the buttons, for this program's windows only. If GTK
//! refuses the style, the window keeps its normal buttons; nothing else depends on it.

use gtk::prelude::*;

// 44 px is the usual smallest comfortable target for a finger. The margin is the space between
// buttons, so the wrong one is not hit by a finger that lands a little to the side.
const STYLE: &str = "headerbar button.titlebutton { min-width: 44px; min-height: 44px; margin: 0 4px; padding: 0; }";

pub fn enlarge() {
    let Some(screen) = gtk::gdk::Screen::default() else { return };
    let provider = gtk::CssProvider::new();
    if provider.load_from_data(STYLE.as_bytes()).is_err() {
        return;
    }
    gtk::StyleContext::add_provider_for_screen(&screen, &provider, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION);
}
