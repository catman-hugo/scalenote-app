# Security checklist, version 0.8.3

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.2 still applies.

| Item | Result |
|---|---|
| Calendar off: no button, no command, and its code is not loaded | Browser test |
| Event pages can come from sync or another program: only a real date and 24-hour times are accepted, link lines are length limited, at most 2000 events are read | Unit tests of `web/calendarrules.js`; reading `web/calendarstore.js` |
| Event titles, links and folder names are put on screen as text, never as markup | Reading `web/calendarview.js` and `web/templatebox.js` |
| Writing an event keeps every other byte of the page; a properties block that cannot be changed safely is left alone | Unit tests |
| Templates only fill in three fixed words; nothing in a template is run. The page id is not copied | Unit tests |
| New files are made and written through the same vault calls as pages (names cleaned in Rust, atomic writes, version check) | Reading `web/daynotes.js`; no change in Rust |
| A folder linked in an event is only used to show a folder that is in the list | Reading `web/calendarview.js` |
| 3DS connection: the same encrypted protocol; only how the program waits for the connection changed. The connect has a time limit and every send and receive a silence limit | 3DS host tests, including a closed port; reading `clients/3ds/source/link.c`. Not tried on a 3DS |
| Open risks | Not tried: the 3DS changes on a 3DS, the date and time fields in the Linux and Android apps |
