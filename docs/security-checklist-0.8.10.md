# Security checklist, version 0.8.10

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.9 still applies. This version changes what the sync preview and the month view show, the week view (resizing an event), and how made themes are kept.

| Item | Result |
|---|---|
| The sizes come from the file lists both devices already exchange for the preview; nothing new is sent or asked | Reading `engine.rs` (`transfer_bytes`) |
| The sum cannot overflow or crash (saturating add; a file missing from the list counts as 0) | Reading `engine.rs`; Rust test |
| The preview still changes nothing on either device | Rust test `compare_shows_the_plan_and_changes_nothing_anywhere` |
| The month view only measures its own cells and draws again; no input from outside | Reading `calendarview.js` |
| Resizing writes only the event's end time through the same save as moving; the end is snapped, kept inside the day and after the start | Reading `calendarrules.js` (`resizedEnd`); unit test |
| The list of made themes is read as untrusted settings: every part is validated, ids must match `custom` or `custom-N`, repeated ids and more than 8 are dropped, and names keep only letters, digits and a few marks | Reading `appearance.js`; unit tests |
| Theme codes from others are still length-limited and validated before they are added | Reading `themerules.js` |
| The new sentences are in `web/strings.js`, with no text typed into interface code | Reading |
| No personal data in code, tests or docs | Fake names only |
