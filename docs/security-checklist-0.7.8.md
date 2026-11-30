# Security checklist, version 0.7.8

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.7 still applies. The apps for computers and Android changed in the About screen (the licence and a link to the source), the colour dots, copy and paste on the canvas, and the eraser size.

| Item | Result |
|---|---|
| The 3DS reads only under `sdmc:/3ds/ScaleNote/vault/`. Folder paths and picture paths from pages are checked part by part: no `..` above the notes folder, no `/` at the start, no `\`, `:` or control characters | Unit tests (`text_resolve`, `text_safe_path`, listing `../`) |
| Everything read has a limit: a page 2 MB and 8000 blocks, a paragraph 64 KB, a drawing 4 MB, 2 million JSON values and 400,000 points, a picture file 16 MB and 12 million pixels (refused before it is read), 2000 entries a folder, 5000 folder looks | Unit tests with oversized pages, drawings and pictures |
| JSON is read with jsmn 1.1.0 in strict mode, and pictures with stb_image v2.34 (PNG, JPEG and BMP only, from memory, at most 8192 pixels a side). Both are copied in unchanged, with versions and checksums in `clients/3ds/vendor/README.md` | Reading; checksums |
| Every C file the tests cover runs under the address and undefined-behaviour checkers with good, broken, cut-off and oversized files | `clients/3ds/tests/run.sh`, run by GitHub before every 3DS build |
| A drawing or page that cannot be read in full shows what it can and a calm message; the 3DS never writes to the SD card | Reading the code; tests |
| The 3DS app still has no network code | Reading the code |
| The About screen opens only `https://github.com/catman-hugo/scalenote-app`, added to the app's allowed addresses | Browser test; reading `capabilities/default.json` |
| Copied drawing items are kept only in memory, as a copy (not the system clipboard), and pasted through the same item limits as drawing (`canAddItem`, the sheet's edges) | Browser test; reading `canvasview.js` |
| The eraser size from the device's storage is used only when it is one of the five sizes | Reading `erasersize.js`; browser test |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on a 3DS: memory with very large pages or many big pictures on an older 3DS, and the time a long page takes to open |
