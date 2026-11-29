# ScaleNote for the 3DS

A small, separate app in C for the 3DS family (New 2DS XL, older 3DS), for reading and writing on pages when the laptop is out of charge. The plan is in [docs/v0.8.0-3ds-plan.md](../../docs/v0.8.0-3ds-plan.md).

## Building

GitHub builds it with the rest of the app (the "3DS" job in `.github/workflows/build.yml`), in devkitPro's `devkitpro/devkitarm` container. To build it yourself, install devkitPro's tools with the `3ds-dev` group, then run `make` in this folder. The result is `ScaleNote.3dsx`, which the Homebrew Launcher opens.

Every sentence the app shows is in `include/texts.h`.

## Pages on the SD card

Each page the laptop keeps for the 3DS is a folder in `sdmc:/3ds/ScaleNote/pages/`, with a `page.txt` and the page's slides as pictures. Syncing will fill this folder (0.8.0, after pairing by QR code); until then a page can be copied there by hand. Each release has a sample page, `ScaleNote_<version>_3ds-sample-page.zip` (from `sample/` here): unzip it into `3ds/ScaleNote/` on the SD card, so the `welcome` folder ends up in `3ds/ScaleNote/pages/`, to try the reader.

`page.txt` is plain text in UTF-8. The laptop has already cut the text into lines that fit the top screen, so the 3DS only draws them:

```
SCALENOTE-3DS 1
title: Welcome to ScaleNote
---
H|A heading
T|A line of a paragraph
B|The first line of a list item
E|
I|slide-1.bmp
```

- The first line names the format and its version. A file with another first line is not shown, so an older app never misreads a newer format.
- `title:` is the name in the list. `---` ends the header.
- Each line after that starts with its kind and a `|`: `H` heading, `T` text, `B` list item, `E` empty space, `I` picture. The rest of the line is its text, or for `I` the picture's file name.
- A picture is a 24-bit uncompressed BMP in the page's folder, at most 1024 pixels on each side. Its name may not contain `/`, `\` or `..`, so a page can only show its own pictures.
- Limits: 4000 lines a page, 240 bytes a line (longer lines are cut), 120 bytes a title, 200 pages. A line of an unknown kind is skipped.

## Buttons

- List (bottom screen): D-pad up and down to choose, A or a tap to open, START to quit.
- Page (top screen): circle pad or D-pad to scroll, or drag on the bottom screen; L and R zoom the slides, and the circle pad then moves a zoomed slide sideways; B goes back.

## Tests

`tests/run.sh` builds the page reader on a computer with gcc and checks it against good and broken files. GitHub runs it before every 3DS build.
