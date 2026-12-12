# Security checklist, version 0.8.6

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.5 still applies. This version adds no network code, no new dependency and no new file type.

| Item | Result |
|---|---|
| The order of the list is kept in the existing looks file under `:order:<folder>`, as a list of names. Names are strings of at most 255 characters, at most 1000 per folder; anything else in the entry is ignored, and a list that is out of date hides nothing | Unit tests (`treeorder.test.mjs`); reading `web/treeorder.js` |
| The entry stays a valid look for older versions, which ignore the list; unknown fields in an entry are kept when the file is written | Unit tests; reading `web/foldericons.js` |
| Moving or renaming an entry carries its place and the lists of the folders inside it; nothing is deleted from the vault | Unit tests; browser test |
| A page link and a colour for an event of a calendar on the internet are kept in the looks file under `:event:<calendar>:<uid>`. The key is made from the app's own calendar id and the event's id, which is only used as a key and never run or shown as markup; a page name must not contain `[` or `]` and is at most 500 characters | Reading `web/eventpages.js`; browser test |
| Pressing such an event opens a page only if a page with that name exists in the vault; otherwise the box opens | Reading `web/calendarview.js`; browser test |
| The calendar's own text (title, place, notes) is still put on screen as text only | Reading `web/subsbox.js` |
| The block handle is hidden over the pen bar and when a page closes; no new input is read | Reading `web/gutter.js`, `web/main.js` |
| The size limit of the looks file (256 KiB) and its version check are unchanged | Reading `foldericons.rs`; unit tests |
| The update check asks GitHub for 8 releases instead of 20 and reads at most 1 MiB (was 512 KiB). The limit is still enforced while reading, the answer is still only parsed as data, and the new log line holds only an error code or the browser's own error text (at most 120 characters), never page text or addresses with secrets | Unit tests (`updates.test.mjs`, including a 525 KB list); reading `web/updates.js`, `web/main.js` |
| No personal data in code, tests or docs | Fake names and `example.local` only |
