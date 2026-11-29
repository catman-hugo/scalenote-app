# Security checklist, version 0.7.2

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.1 still applies.

| Item | Result |
|---|---|
| Formulas come from page text, which may come from another device or another program. KaTeX 0.18.11 (pinned) runs with `trust: false` (no \href, \url, \includegraphics or html commands), `maxSize` and `maxExpand` limits, and `throwOnError`; a formula over 4000 characters stays text | Unit test of the options; browser test with a formula KaTeX cannot read |
| Formulas are shown as MathML built with DOM calls (`katex.render`), not as html text; the content security policy still forbids inline styles and scripts | Reading KaTeX's `render`; search |
| A paragraph with formulas becomes editable only when the editor writes every formula back exactly; untouched blocks are written byte for byte, as before | Unit tests (`sameMath`, byte-for-byte pages); the tricky-note browser test |
| The Fedora check runs the packaged app in a throwaway container with no secrets | Reading `build.yml` |
| No `innerHTML`, `eval` or `new Function` in the new files | Search |
| `npm audit` | 0 vulnerabilities |
| `cargo audit` | 0 vulnerabilities; 6 allowed warnings about unmaintained crates inside Tauri's own dependencies, as before (no Rust dependency changed) |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: math on Android's web view and on Linux (MathML support differs between web views) |
