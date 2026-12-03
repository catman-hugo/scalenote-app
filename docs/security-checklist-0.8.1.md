# Security checklist, version 0.8.1

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.0 still applies.

| Item | Result |
|---|---|
| 3DS updates: nothing is installed unless it is signed with the release key (Ed25519 over BLAKE2b-512, as Tauri signs) | Unit test with a file signed by Tauri's signer and a throwaway key; changed, shortened and wrong-key cases refused |
| The signed comment must name the expected file, which holds the version, so an older signed file is not accepted as a newer one | Unit test |
| Download addresses are built in the app from a checked version number, never taken from GitHub's answer; HTTPS only, also after redirects; certificates checked against the bundled Mozilla list | Unit test of version parsing; `fetch.c` run on a computer (http and oversized refused) |
| Size limits: release list 1 MB and 60,000 JSON values, signature 2 KB, app 8 MB; release notes are shown as plain text | Unit tests under AddressSanitizer and UndefinedBehaviorSanitizer |
| Installing is only ever started by pressing A | Reading |
| The CIA may now use `am:net` (installing titles) | `meta/app.rsf` |
| Signing key stays a repository secret, used only in the release job | `build.yml` |
| Linux pen: the only script the app runs in the page from this is one of three fixed words; nothing from the device is put into it | Reading `src-tauri/src/penbridge.rs` |
| Open risks | Not tried on a 3DS. The signature check cannot be tried against the real release key until a release is signed. The bundled certificate list and devkitPro's curl 8.4.0 and Mbed TLS 2.28 are only as new as the build |
