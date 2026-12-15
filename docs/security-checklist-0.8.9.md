# Security checklist, version 0.8.9

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.8 still applies. This version adds one dependency (tauri-plugin-window-state, pinned to 2.5.0, desktop only) and one new request between a person's own paired devices.

| Item | Result |
|---|---|
| Internet calendar addresses are secrets. They are never written into the notes folder, a log or the screen. They travel only in the answer to `KIND_CALENDARS`, inside the encrypted channel, and each device keeps them in its own secure storage as before | Reading `calsub.rs`, `sync/calsync.rs`; Rust test (the second device's list file holds no address) |
| Only a paired device of the same person may ask. A reader or a person in a share is refused like any other request; sync off or paused answers nothing; an app before 0.8.9 refuses | Rust test with two real services and a share partner (`tests_keep.rs`) |
| What arrives is untrusted: ids must be 16 hex digits, every address goes through `clean_address` again (https only, no user name, no spaces), names and colours are cleaned, at most 20 calendars, at most 100 removals, at most 56,000 bytes. A bad answer is dropped whole | Rust tests (`calsub.rs`: bad ids, http, user name in the address, wrong shapes, too large, more than the limit) |
| A removal is remembered (180 days, 100 entries) so a removed calendar is not handed back; a calendar added again later is kept | Rust tests |
| Nothing from another device is run. A calendar added from another device is read from the internet only by this device, over https only, with the same limits as one typed in | Reading `calsub.rs` |
| The window state file holds only size, place and maximised; nothing about the notes | Reading `lib.rs` (flags SIZE, POSITION, MAXIMIZED) |
| Dragging an event saves through the same function as editing it; internet events cannot be moved; no new input from outside | Browser tests |
| PDF phrase search only reads text the page already holds; no new input | Unit tests |
| The window buttons style is a fixed text given to GTK, with no input from outside | Reading `titlebuttons.rs` |
| No personal data in code, tests or docs | Fake names and `example.local` only |
