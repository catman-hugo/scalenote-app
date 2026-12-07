# Security checklist, calendars from the internet

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.4 still applies. This file gets the version's name once the owner picks one.

| Item | Result |
|---|---|
| Nothing is fetched and no network code runs until an address is added | Reading `web/main.js`, `calendars.rs` |
| Only `https://` (and `webcal://`, turned into https) addresses are accepted in the app; plain http only in tests | Unit tests (`calsub.rs`) |
| The answer is limited to 8 MiB, 25 seconds and 4 redirects, and must start with `BEGIN:VCALENDAR` | Unit tests against a local server |
| A failed add stores nothing; a failed refresh keeps the last good copy | Unit tests |
| At most 20 calendars; names are cleaned and shown as text | Unit tests; reading `web/subsbox.js` |
| The secret address is not in the vault, the logs, the repository or the list sent to the page; the box clears it after adding | Reading `calsub.rs`, `calendars.rs`, `web/subsbox.js`; browser test |
| Stored on Windows in the Credential Manager, elsewhere in a private file (0600) outside the vault | Unit test for the file mode; the Windows path was not run here |
| Only an error code is logged, never the address or the file | Reading `calendars.rs` |
| Text from a calendar (title, place, notes) is put on screen as text, never as markup; nothing from it is run | Reading `web/subsbox.js`, `web/calendarview.js` |
| A hostile file (huge, deeply repeating, broken lines, odd zones) cannot hang the page: at most 5000 events, a cap per repeating event, and unsupported rules show the event once | Unit tests |
| Events from a calendar are never written to the vault and never synced | Browser test (no `Calendar/` file appears) |
| The page's security policy is unchanged: the web layer does not reach the network; the fetch is done in Rust | Reading `tauri.conf.json`; browser test with the same policy |
| New dependency `ureq` is pinned to an exact version, rustls only | Reading `Cargo.toml`, `Cargo.lock` |
| No personal data in code, tests or docs | Fake addresses on `example.local` only |
| Open risks | The Tauri app crate and the Windows storage were not built here. No real https fetch from Google was tried. On Linux and Android the address is protected by file permissions only. |
