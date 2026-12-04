# Security checklist, version 0.8.4

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.3 still applies.

| Item | Result |
|---|---|
| Calendar, daily notes and templates off: no button, no command, and their code is not loaded | Browser test |
| An event's colour is only taken from the app's fixed list; anything else in the file is ignored, so no text from a page reaches the styling | Unit tests |
| Event titles, folder and page names are put on screen as text, never as markup | Reading `web/calendarview.js` and `web/eventbox.js` |
| Typed times are accepted only as real 24-hour times; typed text in the link field only picks from folders and pages that exist | Unit tests; reading `web/eventbox.js` |
| Writing an event keeps every other byte of the page | Unit tests |
| The list of calendars is read with a size limit of 50, names are cleaned and put on screen as text, and a page of the person's own with that name is never overwritten | Unit tests; reading `web/calendarrules.js` and `web/calendarstore.js` |
| Repeating events are only worked out for the days on screen, so an event with no end cannot grow without limit | Unit tests |
| A link in the event box only opens a page or folder that exists in the notes folder | Reading `web/eventbox.js` |
| The calendar's tab is saved as a fixed name that no note can have; with the calendar off it does not open | Browser test; reading `web/main.js` |
| Hiding event files from the lists changes nothing on disk, in sync or in backups | Reading the changes |
| A drawing history copy is only read by a name made of digits, under the page's own history folder, within the drawing size limit | Unit tests; reading `history.rs` |
| Removing old things: only history copies, trash items and files directly in `attachments/` are touched; pages are never changed; links out of the vault are not followed | Unit tests; reading `cleanup.rs` |
| An unused picture or PDF is moved to the Trash, never deleted at once; none is moved if anything that may name it cannot be read, or if this device holds only part of the files | Unit tests; reading `cleanup.rs` |
| Nothing counts as old from before the setting first applied, and a file added in the last day is left alone | Unit tests |
| A typed line thickness is held between 0.5 and 100; other text changes nothing | Unit tests |
| No change in the 3DS app | Reading the changes |
| Open risks | Not tried on real devices or in the packaged apps. A picture named only by a file kind that is not read (not a page, drawing, canvas or web page) would be moved to the Trash |
