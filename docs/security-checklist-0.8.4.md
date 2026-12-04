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
| No change in Rust or in the 3DS app | Reading the changes |
| Open risks | Not tried: the calendar and its event box in the packaged apps and on real devices |
