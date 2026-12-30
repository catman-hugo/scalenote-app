# Security checklist, version 1.0.8

Everything from 1.0.6 applies.

| Item | Result |
|---|---|
| Pasted html | It can come from any website. Each setting of a block is only taken when it has exactly the shape ScaleNote writes (`web/nodeattrs.js`): a file path must be a file of a known kind in `attachments/`, without `..`; ids, sizes and titles are checked and cut. Tested with html made to break this |
| Found while doing this, and fixed | The editor's own record of a block's original text (`src`, `base`) could be set by pasted html, so a website could show one text and have another saved. It is never read from html now |
| Pasted Markdown | Read by the same strict rules as a page. Html in it stays text and nothing is loaded. Over 500,000 characters it is pasted as plain text. One Undo takes it back |
| Copied text | Holds only what was selected; no ids or paths of the notes folder except the names of files that are in the selection |
| Joining a page made on two devices | Only when neither device ever had an earlier version from the other. No line of either page is left out (tested); anything unsure keeps both. Limits: 2 MB and 3000 lines. The messages between devices are unchanged, so older versions still sync |
| Themed icon | A drawing in the app, no new permission |
| Releases | Marked as normal releases, the newest as "Latest". The app's update check and its signature check are unchanged |
| New dependencies | None |
