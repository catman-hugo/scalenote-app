# Code from other projects

Copied in unchanged, so the 3DS app needs no package manager. Each file keeps its own licence, and both licences allow use in an AGPL program.

| File | Project | Version | Licence | sha256 |
|---|---|---|---|---|
| `jsmn.h` | https://github.com/zserge/jsmn | tag v1.1.0, commit fdcef3ebf886fa210d14956d3c068a653e76a24e | MIT (`jsmn-LICENSE`) | 1ed6154dedf009212a08a397e9c4ed50a0ce31d5a8301bb294e137ae3188c13b |
| `monocypher.c`, `monocypher.h` | https://github.com/LoupVaillant/Monocypher | tag 4.0.2, commit 0d85f98c9d9b0227e42cf795cb527dff372b40a4 | BSD-2-Clause or CC0-1.0 (at the top of each file) | 02174117935699d418443c75a558a287deb06ef8cf7c1adced61d9047d2f323d (`.c`), fcaf6ed771358bb4f40fba016f6518ae86ec02b1b877d2cc35ad92d3a26fd7b3 (`.h`) |
| `quirc/` (`quirc.c`, `decode.c`, `identify.c`, `version_db.c`, `quirc.h`, `quirc_internal.h`, `LICENSE`) | https://github.com/dlbeer/quirc | tag v1.2, commit 542848dd6b9b0eaa9587bbf25b9bc67bd8a71fca | ISC (`quirc/LICENSE`) | quirc.c 0294b6c56f8c021b256c4c153d70483368164c6cf0cce643e1b6be03ed3585c0, decode.c d4468c55ecd0d2f905a6813513708005e6d609ef0a3d32a17673313c7552a7c1, identify.c c36e93edfbc92a795f3edc9ec42d9e89e4d00aa376a88d48cc2e8118542a5372, version_db.c 6764aa2f245085080e1e5cefd9dcd59b9727718a0d4606956e0502a57f5dff30, quirc.h 49660ea710add2d6f304a1323f53190f5a2bf34db4dd160d633db0c3f22bfba5, quirc_internal.h e383ed1a0ca70c07b0530d76bfeb6bd5525efda182589f48c978921a9e54676b |
| `stb_image.h` | https://github.com/nothings/stb | v2.34, commit 6b5799bae8a1fe3792691ef4b72ae26434c3e799 | public domain or MIT (at the end of the file) | dfc2aadda6295f67f677587773f25e5bf8c8ad427ed0db7c518525c91e72e020 |
| `monocypher-ed25519.c`, `monocypher-ed25519.h` | the same Monocypher tag, `src/optional/` | 4.0.2 | BSD-2-Clause or CC0-1.0 | 97d581639dfa72be08a6d57deb7d79b736be001cb416819cab196d22559d242b (`.c`), 3a3035181f991a158d0e1c7567258f0bae8ba0f1f23c5512b4a1db1b3c9730ce (`.h`) |
| `../data/cacert.bin` | Mozilla's certificate list, as `certifi/cacert.pem` in the certifi package | certifi 2026.11.20 | MPL 2.0 | bb92c6ac31c92f4f553bffd6bf093db02c858e23c111b0b4df9bafa3fdbe00d1 |

For updates the build also links libcurl, Mbed TLS (Apache 2.0) and zlib from devkitPro's build image.

jsmn reads JSON (the drawing files and the folder colours). stb_image reads PNG, JPEG and BMP pictures (pictures and PDF pages added to notes). quirc finds and reads the QR code the computer shows for pairing, in the camera's picture (on its first use it copies zero bytes from an empty buffer, which the tests' undefined-behaviour checker reports; it is harmless, and the file is kept unchanged). Monocypher gives the X25519 keys and the ChaCha20-Poly1305 cipher of the encrypted connection to the laptop (source/noise.c); its `crypto_aead_write` changes the key after each message, so noise.c starts a fresh context for every message, which is the standard cipher that Noise uses. To update one, copy the new file, check its licence, and change the version and checksum here.
