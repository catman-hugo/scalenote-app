# Security checklist, version 0.8.0

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.7.11 still applies. New in 0.8.0: the 3DS pairs by QR code and syncs as a "reader" (`src-tauri/core/src/sync/reader.rs`, `clients/3ds/source/noise.c`, `link.c`, `sync.c`, `qrscan.c`).

## The encrypted connection, written again in C

| Item | Result |
|---|---|
| The 3DS speaks the same Noise recipe as every other device (`Noise_XX_25519_ChaChaPoly_SHA256`), and `Noise_XXpsk3_…` only for pairing | Byte-for-byte test: `tests_noise3ds.rs` records snow's handshake and messages with fixed test keys; `tests/noise_test.c` must produce and read exactly the same bytes, for both recipes. The test fails if the two ever drift apart |
| X25519 and ChaCha20-Poly1305 come from Monocypher 4.0.2 (audited, public domain or BSD), pinned by commit and checksum | `vendor/README.md` |
| Monocypher's `crypto_aead_write` changes its key after every message, which Noise does not do; `noise.c` starts a fresh context for every message (plain RFC 8439) | Same byte-for-byte test, which would fail on the second message otherwise |
| SHA-256 and HMAC-SHA-256 are written here | FIPS 180-4 and RFC 4231 test vectors (including a million-byte input in uneven pieces and a key longer than a block) |
| A changed message, a cut-short message, a message 2 that does not belong to this handshake, or calls out of order are refused | `noise_test.c` |
| Keys, the handshake state and the scanned QR text are wiped after use (`crypto_wipe`) | Reading |
| No payload is accepted in the handshake, as on the computer | Reading |

## Pairing by QR code

| Item | Result |
|---|---|
| The QR code holds the computer's address, its public key and 32 random bytes from the system (`getrandom`). It needs no SPAKE2: the secret cannot be guessed, unlike an 8-digit code | Reading |
| The code is open for 5 minutes or 5 tries, closes after one pairing, and closes when Settings closes | `tests_reader.rs` (a second pairing with the same code is refused), browser tests |
| The computer only listens for a pairing by QR code while a code is open: a 48-byte first message without an open code ends the connection | `tests_reader.rs` |
| A wrong secret pairs nothing: the computer refuses it at the third handshake message | `tests_reader.rs`; `noise_test.c` checks that a wrong secret gives a different last tag |
| The 3DS checks that the computer that answers holds the key from the code, so it cannot pair with a device in the middle | `link.c` (`LINK_WRONG_DEVICE`); `tests_reader.rs` checks the key the computer proves |
| The secret is never put in the page: the code is drawn as pixels only, and wiped when it closes | Browser test reads the whole page for it |
| The QR text read by the camera is untrusted: exact format, IPv4 only, port 1 to 65535, keys exactly 64 hex digits, no zero bytes | `sync_test.c` |

## What a 3DS may do on the computer

| Item | Result |
|---|---|
| A reader may only list and fetch the files chosen for it (and the pictures those pages link to, and the folder colours). Anything else is "missing", even when it exists, also `../` paths | `tests_reader.rs` |
| Every request that would change the computer's notes (`PUT`, `DEL`, folders, a saved list) is refused | `tests_reader.rs` (a `PUT` is refused and the file is unchanged) |
| A reader with nothing chosen gets only the folder colours; what is not chosen stays on the computer (the opposite of "Keep on this device", where unchosen means kept) | `tests_reader.rs` |
| No file over 16 MB, and no PDFs or other files, go to a reader | `reader.rs`, reading |
| The computer never starts a sync with a reader, and a reader cannot search, invite or share | `tests_reader.rs`, `service.rs` |
| Unpairing a 3DS removes its choices, and the 3DS is refused afterwards | `tests_reader.rs` |

## What the 3DS accepts

| Item | Result |
|---|---|
| Every path is checked before anything is written: no absolute paths, no `..`, no backslashes or colons, no hidden parts except `.scalenote/folder-icons.json`, no trailing `/`, no temporary names | `sync_test.c` |
| Sizes are limited before anything is stored: 8 MB for the list, 20,000 files, 16 MB per file; a chunk may never go past the size announced | `sync.c` |
| Each file is written to a temporary file while it is hashed; only a complete file whose SHA-256 matches both the list and the answer replaces the old one | `tests_reader.rs` runs the real 3DS code against a real service |
| Only files the 3DS received from the computer, and that are still exactly as received, are removed when they are no longer chosen; notes copied to the SD card by hand are never removed | `tests_reader.rs` |
| Pairing with another computer forgets what was received from the old one, so the new one cannot remove those files | `sync.c`, reading |
| Every network wait has a time limit (6 s to connect, 20 s per message) | `link.c` |
| QR codes are read by quirc 1.2 (ISC), pinned by commit and checksums, built unchanged | `vendor/README.md`; `qrscan_test.c` on a tilted, blurred, noisy picture |

## Open risks

| Item | Result |
|---|---|
| The 3DS has no secure storage: its private key is a file in `3ds/ScaleNote/sync/` on the SD card. Someone with the card can sync as this 3DS: that is, read the chosen pages, nothing more. Removing the 3DS in Settings, Sync ends that | Said in the release notes |
| The 3DS does not prove which computer it is before the first QR code: an attacker who shows their own QR code to the 3DS could pair it with their computer. They would then send pages to the 3DS, never get any from it | Accepted: the person holds the 3DS to the code themselves |
| Not tried on a 3DS yet (camera, Wi-Fi, speed) | Needs the owner |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
