# Security checklist, version 1.0.0

Checked by the builder by reading, automatic tests and tools. Not an outside review. Everything from 0.9.1 applies; that file lists the checks on the new 3DS writing request.

| Item | Result |
|---|---|
| Dependencies with known problems | `npm audit --omit=dev`: 0 vulnerabilities. No dependency added or changed since 0.9.1 |
| Versions pinned | `package.json` and `Cargo.toml` still hold exact versions; only the app's own version changed |
| `unwrap()` and `expect()` in Rust after startup | Read through every non-test file under `src-tauri` with a script that skips test code and comments: none outside tests. Most matches are in test code at the end of files |
| Page content security policy | The browser tests run the app under the same policy as `tauri.conf.json` and fail on any violation; none |
| Network from the app | The browser tests count requests that leave the app files; the only ones allowed are the update check, answered locally in tests |
| Accessibility scan | axe-core 4 run on the empty window, an open page and every Settings tab, in light and dark: no violations after the fixes in this version (they were: the Search button's name, no top heading, heading order in Settings, a scrollable panel the keyboard could not reach) |
| Nothing new reads or writes outside the notes folder | This version changes only labels, a heading and a tab stop in the interface |
| No secrets, no personal data in code, tests or docs | Fake names only |

Not checked here: a scan with a real screen reader; a scan of screens that need data the test backend does not fake (the calendar with many events, the importers with real files); the Android and 3DS builds, which only the release workflow makes.
