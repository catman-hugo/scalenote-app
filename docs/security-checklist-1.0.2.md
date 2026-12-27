# Security checklist, version 1.0.2

Everything from 1.0.1 applies.

| Item | Result |
|---|---|
| New program run | `nvidia-smi` with fixed arguments, to read the graphics card's name and memory; its output is only read as two values |
| New files read | `mem_info_vram_total` under `/sys/class/drm` (Linux) |
| Dependencies | None added or changed |
| Network | New, only on request: searches, file lists and model files from huggingface.co (and the servers it forwards downloads to), HTTPS only. The search words and the internet address are seen there; no page or question is sent |
| Untrusted answers | Size limit of 4 MB; repository and file names are checked before they go into an address or a file name (no `..`, no leading dot, plain characters); revision and SHA-256 must be well-formed |
| Untrusted model files | Not looked at by anyone at ScaleNote, and the screen says so. A model file is read by llama.cpp, so a fault there could be reached by a crafted file. The engine is a separate program with no tools that listens only on this computer, but it is not sandboxed |
| The window's word | Only the repository and file name are taken from the interface; size and fingerprint are asked for again in Rust |
