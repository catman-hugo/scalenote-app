# Security checklist, version 0.9.0

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.10 still applies. This version adds one dependency, `tauri-plugin-notification` (pinned to 2.8.1), and on Android names `time` 0.3.55 (already in the build through that plugin). Updating the lock file also moved one small transitive crate (`zcheapstr` 1.2.0 to 1.4.0) because the new plugin needs it.

| Item | Result |
|---|---|
| Reminders are off until switched on. Off: no events are read for them, nothing is handed to the system, and the event box has no reminder row | Browser test (`reminders: nothing is offered or handed over until switched on`) |
| What the window hands to the Rust side is untrusted: at most 100 reminders, ids at most 300 characters, titles 120 and bodies 240 characters, one reminder per id, empty ids dropped | Rust tests (`reminders.rs`: `clean_sorts_dedupes_and_limits`, `clean_cuts_long_texts_by_characters`) |
| The notification plugin is used from Rust only. The window gets no permission to call it (no `notification:` entry in `capabilities/default.json`) | Reading `capabilities/default.json`, `reminders.rs` |
| With the app lock on, a notification shows no event title ("An event is about to start") | Unit test of `reminderText`; reading `reminders.js` |
| No secrets involved. Reminder texts are built from event data on this device and shown by the system; nothing goes over the network | Reading `reminders.js`, `reminders.rs` |
| The timer thread never panics on bad data: no `unwrap()` or `expect()`; a poisoned lock is recovered; failures are logged and the thread goes on | Reading `reminders.rs` |
| The `remind` property is read through a fixed list of allowed minutes; anything else is ignored | Unit tests (`cleanRemind`, `parseEvent`, `writeEvent`) |
| The study file `.scalenote/study.json` holds only a code per card, a date and four small numbers; never card text. At most 2 MiB; a link in its place is refused; written atomically with an exact-version check | Rust tests (`study.rs`) |
| The study file is untrusted when read: ids must be lower case letters and digits (12 at most), dates must be real dates, numbers are clamped, bad entries dropped, at most 50,000 | Unit tests (`parseStudy`) |
| Card text is drawn with `textContent` and image elements only; a picture is shown only if the answer is a `data:image/` address; no markup from a page is ever inserted as HTML | Reading `studybox.js` |
| Card pages are limited: 500 cards per page, 2000 characters per side; 3000 pages are read at most when the box opens | Unit tests; reading `main.js` |
| Date and time settings are chosen from fixed lists; anything else falls back to the default | Unit tests (`normalizeRegional`) |
| No personal data in code, tests or docs | Fake names and `example.local` only |

Not checked here: the Android path of the notification plugin (not built here), the real system notifications on Windows and Linux (CI builds the program, the owner tries it).
