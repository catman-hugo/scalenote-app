# ScaleNote

A note-taking app that keeps your notes as plain markdown files in a normal folder, so Obsidian can open the same folder and nothing is locked inside the app. It runs on Windows, Linux and Android, with a small reading app for the 3DS.

**Early test versions: keep your own backup of anything you care about.**

## Current progress

*Last updated: 2026-12-30. Latest version: 1.0.7, built and waiting to be merged (drawings over the text also show in the Split view; not tried on a real device). Before it: 1.0.6, merged and released (pages inside a page with `/page`, a backup file on Android, safer updates and sharing on Android, a newer encryption library, fixes found by stress tests; nothing of it tried on a real device). Next: trying 1.0.3 to 1.0.7 on real devices. Before it: 1.0.5, merged and released (a tutor with a memory you control, flashcards made by the assistant, flashcard progress synced, "this and later days", dragging events with a finger; not tried on a real device). Before it: 1.0.4, merged and released (find the home server from Settings; more on the Android assistant; not tried on a real device). Before it: 1.0.3, merged (a first assistant on Android, more computer models, a Hugging Face sign-in, download speed and time left, your own pens and paper line colours on drawings; nothing of it tried on a real device). Before it: 1.0.2, merged (the assistant judges models by processor cores too, finds the graphics card before the first download and offers five larger models and a search of Hugging Face; not tried with a graphics card, and the new models not loaded yet). Before it: 1.0.1, a first version of an AI assistant for Windows and Linux that runs on your own computer, off until switched on; it answers about your pages and only changes one after you press Accept. Not tried on a real device; the models can only be downloaded after the models job has run on `main`. Before it: 1.0.0, built and waiting to be merged after 0.9.1 (no new features: screen reader and keyboard fixes found by an accessibility scan, and a security check; nothing tried on a real device). Before it: 0.9.1, built and waiting to be merged (writing on the 3DS: the stylus on a page's drawing, sent to the computer at the next sync; the 3DS screens could not be built here). Before it: 0.9.0, built and waiting to be merged (date settings, reminders on every event, flashcards, quizzes and spaced repetition; the 3DS part of 0.9 is not started). Before it: 0.8.10, merged and tagged (the sync preview shows how much data it is, not only the number of files; the month shows as many events as fit; events can be resized by their bottom edge in the week; more than one theme of your own). 0.8.9 was merged and released (a Home button, Move up and Move down, long events in the month, dragging events, internet calendars on all your own devices, paste anywhere on a drawing, the window opening as you left it, phrase search in PDFs). 0.8.8 was merged and tagged (importers), as were 0.8.7 and 0.8.6. None of 0.8.9 is tried on a real device yet; the sync of calendars between devices and the window memory could not be run where this was built.*

- **Done:**
  - a block editor with math, code, tables and footnotes, arrows as you type, and tabs on computers;
  - daily notes, templates, and a calendar, each off until you switch it on, and calendars from the internet shown read only (0.8.5, built, not released yet);
  - drawing with a pen on a canvas and over the text, with animations in steps, and copy and paste with the loop;
  - PDFs to read and write on;
  - search, tags, links, and history for pages and drawings;
  - sync between your own devices, with no account or cloud, paired by typing a code, and an optional home server;
  - sharing pages with people nearby;
  - a 3DS app that reads your notes: the same folders, pages, pictures, drawings and animations, synced from your computer after pairing with a QR code, and updated from inside the app.
- **Built for 0.8.5, not released yet:** the AppImage can add itself to the app menu, the publisher name ScaleNote on Windows, and updates of the `.deb` through the system's update program once its key is set up.
- **Built for 0.8.9, not tried on a real device:** the Home button and Move up and Move down, one bar for long events in the month, moving events by dragging, internet calendars handed between your own devices, paste anywhere on a drawing (right-click or three pen taps), the window remembering its size, and finding a phrase that a PDF splits into pieces.
- **Built for 0.8.8, not tried on a real device:** importing pages from other apps into a new folder: a Notion export (Markdown & CSV zip), Evernote notebooks (.enex), Word files (.docx) and CSV tables, with a look at what will be made before anything is written, and Stop.
- **Built for 0.8.7, not tried on a real device:** the theme maker (three colours, a contrast check, theme codes to share), choosing and moving the top bar and page list buttons, and an optional home screen, statistics and graph view (each off until switched on).
- **Built for 0.8.6, not tried on a real device:** your own order in the page list, pages for calendar events, bars for long all-day events, double-click rename, the calendar layout.
- **Built for 0.9.0, not tried on a real device:** the first day of the week, a 12-hour clock, numeric dates and week numbers; a reminder before any event (Windows, Linux, Android, off until switched on); flashcards, quizzes and spaced repetition in normal pages.
- **Built for 0.9.1, not tried on a 3DS:** writing on a page's drawing with the 3DS stylus (pen, highlighter, eraser, colours, widths, undo), sent to the computer by the next sync.
- **Built for 1.0.1, not tried on a real device:** the AI assistant.
- **Built for 1.0.4, not tried on a real device:** finding your home server from Settings, and on Android an assistant that sees pictures, suggests changes and offers more models.
- **Working on next:** trying the assistant on real computers and fixing what turns up; flashcards on the 3DS and writing over text on the 3DS wait for 1.1.
- **Not tried on a real device yet:** most of what came after 0.6.7, all of 0.8.3, what was added to 0.8.4 after its first release, and all of 0.8.5: calendars from the internet (the app part was not built here, and no real address has been read yet), tag colours, archive, renaming tags, tag suggestions, the loop over text and white. Updating the 3DS app from inside it and its pairing camera have been tried; syncing the 3DS has not worked yet and 0.8.3 is meant to fix it.

The details, version by version, are in [PROGRESS.md](PROGRESS.md).

## What is planned

- **0.8.7 (merged):** a theme maker, a customisable toolbar and sidebar, a home screen, statistics and a graph view.
- **0.8.8 (built):** importers from other apps: Notion, Evernote, Word and CSV.
- **0.9.0 (built, computer and Android part):** date settings, reminders, flashcards, quizzes and spaced repetition. Still to come in 0.9: writing on the 3DS, over the text and on the canvas, synced back; flashcards on the 3DS; calendar import.
- **1.0.0:** notes, drawing and sync working well on phone, tablet, laptop and desktop.
- **Later:** an optional study assistant (off by default, and completely absent until you turn it on). The public release is 2.0.0, after a security review.

The reasons behind choices are in [DECISIONS.md](DECISIONS.md).

## About the AI in this project

ScaleNote is a personal side project. **Most of the code is written by AI tools under human supervision.** Two people review it, but not every line, so expect bugs. The full explanation is in [AI_DISCLOSURE.md](AI_DISCLOSURE.md).

## Installing

Download from the newest release on the [Releases page](../../releases), under Assets. If unsure: Windows `-setup.exe`, Linux `.AppImage` (or the `.deb` for the update manager), Android `.apk`. In the names below, `*` stands for the version number.

### All the files

| System | File | What it is |
|---|---|---|
| Windows 10 and 11 | `ScaleNote_*_x64-setup.exe` (**recommended**) | Installs for your account only, so installing and updating need no administrator. |
| Windows | `ScaleNote_*_x64_en-US.msi` | Installs for everyone on the computer, so installing and every update ask for an administrator. Meant for managed computers. |
| Windows | `ScaleNote_*_x64-portable.zip` | Nothing is installed: unzip and run `scalenote.exe`. Does not update itself. |
| Any Linux | `ScaleNote_*_amd64.AppImage` (**recommended**) | One file. Updates itself inside the app with no password. |
| Ubuntu, Linux Mint, Debian | `ScaleNote_*_amd64.deb` | Installed system-wide. Can update through the update manager; updating asks for your password. |
| Fedora and similar | `ScaleNote-*.x86_64.rpm` | Installed system-wide; updating asks for your password. |
| Android | `ScaleNote_*_arm64.apk` | The app for phones and tablets. |
| 3DS with homebrew | `ScaleNote_*_3ds.3dsx` | Started from the Homebrew Launcher. |
| 3DS with homebrew | `ScaleNote_*_3ds.cia` | Installed to the Home Menu. |
| Linux home server | `scalenote-server_*_linux-x86_64.tar.gz` | Sync only, with no window. See [docs/home-server.md](docs/home-server.md). |
| (used by the app) | `latest.json` | How the app finds and checks updates. Not something to download. |

Use one kind per computer. To change kind: back up your notes, uninstall the old one without removing app data, then install the new one.

### Windows

Open the `-setup.exe` and follow the installer. Windows may warn about an unknown publisher, because the Windows files are not code-signed.

### Linux: AppImage

In the file's Properties, allow running it as a program, then open it. It offers to add itself to the app menu. Some systems first need FUSE 2.

### Linux: `.deb` with updates in the update manager

For Ubuntu, Linux Mint and Debian on x86_64, from version 0.8.5. Either way below adds ScaleNote's update source, so new versions are listed in the update manager with your other updates.

#### Option 1: install the downloaded file

1. **Download** the `.deb` from the [Releases page](../../releases).
2. **Open a terminal** (Ctrl+Alt+T).
3. **Install** it. This also adds the update source:
   ```
   sudo apt install ~/Downloads/ScaleNote_*_amd64.deb
   ```
   Keep only one ScaleNote `.deb` in Downloads, or type the full file name.
4. **Open** ScaleNote from the app menu.

#### Option 2: add the update source first

1. **Add the source.** If `curl` or `gpg` is not found, first run `sudo apt install curl gnupg`.

   Download the signing key:
   ```
   sudo curl -fsSLo /usr/share/keyrings/scalenote.gpg https://raw.githubusercontent.com/catman-hugo/scalenote-app/apt/scalenote.gpg
   ```
   Register the source:
   ```
   printf 'Types: deb\nURIs: https://raw.githubusercontent.com/catman-hugo/scalenote-app/apt/\nSuites: ./\nArchitectures: amd64\nSigned-By: /usr/share/keyrings/scalenote.gpg\n' | sudo tee /etc/apt/sources.list.d/scalenote.sources
   ```
2. **Install** the package:
   ```
   sudo apt update && sudo apt install scale-note
   ```
3. **Open** ScaleNote from the app menu.

**Updating:** open the update manager and install as usual, or run `sudo apt update && sudo apt upgrade`.

**Removing:** `sudo apt remove scale-note`. Your notes stay.

### Fedora, Android and 3DS

- **Fedora:** open the `.rpm` with the software installer, or run `sudo dnf install ./file.rpm`.
- **Android:** open the `.apk` on the device and allow installing from this source.
- **3DS:** put the `.3dsx` in `3ds/` on the SD card, or install the `.cia` with a CIA installer. Notes go in `3ds/ScaleNote/vault/`.

The [setup guide](docs/setup-guide.md) covers syncing your devices, a home server, the app lock and backups.

## Building from source

You need Node.js (LTS) and Rust (stable); on Linux also the packages listed in [`.github/workflows/build.yml`](.github/workflows/build.yml). The 3DS app is built with devkitPro, as described in [clients/3ds/README.md](clients/3ds/README.md).

```
npm ci
npm run build            # the interface, into dist/
npx tauri build          # the packaged app for your system
npm test                 # unit tests
node tests/editor.spec.mjs   # browser tests, against dist/ (run npx playwright install chromium once)
```

How the work is organised, and the rules for code and design, are in [CLAUDE.md](CLAUDE.md).

## Reporting problems

Open an [issue](../../issues) and say which system and version you use, and what you did before it went wrong. Please do not paste private notes into an issue.

## Licence

ScaleNote is free software under the [GNU Affero General Public License, version 3 or later](LICENSE), with a few extra terms in [NOTICE.md](NOTICE.md). You may use, change and share it. Anyone who shares a version, or runs a changed version for others over a network, must give its full source code away under the same licence. A changed version must keep the line saying who started ScaleNote, and must be marked as changed and not the official ScaleNote. ScaleNote comes with no warranty. The libraries it uses keep their own licences.

## Star History

<a href="https://www.star-history.com/">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=catman-hugo/scalenote-app&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=catman-hugo/scalenote-app&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=catman-hugo/scalenote-app&type=date&legend=top-left" />
 </picture>
</a>
