//! Reminders for events (0.9.0), off until the person switches them on in the settings.
//!
//! The window works out which reminders come next (web/reminderrules.js) and hands the list to
//! `reminders_set` whenever it changes. On a computer a small timer thread of our own shows each
//! one at its time, so it also comes while the window is hidden in the tray. On Android the list
//! is given to the phone's alarm system instead, so it also comes while the app is closed.
//!
//! The notification plugin is used from this file only; the window's scripts get no permission to
//! call it directly. Everything that arrives from the window is untrusted: the list is cut to a
//! fixed length and the texts to a fixed size before anything is kept.

use serde::Deserialize;
use tauri::AppHandle;

/// The most reminders kept at once, and the longest title and body (in characters).
pub const MAX_REMINDERS: usize = 100;
pub const MAX_TITLE: usize = 120;
pub const MAX_BODY: usize = 240;
/// A pending reminder is looked at again at least this often, so a computer that was asleep
/// shows what became due when it wakes up (a plain timer does not count the time it slept).
#[cfg(desktop)]
const LONGEST_WAIT_MS: u64 = 30_000;

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct Reminder {
    /// Identifies the reminder: the event and the day, so a new list replaces the old one.
    pub id: String,
    /// When to show it, in milliseconds since 1970.
    pub at: i64,
    pub title: String,
    pub body: String,
}

fn shorten(text: &str, longest: usize) -> String {
    text.chars().take(longest).collect()
}

/// Cuts a list from the window down to what is allowed: no empty ids, the soonest reminders
/// first, at most MAX_REMINDERS, texts cut to their longest size, one reminder per id.
pub fn clean(list: Vec<Reminder>) -> Vec<Reminder> {
    let mut kept: Vec<Reminder> = Vec::new();
    for item in list {
        if item.id.is_empty() || item.id.chars().count() > 300 || kept.iter().any(|other| other.id == item.id) {
            continue;
        }
        kept.push(Reminder {
            id: item.id,
            at: item.at,
            title: shorten(&item.title, MAX_TITLE),
            body: shorten(&item.body, MAX_BODY),
        });
        // Stop reading long before a huge list could cost anything.
        if kept.len() >= MAX_REMINDERS * 4 {
            break;
        }
    }
    kept.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| a.id.cmp(&b.id)));
    kept.truncate(MAX_REMINDERS);
    kept
}

/// Takes the reminders whose time has come out of the list, soonest first.
pub fn take_due(list: &mut Vec<Reminder>, now_ms: i64) -> Vec<Reminder> {
    let split = list.partition_point(|item| item.at <= now_ms);
    list.drain(..split).collect()
}

/// Milliseconds until the next reminder, or None when there is none.
#[cfg(any(desktop, test))]
pub fn wait_ms(list: &[Reminder], now_ms: i64) -> Option<u64> {
    list.first().map(|item| (item.at - now_ms).max(0) as u64)
}

/// A number for the phone's notification list that stays the same for the same reminder, so a
/// reminder scheduled twice replaces itself. FNV-1a, kept positive.
#[cfg(any(mobile, test))]
pub fn notification_number(id: &str) -> i32 {
    let mut hash: u32 = 0x811c_9dc5;
    for byte in id.bytes() {
        hash ^= u32::from(byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    (hash & 0x7fff_ffff) as i32
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since| since.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(desktop)]
mod desktop {
    use super::*;
    use std::sync::{Condvar, Mutex};
    use std::time::Duration;
    use tauri::{Emitter, Manager};
    use tauri_plugin_notification::NotificationExt;

    /// The reminders still to show, and the thread that shows them.
    #[derive(Default)]
    pub struct Scheduler {
        pub list: Mutex<Vec<Reminder>>,
        pub changed: Condvar,
        pub started: Mutex<bool>,
    }

    fn show(app: &AppHandle, item: &Reminder) {
        let shown = app.notification().builder().title(item.title.clone()).body(item.body.clone()).show();
        if let Err(error) = shown {
            eprintln!("a reminder could not be shown: {error}");
        }
        // The window remembers which reminders were shown, so a restart does not show them twice.
        if let Err(error) = app.emit("reminder-shown", item.id.clone()) {
            eprintln!("the window could not be told about a reminder: {error}");
        }
    }

    fn run(app: AppHandle) {
        let scheduler = app.state::<Scheduler>();
        loop {
            let due = {
                let mut list = scheduler.list.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                let due = take_due(&mut list, now_ms());
                if due.is_empty() {
                    let wait = wait_ms(&list, now_ms()).unwrap_or(LONGEST_WAIT_MS).min(LONGEST_WAIT_MS);
                    // A new list wakes this up early; either way the loop looks at the list again.
                    drop(
                        scheduler
                            .changed
                            .wait_timeout(list, Duration::from_millis(wait.max(200)))
                            .unwrap_or_else(|poisoned| poisoned.into_inner()),
                    );
                }
                due
            };
            for item in &due {
                show(&app, item);
            }
        }
    }

    pub fn set(app: &AppHandle, list: Vec<Reminder>) -> Result<(), String> {
        let scheduler = app.state::<Scheduler>();
        *scheduler.list.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = list;
        let mut started = scheduler.started.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if !*started {
            let handle = app.clone();
            std::thread::Builder::new()
                .name("reminders".to_string())
                .spawn(move || run(handle))
                .map_err(|error| {
                    eprintln!("the reminder timer could not be started: {error}");
                    "io".to_string()
                })?;
            *started = true;
        }
        scheduler.changed.notify_all();
        Ok(())
    }

    pub fn permission(_app: &AppHandle) -> Result<String, String> {
        // A computer needs no question; the system shows the notification or the person's own
        // "do not disturb" setting holds it back.
        Ok("granted".to_string())
    }
}

#[cfg(desktop)]
pub use desktop::Scheduler;
/// Android keeps no timer of its own; this stands in so the same start-up code works there.
#[cfg(mobile)]
#[derive(Default)]
pub struct Scheduler;

/// On Android nothing of ours keeps running: the phone's own alarm system holds each reminder.
#[cfg(mobile)]
mod mobile {
    use super::*;
    use tauri_plugin_notification::{NotificationExt, PermissionState, Schedule};

    pub fn set(app: &AppHandle, list: Vec<Reminder>) -> Result<(), String> {
        let notification = app.notification();
        // Every reminder of ours is in the new list, so the old ones are cleared first.
        notification.cancel_all().map_err(|error| {
            eprintln!("old reminders could not be cleared: {error}");
            "io".to_string()
        })?;
        let now = now_ms();
        for item in &list {
            let mut builder = notification
                .builder()
                .id(notification_number(&item.id))
                .title(item.title.clone())
                .body(item.body.clone());
            // Android may show it a little late, but also while the phone is dozing.
            if item.at > now + 1_000 {
                let seconds = item.at / 1_000;
                match time::OffsetDateTime::from_unix_timestamp(seconds) {
                    Ok(date) => builder = builder.schedule(Schedule::At { date, repeating: false, allow_while_idle: true }),
                    Err(_) => continue,
                }
            }
            if let Err(error) = builder.show() {
                eprintln!("a reminder could not be set: {error}");
            }
        }
        Ok(())
    }

    pub fn permission(app: &AppHandle) -> Result<String, String> {
        let state = app.notification().request_permission().map_err(|error| {
            eprintln!("the notification permission could not be asked for: {error}");
            "io".to_string()
        })?;
        Ok(if state == PermissionState::Granted { "granted" } else { "denied" }.to_string())
    }
}

/// Replaces the list of reminders to show. An empty list switches them all off.
#[tauri::command]
pub fn reminders_set(app: AppHandle, list: Vec<Reminder>) -> Result<(), String> {
    let list = clean(list);
    #[cfg(desktop)]
    return desktop::set(&app, list);
    #[cfg(mobile)]
    return mobile::set(&app, list);
}

/// Asks for the right to show notifications where the system asks (Android), and says
/// "granted" or "denied". Called once, when the person switches reminders on.
#[tauri::command]
pub fn reminders_permission(app: AppHandle) -> Result<String, String> {
    #[cfg(desktop)]
    return desktop::permission(&app);
    #[cfg(mobile)]
    return mobile::permission(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, at: i64) -> Reminder {
        Reminder { id: id.to_string(), at, title: "Lecture".to_string(), body: "At 10:00".to_string() }
    }

    #[test]
    fn clean_sorts_dedupes_and_limits() {
        let list = vec![item("b", 20), item("a", 10), item("a", 5), item("", 1), item("c", 20)];
        let cleaned = clean(list);
        assert_eq!(cleaned.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["a", "b", "c"]);
        assert_eq!(cleaned[0].at, 10, "the first of two with the same id is kept");
        let many: Vec<Reminder> = (0..1000).map(|n| item(&format!("e{n}"), 1000 - n)).collect();
        let cleaned = clean(many);
        assert_eq!(cleaned.len(), MAX_REMINDERS);
        assert!(cleaned.windows(2).all(|pair| pair[0].at <= pair[1].at));
    }

    #[test]
    fn clean_cuts_long_texts_by_characters() {
        let long = "é".repeat(1000);
        let cleaned = clean(vec![Reminder { id: "x".into(), at: 1, title: long.clone(), body: long }]);
        assert_eq!(cleaned[0].title.chars().count(), MAX_TITLE);
        assert_eq!(cleaned[0].body.chars().count(), MAX_BODY);
        assert!(clean(vec![item(&"i".repeat(301), 1)]).is_empty());
    }

    #[test]
    fn due_reminders_are_taken_in_order() {
        let mut list = clean(vec![item("late", 300), item("a", 100), item("b", 200)]);
        let due = take_due(&mut list, 200);
        assert_eq!(due.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        assert_eq!(list.len(), 1);
        assert_eq!(wait_ms(&list, 250), Some(50));
        assert_eq!(wait_ms(&list, 999), Some(0));
        assert_eq!(wait_ms(&[], 0), None);
        assert!(take_due(&mut list, 299).is_empty());
    }

    #[test]
    fn notification_numbers_are_stable_and_positive() {
        assert_eq!(notification_number("Calendar/A.md|2026-12-17|10:00"), notification_number("Calendar/A.md|2026-12-17|10:00"));
        assert_ne!(notification_number("a"), notification_number("b"));
        assert!(notification_number("anything at all") >= 0);
    }
}
