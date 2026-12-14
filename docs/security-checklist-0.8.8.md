# Security checklist, version 0.8.8

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.7 still applies. This version adds one dependency (fflate, pinned to 0.8.4, a pure JavaScript zip reader), no network code and no change to the Rust side.

Every file an importer reads comes from another app and is untrusted.

| Item | Result |
|---|---|
| A zip file (Word, Notion) is read with fflate, with limits set by `web/ziprules.js`: file at most 200 MB, at most 20000 entries, one unpacked file at most 64 MB, all unpacked data at most 512 MB. Sizes are checked before unpacking and again on what came out. A zip that lies about a size cannot produce more than it says. Files that are not wanted are never unpacked | Unit tests (`ziprules.test.mjs`: too many entries, too large, too big, a lying size, garbage); a check by hand with a 5 MB file declared as 10 bytes |
| Names inside a zip are cleaned: backslashes become slashes, empty and `.` parts are dropped, a `..` part or a drive letter makes the entry be ignored. Nothing is ever written to disk by such a name; pages are made with the app's own name rules | Unit tests (`ziprules.test.mjs`, `importnotion.test.mjs`) |
| XML (Evernote, Word) is read by `web/xmlrules.js`, not by the browser. A DOCTYPE is skipped and entities defined in the file are never expanded, so there is no entity expansion or external file reading. Only the five standard entities, numbers and a few HTML names are known. Depth is limited to 200 and the node count to 2 million | Unit tests (`xmlrules.test.mjs`, including a file that defines its own entity and a deep file) |
| Nothing from an imported file is run. Text is written as markdown text. Links are kept only for `http`, `https` and `mailto` addresses; `javascript:` and other kinds keep only their words. Text that looks like markdown is escaped, so it stays text | Unit tests (`importenex.test.mjs`, `importdocx.test.mjs`); browser test (a `$5` and `*not bold*` stay as written) |
| Page and folder names from an import go through `safeName`: no slashes, control characters, `[`, `]`, `#`, `^` or leading dots, at most 80 characters; the app's own create functions then make them unique and never replace anything | Unit tests (`importrules.test.mjs`) |
| Limits: at most 5000 pages and 2000 pictures in one import, one page at most 1 million characters, a CSV at most 5 MB, 5000 rows and 60 columns, an Evernote file at most 100 MB, a picture inside it at most 32 MB (the app itself refuses over 10 MB), a Word file at most 50 MB | Unit tests; reading `web/importrules.js`, `web/csvrules.js`, `web/importbox.js` |
| An import only creates: one new folder, inside it new pages and sub folders, and pictures in `attachments/`. It never writes to an existing page. Pictures are stored through the same function as a picture pasted by hand, which checks the real file type (SVG is never accepted) | Unit tests with a pretend vault (`importrules.test.mjs`); browser tests (an existing page is unchanged) |
| A failure part way (a picture refused, the disk full, Stop) keeps whole pages and leaves no half page: a page is written in one go after its pictures were stored | Unit tests (`importrules.test.mjs`) |
| The importers and the zip and XML code are loaded only when the Import box is opened | Reading `web/importbox.js` |
| No personal data in code, tests or docs | Fake names and `example.local` only |
