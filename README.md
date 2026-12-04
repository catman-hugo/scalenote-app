# ScaleNote

A note-taking app that keeps your notes as plain markdown files in a normal folder, so Obsidian can open the same folder and nothing is locked inside the app. It runs on Windows, Linux and Android, with a small reading app for the 3DS.

**Early test versions: keep your own backup of anything you care about.**

## Current progress

*Last updated: 2026-12-04. Latest version: 0.8.4 (a calendar with a week of hours and a simpler event box; daily notes and templates are now off until switched on). Releases happen by themselves when a new version is merged.*

- **Done:**
  - a block editor with math, code, tables and footnotes, arrows as you type, and tabs on computers;
  - daily notes, templates, and a calendar, each off until you switch it on;
  - drawing with a pen on a canvas and over the text, with animations in steps, and copy and paste with the loop;
  - PDFs to read and write on;
  - search, tags, links and page history;
  - sync between your own devices, with no account or cloud, paired by typing a code, and an optional home server;
  - sharing pages with people nearby;
  - a 3DS app that reads your notes: the same folders, pages, pictures, drawings and animations, synced from your computer after pairing with a QR code, and updated from inside the app.
- **Built for 0.8.5, not released yet:** the AppImage can add itself to the app menu, the publisher name ScaleNote on Windows, a download guide on each release page, and updates of the `.deb` through the system's update program once its key is set up.
- **Working on next (0.8.5):** archive, tag colours, renaming and merging tags, tag suggestions.
- **Not tried on a real device yet:** most of what came after 0.6.7, and all of 0.8.3 and 0.8.4. Updating the 3DS app from inside it and its pairing camera have been tried; syncing the 3DS has not worked yet and 0.8.3 is meant to fix it.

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

Download from the newest release on the [Releases page](../../releases), under Assets. If unsure, take the recommended file.

| System | File | What it means | How to install |
|---|---|---|---|
| Windows 10 and 11 | `-setup.exe` (**recommended**) | Installs for your account only. No administrator rights to install or update. | Open it and follow the installer. |
| Windows | `.msi` | Installs for everyone on the computer. Every update asks for an administrator. Meant for managed computers. | Open it and follow the installer. |
| Windows, no install | `-portable.zip` | Nothing is installed; does not update itself. | Unzip it and run `scalenote.exe`. |
| Any Linux | `.AppImage` (**recommended**) | One file. Updates itself with no password. | Allow running it as a program in its Properties, then open it. It offers to add itself to the app menu. |
| Linux Mint, Ubuntu, Debian | `.deb` | Installed system-wide; updating asks for your password. | Open it with the software installer. |
| Fedora | `.rpm` | As the `.deb`. | Open it with the software installer. |
| Android | `.apk` | | Open it on the device and allow installing from this source. |
| 3DS with homebrew | `.3dsx` or `.cia` | `.3dsx` runs from the Homebrew Launcher; `.cia` installs to the Home Menu. | Put the `.3dsx` in `3ds/` on the SD card, or install the `.cia` with a CIA installer. Notes go in `3ds/ScaleNote/vault/`. |

Windows may warn about an unknown publisher, because the Windows files are not code-signed.

To change kind (for example from `.msi` to `-setup.exe`, or `.deb` to `.AppImage`): back up your notes, uninstall the old one without removing app data, then install the new one.

On Linux, an AppImage may need FUSE 2. How the `.deb` can get updates through the system's update program is in [docs/linux-updates.md](docs/linux-updates.md).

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
