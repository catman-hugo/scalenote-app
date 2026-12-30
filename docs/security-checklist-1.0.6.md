# Security checklist, version 1.0.6

Everything from 1.0.5 applies.

| Item | Result |
|---|---|
| Known weaknesses in libraries | `snow` 0.10.0 had RUSTSEC-2026-0626 and is now 0.10.3. Tauri 2.12.4, pdf.js 6.5.438 and KaTeX 0.18.11 are past the versions with known ones; `npm audit` found none. `cargo audit` was not run |
| Old and new devices | 0.10.0 and 0.10.3 were run against each other in both directions and both recipes, 4000 messages each |
| Update on Android | https only, from this project's releases. The package name, signing key and version are compared with the installed app; an older or differently signed file is refused. If Android cannot read those details, its own installer decides |
| Android's own backup | Keys, pairings, device id and models are left out. The notes are still included, up to Android's 25 MB |
| Shared files | An address of ScaleNote's own files or provider is refused; file addresses are followed to the real file first. Names were already cleaned |
| Backup file | Not encrypted, and the app says so. Read back and compared after saving. Restoring checks every name, limits sizes, unpacks aside first, deletes nothing and keeps replaced pages |
| Task hijacking | Empty task affinity on the activity |
| Dead web view | The app starts again; twice within a minute it lets Android close it |
| Signing key | Unchanged: a private key in a repository secret, never in the repository |
| Not done | Ignoring touches while another app draws over ScaleNote (it would block people who use a screen filter) |
| New dependencies | `zip 9.4.1` in the core, already in the lock file through Tauri; the cryptography crates `snow` 0.10.3 brings |
