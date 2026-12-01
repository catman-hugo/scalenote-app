# Security checklist, version 0.7.10

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.7.9 still applies. Only how the 3DS app joins folder names changed.

| Item | Result |
|---|---|
| Paths are still checked part by part before they are joined; joining an empty part now adds no `/` | Unit tests (`text_join`, `text_resolve`, listing `../`) |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| Open risk | Not tried on a 3DS yet |
