# Security checklist, version 0.8.0

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.1 still applies.

| Item | Result |
|---|---|
| Formulas come from page text, which may come from another device or another program. KaTeX 0.18.11 (pinned) runs with `trust: false` (no \href, \url, \includegraphics or html commands), `maxSize` and `maxExpand` limits, and `throwOnError`; a formula over 4000 characters stays text | Unit test of the options; browser test with a formula KaTeX cannot read |
| Formulas are shown as MathML built with DOM calls (`katex.render`), not as html text; the content security policy still forbids inline styles and scripts | Reading KaTeX's `render`; search |
| Code colours (highlight.js through lowlight, pinned) only add classes to the text; the code is never run and never turned into html. Only blocks with a named language are coloured, so a huge block without one costs nothing | Reading the extension; browser tests |
| Footnote labels are letters, digits, `-` and `_`, at most 40 characters; the note text is shown with `textContent` | Unit tests; search |
| Table formulas are read with one strict pattern (five functions over a cell or a range); nothing is evaluated as code. A formula that uses its own result is an error, not a hang | Unit tests with loops and bad formulas |
| A paragraph with formulas or footnote marks becomes editable only when the editor writes every one back exactly; untouched blocks are written byte for byte, as before | Unit tests (`sameMath`, `sameFootnotes`, byte-for-byte pages); the tricky-note browser test |
| Folding headings and code blocks, and showing table results and alignment, only change what is on the screen, never the file | Browser tests compare the saved file |
| The Fedora check runs the packaged app in a throwaway container with no secrets | Reading `build.yml` |
| No `innerHTML`, `eval` or `new Function` in the new files | Search |
| `npm audit` | 0 vulnerabilities |
| `cargo audit` | 0 vulnerabilities; 6 allowed warnings about unmaintained crates inside Tauri's own dependencies, as before |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: math on Android's web view and on Linux (MathML support differs between web views), the table bar and formula cells with a finger, folding headings on a phone |
