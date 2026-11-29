# Security checklist, version 0.7.4

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.3 still applies.

| Item | Result |
|---|---|
| Footnote labels are letters, digits, `-` and `_`, at most 40 characters; the note text is shown with `textContent`, never as html | Unit tests; search |
| A paragraph with footnote marks becomes editable only when the editor writes every mark back exactly; the notes stay plain text lines, kept exactly | Unit tests (`sameFootnotes`, byte-for-byte pages) |
| No `innerHTML`, `eval` or `new Function` in the new files | Search |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: the note card with a finger on a phone |
