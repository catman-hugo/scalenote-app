# ScaleNote

A note-taking app that keeps your notes as plain markdown files in a normal folder, so Obsidian can open the same folder and nothing is locked inside the app. It runs on Windows, Linux and Android, with a small reading app for the 3DS.

**Early test versions: keep your own backup of anything you care about.**

## Current progress

*Last updated: 2026-12-07. Latest version: 0.8.4, redone and to be released again (the calendar is a page with repeating events and your own calendars; lighter page colours, drawing history, and old things kept 30 days). Built on a branch, waiting for a version number: showing a Google Calendar or any other calendar by its address, read only. Releases happen by themselves when a new version is merged.*

- **Done:**
  - a block editor with math, code, tables and footnotes, arrows as you type, and tabs on computers;
  - daily notes, templates, and a calendar, each off until you switch it on, and calendars from the internet shown read only (built, not released yet);
  - drawing with a pen on a canvas and over the text, with animations in steps, and copy and paste with the loop;
  - PDFs to read and write on;
  - search, tags, links, and history for pages and drawings;
  - sync between your own devices, with no account or cloud, paired by typing a code, and an optional home server;
  - sharing pages with people nearby;
  - a 3DS app that reads your notes: the same folders, pages, pictures, drawings and animations, synced from your computer after pairing with a QR code, and updated from inside the app.
- **Working on next (0.8.5):** archive, tag colours, renaming and merging tags, tag suggestions.
- **Not tried on a real device yet:** most of what came after 0.6.7, all of 0.8.3, what was added to 0.8.4 after its first release, and calendars from the internet (the app part was not built here, and no real address has been read yet). Updating the 3DS app from inside it and its pairing camera have been tried; syncing the 3DS has not worked yet and 0.8.3 is meant to fix it.

The details, version by version, are in [PROGRESS.md](PROGRESS.md).

## What is planned

- **0.8.5 to 0.8.8:** archive and tag tools; a theme maker; a home screen, statistics and a graph view; importers from other apps.
- **0.9.0:** writing on the 3DS, over the text and on the canvas, synced back; reminders, calendar import, flashcards and quizzes.
- **1.0.0:** notes, drawing and sync working well on phone, tablet, laptop and desktop.
- **Later:** an optional study assistant (off by default, and completely absent until you turn it on). The public release is 2.0.0, after a security review.

The reasons behind choices are in [DECISIONS.md](DECISIONS.md).

## About the AI in this project

ScaleNote is a personal side project. **Most of the code is written by AI tools under human supervision.** Two people review it, but not every line, so expect bugs. The full explanation is in [AI_DISCLOSURE.md](AI_DISCLOSURE.md).

## Installing

Download the file for your system from the newest release on the [Releases page](../../releases), under Assets:

| System | File | How to install |
|---|---|---|
| Windows 10 and 11 | `.exe` or `.msi` | Open it and follow the installer. Windows may warn about an unknown publisher, because test builds are not signed yet. |
| Windows, no install | `-portable.zip` | Unzip it and run `scalenote.exe`. |
| Linux Mint, Ubuntu, Debian | `.deb` | Open it with the software installer, or run `sudo apt install ./file.deb`. |
| Fedora | `.rpm` | Open it with the software installer, or run `sudo dnf install ./file.rpm`. |
| Any Linux | `.AppImage` | Allow running it as a program in its Properties, then open it. |
| Android | `.apk` | Open it on the device and allow installing from this source. |
| 3DS with homebrew | `.3dsx` or `.cia` | Put the `.3dsx` in `3ds/` on the SD card for the Homebrew Launcher, or install the `.cia` with a CIA installer. Your notes go in `3ds/ScaleNote/vault/` on the SD card, in the same folders as on your laptop. |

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

ScaleNote is free software under the [GNU Affero General Public License, version 3 or later](LICENSE), with a few extra terms in [NOTICE.md](NOTICE.md). You may use, change and share it, also for money. Anyone who shares a version, or runs a changed version for others over a network, must give its full source code away under the same licence. A changed version must keep the line saying who started ScaleNote, and must be marked as changed and not the official ScaleNote. It must also use another name and logo. ScaleNote comes with no warranty. The libraries it uses keep their own licences.

## Star History

<a href="https://www.star-history.com/">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=catman-hugo/scalenote-app&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=catman-hugo/scalenote-app&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=catman-hugo/scalenote-app&type=date&legend=top-left" />
 </picture>
</a>
