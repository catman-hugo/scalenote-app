# Security checklist, version 0.8.5

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.4 still applies. The first group is the calendars from the internet; the second is the tags, archive and drawing changes.

| Item | Result |
|---|---|
| **Calendars from the internet** | |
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
| **Tags, archive and drawing** | |
| A tag's colour is stored as a colour name from the fixed list under a key made from the tag's lower-case name; a name that is not on the list is ignored, and the page only ever receives the colour value from that list, never text from the file | Unit tests (`tagcolours.test.mjs`); reading `web/tags.js` |
| The tag colours travel in the existing looks file and merge entry by entry, like folder colours | Reading `settings_merge.rs`; unit tests |
| Archiving writes one `archived: true` line into the page's properties, with the page's version checked first; every other byte of the page is kept | Unit tests (`property.test.mjs`, `tags.rs`) |
| Renaming or merging a tag only changes real tags: not code, links or text that is not a tag. Each page is written the usual way (temporary file, then rename) with its version checked, so a page changed in the meantime is skipped and the old text stays in History | Unit tests (`tags.rs`); browser test |
| The new name is checked with the same tag rules as typed tags (length, characters), in the page and again in Rust; trash and hidden folders are not touched | Unit tests |
| Tag suggestions are off by default and read only tags already in memory from the page index; nothing is fetched or written, and the chosen tag is inserted as plain text | Browser test; reading `web/tagsuggest.js` |
| White is one more name in the fixed pen colour list. A drawing that uses it is read only on an older version (the same way as any unknown colour), so it cannot be damaged there; the file format number is unchanged | Unit tests; reading `canvasrules.js` |
| The loop tool on the text only changes ink of the open page, in one step of Undo; moved ink is anchored to blocks with the same limits (points, items) as new ink | Browser test; reading `web/inklayer.js` |
| 3DS: the one new colour is read from the same fixed list; an unknown name is still refused | Host tests (`clients/3ds/tests/canvas_test.c`) |
| **Easier installs (made on another branch, merged in)** | |
| The app menu commands and the signed update source for the .deb were not checked in this session; the checklist for them is still to do | Not checked here |
| Open risks | The new `tag_rename` command and the page index change are in the Tauri app crate, which was not built here either. The Tauri app crate and the Windows storage were not built here. No real https fetch from Google was tried. On Linux and Android the address is protected by file permissions only. |
