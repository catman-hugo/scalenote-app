# Code from other projects

Copied in unchanged, so the 3DS app needs no package manager. Each file keeps its own licence, and both licences allow use in an AGPL program.

| File | Project | Version | Licence | sha256 |
|---|---|---|---|---|
| `jsmn.h` | https://github.com/zserge/jsmn | tag v1.1.0, commit fdcef3ebf886fa210d14956d3c068a653e76a24e | MIT (`jsmn-LICENSE`) | 1ed6154dedf009212a08a397e9c4ed50a0ce31d5a8301bb294e137ae3188c13b |
| `stb_image.h` | https://github.com/nothings/stb | v2.34, commit 6b5799bae8a1fe3792691ef4b72ae26434c3e799 | public domain or MIT (at the end of the file) | dfc2aadda6295f67f677587773f25e5bf8c8ad427ed0db7c518525c91e72e020 |

jsmn reads JSON (the drawing files and the folder colours). stb_image reads PNG, JPEG and BMP pictures (pictures and PDF pages added to notes). To update one, copy the new file, check its licence, and change the version and checksum here.
