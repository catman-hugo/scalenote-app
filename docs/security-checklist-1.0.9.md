# Security checklist, version 1.0.9

Everything from 1.0.8 applies.

| Item | Result |
|---|---|
| Permission | None is asked for. The person picks one folder on Android's own screen, and only that folder can be used. The manifest has no storage permission, and there is no "access to all files" |
| Other apps can read and change the folder | That is what it is for. The settings and the question beforehand say so, also that the app lock does not cover it |
| What comes in from the folder | Untrusted. Every path passes the check sync uses (no `..`, no hidden names, no names that a system cannot hold), files over 64 MB are left out, at most 200,000 files and 32 folders deep. A page is read by the same strict rules as any other |
| What goes out | Only the pages, drawings and files. The history, the trash, the settings folder and what sync remembers never leave the app (tested) |
| Losing notes | A folder that is empty, gone or not listed whole never removes a note (tested). Text that is replaced goes to the page history, and a removed page to the trash. A write that was cut off is recognised and finished (tested). A random test with 40 runs checks that no text disappears |
| Removing outside | Only a file from the last list, never a folder, and only when its content is still what the notes had |
| Logs | The kind of problem only, no paths or names |
| New dependencies | None |
