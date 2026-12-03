# Security checklist, version 0.8.2

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.8.1 still applies.

| Item | Result |
|---|---|
| Pairing with only the code: the code is tried on at most 4 devices that announce they are showing a code. The code is never sent as it is (SPAKE2, as before), so a device that only pretends to show a code learns at most one guess about it | Reading `web/syncpairing.js` and `sync/pairing.rs`; browser test of which device is tried |
| A wrong guess still costs the device showing a code one of its three attempts | Unchanged in Rust |
| Addresses are not drawn on screen until Show is pressed; Copy writes only that address to the clipboard, only when pressed | Browser tests |
| Linux pen and pinch: the scripts the app runs in the page from this hold one of three fixed words and numbers made by the app; nothing from the device is put in as text | Reading `src-tauri/src/penbridge.rs` |
| Linux: one `unsafe` block takes the web view's own zoom gesture by name to switch it off; it only takes a counted reference, and does nothing when the name is not there | Reading `src-tauri/src/penbridge.rs`; started the Linux build in a virtual screen and saw the gesture found |
| Tabs read from the settings file are checked: text only, limited length and number | Unit test of `cleanTabs` |
| Tab names and addresses are put on the page as text, never as markup | Reading `web/tabs.js` and `web/syncpairing.js` |
| Smart typing only swaps fixed signs for fixed characters, in the page being typed | Unit and browser tests |
| 3DS update: the signature now comes from the release's latest.json (size limit 64 KB, only the signature is taken from it; the file address is still built by the app). The file is checked against the same key and its own name | 3DS host tests; reading `clients/3ds/source/updater.c`. Not tried on a 3DS |
| Open risks | Not tried: a pen or touch screen on Linux, pairing between real devices without an address, the 3DS changes. Anyone on the same network can announce a device showing a code and so use up the attempts of a search; the address can then be typed |
