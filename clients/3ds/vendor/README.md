# Code from other projects

Copied in unchanged, so the 3DS app needs no package manager. Each file keeps its own licence, and both licences allow use in an AGPL program.

| File | Project | Version | Licence | sha256 |
|---|---|---|---|---|
| `jsmn.h` | https://github.com/zserge/jsmn | tag v1.1.0, commit fdcef3ebf886fa210d14956d3c068a653e76a24e | MIT (`jsmn-LICENSE`) | 1ed6154dedf009212a08a397e9c4ed50a0ce31d5a8301bb294e137ae3188c13b |
| `monocypher.c`, `monocypher.h` | https://github.com/LoupVaillant/Monocypher | tag 4.0.2, commit 0d85f98c9d9b0227e42cf795cb527dff372b40a4 | BSD-2-Clause or CC0-1.0 (at the top of each file) | 02174117935699d418443c75a558a287deb06ef8cf7c1adced61d9047d2f323d (`.c`), fcaf6ed771358bb4f40fba016f6518ae86ec02b1b877d2cc35ad92d3a26fd7b3 (`.h`) |
| `stb_image.h` | https://github.com/nothings/stb | v2.34, commit 6b5799bae8a1fe3792691ef4b72ae26434c3e799 | public domain or MIT (at the end of the file) | dfc2aadda6295f67f677587773f25e5bf8c8ad427ed0db7c518525c91e72e020 |

jsmn reads JSON (the drawing files and the folder colours). stb_image reads PNG, JPEG and BMP pictures (pictures and PDF pages added to notes). Monocypher gives the X25519 keys and the ChaCha20-Poly1305 cipher of the encrypted connection to the laptop (source/noise.c); its `crypto_aead_write` changes the key after each message, so noise.c starts a fresh context for every message, which is the standard cipher that Noise uses. To update one, copy the new file, check its licence, and change the version and checksum here.
