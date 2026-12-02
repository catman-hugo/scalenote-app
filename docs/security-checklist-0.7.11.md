# Security checklist, version 0.7.11

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.7.10 still applies.

| Item | Result |
|---|---|
| 3DS: drawing files are still untrusted; the size limits (4 MB file, 400,000 points) are unchanged | Unit tests |
| 3DS: JSON tokens now carry a parent link (jsmn's `JSMN_PARENT_LINKS`); the token limit is unchanged, and each token is 4 bytes larger | Unit tests under AddressSanitizer and UndefinedBehaviorSanitizer |
| 3DS: picture sizes read from at most 256 KB of a file, in three steps, into the same fixed buffer as before | Unit test with a real slide |
| 3DS: a frame cannot overflow the GPU's command list from line drawing, because lines no longer switch the drawing mode | Crash dump traced with the release build's symbols |
| Laptop: line painting reads only numbers already checked when the file was read | Unit tests |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| Open risk | Not tried on a 3DS yet |
