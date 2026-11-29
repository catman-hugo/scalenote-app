# Security checklist, version 0.7.7

Checked by the builder by reading, searches and automatic tests. Not an outside review. Everything from 0.7.6 still applies. The apps for computers and Android did not change in this version.

| Item | Result |
|---|---|
| The 3DS app reads only files under `sdmc:/3ds/ScaleNote/pages/`. A picture name may not contain `/`, `\` or `..`, so a page can only show pictures from its own folder | Unit tests in `clients/3ds/tests/page_test.c` |
| Everything read from a page has a limit: 4000 lines a page, 240 bytes a line (longer lines are cut), 120 bytes a title, 200 pages, 40 pictures a page, 1024 pixels a side; a file with another first line is not read | Unit tests; reading `page.c` and `image.c` |
| The page reader runs with the address and undefined-behaviour checkers in its tests, on good, broken, empty and missing files and overlong lines | `clients/3ds/tests/run.sh`, run by GitHub before every 3DS build |
| The BMP reader takes only 24-bit uncompressed files and checks the sizes in the header before reading | Reading `image.c`; not tested automatically, because it needs the 3DS graphics library |
| The 3DS app is built with `-Werror` in a build image pinned by digest; makerom's download is checked against its checksum | Reading `build.yml`; the build logs |
| The 3DS app has no network code yet, so nothing can reach it from outside | Reading the code |
| `npm audit` | found 0 vulnerabilities |
| `cargo audit` | No Rust dependency changed since 0.7.2 |
| No real names, device names or addresses in code, tests or notes | Search |
| Open risk | Not tried on a 3DS: speed of large slides on an older 3DS, the system font with long lines, and how the stylus drag feels |
