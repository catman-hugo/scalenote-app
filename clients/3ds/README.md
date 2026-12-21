# ScaleNote for the 3DS

A small, separate app in C for the 3DS family (New 3DS, New 2DS XL and the older models), for reading your notes when the laptop is out of charge, and (0.9.1) writing on a page's drawing with the stylus. The plan is in [docs/v0.8.0-3ds-plan.md](../../docs/v0.8.0-3ds-plan.md).

## Building

GitHub builds it with the rest of the app (the "3DS" job in `.github/workflows/build.yml`), in devkitPro's `devkitpro/devkitarm` container. To build it yourself, install devkitPro's tools with the `3ds-dev` group, then run `make` in this folder. The result is `ScaleNote.3dsx`, which the Homebrew Launcher opens.

Every sentence the app shows is in `include/texts.h`. Code from other projects (jsmn for JSON, stb_image for pictures) is in `vendor/`, with its licences and versions.

## Updating

Press SELECT and choose Update. The app asks GitHub for the newest release, shows what changed, and installs it when you press A again: a `.cia` installs over itself, a `.3dsx` replaces its own file. Only files signed with the release key are installed (`source/update.c`). It also checks at start when Wi-Fi is connected; X on the Update screen turns that off.

## The notes on the SD card

The 3DS reads a notes folder at `sdmc:/3ds/ScaleNote/vault/`. It has the same folders and files as the notes folder on the laptop, or the part of it kept on the 3DS. Sync fills this folder (0.8.0): press SELECT, choose Sync, press X to pair with the computer's QR code, then A to sync. The pages it gets are chosen on the computer, in Settings, Sync. Notes can also be copied there by hand; sync never removes those. The 3DS keeps its key and the computer's address in `sdmc:/3ds/ScaleNote/sync/`, outside the notes.

`sample/` here is an example notes folder, used by the tests. It is not part of a release.

What the 3DS reads, all as the laptop writes it:

- **Folders and pages.** Every folder, and every `.md` file as a page. The list is in the same order as the laptop's: folders first, then pages, each by name ignoring case. Names starting with `.` and the top `attachments` folder are not listed.
- **Folder icons and colours.** From `.scalenote/folder-icons.json` (format 1).
- **The page text.** Markdown: headings, paragraphs, lists and to-dos, quotes and callouts, code and formulas (shown as written), tables (as rows of text) and dividers. Bold, links, colours and other marks inside a sentence are taken off, so only the words show.
- **Pictures.** PNG, JPEG and BMP, including the pages of a PDF added as pictures. A PDF on its own is not shown; the page says so. A picture path is looked up from the page's folder, from the top of the notes folder, and in `attachments/`. It may not lead outside the notes folder.
- **Drawings.** The page's `Name.canvas.json`, formats 1 to 7: pen and highlighter lines, shapes and sticky notes. Drawing regions (`scalenote-canvas`) and animations (`scalenote-animation`) are shown in the text. Writing over the text is not shown yet.
- **Writing (0.9.1).** On a page, X (or the Write button) opens the sheet for the stylus on the bottom screen, with all of it on the top screen. A changes pen, highlighter and eraser, L and R the colour, D-pad up and down the width, Y undoes, the circle pad or C-stick moves over the sheet, B goes back. What is written waits on the SD card (`sdmc:/3ds/ScaleNote/ink/`, outside the notes) and the next sync sends it before anything else; the computer adds it to the page's drawing if the page is chosen for this 3DS. Undo and the eraser work only on what was written here since the last sync.

Reading never changes these files. Writing never changes them either: it is kept apart until the computer has taken it.

Limits, because a file can come from anywhere:

| Thing | Limit |
|---|---|
| A page | 2 MB, 8000 blocks |
| A paragraph | 64 KB |
| A drawing file | 4 MB, 400,000 points |
| A picture file | 16 MB, 12 million pixels before it is made smaller |
| Pictures in memory at once | 6, made at most 512 pixels wide in the text |
| Folders and pages in one folder | 2000 |

Something past a limit is left out or shown as a short message. The rest of the page still shows.

## Buttons

**In the list** (bottom screen):
- D-pad up and down choose, and L and R move a screen at a time. Holding a button keeps moving.
- A or a tap opens a folder or page, and B goes back up a folder.
- SELECT opens Settings, from the list or a page: Sync (A: sync, X: pair), About and Update. On the list, START quits.

**On a page**, which runs from the top screen on to the bottom screen:
- Scroll with the circle pad, D-pad up and down, the C-stick, or a drag on the bottom screen.
- L and R make the text smaller or larger.
- ZL and ZR open the page before or after this one in the folder (New 3DS models).
- D-pad left and right step through an animation shown as steps.
- A, or a tap on a picture, drawing or animation, shows it on its own. There, L and R zoom and the circle pad or a drag moves around.
- Y shows the page's whole drawing, and B goes back.

## Tests

`tests/run.sh` builds the parts that need no screen on a computer with gcc, and runs them with the address and undefined-behaviour checkers on. These parts are reading markdown, laying out pages, reading drawings, pictures and JSON, and listing folders. The tests use good, broken and oversized files. The script also opens every page of the sample folder. GitHub runs it before every 3DS build.

Drawing on the screens and the buttons are only tried on a 3DS.
