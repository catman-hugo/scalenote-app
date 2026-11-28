# Security checklist, version 0.7.1

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.0 still applies.

| Item | Result |
|---|---|
| The Android app is a release build: not debuggable, no developer tools in the web view, and no plain-http traffic allowed (the Tauri template's release settings, kept as they are) | Reading the generated Gradle template |
| The release APK is signed with the key of the earlier builds, kept only in a GitHub secret; builds from forks get no secrets. The build stops when the secret is missing or when the APK's certificate is not the earlier one | The build of pull request #121: the APK is signed with the earlier certificate |
| The key's passwords are the standard ones of an Android debug key, written into `keystore.properties` in the build machine's temporary folder only; what keeps the key safe is that the file is secret | Reading `build.yml` |
| The shrinking of the release build (R8) keeps our Kotlin classes and every method the page calls, so no bridge is removed or renamed | Unit tests of the keep rules |
| Listing conflict copies reads only file names now; it never opens a file | Rust test: the names are the same files a scan lists |
| A share sync now waits up to 5 seconds for a running sync, on both sides, as a sync with an own device already did. Only a person in the share gets that far (the share and the keys are checked first) | Rust tests; the flaky test 0 failures in 12 on a busy machine |
| The painting changes read the drawing only; nothing new is written to the file | Browser tests |
| No `innerHTML`, `eval` or `new Function` in the changed web files | Search |
| `npm audit` | 0 vulnerabilities |
| `cargo audit` | 0 vulnerabilities; 6 allowed warnings about unmaintained crates inside Tauri's own dependencies, as before |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on real devices: installing the release APK over 0.7.0, sharing into ScaleNote, installing an update from inside the app and syncing on the release build, and the faster drawing on a tablet |
