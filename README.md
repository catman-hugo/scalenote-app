<div align="center">

<img src="docs/images/logo.png" width="110" alt="The ScaleNote logo: a purple hand-drawn shape with three arms">

# ScaleNote

**Type and draw on the same page. Your notes stay ordinary files.**

A free note app for students and anyone who thinks with a pen.<br>
No account, and nothing about you is collected.

[<img src="docs/images/download-windows.svg" height="44" alt="Download for Windows">](https://github.com/catman-hugo/scalenote-app/releases)
[<img src="docs/images/download-linux.svg" height="44" alt="Download for Linux">](https://github.com/catman-hugo/scalenote-app/releases)
[<img src="docs/images/download-android.svg" height="44" alt="Download for Android">](https://github.com/catman-hugo/scalenote-app/releases)

[Which file do I need?](#download) · [Setup guide](docs/setup-guide.md) · [Report a problem](https://github.com/catman-hugo/scalenote-app/issues) · [How AI is used](AI_DISCLOSURE.md)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/demo-still.webp">
  <img src="docs/images/demo.webp" width="900" alt="A page of notes about enzymes. Words are underlined and circled with a pen, a graph and an enzyme are drawn, and a flashcard made from the same page is answered.">
</picture>

*One page: typed notes, drawings on top of them, and flashcards from the same text.*

</div>

> [!IMPORTANT]
> ScaleNote is young and most of its code is written by AI, directed and tested by one student. Expect bugs and **keep your own backup**. [More about how it is made](AI_DISCLOSURE.md).

## What you can do with it

- **Draw anywhere.** Over your typed text, beside it, or on a canvas of its own.
- **Write in blocks.** Type `/` for a table, formula, code, to-do list or callout.
- **Learn from what you wrote.** A line like `Question :: Answer` becomes a flashcard.
- **Show something step by step.** Turn drawings into a small animation inside your page.
- **Sync your own devices.** Directly and encrypted, with a code instead of an account.

<table>
<tr>
<td width="50%"><img src="docs/images/pdf.webp" alt="A lecture about the leaf, as a PDF inside a page, with a typed question above it"><br><b>Your lecture inside your notes.</b> Read a PDF in the page and draw on it.</td>
<td width="50%"><img src="docs/images/flashcards.webp" alt="A flashcard asking which hormone makes a shoot bend towards light, with four buttons to say how well you knew it"><br><b>Flashcards that come back in time.</b> The ones you find hard return sooner.</td>
</tr>
<tr>
<td><img src="docs/images/calendar.webp" alt="A week in the calendar with lectures, a lab, a study group and an exam"><br><b>Your week next to your notes.</b> Link an exam to the page you study from.</td>
<td><img src="docs/images/themes.webp" alt="The same page shown half in a light green theme and half in a dark blue theme"><br><b>Ten themes, or one of your own.</b> Folders and pages can have a colour and icon too.</td>
</tr>
</table>

## Download

Get the newest version from the [Releases page](https://github.com/catman-hugo/scalenote-app/releases), under **Assets**:

| Your system | File ending in |
|---|---|
| Windows 10 or 11 | `-setup.exe` |
| Linux | `.AppImage`, or `.deb` for Ubuntu, Mint and Debian |
| Android 7 or newer | `.apk` |

Windows may warn about an unknown publisher, because the file is not signed. [All files and the steps for each system](docs/install.md).

**Then:**

1. Choose a folder for your notes. On Android they stay inside the app.
2. Make a page and type `/` to see what you can add.
3. Press the pen at the top and draw.

Coming from another app? Notion, Evernote, Word and CSV files can be imported in Settings.

## Your files stay yours

All your notes are on your own device, so they open without internet. On a computer you can check it yourself: open your notes folder and you will see ordinary Markdown files and pictures, which other apps can read too.

ScaleNote goes online only to:

- look for a new version on GitHub (you can switch this off) and download it when you ask;
- sync with your own devices, or share a page with someone nearby;
- read an internet calendar that you added;
- find and download a model for the assistant, if you switch the assistant on.

The pages on your device are not encrypted. The app lock keeps people out of ScaleNote, not out of the files.

## Why I built this

I'm a student and a visual learner. I tried a lot of note apps, but for me they were too cluttered, not customisable enough, or didn't let me draw everywhere. So I made one that does. I use it every day for my studies.

## On a Nintendo 3DS

There is also a small ScaleNote for the 3DS, to read your notes on two screens. It needs a 3DS with homebrew, and is tried on a New 2DS XL, which is faster and has more memory than the older models. Syncing with it is still being tested, but you can copy notes to the SD card yourself. [How it works](clients/3ds/README.md).

<details>
<summary><b>Everything else it can do</b></summary>

**Writing:** tables with formulas, maths, code, footnotes, columns, folding headings, pages inside pages, templates, daily notes, and a Markdown view.

**Drawing:** pen, highlighter, shapes and sticky notes, your own pens, lined or squared paper, pen buttons, and copying with the loop.

**Studying:** quizzes, spaced repetition, and an optional assistant that runs on your own device. It is off until you switch it on, and changes a page only when you accept it.

**Organising:** search (also inside PDFs), tags, links between pages, a graph, page history, a home screen, reminders, and internet calendars.

**Keeping it safe:** backups, a trash, a PIN or fingerprint lock, and an optional [home server](docs/home-server.md) that you run yourself.

Some of these are off until you switch them on in Settings, to keep the app simple.

</details>

## What is next

In this order, without promised dates:

1. Fixes and a better app on Android phones and tablets
2. Existing Obsidian folders opening properly, with their pictures and links
3. An easier theme editor
4. Quoting and marking text in PDFs
5. All your to-dos on one screen
6. Recording a lecture inside a page

**Not planned, as things stand now:** a cloud service or accounts, several people typing in one page, plugins, ads or tracking, and versions for Mac or iPhone.

What has been built and tested is in [PROGRESS.md](PROGRESS.md), and the reasons behind choices are in [DECISIONS.md](DECISIONS.md).

## Help

| You have | Go to |
|---|---|
| A question, a bug or an idea | [Issues](https://github.com/catman-hugo/scalenote-app/issues). Say which system and version you use, and leave private notes out. |
| A security problem | [Report it privately](https://github.com/catman-hugo/scalenote-app/security/advisories/new), not in an issue. |

<details>
<summary><b>Building from source</b></summary>

You need Node.js (LTS) and Rust (stable); on Linux also the packages listed in [`.github/workflows/build.yml`](.github/workflows/build.yml). The 3DS app is built with devkitPro, as described in [clients/3ds/README.md](clients/3ds/README.md).

```
npm ci
npm run build            # the interface, into dist/
npx tauri build          # the packaged app for your system
npm test                 # unit tests
node tests/editor.spec.mjs   # browser tests, against dist/ (run npx playwright install chromium once)
```

How the work is organised, and the rules for code and design, are in [CLAUDE.md](CLAUDE.md).

</details>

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
