# Security checklist, version 0.7.3

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.2 still applies.

| Item | Result |
|---|---|
| Code colours (highlight.js through lowlight 3.3.0 and Tiptap's code-block extension 3.32.2, pinned) only add classes to the text; the code is never run and never turned into html | Reading the extension; browser tests |
| Only blocks with a named language are coloured, so a huge block without one costs nothing; a language word the picker does not know is kept as written | Browser tests |
| Folding a long block only changes what is on the screen, never the file | Browser test compares the saved file |
| No `innerHTML`, `eval` or `new Function` in the new files | Search |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: the language picker with a finger on a phone |
