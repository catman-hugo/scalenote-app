# Security checklist, version 0.7.6

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.5 still applies.

| Item | Result |
|---|---|
| Table formulas are read with one strict pattern (five functions over a cell or a range); nothing is evaluated as code. A formula that uses its own result is an error, not a hang | Unit tests with loops and bad formulas |
| The saved file keeps the formula as written; the result and the column alignment are only shown on the screen | Browser tests compare the saved file |
| No `innerHTML`, `eval` or `new Function` in the new files | Search |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: the table bar and formula cells with a finger |
