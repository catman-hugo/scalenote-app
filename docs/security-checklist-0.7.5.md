# Security checklist, version 0.7.5

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.4 still applies.

| Item | Result |
|---|---|
| Folding a heading only changes what is on the screen, never the file | Browser tests compare the saved file |
| The arrow is drawn with DOM calls; no page text is turned into html | Reading `web/headingfold.js`; search |
| No `innerHTML`, `eval` or `new Function` in the new files | Search |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: folding headings with a finger on a phone |
