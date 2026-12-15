# Security checklist, version 0.8.10

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.9 still applies. This version changes only what the sync preview and the month view show.

| Item | Result |
|---|---|
| The sizes come from the file lists both devices already exchange for the preview; nothing new is sent or asked | Reading `engine.rs` (`transfer_bytes`) |
| The sum cannot overflow or crash (saturating add; a file missing from the list counts as 0) | Reading `engine.rs`; Rust test |
| The preview still changes nothing on either device | Rust test `compare_shows_the_plan_and_changes_nothing_anywhere` |
| The month view only measures its own cells and draws again; no input from outside | Reading `calendarview.js` |
| The new sentences are in `web/strings.js`, with no text typed into interface code | Reading |
| No personal data in code, tests or docs | Fake names only |
