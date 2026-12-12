# Security checklist, version 0.8.7

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.6 still applies. This version adds no network code, no new dependency, no new file type and no change to the Rust side.

| Item | Result |
|---|---|
| A theme code is untrusted input. It is at most 400 characters, must start with `SN1.`, is decoded as data only (JSON), and every field is checked: colours must be `#rrggbb`, the kind must be light or dark, the name at most 24 characters of letters, digits, spaces and `_.-`. Decoding never throws and never runs anything | Unit tests (`themerules.test.mjs`, including garbage, oversize and wrong colours); reading `web/themerules.js` |
| A made theme is applied as CSS custom properties set from checked hex values only, never as markup or a style string from outside | Reading `web/appearance.js` |
| The saved layout of buttons is normalised on load: only known button names are kept, unknown or repeated names are dropped, and the fixed buttons cannot be hidden | Unit tests (`layoutrules.test.mjs`); reading `web/layoutrules.js` |
| Home, statistics and graph view are off by default; when off, their code is not fetched and no element of them is in the interface | Browser tests (off state checked in each) |
| Statistics keep only numbers (words per day and per hour, at most 400 days) in the settings file, never page text. Numbers read from the file are normalised and limited | Unit tests (`statsrules.test.mjs`); reading `web/statsrules.js` |
| The graph view reads page text only when opened, at most 400 pages, at most 200000 characters of each page, and uses it only to find `[[links]]`. Page text is never put into the picture as markup: names are set as text | Unit tests (`graphrules.test.mjs`, including the cap); reading `web/graphview.js` |
| The home screen puts page names and event titles on screen as text only | Reading `web/homeview.js`; browser test |
| No personal data in code, tests or docs | Fake names and `example.local` only |
