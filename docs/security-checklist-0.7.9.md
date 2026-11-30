# Security checklist, version 0.7.9

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.8 still applies. The 3DS app did not change.

| Item | Result |
|---|---|
| Copied drawing items are kept only in memory, as a copy (not the system clipboard), and pasted through the same item limits as drawing (`canAddItem`, the sheet's edges) | Browser test; reading `canvasview.js` |
| The eraser size from the device's storage is used only when it is one of the five sizes | Reading `erasersize.js`; browser test |
| Copy code writes only the block's own text to the clipboard, and only when the button is pressed | Browser test |
| Releases are made only by the build from a pushed tag; the job stops before publishing anything when the version has no release notes | Reading `build.yml` |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on a real device: the selection bar and eraser sizes with a pen on a tablet |
