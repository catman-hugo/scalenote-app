# Decisions

An append-only log of choices that are hard to undo. Add an entry when a choice is not obvious, when a new dependency is added (with its licence), or when a feature is built in a narrower form than planned.

Entry format:

```
## YYYY-MM-DD: one-line decision
Context. What forced a choice.
Decision. What was done.
Alternatives. What was not done, and why.
Cost. What this gives up, and what it would take to undo it.
```

## 2026-12-31: every settings screen is made of the same few parts

Context. Settings had grown one version at a time into long pages, each with its own shape, and the owner found them overwhelming.
Decision. One row form (name, one grey line, the control at the right) in sections with a heading, made by `web/settingparts.js`. Tabs in four groups. An extra part of the app has one switch on Features, and a tab or a screen of its own only while it is on. What most people never need is folded under Advanced; longer explanations and larger choices open a screen of their own. A new setting should fit this, not add a new shape.
Alternatives. One long page with a search box: the search was there and did not help. Hiding settings behind an "advanced mode" switch: people would have to know it exists.
Cost. Some settings are one press further away. A computer closes with a cross at the top right; a phone keeps Close and Back at the bottom right, where the thumb is.

## 2026-12-31: the buttons under the page list are one list

Context. The tools, Settings and the rest were separate rows with uneven widths.
Decision. One list of equally wide buttons that can be moved, hidden, shown as icons only, and put 1 to 6 to a row. Settings can move but never be hidden. An order that was changed before keeps the look it had; the order everybody started with becomes the new one.
Cost. The Pen test link left the page list; it is under Settings, Drawing.

## 2026-12-31: a model file of one's own is used where it is, unless a copy is asked for

Context. Only the exact files of ScaleNote's own list were accepted, so a `.gguf` file someone already had was useless.
Decision. Any `.gguf` file is accepted on a computer. The first choice uses it where it is, because these files are large. ScaleNote remembers its place and never deletes it. The screen says that nobody checked it.
Alternatives. Always copying: takes the same space twice. Checking files against a list: that is what did not work.
Cost. A file that is moved must be added again. How well it runs is only an estimate from its size.

## 2026-12-30: on Android a folder of the person's own is a second copy, not the place ScaleNote works in

Context. On Android the notes are in the app's private storage: other apps cannot use them, and removing the app removes them. The owner wants a folder of one's own, without ever asking for access to all files.
Decision. The person picks a folder on Android's screen (`ACTION_OPEN_DOCUMENT_TREE`), and ScaleNote keeps it the same as its private storage, in both directions, with the rules sync has (`sync/linked.rs`). Private storage stays the working copy. A look happens at the start, on coming back, on leaving, and shortly after a change. When most files are gone from the folder, it stops and asks. Hidden files stay on their own side. Off by default and called a test version until it has been used on real devices.
Alternatives. Working in the picked folder directly: slow, and without "write, then rename" a closed app could leave half a page. Asking for access to all files: refused by the owner. This is a different reason than the signing key entry, which rejected outside storage as a way to survive a new installation.
Cost. The notes take twice the space. Colours of folders and empty folders are not copied, and a folder that is emptied by renaming stays behind, empty, in the other place. Other apps' changes come in when ScaleNote is open, not before.

## 2026-12-30: a page made on two devices before they synced is joined from the two texts alone

Context. Today's daily note, made on a phone and a computer from one template, always gave a conflict copy: every page has its own hidden id and there is no earlier text both had.
Decision. `sync/samepage.rs`: the same text apart from the id and line endings is one page; a text that is the other one filled in is the fuller one; with the same beginning, the lines of both are kept. An `id:` that ScaleNote did not make is never ignored. Everything else still gives a copy. The device that starts the sync does this, so older versions on the other side work.
Alternatives. Giving daily notes the same id on every device: does not help pages with text in them, nor other pages. Knowing what the template gave: the template may have changed since.
Cost. Two pages that only happen to share a name and a first line become one page with the lines of both. History keeps the earlier text.

## 2026-12-30: pasted Markdown becomes blocks

Context. Text from a chatbot or another editor stayed plain lines, and a link in it was saved broken.
Decision. Plain text that holds Markdown marks is read by the rules a page is read by (`web/clipboard.js`). Ctrl+Shift+V stays plain. In a table cell or a quote, and where the result would not fit, it is pasted as before.
Alternatives. Asking each time: one more question for something Undo solves.
Cost. A pasted line that starts with `# ` or `- ` by chance becomes a heading or a list.

## 2026-12-30: releases are normal releases

Context. The "pre-release" label was for the time before 1.0 (see 2026-11-04), but stayed. GitHub showed 1.0.1 as the latest and visitors downloaded that.
Decision. The label is gone and the newest release is marked as the latest. A release also waits for a check that the AppImage opens on a current Arch Linux.
Cost. None for the app: its update check works with either.

## 2026-12-30: the README is for newcomers and holds no progress log

Context. The README opened with a long version history and had no picture, so someone new could not see what ScaleNote is.
Decision. A short page with pictures, a moving example and plain words. Installing moved to `docs/install.md`, progress stays in `PROGRESS.md`, and `SECURITY.md` says how to report a problem privately. The drawing in the moving example is the owner's own recording; the other pictures come from the real interface in the browser tests, with made-up notes.
Alternatives. Keeping a "Current progress" part in the README. It went out of date and repeated `PROGRESS.md`.
Cost. The pictures must be made again when the app looks different; `CLAUDE.md` now asks for that check.

## 2026-12-27: models from Hugging Face are a second, separate list

The owner wants both: the project's own copies, which work without any model site, and a search of Hugging Face for everything else. The second is used only when the person asks, is marked as not checked by ScaleNote, and keeps its own list (`hub-models.json` in the app's folder). A file is accepted only with the size and SHA-256 that Hugging Face lists for one exact version.

## 2026-12-27: whether a model runs well depends on the processor's cores

1.0.1 called every model over 5 GB slow without a graphics card, and the owner found 8B models run fine. The limit now rises with the number of cores, up to 7.5 GB on twelve or more. These are estimates, not measurements on each computer.

## 2026-12-25: the assistant (1.0.1) is llama.cpp's server, downloaded on demand, from a fixed list of files
Context. The owner wants an assistant that runs on weak computers too, sees text, drawings and pictures, never changes anything without asking, and does not depend on model sites that can be hacked or go offline.
Decision. (1) The engine is `llama-server` from llama.cpp, build b11669 (MIT), run as a separate program on 127.0.0.1 with a random key, no web page, no tools and `--offline`. It is downloaded when a model is first asked for, not bundled. (2) Models are listed in `models/catalog.json` with the publisher's size and SHA-256, built into the app; only exactly those files are accepted, also when added by hand. Licences: Apache-2.0, and MIT for Fietje. (3) The files are copied into this project's release `ai-models-v1` by `.github/workflows/models.yml`; the app fetches from there (the engine also from llama.cpp's release, same fingerprint). (4) A change is a JSON answer in a fixed shape, shown in a box; Rust writes it only after Accept, keeping the old page in its history. (5) The assistant's code is a separate file loaded only when it is switched on. The one thing that exists while it is off is its switch in Settings, without which it could not be switched on. New dependency in the core: `serde` =1.0.229 (MIT or Apache-2.0), already used by the app.
Alternatives. Ollama or a hosted model (rejected: the owner does not want to depend on an online service). Bundling the engine (rejected: about 30 MB for everyone, most of whom do not use it). An AI that calls tools on its own (rejected: note text could steer it).
Cost. About 35 GB of release files to keep. A newer model or engine needs a new version of the app. Not on Android or ARM computers yet. Small models are often wrong.

## 2026-12-08: Hand-set order, event pages and event colours live in the looks file
Context. The owner wanted pages and folders in his own order in the list, a page linked to an event of a calendar on the internet, and a colour for one such event. Those calendars are read only and never written to the vault, so nothing there can hold a link or a colour. A new hidden file would need new Rust code, a size limit, and a new sync rule.
Decision. Everything goes in `.scalenote/folder-icons.json`, which already syncs entry by entry and has a size limit and a version check. The order of a folder is the entry `:order:<folder>` with a field `order` (names); an event is `:event:<calendar id>:<uid>` with `colour` and `page`. Each entry keeps `style` and `colour`, so older versions read it and ignore the rest. A name missing from a list goes after the listed ones, so a stale list hides nothing. Pressing an event with a linked page opens the page; Shift opens the box.
Alternatives. A new file (more code and sync rules for little data); order as a number in each page's properties (changes the owner's notes, which this project avoids); a setting to turn "open the page" off (not built yet).
Cost. Two devices that reorder the same folder at once end with one list, the newer. Linked page names do not follow a rename of the page. An event whose calendar gives no id cannot have a colour or a page. Undoing it means ignoring these keys.

## 2026-12-04: The calendar remake is 0.8.4, not a replaced 0.8.3
Context. The owner asked to remake 0.8.3 after it had been released.
Decision. Release it as 0.8.4. Later planned versions move up by one.
Alternatives. Delete and republish 0.8.3. Devices already on 0.8.3 would not have been offered it as an update.
Cost. The version numbers in earlier plans are off by one.

## 2026-12-03: The calendar has its own date and time controls, and an event's automatic colour is not stored
Context. The system date and time fields looked different per device (US order and AM/PM in the Linux app). The owner wants an event to take its folder's colour, and to be able to override it.
Decision. ScaleNote draws its own date picker and time lists, always 24-hour with weeks from Monday. An event page gets `color: <name>` only when a colour is chosen by hand; otherwise the colour is looked up from the linked folder or page each time.
Alternatives. Native fields: no control over their look. Copying the folder's colour into the event: it would go stale when the folder is recoloured, and could not be told apart from a choice.
Cost. The controls are ours to keep accessible, and dates are not shown in other regional formats.

## 2026-11-03: Start a new repository instead of continuing the two earlier attempts
Context. Two earlier attempts (a web client-server app and a local-first desktop app) stalled. One kept notes in a database with images inside, the other had a very large plan and little finished.
Decision. Start fresh. Use the earlier attempts only as reference for ideas and for what went wrong.
Alternatives. Continue the local-first attempt. Its plan was much larger than what was built, so the cost of understanding and trimming it was about the same as starting again.
Cost. Some solved problems have to be solved again.

## 2026-11-03: Notes are markdown files in a normal folder
Context. Users must be able to switch to or from other apps such as Obsidian by pointing at a folder.
Decision. The vault is a folder of markdown files. A search index is allowed only as a cache that can be rebuilt from the files.
Alternatives. A database as the main store. Rejected because notes could not leave the app.
Cost. Sync and merging need extra care, because files have no built-in history.

## 2026-11-03: Peer-to-peer is direct only, over the local network and Tailscale
Context. Peer-to-peer is the backup when the home server is down, so it must not need another server.
Decision. Direct connections only, no relay and no hole punching. One-time share codes. The network library is chosen in a short spike at the start of version 1.6.
Alternatives. A relay service. Rejected because it adds a server that can fail and see connection details.
Cost. Two devices on different networks without Tailscale need port forwarding.

## 2026-11-03: Google Calendar two-way sync is not built
Context. An app that has not passed Google's verification has login that expires every 7 days.
Decision. Two-way sync uses CalDAV (iCloud, Nextcloud). Google Calendar is read-only through its secret link.
Alternatives. Pass Google's verification. Rejected by the owner.
Cost. Google calendars cannot be edited from ScaleNote.

## 2026-11-03: Pinned versions and a bundler-free spike
Context. An earlier attempt lost days to an accidental major version jump.
Decision. Tauri CLI and crates are pinned to exact versions (CLI 2.12.4, tauri =2.12.4, tauri-build =2.7.4). Lockfiles are committed. The 0.0 spike page is plain HTML/JS/CSS with no bundler.
Alternatives. Vite and TypeScript from the start. Rejected for the spike because it adds versions to track before anything needs them.
Cost. The spike page is not the real interface. A framework is chosen when version 0.1 starts.

## 2026-11-03: Installers are built by GitHub Actions
Context. The build environment used for development cannot compile Tauri apps or Android packages.
Decision. A workflow builds Linux (deb, rpm, AppImage), Windows (msi, exe) and a debug Android APK. The Android project is generated in the workflow, not committed. Debug APKs use a throwaway key, release signing comes later.
Cost. A failed build is only seen after pushing. Nothing built here has been run on a device yet.

## 2026-11-03: Placeholder icon
Context. The real logo has not been supplied.
Decision. A plain generated square is used until it is.

## 2026-11-03: App icon is the owner's logo on a white tile
Context. The logo has a transparent background and a transparent middle, and its outline is dark, so it disappears on dark taskbars and home screens.
Decision. Desktop icons use the logo on a white rounded tile. Android uses a plain white square with extra margin so the system's icon shapes do not cut into the logo. The original is kept in assets/logo.png.
Alternatives. Transparent logo (unreadable on dark), and a light purple tile (purple on purple).
Cost. Icons are generated from a script-made tile, so changing the logo means regenerating them.

## 2026-11-03: Editor stack and how notes are kept safe (0.1)
Context. A markdown editor rewrites markdown in its own style, which would change notes the user only opened, and would damage syntax it does not know (wikilinks, callouts, tables).
Decision. The note is cut into blocks. Each block keeps its original text, and a block the user did not change is written back byte for byte. Unknown syntax becomes a raw block, shown and edited as plain text. If a note ever fails the open-and-save-unchanged check, the whole note is shown as one raw block. Tiptap 3.32.2 with its markdown extension, bundled with esbuild 0.28.2 (all pinned). Underline is off because markdown has none.
Alternatives. Let the editor rewrite everything (rejected: loses content). A source-only editor (rejected: not a block editor).
Cost. Loose lists and anything with wikilinks, tags, html or images edit as plain text for now. More block types become editable in later versions.

## 2026-11-03: Frontmatter id on first save
Context. The plan gives every note an id in its frontmatter.
Decision. The id is added the first time ScaleNote saves an edited note, not when a note is only opened. Existing frontmatter is kept as written and the id line is added before the closing line.
Cost. An Obsidian note edited in ScaleNote gains one `id:` line.

## 2026-11-03: Conflicts, vault location, no delete
Decision. If a file changed on disk while open, the disk version wins and the user's text is saved as "<name> (conflict copy).md" next to it, with a message. Android has no folder picker in Tauri, so Android uses an app-private vault for now. The default vault on desktop is Documents/ScaleNote. There is no delete or move until 0.3 (trash). The AI setting is stored as off and has no switch in 0.1.
Cost. On Android the notes are not visible to other apps until a folder choice is added.

## 2026-11-03: Testing without a device
Decision. File logic lives in a std-only Rust crate so it can be tested here. The interface is tested in Chromium against an in-memory stand-in for the Rust commands. Neither replaces trying the packaged app.
Cost. The Tauri glue is only compiled by GitHub.

## 2026-11-04: Rich blocks are read strictly, otherwise they stay raw (0.2)
Context. Callouts, toggles, tables and pictures must become editable without ever changing a note that was only opened.
Decision. Each kind has a strict reader (`web/richblocks.js`). A block that is not exactly the expected shape stays a raw block. An untouched block is written back byte for byte; the writers only run for blocks the user changed, and then write one fixed style (`> [!kind]- Title`, `<details><summary>`, pipe tables with a divider line, `![alt](attachments/name.ext)`). Callouts and toggles may only hold paragraphs, headings, lists, to-do lists, quotes, code and dividers, so what the editor shows always reads back the same. Tables have one line of text per cell. Cells with wikilinks, tags, math, html or images keep the whole table raw.
Cost. Some valid markdown (nested callouts, tables with multi-line cells) stays raw text.

## 2026-11-04: Pictures (0.2)
Decision. Pictures are copied into an `attachments/` folder at the root of the vault. The file type is decided by the first bytes (png, jpg, gif, webp); SVG is refused because it can carry scripts. Limit 10 MiB, checked on the encoded text before decoding. Names are reduced to letters, digits, `_` and `-`. The same bytes pasted twice are stored once. The folder is hidden from the note list. Bytes cross the Tauri bridge as base64 because the commands carry text. Tauri's own file-drop handling is switched off (`dragDropEnabled: false`) because on Windows it swallows browser drag-and-drop of files.
Alternatives. Folder next to each note (rejected: Obsidian's default and sync are simpler with one folder). Raw byte transfer (rejected: not needed for a 10 MiB limit).
Cost. Base64 makes transfers a third larger. Not tried in a real window; the Windows drop setting is taken from Tauri's documentation and needs a device check.

## 2026-11-04: Markdown source view and line endings (0.2)
Decision. A button switches the whole note to a text box. Saving from the box writes exactly the box content. The text box turns line endings into `\n`, so a note with Windows line endings is shown with `\n` and written back with `\r\n`. A note that mixes both kinds is shown read-only in source view, because editing it there would silently change line endings.

## 2026-11-04: Block handle, block ids and moving blocks (0.2)
Decision. The handle uses pointer events so mouse, finger and pen share one code path (touch-action none on the handle only). The menu has move up and move down as well, so moving never depends on dragging. Alt+Up and Alt+Down move the block you are in. A block link uses Obsidian's own marker: a paragraph gets ` ^id` at the end of its last line; any other block gets a separate `^id` line after it. A block and its id line move, duplicate and delete as one unit. A duplicate gets no id, and duplicate ids are dropped when saving, so ids stay unique. Blocks remember their original position, and the blank-line spacing of a note is reused only next to the same neighbour, so reordering cannot glue blocks together.
Cost. Links of the form `[[Note#^id]]` are written but not followed until 0.3. Only text blocks can be turned into other types.

## 2026-11-04: Themes (0.2)
Decision. Eight themes plus "follow the system" (the default). Values come from the first ScaleNote, with translucent borders and tints blended to solid colours. Colours that failed the contrast test were darkened or lightened (sage and lavender accents, light-theme status colours, the dark-theme red). `tests/themes.test.mjs` reads `web/themes.css` and checks every theme has every colour and that text, accent and status colours reach 4.5:1 (main text 7:1). Theme files are plain data, so community themes can be added later.
Cost. Some accents are a little darker than in the first version (for example sage's green).

## 2026-11-04: Update check on by default, no automatic install yet (0.2)
Context. The owner wants the check and automatic updating on by default, with one setting for both.
Decision. One setting (`updates`, default on) controls both. The check reads only `api.github.com/repos/catman-hugo/scalenote-app/releases`, at most every 12 hours, with no body, cookies, referrer or credentials, and a 10 second and 512 KiB limit. Only published non-pre-release plain `x.y.z` tags count. Release notes are untrusted and shown with `textContent` only. Installing by itself needs a signing key in GitHub secrets that does not exist, so the notice offers a download button that opens only the project's releases page (`tauri-plugin-opener` 2.7.2, scoped in the capability file). The first-run text and Settings both say the check exists and that GitHub sees the internet address. The "What's new" screen shows the bundled notes of the running version once after an update, never on a fresh install. The app version is built into the interface from `package.json`; a test checks all version numbers agree.
Alternatives. Showing the link as text (rejected: poor for a non-programmer). The updater plugin (rejected until a signing key exists).
Cost. Existing 0.1 users get the check without having seen the disclosure line; the What's new screen tells them. The connect policy had to be written out (`ipc:`, `http://ipc.localhost`, GitHub), so a mistake there would break the app's own commands. Needs a device check.

## 2026-11-04: Phone keyboard (0.2)
Decision. The viewport has `interactive-widget=resizes-content` and the page height uses `100dvh`, so the on-screen keyboard shrinks the page instead of pushing the top bar under the status bar. Needs a check on an Android phone.

## 2026-11-04: Not built in 0.2
Underline, highlight, colour, subscript and superscript (stored as inline html). The list of html tags and attributes that may be kept needs the owner's decision first. The converter for old ScaleNote notes was dropped by the owner.

## 2026-11-04: A 0.2.1 polish release before 0.3
Context. The first test of 0.2 on Windows found four small interface problems (What's new box too small, Settings link hard to see, Open another folder in the wrong place, a squished sidebar when narrow). A fifth, note width seeming to do nothing, was not a bug: no note was open. The owner wants them fixed before 1.0.0 but not right now.
Decision. They go into a patch release 0.2.1 that comes before 0.3 and holds no new features. That keeps 0.3 (search, links) free of interface repairs, and lets findings from the Android phone and Linux be added to the same patch. The gear icon is an svg using the theme colour, and no emoji is used anywhere in the app. The list is in `PROGRESS.md`.
Alternatives. Waiting for the 1.0.0 hardening (rejected: the problems are visible every day). Mixing them into 0.3 (rejected: it makes 0.3 harder to test).
Cost. One more release to build and test.

## 2026-11-04: Keep formatting inside the markdown file, no sidecar file
Context. Markdown cannot store text colour, underline, sub and superscript. The owner asked whether a separate file next to each note could hold them, with a button to convert to and from Obsidian, so the raw text stays free of syntax.
Decision. Formatting stays inside the note. Highlight is written as `==text==` (Obsidian reads it natively). Colour, underline, subscript and superscript are written as small inline html tags, using a fixed palette that follows the theme. Only text the user actually styled gets tags. The editor shows the result, so the raw syntax is only seen in the markdown view. The exact tags are checked against Obsidian's documentation before building.
Alternatives. A sidecar file per note. Not chosen: formatting tied to text positions drifts or vanishes when the note is edited in another program or moved without its partner file, two files per note add sync and backup risk, colours would not show in Obsidian without a conversion, and it needs a lossy two-way converter, which 0.2 dropped on purpose.
Cost. Notes with colour contain html that other markdown programs may show as raw tags. Undoing this later means writing a converter.

## 2026-11-04: Sidebar buttons shrink to icons with a container query
Context. The note list can be made narrow in Settings (200 to 420 pixels). At the narrow end the New note and New folder buttons wrapped and the bottom links stacked.
Decision. Every sidebar button is an icon plus a label that never wraps. Below a width the labels are hidden with a container query (the label stays as tooltip and accessible name), and the Pen test link is hidden below a smaller width.
Alternatives. Raising the minimum list width to hide the problem (still breaks with larger text), or media queries on the window (the list width is a setting, not the window width).
Cost. Container queries need a reasonably recent web view. Current WebView2 (Windows) and Android System WebView are Chromium based and should have them, and recent WebKitGTK (Linux) should too, but I have not checked the exact versions. On an older view the labels would stay visible and be cut with an ellipsis instead of hidden, which is still readable. Not yet tried on a real device.

## 2026-11-04: Folder switcher with a recent list
Context. The owner wants separate folders for separate subjects and found that "Open another folder" showed the first-run Welcome screen, which could not be closed.
Decision. The folder name at the top left opens a menu: recent folders, Open another folder (straight to the picker) and Use the default folder. The Welcome screen is only for first run or a missing saved folder. The recent list holds paths only, lives only in settings.json, keeps at most 8, and is validated on load (strings only, length limit, no control characters, no duplicates). A folder that fails to open is dropped from the list.
Alternatives. Keeping a separate button (rejected by the owner). Storing the list in the vault (rejected: it would put machine paths into notes that may be synced or shared).
Cost. Paths of recent folders sit in settings.json on the device. No new network or Rust code, so the security checklist is unchanged apart from this.

## 2026-11-04: "Page" instead of "note" in the interface
Context. The owner wants the app to be for notes but also usable for quick writing in daily life, and asked for "page" instead of "list"/"note".
Decision. The interface says "page" everywhere it said "note" (New page, Pages, Page width). The callout kind "Note" stays, since it is a different thing. Files stay plain markdown notes; only the wording changed. All text is in `web/strings.js`, so it can be changed in one place.
Alternatives. Keeping "note" (rejected by the owner).
Cost. Older docs and release notes still say "note"; they describe past versions and are left as they were.

## 2026-11-04: The update check counts pre-releases
Context. The check skipped releases labelled Pre-release. All releases are labelled that way until 1.0, so a device on 0.2.1 never saw 0.2.2. The owner confirmed that switching the label to None made it show.
Decision. Only drafts are skipped. Tags must still be a plain x.y.z number. Releases stay labelled Pre-release until 1.0, and the check works with either label. Once 1.0 exists, a rule to hold back test builds (for example, ignoring pre-releases for people on stable) can be added.
Alternatives. Publishing every release as None (works, but relies on remembering it, and loses the label as a warning). A setting for "include test builds" (not needed while everything is a test build).
Cost. A version published by mistake as Pre-release is offered to everyone. Builds older than 0.2.3 still cannot see pre-releases.

## 2026-11-04: A right-click menu in the page list, starting with Rename
Context. The owner liked the right-click menu of the old server-only ScaleNote and wants folders to be renamed from it. Folders could already be renamed by double-click, which is hidden and does not work on touch.
Decision. Right-click, long press and the menu key open a small menu at the entry. It only holds actions that exist: Rename, for folders and pages. More entries are added when their features exist (delete with the trash in 0.3). No emoji or icons are in the menu text; it uses the same flat menu style as the block menu. The rename field replaces the entry's button instead of sitting inside it. F2 renames the focused entry.
Alternatives. Showing Delete, Duplicate and Share greyed out (rejected: dead entries). A rename button on every row (rejected: clutter, and no room on the phone).
Cost. Long press relies on the Android web view sending the contextmenu event; this is not tried on the phone yet. If it does not, a second way (a button in the row) will be needed there.

## 2026-11-04: Moving pages and folders is a Rust command, and the drag uses pointer events
Context. The owner wants to drag pages and folders onto other folders in the list. Renaming already goes through the Rust core, which owns every change to the vault.
Decision. A new `Vault::move_entry` moves a note or a folder into another folder with `fs::rename`, keeps the name, never replaces anything, refuses a folder inside itself, and sanity-checks paths like the other functions. The web side only asks. The drag uses pointer events rather than the browser's own drag and drop, because that does not work with a finger on the Android web view and cannot be styled. A finger scrolls the list, so touch gets Move to in the right-click menu instead.
Alternatives. A copy-then-delete move (rejected: not atomic, and a crash could duplicate or lose notes). Letting the web side rename the path (rejected: all vault changes stay in Rust).
Cost. `fs::rename` fails across file systems (for example a symlinked subfolder on another disk); that shows as a calm error and nothing is lost. Links between pages are not rewritten when a page moves, because links by path do not exist yet (0.3 decides how links follow moves).

## 2026-11-04: Undo must never go back past opening a page
Context. Testing the block move found that Undo right after opening a page emptied the editor, since loading counted as an edit. Autosave could then have written the empty page over the real one.
Decision. Loading a page into the editor (and switching from the source view) is not part of the undo history.
Alternatives. Disabling autosave for empty documents (rejected: it hides the symptom and breaks legitimate emptying).
Cost. None known: Undo now stops at the state the page was opened in.

## 2026-11-05: The keyboard shortens the window, and the generated Android project is patched in CI
Context. The generated Android app is edge to edge with no keyboard setting, so the keyboard made Android slide the whole window up and hide the title bar. The Android project is not stored in the repository.
Decision. A small script patches the generated manifest and activity right after `tauri android init`: the keyboard makes the window shorter (the title bar stays, the page ends above the keyboard), and the page scrolls the cursor into view only when it is hidden. The script fails the build if the generated files change shape.
Alternatives. Storing the whole generated Android project in the repository (rejected: it would drift from the Tauri version and is a lot of generated files). Doing it only in the page with `interactive-widget` or the visual viewport (rejected: the web view does not report the keyboard while the window pans). Panning the window as Android does by default (rejected: it hides the title bar).
Cost. Kotlin code that this workspace cannot compile or run; only GitHub's build and the phone prove it. A Tauri update could change the template, in which case the build stops with a clear message until the script is updated.

## 2026-11-05: Updates are downloaded by the browser, not by the app
Context. Check now found a new version but offered nothing usable. The owner wants the update downloaded, or else a link to the file, or else the release page.
Decision. The Download button gives the address of the matching release file to the system browser (Android .apk, Windows .msi); where no single file fits (Linux) or the file cannot be opened it falls back to the release page. The file addresses come from the release list the app already reads.
Alternatives. Downloading inside the app (rejected: it needs network code and file writing in Rust and a new dependency for secure connections, and it would still end with the person opening the file). Installing by itself (rejected for now: needs signed installers, and an Android install needs a new permission). Guessing the Linux package type (rejected: a wrong guess installs the wrong thing).
Cost. The person still opens the downloaded file, and Android may ask to allow installs from the browser. Linux takes one more tap.

## 2026-11-05: The Android icons are copied in by the build
Context. The generated Android project carries Tauri's default icons and ignores `src-tauri/icons/android`.
Decision. The Android patch step copies the committed ScaleNote icons over the generated ones after init, and fails the build if they are missing.
Alternatives. Running `tauri icon` in the build (rejected: needs the source tile image, which is not in the repository, and would regenerate what is already committed). Storing the whole generated Android project (rejected earlier, see the keyboard decision).
Cost. Changing the logo still means regenerating `src-tauri/icons/android` by hand.

## 2026-11-05: Inline styles are stored as markdown and html, and a paragraph is edited only when they survive
Context. The owner wants highlight, underline, sub and superscript and colour (DECISIONS 2026-11-04: formatting stays inside the note file, readable by Obsidian). The markdown reader we use silently drops html it does not understand, so a paragraph could lose text on save.
Decision. Highlight is `==text==`; underline, subscript and superscript are `<u>`, `<sub>`, `<sup>`; colour is `<span style="color: #hex">` for eight fixed colours. A paragraph with these markers opens as editable text only if the markers read back identical after a parse and re-save; otherwise it stays raw and is written byte for byte. Colours outside the palette stay raw.
Alternatives. A custom syntax or a sidecar file (rejected: other programs would show nothing, and the file would not be self-contained). Free colour choice (rejected: unreadable on some themes, and each colour needs a class because the page forbids inline styles).
Cost. Obsidian's docs name only `==` for highlight; the html tags are not confirmed there, and Obsidian does not render bold or italic inside html tags. Reading is stricter than writing, so a few odd hand-written lines stay raw.

## 2026-11-05: On touch, the selection bar does not wait for the finger to lift
Context. On Android the system takes over a finger selection, so the page may never get a pointer-up, and the bar waited for it.
Decision. Touch input never blocks the bar, a cancelled pointer counts as finished, and for touch the bar sits 36 px lower than on desktop to clear the native selection handles.
Alternatives. Hiding Android's own Cut/Copy menu (rejected: the page cannot control it).
Cost. The bar and the native menu may overlap in some positions; only a phone shows how often.

## 2026-11-05: Colours are saved by name, and Obsidian gets a converted copy
Context. The owner wants Notion's colour scheme for text and background, and wants to be able to leave ScaleNote for Obsidian without odd markup, while ScaleNote itself stays feature rich. Notion's background shades differ between light and dark.
Decision. A colour is saved by name in a class, `<span class="sn-text-red sn-bg-yellow">` (one span for text and background together), and the theme decides the shade. This replaces the 0.2.9 text colour codes, which are still read. Leaving for Obsidian is a button in Settings that writes a converted copy into a new folder next to the notes folder: background colours become `==text==`, text colours are removed, everything else is kept byte for byte. The owner's own pages are never changed.
Alternatives. A colour code per colour in the note (rejected: one code cannot be right for both light and dark themes). Converting in place (rejected by the owner: one-way and risky). Keeping colour codes so Obsidian shows text colours (rejected by the owner: he wants no odd colours in Obsidian).
Cost. Other programs show no colour from ScaleNote pages unless the copy is made. A second way of saving (the copy) has to stay in step with the editor: a test compares the colour names in the Rust converter with the interface. The copy is not available on Android yet.

## 2026-11-05: The Obsidian copy is made in Rust, away from the main thread, and never replaces anything
Context. The copy reads and writes every file in the notes folder.
Decision. It lives in `scalenote-core` (tested with real folders), runs as an `async` Tauri command so a big folder does not freeze the window, reserves its folder name with a single create call so nothing can be replaced, writes every file atomically, skips hidden entries and links, and removes the half-made folder if it fails.
Alternatives. Doing it in the interface by reading and writing note by note (rejected: thousands of calls, no way to copy pictures, and the rules would not be testable in Rust).
Cost. The copy is written outside the notes folder, which is new for the app (only the parent of the notes folder, and only a brand new folder).

## 2026-11-05: Delete moves to a hidden `.trash` folder in the notes folder, and nothing is emptied by itself
Context. Delete was left out of the menu until it could be undone. The owner wants it in 0.3.0.
Decision. Delete moves the page or folder into `<notes folder>/.trash/<id>/item`, with small plain-text files for the name, the folder it came from and the time. The menu and the Delete key ask nothing, because it is reversible; Delete forever and Empty trash ask in the box. Restore puts it back (top level if its folder is gone, "(restored)" in the name if the name is taken, never replacing). No automatic emptying.
Alternatives. The system recycle bin (rejected: different on Windows, Linux and Android, not possible in Android's private storage, not testable here). A trash folder outside the notes folder (rejected: a different disk may not allow a quick move, and it would be lost if the folder is moved). A confirmation on every Delete (rejected: slows normal use and the trash already protects).
Cost. The trash takes disk space until emptied. The hidden folder is inside the notes folder, so a backup of it includes the trash. Pictures of a deleted page stay behind. Obsidian also uses `.trash` for its own deletions, so the two share a folder name; ours holds numbered folders, which Obsidian ignores.

## 2026-11-05: Search has no index and reads the pages on every search
Context. DECISIONS 2026-11 allows an index only as a cache that can be rebuilt from the files. Other programs (Obsidian, sync) change the notes folder at any time.
Decision. 0.3.0 has no index: each search reads the pages, with limits on query size, results, pages collected and text read. It does not hold the vault lock while it works.
Alternatives. A saved index (rejected for now: needs updating and repair rules, and nothing shows yet that it is needed). 
Cost. Slower in a very large notes folder (3,000 pages take about 0.4 s here, on a fast disk; a phone may be several times slower). If that turns out to be too slow, a rebuildable cache is the next step. The search also needs to run again on every typed pause.

## 2026-11-05: Ctrl+K is the search box, except in a page with text selected
Context. Ctrl+K already adds a link to selected text in the editor.
Decision. Ctrl+K opens the search from anywhere, but with text selected in a page it keeps adding a link. The Search button is always there, and is the only way on a touch screen.
Cost. Two meanings for one key, split by whether text is selected.

## 2026-11-05: Android test builds are signed with one fixed test key kept in a GitHub secret
Context. A debug key made fresh on every build means Android never accepts a build as an update, which deletes the notes and settings on every test.
Decision. The Android job installs one fixed test key from the secret `ANDROID_DEBUG_KEYSTORE_BASE64` where the debug build looks for it. It is a test key only; the release key and signing (2.0.0) are separate and not decided here.
Alternatives. Committing the key to the repository (rejected: the repository is public and keys never go in it). Making the notes folder outside the app's private storage (rejected: Android 11 and newer restrict it, and it does not fix the signature). Uninstalling each time (rejected by the owner).
Cost. The owner has to add the secret once, and the key must be backed up: if it is lost, one more reinstall is needed. Anyone who got the key could sign an app that installs as an update to a test build.

## 2026-11-05: Touch gestures in the page list are told apart by time and movement
Context. One finger on an entry can mean scroll, tap, drag or menu. The phone's long press made the menu appear when a drag was wanted, and a finger could not drag at all.
Decision. Quick tap opens; movement before 350 ms scrolls; holding still 350 ms picks up (then a drag); holding still 800 ms opens the menu; two quick taps open the menu. The system's own long-press menu is dropped inside the list. The owner asked for double tap or a longer hold as the right click.
Alternatives. A drag handle on each row (rejected: clutter, and the owner wanted to drag the entry itself).
Cost. The timings are guesses until the owner tries them on the phone and tablet. A double tap cannot work on a page on a phone, where the first tap closes the list.

## 2026-11-05: New entries go into the selected folder only while it can be seen
Context. A folder stayed "selected" after it was folded shut, so new pages and folders landed in a folder the owner could not see.
Decision. The target is the selected folder only if it and all folders around it are open; otherwise the top level.
Cost. Someone who wants a page in a folder has to open the folder first, which matches what is on screen.


## 2026-11-06: A [[link]] is an editor atom that remembers its exact text
Context. Any block with `[[` was kept raw (shown as a grey box, edited as plain text) because the editor cannot round-trip syntax it does not know. That made pages with links awkward, and links could not be followed.
Decision. A well formed link becomes one inline atom (`wikilinks.js`) that stores the exact source (`[[Plan|the plan]]`) and writes that string back, so it cannot change on a save. `blocks.js` takes well formed links out before the unsafe-syntax check; `compose.js` compares the list of links in a block before and after the editor rewrote it (`wikilinkSignature`) and keeps the block raw if they differ, as it already does for text styles. Embeds (`![[..]]`), links in code, links in table cells and in callout or toggle titles, an unclosed `[[`, and a block with more than 5,000 links stay raw.
Alternatives. Keeping the text as plain text with a decoration over it (rejected: following and picking would still need the same parsing, and a decoration cannot be deleted as one piece). Rewriting links into one canonical spelling (rejected: it changes the file).
Cost. A link cannot be edited in place; it is deleted and written again.

## 2026-11-06: The link rules exist twice, in Rust and in JavaScript, and share one test file
Context. The editor must colour a link without a call to the backend; backlinks are found by reading the files, which the backend does.
Decision. `links.rs` and `wikilinkrules.js` implement the same reading and resolving rules. `tests/fixtures/wikilinks.txt` holds the shared cases and both test suites read it.
Cost. Two copies to keep in step; the shared file is what keeps them honest. The longest link (300) is counted in bytes in Rust and in letters in JavaScript, which only differs for names near that length.

## 2026-11-06: Which page a link means follows Obsidian
Decision. Names match without regard to case and without `.md`; a name with folders must match the end of the path; when several pages fit, the one in the same folder as the page holding the link wins, then the one with the fewest folders, then alphabetical order. A link to a page that does not exist creates it at the top of the vault (or in the named folder when that folder exists) on click.
Cost. Two pages with the same name in different folders make `[[Name]]` depend on where it is written. The picker writes the full path when the short name would mean another page.

## 2026-11-06: Backlinks have no index and wait 300 ms after a page opens
Context. Same trade as search (2026-11-05): other programs change the files at any time.
Decision. `Vault::backlinks` reads the pages on each call with the same limits as search, runs away from the main thread without holding the vault lock, and is asked for only after a page has stayed open 300 ms.
Cost. In a very large folder the list appears late, and every page open reads the folder. A rebuildable cache is the next step if that proves too slow.

## 2026-11-06: Renaming a page does not rewrite links to it yet
Context. Obsidian rewrites the links in other pages when a page is renamed or moved. Doing that here means writing to many pages from one action.
Decision. Not in 0.3.3. The links turn dashed. A safe version (preview the pages that will change, atomic writes, one undo) is its own slice.
Cost. Renaming a linked page breaks its links until they are fixed by hand.

## 2026-11-06: Covers are optional, per page and as a whole
Context. The owner asked for covers to be optional.
Decision. The owner confirmed both: a "Show covers" toggle, and per page his own custom image or none. No page has a cover by default; adding and removing one is the page's own choice. A setting turns covers off completely, and then nothing about them is shown. The file format is decided when covers are built.
Cost. One more setting to build and test.


## 2026-11-06: A cover is one property line plus a normal attachment, and covers are off by default
Context. The owner wants covers optional: a switch for the whole feature, and per page his own picture or none. Notes must stay plain markdown that Obsidian opens, and writing to a page must never lose content.
Decision. The cover is `cover: attachments/name.png` in the page's frontmatter; the picture is saved as an ordinary attachment with the existing checked picture command. Only that line is read, changed or removed, the rest of the block is kept byte for byte, and a `cover` entry that is not a plain one-line value is never edited. The switch `showCovers` is off by default, and when it is off the cover area is not created at all. Removing a cover removes the line only, not the picture file.
Alternatives. A custom hidden file or a sidecar (rejected: not plain markdown, breaks on move). A markdown image at the top of the body (rejected: it would show as an ordinary block and cannot be told from a picture the person put there). Frontmatter key `banner` or `image` (rejected for now: `cover` is the name most Obsidian setups use).
Cost. Obsidian shows the line as a property but does not draw the picture unless a plugin is installed. Removed covers leave their files behind. Covers were built before tags and favorites, which is why the numbers were later rearranged (next entry).

## 2026-11-06: Version numbers follow the order the slices come out; tags and favorites are 0.3.6
Context. Covers (planned 0.3.5) came out before tags and favorites (planned 0.3.4), so 0.3.4 would have been released after 0.3.5.
Decision. The owner asked for tags and favorites to be labelled 0.3.6 and for export and page history to move from 0.3.6 to 0.3.7. There is no 0.3.4. The plan, PROGRESS.md and the release notes use the new numbers.
Cost. Anything that mentions the old numbers (older chat summaries, the earlier 0.3.5 notes in PROGRESS.md) is explained in a sentence rather than rewritten.

## 2026-11-06: A tag stays plain text; the editor only marks it
Context. Wikilinks became editor pieces (atoms) that store their exact text. A tag could do the same.
Decision. A tag is not a piece of its own: it is ordinary text that gets a coloured mark, found by the same rules the Rust code uses. So typing, copying, undo and saving behave as for any word, and the file contains exactly what was typed (tested, including at the start of a line where an editor often adds a backslash). A block is still kept raw if its tags would not come back exactly.
Alternatives. An atom per tag with an input rule (rejected: more code, the caret and Backspace behave oddly, and the text can no longer be edited letter by letter).
Cost. A tag cannot be clicked and selected as one unit, and there is no tag picker while typing `#` yet.

## 2026-11-06: Obsidian's tag rules, matched without regard to case, nested tags count for their parents
Context. The notes folder must open in Obsidian with the same tags.
Decision. A tag is `#` at the start of a line or after a space, then letters, digits, `_`, `-` and `/`, with at least one character that is not a digit, at most 100 letters. Code, link headings (`[[Page#Heading]]`) and escaped `#` are not tags. `#Plan` and `#plan` are one tag; the spelling used most often is shown. `#school/maths` is also listed under `#school`. Tags in the properties (`tags:`) count the same. The Rust and interface versions are tested against one file of cases.
Cost. A `#word` that is not a tag by these rules (a number, an emoji) is not marked, and its block stays raw as before.

## 2026-11-06: A favourite page is `favorite: true` in its properties; the list is read, not stored
Context. Favorites should survive moving the folder to another program or computer, and must not need a hidden file.
Decision. The star writes `favorite: true` into the page's properties (removing it removes the line); Obsidian shows it as a checkbox property and otherwise ignores it. The Favorites list and the Tags box are read from the pages (`page_index`), like search, with the same limits, and nothing is stored. The same one-line property code now serves covers and favorites. A `favorite` entry that is not a plain one-line value is never edited.
Alternatives. A list of favourite paths in the settings file (rejected: breaks when a page is renamed or the folder is opened on another device). A `tags: [favorite]` entry (rejected: mixes two ideas and would need list editing).
Cost. Reading the whole folder after every page-list refresh; a list kept by another program shows after the next refresh.

## 2026-11-06: Page history lives in `.history` inside the notes folder, keyed by the page's id
Context. The v1 spec says history is kept in a cache folder next to the vault. On Android the notes are in the app's private storage, where a folder beside them is not possible, and the trash already uses a hidden folder inside the notes folder.
Decision. Older versions are written to `.history/<key>/<time>.md` in the notes folder. The key is `i-<id>` from the page's `id:` property (only letters, digits, `_`, `-`, at most 64), else a hash of the path. This way a rename or move keeps the history. A copy is made by `write_note` just before the atomic write, at most every 5 minutes per page, never for identical text, and never fails the save. Thinning: all for 24 hours, one a day for 30 days, one per 30 days for a year, then none; at most 100 and 32 MiB per page, 256 MiB in all. Hidden folders are already skipped by the page list, search, links, tags and the Obsidian copy, and Obsidian ignores them.
Alternatives. A folder beside the notes folder (rejected: not possible on Android, and breaks when the folder is moved). One database file (rejected: not plain files, harder to repair by hand).
Cost. The history goes with the notes folder if it is synced or shared, and holds text deleted from a page. Hence "Delete all history" in Settings and a sentence in the release notes.

## 2026-11-06: A restore keeps the page's current id, keeps the text it replaces, and refuses if the page changed
Decision. The comparison is made against the page as read from disk. At restore the page is read again; if it differs, nothing is written. The current text is copied into the history first (`history_keep_now`), and the restored text keeps the page's current `id:` so the history stays under one key. Parts are whole lines and are taken from the older version or kept as they are, so no byte outside a chosen part changes.

## 2026-11-06: Export is one page, to a fixed folder beside the notes folder
Decision. "Export this page as markdown" writes the page and the pictures it names to a new folder inside `<notes folder> (exports)`, like the Obsidian copy: the interface sends only the page, nothing is replaced, a half-made folder is removed, Android is refused. The text is converted like the Obsidian copy (colour spans to `==highlight==`). PDF goes through the system print window and a print style sheet, because it needs no new library and works on Windows and Linux; it is hidden on Android.
Cost. No whole-folder export yet; the PDF layout is whatever the system print window gives.

## 2026-11-06: 0.4 is built in slices; 0.4.0 is the canvas page with a pen and an eraser
Context. The spec's 0.4 (canvas and ink) holds modes, a pressure pen, highlighter, eraser, shapes, sticky notes, lasso, drawing over text and PDF import. The owner chose the drawing sheet itself as the first slice.
Decision. 0.4.0 is a Canvas mode for a page with a pressure pen, an eraser, colours, widths, undo and redo, pan and zoom. The slices after it are in `docs/v0.4-plan.md`.
Cost. Nothing is drawn over text yet, so the sheet and the text are two separate views of a page.

## 2026-11-06: A drawing is `Name.canvas.json` next to the page and follows it
Context. The spec says ink and drawings go in sidecar files next to the note, ignored by Obsidian, so the markdown stays clean.
Decision. The drawing of `Plan.md` is `Plan.canvas.json` in the same folder. The page list shows only `.md`, so it never appears as a page. Renaming, moving, deleting to the trash and restoring a page carry its drawing along (restoring gives it the name the page has after restore, and a stale drawing with that name is never replaced). A folder carries the drawings inside it. Reading and writing are atomic, size limited (32 MiB) and version checked like a page; a link in the place of the file is never followed.
Format 1: `{"format":1,"strokes":[{"tool":"pen","color":"ink","width":4,"points":[[x,y,pressure],...]}, ...]}`, one stroke per line. Coordinates are canvas units on an unbounded sheet (not pixels), rounded to 0.1, pressure to 0.01. Colours are names, not codes, so the theme chooses the shade.
The interface reads the file strictly: if any stroke is not understood the whole drawing is read-only and never saved over (dropping the bad strokes and saving would destroy them). A file with a newer `format` is told apart from a broken one.
Alternatives. Drawings inside the markdown (rejected: breaks the clean-markdown rule). A hidden folder keyed by page id like the history (rejected: the spec asks for next to the page; renames are handled by carrying the file).
Cost. Renaming or moving a page by another program leaves its drawing behind under the old name. The drawing is not yet part of the page history, the Obsidian-format export of one page, or search.

## 2026-11-06: A finger moves the sheet, a pen draws, and the eraser removes whole strokes
Decision. A pen or mouse draws; a finger pans (one) or zooms (two), so a resting hand never leaves a mark, with "Finger draws" for a device without a pen. The pen's barrel button or eraser end erases while held. The eraser removes whole strokes (not parts), which keeps undo exact and the stored strokes unchanged.
Cost. Erasing part of a stroke is not possible yet.

## 2026-11-06: Canvas file format 2 holds every kind of item; a pen-only drawing stays format 1
Context. 0.4.1 adds highlighter strokes, shapes and sticky notes to a drawing, which the 0.4.0 file format cannot hold, and 0.4.0 reads any unknown kind as a broken file (read-only).
Decision. Format 2 is `{"format":2,"items":[...]}`, one item per line. An item is a stroke (`tool` pen or highlighter, colour, width, points), a shape (`tool` "shape", `kind` line, arrow, rect or ellipse, colour, width, corners `a` and `b`), or a note (`tool` "note", colour, `x`, `y`, `w`, `h`, `text`). A drawing with only pen strokes is still written as format 1, so a 0.4.0 app (for example the Android one, if the other device is not updated yet) keeps opening it; one with anything else is format 2, which 0.4.0 shows read-only as "from a newer version" and never changes. The reader accepts both, is strict as before, rejects new kinds inside a format 1 file, and builds clean copies with the known fields only.
Alternatives. Always format 2 (rejected: breaks 0.4.0 for drawings that need nothing new). Keeping `strokes` and adding `shapes` and `notes` lists (rejected: the order of items on the sheet matters, one list keeps it, and undo needs places in one list).
Cost. The file format changes when the last non-pen item is deleted; this is intended. Moving a stroke rewrites its points.

## 2026-11-06: Selecting is a loop, and half of an item's points must be inside it
Decision. The select tool is a hand-drawn loop (the lasso). An item is chosen when at least half of its sample points are inside the loop (a long stroke is sampled at about 100 points; a note or rectangle by its corners and centre). A press on the selection moves it, a press elsewhere starts a new loop. Items cannot be moved past the coordinate limit of the file.
Alternatives. All points inside (rejected: a loop drawn by hand rarely encloses the last point of a line, and selecting would feel broken). A rectangle drag (rejected: the spec says lasso, and a pen draws loops easily).
Cost. A long stroke half inside the loop is selected whole; there is no way to select part of a stroke.

## 2026-11-06: The side button of a pen is a setting; the eraser end always erases
Decision. Settings has "Pen button": erases (default, as in 0.4.0), selects with a loop, or does nothing. The eraser end of a pen always erases.
Cost. A pen whose button is reported differently by the system may not work; this can only be known on the device.

## 2026-11-06: The `/canvas` block is planned as 0.4.3, after drawing over text
Context. The owner asked whether v1's `/canvas` was planned. The spec's slash menu lists "Canvas (embeds a region of the page's canvas)", but the 0.4 plan had no slice for it.
Decision. It becomes 0.4.3, so split mode moves to 0.4.4 and PDF import to 0.4.5. It comes after drawing over text (0.4.2) because both need blocks that know about the drawing, and after the 0.4.1 tools it will use. A block is a window onto a region of the page's one canvas, not a separate drawing. How it is stored in the markdown is decided with the owner at the start of 0.4.3.
Alternatives. Before 0.4.2 (rejected: the text-to-drawing link is built there first). A separate drawing per block (rejected for now: a second file per page, and nothing in the spec asks for it).
Cost. Until 0.4.3 there is no way to put a drawing inside the text; the Canvas mode is a whole page.

## 2026-11-06: Drawing options go in menus under their buttons; 0.4.2 is a tidy-up, later slices move up by one
Context. On the tablet the drawing toolbar took three lines and left a thin sheet. The owner asked for drop-downs or toggles, and for Settings, Tags and Trash to look like New page and New folder.
Decision. Shapes, colour, line width and the less used switches are menus that open under their button, and the button shows the current choice (a menu button also selects the shape used last, so one press starts drawing and offers the others). Only the main tools stay in view. Settings, Tags and Trash use the same outlined icon-and-label button as New page and New folder, with the label hidden below 17 rem. The tidy-up ships as 0.4.2, so drawing over text becomes 0.4.3, the `/canvas` block 0.4.4, split mode 0.4.5 and PDF import 0.4.6.
Alternatives. A collapsible toolbar (rejected: hides tools behind one more press, with no gain over menus for the rarely changed things). Smaller buttons (rejected: touch targets on a tablet and phone need the size).
Cost. Choosing a colour or width takes two presses instead of one. A menu is one more thing on screen that must be closed.


## 2026-11-06: The page id is hidden in the app and only visible in the raw file; pen width is a five-stop slider; slices move up by one again

Decision. The `id:` line in a page's properties stays in the file (history folders are named by it) but is never shown while using the app: the plain markdown view and the history "Text" view leave it out and put it back on save, search never matches it, and the fallback view of a page keeps all properties out of the shown block. The properties block is also recognised after a byte-order mark. Pen width is a slider with five stops (2, 4, 6, 8, 12) instead of three buttons; the file format is unchanged. This tidy-up ships as 0.4.3, so drawing over text becomes 0.4.4, the `/canvas` block 0.4.5, split mode 0.4.6 and PDF import 0.4.7.
Alternatives. Moving the id out of the file into a separate index (rejected: the page would lose its history if the index is lost, and Obsidian users copying a folder would lose it). Showing other properties too (not asked for, they are the user's own).
Cost. In the plain markdown view the first lines differ from the file on disk; the id is put back in the same place, and unchanged text is saved byte for byte. A user who deletes the whole properties block in that view still keeps the id (it is added back).

## 2026-11-07: Shapes snap to a grid by default, with a setting to turn it off

Decision. New shape corners snap to a 20 unit grid in drawing space. The setting "Snap shapes to a grid" is on by default and can be turned off in Settings. The grid is not drawn on the sheet.
Alternatives. Snapping to other shapes' edges (smarter, but much more code and surprising on a pen); snapping only while a key is held (no key on a tablet); drawing a visible grid (not asked for, adds clutter).
Cost. A shape cannot be placed finer than the grid while the setting is on, and a very short drag may snap to nothing and be ignored as a stray tap. Turning the setting off gives the old free placement.

## 2026-11-07: The pen palette is OneNote's sixteen colours, as fixed colours

Decision. The colour picker offers sixteen colours in the order and grid of OneNote's pen palette. They are fixed colours, the same on light and dark, except ink (black on light, white on dark). The six names from 0.4.0 keep their meaning, so old drawings open; ten new names are added. The file format number does not change.
Alternatives. Free colour picker with any hex value (needs a new file format and an unlimited set of values to check); keeping the muted text colours of the page (they were chosen for text, not for ink).
Cost. A drawing that uses a new colour opens read-only in 0.4.2 and older. Dark grey is hard to see on the dark theme, as in OneNote.

## 2026-11-07: Sticky notes are drawn as a box and can be resized

Decision. As in ScaleNote v1, a new sticky note is made by dragging a box with the note tool, and the note gets that size. A tap does nothing but show a hint. A note can be resized by selecting it (tap with the loop tool) and dragging the handle in its bottom right corner. A note is never shorter than its text needs, but it does not shrink when text is deleted.
Alternatives. Keep the tap with a default size next to the drag (the owner asked for the size not to be chosen for them); resize with edge handles or a pinch (more code, more ways to miss on a tablet).
Cost. Creating a note takes a drag instead of a tap, and a note that grew for a long text stays tall after the text is cut.

## 2026-11-07: Work done after 0.4.3 was merged ships as 0.4.4

Decision. 0.4.3 was merged and tagged with the pen width slider and the hidden page id. The sticky note boxes, the shape grid, the pen colours, the pinch zoom fix and the empty-page fix were made after that on the same branch and are a new release, 0.4.4, with its own branch and pull request. Drawing over text moves to 0.4.5, the `/canvas` block to 0.4.6, split mode to 0.4.7 and PDF import to 0.4.8. From now on work is not pushed to a branch whose pull request may already be merged: a new branch is made for each new request.
Cost. The plan numbers moved again.

## 2026-11-07: Paper and page colour are stored in drawing format 3

Decision. A drawing gets optional `paper` and `page` values, written only when one is set, as file format 3. A drawing without them is still written as before (format 1 or 2), so only drawings that use the new options need the new version. Page colours are stored by name and tinted per theme when drawn (multiply on a light background, a 75 percent mix with a darker tint on a dark one, found from the theme's background), so the same sixteen names work on all eight themes and any new theme. Paper spacings are multiples of the snap grid. New drawings are plain white with no lines.
Alternatives. Store real colour values (would look wrong on the other themes); store the settings per device (would not travel with the drawing); a screen blend for dark themes (tried, too bright and muddy).
Cost. ScaleNote 0.4.4 and older open a drawing with paper or page colour read-only, so every device must be updated.

## 2026-11-07: Loop moves snap by one anchor corner

Decision. When a selection is moved with the loop and snapping is on, the first shape or note in it has its first corner put on the grid and everything selected moves by the same amount. Pen lines follow without being snapped.
Alternatives. Snap every item separately (would change the distances between shapes); snap the middle of the selection (not on the grid for most shapes).
Cost. A selection of only pen lines is not snapped.

## 2026-11-07: Folder icons live in a hidden file in the vault

Decision. The icon style (folder, notebook, line) and colour (OneNote's sixteen section colours) of a folder are kept in `.scalenote/folder-icons.json` at the top of the vault, keyed by folder path, with an atomic, version-checked write. A hidden folder is never listed, searched or exported, and Obsidian ignores it. The file may be edited elsewhere, so it is treated as untrusted and never overwritten when it cannot be read or is newer. The picture colours are one set of mid-tones used on every theme.
Alternatives. A setting in the app (would not sync or follow the vault); text in each folder (folders have no file of their own, and it would clutter the vault).
Cost. A renamed or moved folder is followed only by renames made in ScaleNote; one renamed in another program loses its icon. Entries of deleted folders stay in the file.

## 2026-11-07: 0.4.5 is the owner's view and icon requests; drawing over text moves on

Decision. 0.4.5 holds the paper and page colour, lasso snapping and folder icons. Drawing over text becomes 0.4.6, the `/canvas` block 0.4.7, split mode 0.4.8 and PDF import 0.4.9.
Cost. The plan numbers moved once more.

## 2026-11-07: Highlights sit behind ink and are tidied against figures

Decision. Highlights are always painted behind shapes, pen lines and note text (and over note boxes), whatever order they were drawn in. A highlight that covers a rectangle, ellipse or note and goes only a little over its edge (half its width plus 12 units) is cut at the edge when drawn. The drawing file is unchanged: order and points stay as drawn, so nothing is lost and older versions read it as before.
Alternatives. Rewrite the stroke when it is drawn (loses what was drawn, harder to undo); reorder items in the file (changes the file for a drawing-only effect).
Cost. A highlight can no longer be put on top of a pen line on purpose. The text of overlapping notes can show through the note above.

## 2026-11-07: The highlight work ships as 0.4.6

Decision. The highlight request is bundled with split mode as 0.4.6, because it is too small for a release alone and split mode was the planned item that needs no format decision (draw over text and the `/canvas` block do). Drawing over text becomes 0.4.7, the `/canvas` block 0.4.8 and PDF import 0.4.9.
Cost. The plan numbers moved again.

## 2026-11-07: Split mode shows the one drawing next to the text, and the view a page opens in is a setting

Decision. Split is a third view of a page next to Text and Canvas. It shows the same drawing the Canvas view shows, beside the text (above it on a phone), with the text keeping the cursor. The view a page opens in is Settings > Drawing > Open pages in (Text by default). The markdown view is not offered beside a drawing.
Alternatives. A drag handle to change the split (more code, easy to misjudge with a finger, can come later); a second copy of the drawing (two copies to keep in step); keeping the markdown view available in Split (three things on screen).
Cost. The two halves are fixed at the same size. On a phone the text gets about half the height.

## 2026-11-07: The cut is saved in the stroke (drawing format 4)

Decision. This replaces the 0.4.6 decision that the stroke stays unchanged and the cut is worked out when painting. Tried on the tablet, that showed the overshoot again when the square was removed, and one long stroke that strayed far lost its cut completely. Now a finished pen or highlighter stroke over a figure gets a `clip` (the figure's shape), and a part that strays far is split off as a plain stroke. The pieces go in and out with one undo. Format 4 is written only when a clip exists; older versions open it read-only, so nothing is lost. The points are never changed.
Alternatives. Keep computing at paint time and remember the figure (breaks when the figure goes); cut the points themselves (loses what was drawn).
Cost. A drawing with cuts cannot be edited in 0.4.6 and older. Strokes made before 0.4.7 are not cut. A long stroke becomes a few items in the file.

## 2026-11-07: Recolour the selection is the extra feature of 0.4.7, and the plan numbers move again

Decision. The owner asked for "another feature" and left the choice to me. I chose recolouring the loop selection with the existing colour menu, because it is small, needs no file format change and removes a common redraw. Draw over text becomes 0.4.8, the `/canvas` block 0.4.9, PDF import 0.4.10.
Cost. The plan numbers moved again.

## 2026-11-08: One View menu instead of loose Canvas and Split buttons

Decision. The top bar had three view buttons that named where you would go, which wrapped to a second row on a phone. The owner likes labels that name the destination, so those stay, but they move into one View menu that lists all three views and ticks the current one (the owner asked for all three to stay in the list). Markdown keeps its own button, shown only with text, as an icon on narrow screens.
Alternatives. A segmented control that shows the current view (clearer where you are, but it needs four wide buttons and was not what the owner wanted).
Cost. One more click to reach Canvas or Split; the button does not show the current view (the page itself does).

## 2026-11-09: The toggle block outline will always be visible (planned for 0.4.8)

Decision. This will replace the 0.2.2 choice to show the box around a toggle only while working in it. The owner finds it unclear where a toggle block is when no outline shows. Not built yet; it goes into 0.4.8 when the owner asks to start it.
Cost. More lines on a page with many toggles; keep the resting outline quiet.

## 2026-11-11: Empty lines are saved as extra blank lines

Decision. An empty line in the editor is written as one more blank line in the file, and read back from it. One blank line between blocks is the normal separation, so only the extra ones count. After a last block that is not a paragraph the editor keeps one empty line by itself, which is not saved. Empty lines inside a toggle or a callout are still dropped.
Alternatives. A marker such as `&nbsp;` on its own line (visible and ugly in Obsidian, and not plain markdown); not keeping them (what happened before: pressing Enter a few times was undone when the page was reopened).
Cost. A page written by hand with several blank lines in a row now shows them as empty lines.

## 2026-11-11: Folded toggles are remembered while the app is open, not in the file

Decision. Which toggles are folded is kept by the editor and remembered per page until the app is closed. A page seen for the first time since the app started has every toggle folded, even one the file marks as `<details open>`. Nothing about it is written to the page. The always-visible outline replaces the 0.2.2 choice.
Alternatives. Saving the state in the file (changes the page for a view setting).
Cost. After restarting the app every toggle is folded again.

## 2026-11-11: History is compared by blocks when shown as the page looks

Decision. Opened from the normal text, the History box shows versions as formatted text and splits them into whole blocks (a list, a table or a toggle is one piece) so every part can be shown as the page looks and put back whole. From the Markdown view it still compares line by line. Putting back is exact either way.
Cost. A change inside a long list shows the whole list on both sides.

## 2026-11-11: Tags start folded, and renaming a page updates links to it

Decision. Main tags start folded; a filter lists every match. Renaming a page (in the list or from its title) finds the pages that link to it first, then changes only the page name inside each matching link, keeping a link that was written with folders or with `.md` in that form. A page that cannot be written is reported and the rename stands. Folder renames and moves are not covered.
Cost. A link written with a folder path breaks if its folder is renamed.

## 2026-11-11: Draw over text moves to 0.4.9

Decision. 0.4.8 is already large, so draw over text moves to 0.4.9 together with columns and the Android in-app installer. The `/canvas` block becomes 0.4.10 and PDF import 0.4.11. The Linux two-finger zoom problem (the web engine zooms the whole window) is known and not yet fixed or investigated.

## 2026-11-11: On Linux the faster web view drawing path is switched off at startup

Decision. ScaleNote sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` at the start of the program on Linux, before the web view exists, unless the person has already set that variable (even to `0`). This fixes the text turning bold on long pages. The owner confirmed it on Linux Mint: this setting and `WEBKIT_DISABLE_COMPOSITING_MODE=1` each fixed it, and with neither it stayed. The solid-background change from 0.4.8 did not fix it, and the release notes of 0.4.8 were wrong to call it fixed.
Alternatives. Switching off compositing completely (heavier, and the other setting was enough); changing the page so the web view draws it differently (tried in 0.4.8, no effect).
Cost. Somewhat slower drawing on Linux. Tauri's Linux notes describe this setting. If another system shows the same bug under other conditions, this may need to be revisited.

## 2026-11-11: A small 0.4.9 for the Linux text fix, later plans move up one

Decision. The Linux fix is its own small release, so the owner can test it. Draw over text, columns and the Android in-app installer become 0.4.10, the `/canvas` block 0.4.11 and PDF import 0.4.12.
Also noted. Handwriting to text moves to after v1: use the system recognisers on Windows and Android, wait for Linux until there is a good small offline option, offer packs as optional downloads, English first and Dutch later. A Fedora install check of the .rpm is wanted around 0.8.

## 2026-11-11: A different kind of list after a blank line starts a new list

Decision. When a blank line is followed by a list item of another kind (a to-do list, a numbered list with a different closing mark, or a bulleted list with a different bullet), it starts a new list. Before, any list item after a blank line continued the old list, so lists written one after another by the editor itself came back as one "kept exactly as written" block. The text is still kept to the byte either way. A list with blank lines between items of the same kind is still kept as written, so the editor never removes those blank lines.
Cost. A hand-written loose list that mixes a plain bullet with a to-do item is now two lists; its text is unchanged unless the owner edits it.

## 2026-11-11: Image size is written Obsidian-style; image controls become 0.4.13

Decision. When images can be resized, the size is written inside the picture's description, as `![alt|300x200](path)` (or `|300` for width alone). It is the simplest form that keeps the line a normal markdown image and that Obsidian also reads. Only a `|` followed by a number, or by `numberxnumber`, at the very end of the description counts as a size. A missing or odd size means the natural size. No Obsidian code is used.
Scope. The same eight handles as ScaleNote v1: corners scale and keep the proportions, edges stretch or thin; a 50 px minimum; mouse and touch; plus Reset to original size. No rotate, flip, crop or colour controls (v1 had none).
Also. The version plan moves up: 0.4.10 is this list fix, draw over text, columns and the Android installer are 0.4.11, the `/canvas` block 0.4.12, image controls 0.4.13 and PDF import 0.4.14.

## 2026-11-11: Callouts, toggles, tables and images may sit inside a toggle or a callout; raw text has no frame

Decision. This replaces the earlier rule that a callout inside a toggle or callout stays raw. Each block inside a toggle or callout is read with the reader for its kind, the same ones as at the top of a page, so a callout, a toggle, a table or an image inside one is a real block. Nesting deeper than eight levels stays raw. A block that is not changed is still written back byte for byte; a changed one is written in the one fixed layout.
Also. Text the editor cannot show as a block is shown as plain page text: no dashed frame, no "Kept exactly as written" label (the label is now only the name read out by a screen reader), wrapped like the rest of the page. The owner never wants the labelled block seen. The safety net itself stays, because unknown markdown must be kept byte for byte.
Alternatives. Dropping the unknown text from the page (loses content, not allowed); making every unknown syntax a real block (not possible now).
Version numbers named in earlier entries have since moved up by one or two; the table in PROGRESS.md is the current plan.
Cost. A raw piece now shows its markdown signs in page text, without a warning that it is a raw piece. Common causes should be fixed one by one as they are found: this release fixes callouts in toggles; loose lists are the next likely one.

## 2026-11-11: The 0.4.9, 0.4.10 and 0.4.11 changes are released as one 0.4.9

Decision. The owner deleted the first 0.4.9 and 0.4.10 releases. The Linux text fix, the list fix and the toggle and raw-text fix are released together as 0.4.9. The plan goes back down: draw over text, columns and the Android in-app installer are 0.4.10, the `/canvas` block 0.4.11, image controls 0.4.12 and PDF import 0.4.13. Version numbers named in earlier entries of this file are older; the table in PROGRESS.md is the current plan.


## 2026-11-11: Release plan: 0.4.10 draw over text, 0.4.11 one big release (canvas block, image controls, PDF)

Decision. The owner asked to merge the former 0.4.11 (`/canvas`), 0.4.12 (image controls) and 0.4.13 (PDF import) into one release, 0.4.11, accepting that it is big. 0.4.10 is draw over text (built), with columns and the Android in-app installer still to come in it. Version numbers named in earlier entries are older; the table in PROGRESS.md is the current plan.
Alternatives. Keeping three small releases (smaller steps to test on a device, rejected by the owner).
Cost. 0.4.11 is large and touches the markdown format, the editor and the drawing format together; it should be built in short slices on separate branches and only released at the end.

## 2026-11-11: Ink over text is anchored to blocks and lives in format 5 of the drawing file

Decision. A stroke drawn over the text belongs to the block of the text under its first point and its points are fractions of that block. The block is found again by its place and a fingerprint of its kind and first 40 characters; a stroke whose block cannot be found is kept in the file and not drawn. The ink is a separate `ink` list in format 5, written only when ink exists; older versions read such a file as read-only. The pen bar is a row above the text, using the canvas's colour menu and width slider.
Alternatives. One transparent canvas over the whole editor in pixel positions, as ScaleNote v1 does (ink drifts off the words when the width changes); block ids written into the markdown (would change the page text, against the clean-markdown rule); putting anchored items in `items` (the canvas view would draw them at wrong places and the eraser and loop would touch them); a floating pen bar (covers the first lines of the page); v1's custom colour (needs a new colour format and does not follow the theme).
Cost. Editing the first words of a block detaches its ink until the words come back; a stroke over several blocks belongs to the first one only, so it moves with that block alone; a block's height matters because vertical positions are fractions of it.

## 2026-11-11: Columns are a callout holding column callouts

Decision. The owner wants the same behaviour as Notion and left the format to me, asking only that it is stable, safe and simple. A columns block is `> [!columns]` (no title, no fold) holding 2 to 5 `> > [!column]` callouts. Obsidian opens the page and shows the text as nested callouts. Anything that does not have exactly that shape stays an ordinary callout, kept byte for byte, so no page can lose text. Columns do not nest; a column holds what a callout holds.
Alternatives. An html table (rejected: Obsidian and other programs show it badly and the exact-text rule is harder to keep), a custom code fence (rejected: other programs show it as code).
Cost. Ink over columns anchors to the whole columns block. Other programs show columns stacked, not side by side.

## 2026-11-11: The Android installer lives in a small generated Kotlin class

Decision. The owner chose "build it, you test the APK". The Rust core stays free of network code: a Kotlin class added at build time by `scripts/patch-android.mjs` downloads the file from this project's GitHub releases only, checks size and that it is a zip, and opens Android's installer through a FileProvider of its own. The user still confirms in Android's screen. Any failure falls back to the browser download.
Alternatives. Network code in Rust (rejected before: new dependency and attack surface), silent install (not possible without system rights).
Cost. The Kotlin has never been compiled or run by me; the CI build is the first compile and the owner's tablet the first real test. The permission "install unknown apps" must be allowed once by the user. The APK is still unsigned beyond the debug key, so Android updates over an installed build only if the signing key is the same.

## 2026-11-11: Android distribution through F-Droid and Google Play comes later

Decision. The owner wants to distribute through F-Droid later and maybe Google Play once the app is fully finished, not now. Until then the in-app installer stays as built in 0.4.10, next to the browser download. Android has no way to give an app "install unknown apps" for itself only, so the in-app installer needs that permission for any file; with F-Droid or Google Play the store does the updates and ScaleNote needs no such permission.
Open, not decided. Check that a downloaded apk is signed with the app's own key before opening the installer, make the in-app install opt-in, and sign release builds with a real key (CI builds a debug apk now, so updates over an installed build may fail on a key mismatch).

## 2026-11-11: The pen bar has no Done button, the sheet covers the whole text box, strokes are cut per block

Decision. After trying 0.4.10 on his phone the owner asked to remove Done (the pen button on the top bar starts and stops drawing) and the strips left and above the text where a pen scrolled the page instead of drawing. The cause of the strips: the sheet was placed inside the text box's padding, so it started below and right of the box's corner; it is now moved back by the measured offset and covers the whole visible box. Found while testing: a long stroke from a short block (a scribble down the page) gave points so far from their block that the saved file was refused on the next opening (the drawing became read-only). A stroke is now cut into one piece per block it crosses, joined at the cuts, and fractions are limited to 19 block sizes.
Alternatives. Only clamping the fractions (rejected: a long stroke would collapse onto one line after saving).
Cost. One stroke can now be several saved pieces, so the eraser removes it piece by piece; undo removes the whole stroke in one step.

## 2026-11-11: The installer's file provider is its own class (fix for an apk that could not be installed)

The 0.4.10 apk declared the class `androidx.core.content.FileProvider` twice (the Tauri template's provider and ours). Android refuses to install an app with a component name declared twice, with "There was a problem while parsing the package". The build did not notice. Now our provider is the small subclass `ApkFileProvider`, a unit test checks that no component name appears twice, and the Android build job inspects the finished apk with `aapt2` and fails if any name is declared twice. Every 0.4.10 apk (and the release built from it) cannot be installed; a new release is needed.

## 2026-11-12: Ink reach raised from 20 to 300 block heights; logo recentred by three centres

Decision. Strokes drawn in the empty space under the last block are stored as fractions of that block, so they are many block heights away. The 19-block clamp added a day earlier flattened them into a horizontal line, which the owner saw on his phone. Fractions may now reach 299 and the reader accepts 300. A drawing file written by this version can hold points beyond 20 block heights, so an older 0.4.10 reader would refuse such a file (it would open the page read-only for ink; nothing is lost on disk).
Alternatives. Anchoring strokes below the last block to the page bottom in pixels (rejected for now: a new anchor kind and a file format change).
Cost. Ink far below the last block moves if that block's height changes.

Decision. The logo mark is a three-lobed shape with a long lower lobe, so bounding box, enclosing circle and centre of mass disagree by up to 5 percent. Every icon is shifted by the mean of the three, which looked centred in a circular mask in renders. Alpha masks were left in place.

## 2026-11-12: Version plan after 0.4.11; how the picture handles resize

Decision. 0.4.11 is the fix release that is out. The big release (canvas block, image controls, PDF import) is now 0.4.12 and is built in slices; the first slice is image controls, because its format was already decided (`![alt|300x200](path)`) and it needs no new library. The `/canvas` block waits for the owner's choice of markdown storage (A, B or C in `docs/v0.4-plan.md`), PDF import for a choice of PDF library.
Decision. Pictures are centred in the page, so a handle on the left or right edge moves both sides (the held edge follows the pointer). A page flows downwards, so the top edge cannot move the top of the picture: dragging up on the top edge, like pulling down on the bottom edge, makes it taller. Corners follow the larger of the two movements and keep the proportions; a corner on a picture with no height of its own writes only the width. Sizes are whole numbers from 1 to 10000 in the file; the handles keep 50 to the width of the page. A `|number` in a description that is not a size (0, more than 10000, `300x`) is just text and is written back as it was. A description typed with a trailing `|300` and no size has the bar turned into a space when written, so it is not read back as a size.
Alternatives. Left aligned pictures (rejected: changes how every existing picture looks), a fixed-height frame with an anchored top (not possible in markdown).
Cost. The top handle feels different from the others. Owner to try it on a device.
## 2026-11-12: The canvas block is a fenced block; regions are "frames" in format 6 of the drawing file

Decision. The owner left the choice to me. The `/canvas` block is stored as three lines: a fence labelled `scalenote-canvas`, `id: <8 letters or digits>`, a closing fence (option B in `docs/v0.4-plan.md`). It is honest in Obsidian (a small code block that says something lives here), plain markdown, and any other text with that label stays an ordinary code block. A block shows one region of the page's own drawing, a frame stored in the drawing file as `frames` (format 6, written only when a frame exists): id, place, size and a name. Frames are not drawn on; the block paints the items of the drawing that fall inside its frame, with the same painting code as the Canvas view (`web/canvaspaint.js`).
Decision. Deleting a block keeps its frame and everything drawn in it (the safe default from the plan). A block whose frame is missing shows a calm message and changes nothing. A frame with a bad id, size or name, a repeated id or more than 200 frames makes the whole drawing read-only, like any other bad item.
Alternatives. A hidden html comment (option A: invisible to anyone editing the file), an embed of the drawing file (option C: a broken embed in Obsidian).
Cost. Older versions read a drawing with frames as "from a newer version" and open it read-only (nothing is lost). The first slice only shows the region; drawing inside the block, and moving or resizing a region, come in the next slices.

## 2026-11-12: PDF import will use pdf.js

Decision. PDF import (not started) will use Mozilla's pdf.js (the `pdfjs-dist` package), pinned to an exact version (6.5.438 was the newest on 2026-11-12), because it is Apache-2.0, widely used, has no known open vulnerabilities in the newest version, and runs in every webview ScaleNote targets, so no native PDF library has to be built for Android. Older versions had a code-execution flaw fixed in 4.2.67, so it is pinned at or above that and used with `isEvalSupported: false`. A PDF is an untrusted file: it gets a size limit and a page limit, the worker file is shipped with the app (no network), and only page images are taken from it.
Alternatives. A native library such as pdfium (hard to build for Android here), MuPDF (AGPL licence).
Cost. About 1 to 2 MB more in the app.

## 2026-11-13: The canvas block is a window only; regions are moved and resized on the canvas

Decision. The owner asked for the same behaviour as ScaleNote v1: the block in the text is only a window onto part of the canvas, with no drawing bar and nothing to click in it. Drawing inside the block (it was merged in #57, then removed again) is dropped. A region is selected with the Loop tool by its dashed border, moved by the border, resized by its four corners and deleted with the bin button; every change is one Undo step and the blocks follow. v1 does the same with its frame object.
Alternatives. A Draw button in the block (rejected by the owner), a handle bar above the region like v1's drag handle (the border does the same job and needs no extra shape).
Cost. A press on the border of a region moves the region instead of starting a loop, so a loop cannot start exactly on a border line.

## 2026-11-13: How PDF import is built (pdf.js 6.5.438, two ways to add, policy change)

Decision. The owner asked for what ScaleNote v1 has: a way to scroll through a PDF and a way to import each page as an image to draw and type next to. `/pdf` asks which. Both use pdf.js (decided 2026-11-12), pinned at 6.5.438 and used from its legacy build, which also runs in older Android webviews. It is loaded with `import()` the first time a PDF is used.
Decision. Scrolling through is drawn with pdf.js into canvases, not with the system's PDF viewer in an iframe (what v1 did): webviews on Android and some on Linux cannot show a PDF in an iframe. Only the pages near the view exist as pixels.
Decision. A PDF is stored as a normal vault file `attachments/Name.pdf` and linked as `![Name](attachments/Name.pdf)` (Obsidian shows it as a PDF). "Pages as images" stores one JPEG per page and a normal picture link for each, so those pages are ordinary pictures: resizable, drawable over, readable by any app.
Decision (safety). A PDF is untrusted. pdf.js 6.5.438 has no code-evaluation path any more (the `isEvalSupported` option of older versions is gone; versions before 4.2.67 had a code-execution flaw), runs in a worker, and is only used to draw pages: no scripting, forms or links, QuickJS is not shipped. Size (25 MB), page count for pictures (100) and pixels per page are limited. Rust checks the file type by its first bytes and never opens the PDF.
Decision (page policy). `connect-src` gains `'self'` so the worker can read the fonts and decoders that ship with the app; no other address is added and nothing "unsafe" is allowed. For that reason pdf.js runs with WebAssembly off (`useWasm: false`) and uses the script versions of its image decoders, which load as normal scripts. The worker is shipped as `pdf.worker.min.js` because a webview that does not know `.mjs` could serve it with the wrong type.
Alternatives. Native PDF libraries (hard to build for Android), the system viewer in an iframe (not on every platform), WebAssembly decoders with `'wasm-unsafe-eval'` in the policy (faster for scans, but a weaker policy).
Cost. About 2.6 MB for pdf.js and its files in the app plus a 490 KB script loaded only when needed. Scanned pages decode slower. Character maps for Chinese, Japanese and Korean are not shipped (1.7 MB), so such text can be missing. The policy change and the PDF files on a real device are not tried here.


## 2026-11-13: The What's new box can be turned off; download progress comes from the native side

Decision. A setting "Show what's new after an update" (on by default) decides whether the notes box opens after an update. The new version is remembered either way, so switching it on later does not show old notes. The What's new button in the update notice is a choice by the user and stays. The download bar on Android is fed by two numbers from the native downloader, checked in the page; in the browser route there is no progress to show, so the Download button only rests for 6 seconds and says the browser has the download.
Alternatives. Keeping the box always on (the owner asked for a switch); a progress bar in the browser route (a browser cannot report back); Android's own download manager, which would show its own notification (a larger change to the installer that already works).
Cost. The Kotlin change cannot be compiled here; CI does it and only a device shows the real bar.

## 2026-11-13: Release notes are short and only say what was added

Decision. Every file in `docs/release-notes/` has the same shape: one line saying this is an early test version with a backup reminder, then short bullets under New, Changed and Fixed (only the sections that apply). No title line (the box already shows the version), no "Good to know" or "Known limits" sections, no remarks about what is untested (the owner tests every build at once), no downloads section, and no wording that talks to one person ("please", "I could not"). Each bullet is one line about what was added or changed. The notes of all 34 earlier versions were rewritten to this shape. Longer reasoning stays in `PROGRESS.md` and this file.
Alternatives. Detailed notes with limits and compatibility remarks (rejected: they were too long to read in the What's new box).
Cost. Some details that only mattered to a single release (for example, an older version opening a newer drawing read-only) are no longer in the notes. They remain in `PROGRESS.md` and the git history.

## 2026-11-13: A region is named in a field under the canvas toolbar

Decision. The name of a canvas region is typed in a small field that floats under the canvas toolbar while the region is picked with the Loop tool. It adds nothing to the toolbar.
Alternatives. A field inside the toolbar (rejected twice: when shown only on selection the sheet jumped under the pen during the first drag; when it kept its room, the phone toolbar grew to three rows); a name typed on the sheet itself (rejected: more code for the same result).
Cost. While a region is picked, the field covers a strip of the sheet's top left corner; the sheet can be moved to see what is under it.

## 2026-11-13: Settings are in tabs

Decision. Settings has five tabs (Look, Pages, Drawing, Updates, Files). The settings are grouped by what they change, not by when they were added. The box is wide on a computer and the tabs are a row on a phone. It opens on the tab used last.
Alternatives. One long list (the old way; rejected by the owner as messy); a separate screen per group like Windows Settings (rejected: more steps to change two things); a search box (not now; the list is short enough, and it can be added when there are many more settings).
Cost. A setting is one click further away than before. Tests that touch Settings must pick a tab first.
## 2026-11-13: Sync between a person's own devices is one engine, direct first

Decision. Version 0.5 builds one sync engine that works between two devices that are both on, found on the same network the way LocalSend does it, or reached by a typed address. The home server is the same engine as a program with no window that never sleeps, so there is no second sync system. The browser client talks only to a server. This brings the "same person, two devices" part forward from the peer-to-peer work planned for 1.6; sharing with other people stays in 1.6 and 1.7.
Alternatives. A server-only design (rejected by the owner as a first choice: it needs a machine that is always on); building direct sync in 1.6 as first planned (rejected: the owner wants two devices connected in 0.5).
Cost. Android cannot sync while the app is asleep, and some Wi-Fi networks hide devices from each other, so a typed address is needed as a fallback. The Android multicast code can only be compiled by CI and tried on real devices.

## 2026-11-14: Ink over text is printed, not exported

Decision. Ink drawn over the text of a page is part of print and save-as-PDF (as a picture behind each block), and the markdown export carries only the drawing sheet as one picture at the end of the page. Ink over text is not in the markdown export.
Alternatives. One picture per inked block placed under the block in the exported markdown (rejected for now: it would put pictures between the paragraphs of a page that other programs show as plain text, and the ink would no longer move with the words); a full-page picture of text and ink (rejected: the export would no longer be text).
Cost. A person who exports a page loses the ink over the text. The toast after export says so. It can be added later as an option if it is missed.

## 2026-11-14: One find for the whole page, opened with Ctrl+F only

Decision. Finding a word is one feature for the whole page: Ctrl+F opens a find bar that searches the text and the PDFs shown in the page and visits the hits in page order. There is no PDF-only search. It has no button and no entry in the command list; the shortcut is the whole feature. Searching PDF text from the global search stays in 1.12.
Alternatives. A find box in each PDF block (built first, then rejected by the owner: two kinds of search for one page); a find button in the top bar or the View menu (rejected by the owner).
Cost. A phone or tablet without a keyboard has no way to open it. A hit split over two pieces of text in a PDF is not found, and a PDF hit marks the whole piece of text.

## 2026-11-14: Sync answers from the owner

Decision. Sync is on by default with a switch in Settings; nothing syncs until a device is paired. The first sync with a device always shows what it will change and asks. Later syncs run by themselves when a paired device appears while the app is open, with a "Sync now" button as the fallback, and every sync shows what it did (status line and a "Sync activity" list): the program never does anything without feedback. The home server works on the home network and over Tailscale; an open port waits until after the security checks after v1. The server holds several vaults from 0.5.5, each with its own paired devices and keys, so a second person has their own vault.
Alternatives. Off by default (the first plan; the owner chose on); automatic sync only on a button press (rejected by the owner); a single-vault server until 1.7 (rejected: a second person needs a vault now).
Cost and builder's choice. A default-on feature that listens on a network is a risk on other people's Wi-Fi, so the app listens and announces itself only while a device is paired or the pairing screen is open. The owner can change this. Multi-vault moves part of the server work from 1.7 into 0.5.5 (separate folders and keys per vault, no accounts or sharing).

## 2026-11-14: Two small libraries for sync (sha2, getrandom)

Decision. The sync rules use sha2 0.10.9 (SHA-256 of file content, to tell whether two files are the same) and getrandom 0.3.4 (random numbers from the system for the device id). Both are pinned to exact versions and are the licences MIT or Apache-2.0. Both were already in the build as parts of other libraries, so the lock file only gained two lines and no other version changed.
Alternatives. Writing SHA-256 by hand (rejected: a hand-written hash is exactly the kind of code that goes wrong quietly); comparing whole files byte by byte on every sync (rejected: needs both files in one place, which two devices do not have); a weaker source of random numbers (rejected: the id and later the pairing keys must not be guessable).
Cost. Two more names in the dependency list to keep an eye on at each update.

## 2026-11-14: PDF pages are added in the background, same picture quality

Decision. Adding a PDF as pictures runs behind a small progress card (pages done, time left, Stop) instead of a box that blocks the app. The person can keep working or open other pages; the pictures go into the page the import was started from (at the same spot if the page stayed open, otherwise at the end of that page). Only one PDF is added at a time. To speed it up without losing quality, two canvases take turns, so a page is encoded and saved while the next one is painted. Size (1.5 times the paper size) and JPEG quality (0.8) are unchanged.
Alternatives. A lower size or quality setting (rejected by the owner: no loss of quality); painting two pages at once (tried: not faster here, so not kept); doing the whole import in a worker (rejected for now: painting a page needs the screen's own canvas code, and a larger change for an unknown gain).
Cost. The gain is modest: about 10 to 15 percent in a desktop browser test; painting still dominates, so a phone will gain little. The import stops if the app is closed (the pictures made so far stay in the vault, unused). Whether Android keeps it running with the app off screen is not known until tried.

## 2026-11-14: Pairing with a short code, Noise and SPAKE2

Decision. Devices talk over an encrypted connection (Noise XX with 25519 keys) and trust each other by the other's pinned public key. To pair, one device shows a one-time 8-digit code for 2 minutes with 3 tries; the other types it. The code is used with SPAKE2 so it never travels and cannot be tested offline by a listener, and both sides then confirm with a tag over both public keys, so a device in the middle cannot swap keys. The connection port defaults to 47821 and the service listens only while a device is paired or the pairing screen is open.
Alternatives. A QR code (rejected for now: a computer has no camera for a phone's code and the other way round; may be added later); trusting the first device that connects (rejected: anyone on the Wi-Fi could pair); a long code (rejected: hard to type on a phone; the attempt limit makes 8 digits enough on a home network).
Cost. Someone on the same network can try the code: 3 tries in 2 minutes, about a 1 in 33 million chance. The code has to be typed with the address until 0.5.2 finds devices by itself.

## 2026-11-14: Libraries for pairing (snow, spake2, hmac, zeroize, keyring)

Decision. snow 0.10.0 (Noise protocol), spake2 0.4.0 (code-based key agreement), hmac 0.12.1 (confirmation tags), zeroize 1.8.2 (clear key memory) and, on Windows only, keyring 3.6.3 (system credential storage), all pinned to exact versions, used with their own documentation checked (function names compiled against the real crates, not remembered). snow is built with only the pieces needed (25519, ChaCha20-Poly1305, SHA-256, system random numbers). No existing version in the lock file changed.
Alternatives. Writing the handshake by hand (rejected: exactly the code that goes wrong quietly); TLS with certificates (rejected: pinned keys are simpler to reason about than a certificate authority for devices at home); one library for the Windows, Linux and Android key storage (rejected: the Linux one needs system parts that may be missing).
Cost. Five more names in the dependency list to watch at each update.

## 2026-11-14: Where the private key lives (exception to the secure-storage rule)

Decision. On Windows the private key is stored in the system credential storage. On Linux and Android it is stored in a file only the app's user can read (permission 0600), written atomically, inside the app's own data folder, never in a vault, a log or the repository. A key that cannot be read is reported and is never silently replaced.
Alternatives. Linux Secret Service (needs libdbus and a running secret service, which a plain desktop may not have: pairing could silently fail there); Android Keystore (needs Kotlin code, planned in 0.5.4); no key storage at all (not possible).
Cost. This is an exception to "secrets go in the system's secure storage". On Linux and Android, anything that can read the app's private folder can read the key (another program of the same user; on Android only with root). Closed in 0.5.4 for Android; for Linux when a safe way without extra system parts is found.

## 2026-11-14: Pairing is released as 0.5.1

Decision. The owner counts the pairing slice as version 0.5.1 and releases it after 0.5.0, which the owner had already published. The app says 0.5.1 and the 0.5.1 release notes only list what is new since 0.5.0. This replaces the earlier idea of keeping the number at 0.5.0 until all of LAN sync worked.
Alternatives. Holding the number back (rejected by the owner).
Cost. 0.5.1 is a release that pairs devices but does not yet exchange pages; the notes say so.

## 2026-11-15: Finding devices with announcements while pairing

Decision. A device announces itself (name, port, public key) once a second on the local network while its pairing code is showing, and only then. The other device listens for 2.5 seconds when "Find devices" is pressed and lists what it heard; choosing one fills in the address. Notes go to a multicast group (239.255.42.99, port 47822) and to the local broadcast address, because some networks drop one and not the other. A found device gives no trust; the pairing code still decides. Typing the address stays possible. No new libraries (standard UDP sockets).
Alternatives. Always announcing while sync is on (rejected: a device would be visible on every network it joins); mDNS/DNS-SD (rejected for now: needs a library and still needs the Android multicast lock; may come later); a QR code (see the 0.5.1 decision).
Cost. Someone on the same network can see that a device is pairing and its name. Android: receiving notes needs a multicast lock that is not built yet, so a phone may not find other devices until 0.5.4; other devices can still find the phone, and typing works. The real network route was only tried on loopback here.


## 2026-11-17: Wanted features are kept in one file, all after sync, and suggestions are opt-in
Context. The owner went through a list of possible features and decided which to add, skip or leave. Most of them are less important than sync between devices, which is being built now.
Decision. The chosen features are written in `docs/features-to-implement.md` without version numbers, and nothing in it changes the current build. Anything that suggests, shows or collects something on its own (suggested connections between pages, home widgets, the calendar, app lock, statistics) is off until the user switches it on. A toggle heading is saved as a normal markdown heading followed by an invisible `<!-- toggle -->` marker, so other programs show a normal heading; `#>` is only a typing shortcut and is never written. There is no central server in any mode.
Alternatives. Giving every item a version now (rejected: it would plan work in order of a list, not of importance). Saving a toggle heading with `#>` in the file (rejected: it is not markdown, and other programs would show it wrongly).
Cost. The file is a wish list, so the order has to be chosen again when sync is done. The `<!-- toggle -->` marker is visible in a text editor and has to be kept when a heading is edited or moved.

## 2026-11-17: The browser client leaves 0.5, and 25 extra features are added to 0.5.3 to 0.5.6
Context. The owner wanted more in each remaining 0.5 release and did not want the browser client in 0.5. 0.5.0 to 0.5.2 were already built.
Decision. The browser client moves to a later release with no number. The hardening and release slice becomes 0.5.6. 25 extras (6, 6, 6 and 7) are added to 0.5.3, 0.5.4, 0.5.5 and 0.5.6, each in the release whose theme it fits; the list and the reasons are in `docs/v0.5-plan.md`. The sync part of a release is built and tried first, and its extras come after. If the sync part is not solid, its extras move to the next release.
Alternatives. Keeping the browser client in 0.5 (rejected by the owner). Adding the extras to 0.5.0 to 0.5.2 (not possible, they are built). Giving the extras their own release (rejected by the owner, who wanted them inside the 0.5 releases).
Cost. Each 0.5 release is bigger and the v0.5 release, which waits for sync to work perfectly, may come later. The extras are the first things to move if the sync part needs more time.

## 2026-11-17: How the sync decides, and who announces

Context. 0.5.3 is the first version where notes leave the device.
Decision. (1) The first sync with a device only shows a plan and waits for a yes; automatic sync never does a first sync. (2) Each side keeps a "last time both sides matched" list per device in `.scalenote/sync-base-<start of the device key>.txt` inside the folder; a missing or damaged list means a first sync, which never deletes. (3) Every change is applied only if the file still has the hash that was seen (compare-and-set); otherwise it waits for the next sync. (4) If both sides changed a page, the newer keeps its name and the older is saved on both sides as a copy named after the device that lost; the settings file `.scalenote/folder-icons.json` takes the newer one and is never deleted. (5) Deletes go to the other device's trash. (6) Files over 64 MiB are reported, not moved. (7) A paired device now announces itself while sync is on and not paused. This replaces the 2026-11-15 rule that announcements only happen while a pairing code shows; it is needed so a paired device can be found for automatic sync. Pause switches it off. (8) Changes by other programs are noticed by polling a signature of file names, sizes and times every 4 seconds, acting after two equal readings.
Alternatives. Announcing only while pairing (then no automatic sync); keeping the base list outside the folder (it would be lost with the folder); file system watchers (differ per system, polling is simpler and is the same everywhere).
Cost. Paired devices are visible by name on the local network while sync is on. The base list is a visible hidden file in the folder. Every sync hashes the whole folder. Polling uses a little power.

## 2026-11-17: Android sync support, Wi-Fi only in the service, and Back through the browser history

Context. 0.5.4 makes the phone a full sync device and adds six extras.
Decision. (1) The Android app holds a multicast lock only while it is on screen; the page can ask one yes/no question about the network (Wi-Fi or wired). (2) "Sync only on Wi-Fi" is a setting per paired device, kept in the app settings and sent to the sync service, which refuses the sync (by hand and automatic) while the system is off Wi-Fi. Where the system cannot say (computers, browsers), it counts as Wi-Fi and the setting is not shown. (3) Pages the person opens are put in the browser's own history with a position number, so the Android back gesture, the Back button and the Forward button agree; the app is left only from the first page. (4) The page open last is saved in the settings and reopened at start (on unless turned off). (5) Reset to defaults changes only look, page, drawing, update and start settings.
Alternatives. Keeping the multicast lock for the whole life of the app (rejected: battery). Checking Wi-Fi only in the page (rejected: the automatic sync runs in the core). Own Back stack and an Android back handler written in Kotlin (rejected: more native code that cannot be tried here).
Cost. Android parts are untried on a device. The Wi-Fi only list is kept in the settings and re-sent at each start.

## 2026-11-18: Theme cards and a phone Settings list in the 0.5.4 re-release

Context. The True black theme was in a drop-down and the owner did not find it.
Decision. (1) A mode switch (Auto, Light, Dark) and one card per theme in a Light and a Dark list; each kind remembers its own chosen card (`lightTheme`, `darkTheme`), and a fixed theme stays in `theme`. (2) Swatches reuse the theme blocks in `themes.css` through `data-card`, so colours exist once. (3) On a phone, Settings is a full-screen list and each group opens as a page with Back. (4) Custom themes, favourites, theme codes and a contrast check stay in the later list.
Alternatives. A separate list of swatch colours in the script (rejected: two copies drift apart). Keeping the drop-down and only adding a label (rejected: still hidden).
Cost. Old saved settings have no `lightTheme`/`darkTheme`; they get the defaults and a saved fixed theme sets its own kind. The 0.5.4 version number is reused, so the owner re-tags it.

Addendum 2026-11-18. A True white theme (`white`, pure #ffffff page) was added to the same release, and the cards are ordered so matching colours line up in columns (Sage over Forest, Lavender over Dusk) with the two true themes last. The order is the key order of `THEME_KIND` in `web/appearance.js`.

## 2026-11-18: Home server: one service per vault, a pairing request file, a plain config

Context. 0.5.5 puts the sync engine in a program with no window that holds several vaults, and a device paired with one vault must not reach another.
Decision. (1) Each vault runs its own sync service: its own port, device key and trust list, in its own folder inside a private data folder. Nothing in the sync engine had to change except an exact-port constructor. (2) Pairing is asked for with `scalenote-server pair` through a request file in the private data folder; the running server answers with a mode-600 code file and removes it when pairing closes, so there is no control socket to secure. (3) The config is a small `key = value` file with `[vault name]` sections, read by hand-written code (no new library). (4) The server refuses to start if its data folder can be read by others.
Alternatives. One port for all vaults with a vault name sent at pairing (rejected: more protocol to get wrong, and one trust list could cover two vaults). A control socket for pairing (rejected: one more thing to protect). TOML or YAML (rejected: a new dependency for ten lines of settings).
Cost. Each vault needs its own port to open or forward, and a phone holding two vaults pairs twice. The server stops on a kill signal without a goodbye; notes stay safe because writes are atomic.

## 2026-11-18: The 0.5.5 extras: backups beside the vault, colours in the settings, a tray that is off until chosen

Context. The six extras of 0.5.5 touch where data is kept and what keeps running.
Decision. (1) A backup is an ordinary folder copy next to the vault (`<name> backups/<time>`), never packed, never changed after it is made; restoring never deletes and keeps every replaced file under `.scalenote/before-restore/<time>/`; only a name from the list is accepted. Not on Android, like the Obsidian copy. (2) The colour of a folder (a whole notes folder, not a sub-folder) is kept in the app settings beside the recent list, not in the vault, because it describes this computer's list of folders. (3) The tray exists only while switched on; closing the window then hides it, and the page is saved when the window is hidden. "Open at login" uses `tauri-plugin-autostart` 2.7.0 (pinned) and the switch always shows what the computer's own list says. The window's scripts are not given the plugin's permissions; only our own commands use it.
Alternatives. A zip file for backups (rejected: not openable by every program, and a damaged zip loses everything). Colours inside the vault (rejected: they would sync to other devices that have the same folder in another place). Writing our own login-list code per system (rejected: more untested code). Starting hidden at sign-in (not done: needs a start argument and a rule for when the tray is on; later).
Cost. A backup doubles the disk space used until the person deletes old ones (nothing deletes them automatically). The tray and login code cannot be built on every machine, so only the build service compiles it, and it has not been tried on a real computer.

Addendum 2026-11-18 (review). The server only answers syncs and never starts one. Only the device that starts a sync saves the history that automatic syncing needs, so a server timer could never start a sync, and devices start every sync anyway. Saving the history on the answering side would need the other device to send its list, a protocol change that is not worth it for now. Pairings are not yet tied to a local folder, so one device must not be paired with two server vaults; tying them is planned for 0.5.6.

Addendum 2026-11-18 (themes). In Auto the theme attribute is now always set from the system's light or dark setting. Leaving it off for Auto with Light and Dark made the page use the older built-in colours in style.css, which are nearly white, so Light looked like True white. Those built-in colours now equal the Light and Dark cards, so the moment before the settings are read looks the same too.

## 2026-11-18: Words of imported PDF pages are kept beside each picture; a PDF in a page keeps a width

Context. PDF pages added as pictures could not be found with Ctrl+F, and a PDF in a page could only be made taller, not narrower.
Decision. (1) While a PDF is added as pictures, the words of each page and where they sit are read once and written to `<picture>.text.json` next to the picture (format 1: `{ "format": 1, "items": [[text, x, y, w, h]] }`, positions as parts of the picture's size). The note is not changed, so Obsidian sees the same picture link; the file syncs like any other. Find marks hits as boxes on the picture, sized by measured letter widths. (2) Picture descriptions are searched too; they are drawn behind the description box because an input box cannot hold marks. (3) A PDF in a page keeps a width written Obsidian-style after its name (`![name|600](file.pdf)`), like pictures. This replaces the earlier rule that a PDF has no size: a name that already ended in `|300` now becomes a width of 300 (it is written back the same). (4) Find in a PDF marks only the found letters.
Alternatives. Keeping the whole PDF beside the pictures and reading its words at search time (rejected: doubles the space used). Putting the words in the note, for example in a comment (rejected: changes the file Obsidian shows and makes notes huge). Running text recognition on the pictures (rejected: large, slow, and the PDF already has its words).
Cost. PDFs added as pictures before this change are not searchable until added again. The box over a word is close but not exact, because the letter widths of the PDF's own font are not known.

## 2026-11-18: Text and spacing follow the screen's width

Context. On a phone the app looked too big next to other phone apps.
Decision. The page's base text size is the chosen Text size times a screen scale set in CSS by the screen's width in CSS pixels (which already allows for how dense the pixels are): 1 above 480, 0.875 at 480 or less, 0.8125 at 360 or less. The spacing steps shrink at 480 too. Touch targets keep at least 40 pixels. Because it is CSS, it changes by itself when the phone is turned or the window resized.
Alternatives. A separate Text size default for phones (rejected: the setting would mean different things on each device). Reading the phone's own font setting (rejected: the WebView does not reliably report it).
Cost. Phone text is a little smaller for everyone; people who want it bigger use Text size.

## 2026-11-18: The app lock keeps people out of the app; it does not encrypt

Context. 0.5.6 adds an optional lock (19). The pages are plain files by design, so they cannot be both locked and readable by Obsidian and other programs.
Decision. (1) The lock is a gate in the app: a PIN (4 to 12 digits) or passcode (6 to 64 characters), never stored; a salted PBKDF2-SHA256 hash (300,000 rounds, `pbkdf2` 0.12.2) is kept in a private file in the app's own folder. (2) While locked, Rust refuses every command that reads or writes pages, so it is more than a screen over the window. (3) After 5 wrong tries each try waits longer (30 seconds, doubling, at most 15 minutes), kept in the file. (4) It closes again after a chosen time without typing, tapping or clicking (or as soon as the app is left); the open page is saved first. (5) On Android a fingerprint or face can unlock, through `tauri-plugin-biometric` 2.5.0 called from Rust only. (6) A damaged lock file counts as no lock, and there is no "forgot PIN" way in: the settings say so before the lock is turned on.
Alternatives. Encrypting the vault (rejected: pages would no longer be plain files, and sync, Obsidian and backups would all need the key). Keeping the hash in the system's secure storage (not now: it is only on Windows in this app; a private file is used for the sync key elsewhere too). A recovery code (rejected for now: one more secret to keep, and the files can be read anyway by whoever has the device unlocked).
Cost. Whoever can read the app's private folder or the vault folder can read the pages without the lock. Forgetting the PIN on Android means the pages in the app cannot be opened there; synced or backed-up copies are the way back.

## 2026-11-18: Zoom is the window's own on computers and the text size on Android

Context. (22) asks for Ctrl +, Ctrl − and Ctrl 0 from 80% to 200%.
Decision. On a computer the window itself zooms (Tauri's `set_zoom`), so drawings, pictures and pointer positions all scale together. Android's window cannot zoom, so there the text and everything sized by it grow (a `--zoom` factor in the root text size). The zoom is kept in the settings and is separate from Text size. The compact layout by window width is the screen scale added earlier for phones.
Alternatives. CSS `zoom` everywhere (rejected: drawing positions are measured in different ways by different web views). Only Text size (rejected: icons, pictures and spacing would not grow).
Cost. On Android, 200% makes text bigger but not every picture.

## 2026-11-18: Drawing surfaces cancel touch events themselves

Context. On Linux two fingers on the drawing zoomed the whole window and a finger scrolled the page. The surfaces already had `touch-action: none`, which the Chromium web views (Windows, Android) obey and the Linux one (WebKitGTK) does not: it runs its own gestures for any touch the page did not cancel.
Decision. The canvas sheet always, and the draw-over-text layer while it is on, cancel `touchstart` and `touchmove` (`web/touchhold.js`). The drawing code keeps using pointer events, which arrive before the touch events and are not affected. The text itself never cancels touches, so a finger scrolls a page as usual.
Alternatives. A setting in the Linux web view to turn its gestures off (none exists that a Tauri app can set). Handling touch events instead of pointer events (rejected: two input paths to keep in step).
Cost. Inside the drawing, the system's own long-press and scrolling never happen; the drawing code already does panning and zooming itself.

## 2026-11-19: Each paired device belongs to one notes folder

Context. Pairing was between devices, and a sync used whatever notes folder was open. A phone paired with two vaults on a home server could copy one folder's pages into the other (found in the 0.5.5 review).
Decision. Each paired device is tied to one folder on this device, kept in `sync-folders.txt` in the app's own folder (never synced): the folder open at pairing, or for a pairing made earlier the folder of its next finished sync. A sync in another folder is refused before anything is read, on whichever side notices; the answering side says why (`other-folder`), older apps just see a refusal. A pairing can be moved to the open folder on purpose; its first sync there then shows what it would do and waits for a yes. A damaged folder list counts as empty, so pairings fall back to being tied at their next sync rather than stopping sync.
Alternatives. One pairing per folder with its own key (rejected: a new key per folder means pairing again for every folder). Asking which folder at every sync (rejected: automatic sync cannot ask).
Cost. A device used with two folders on this device needs pairing once per folder (as the guide says), or moving the pairing between them.

## 2026-11-19: Manual sync and pairing are closed while the app lock is on

Context. The 0.5 security check found that pairing, comparing, syncing by hand and changing paired devices still answered while the lock was closed. Starting a pairing there would let someone pair their own device and receive the pages.
Decision. Those commands refuse while locked, like every command that reads or writes pages. Automatic sync keeps running inside Rust, so pages stay in step while the screen is locked.
Cost. None noticed: the interface never calls them while the lock screen shows.

## 2026-11-19: The Fedora install check moves to v0.8

Context. (25) planned a CI job installing the `.rpm` in a Fedora container. Fedora can already install the `.rpm`, and the AppImage works too.
Decision. Moved to v0.8, as first wished on 2026-11-11. Until then one person installing the `.rpm` at the 0.5 release is the check.

## 2026-11-19: Full release notes on GitHub, a short What's new in the app

Context. The 0.5.6 What's new box was a wall of text on a phone. The GitHub release page should keep the full detail, and someone who downloaded from that page has already read it.
Decision. `docs/release-notes/<version>.md` holds both. The visible part is the full notes for every system, pasted into the GitHub release as before. At the end, inside an HTML comment starting with `<!-- In the app`, comes the short list: every line one change in a few words, one short sentence at most, under "New" and "Fixed". GitHub does not show comments (`appNotes` in `web/whatsnew.js`). The app shows the short list with a button to the full notes on GitHub, except on a computer right after an update made with the app's own Download button (and in the update notice's Details before downloading), where it shows the full notes. A phone always gets the short list.
Each system sees only its own lines: a line can start with "Android:", "Windows:", "Linux:" or "Computers:" (every system but Android), or a pair such as "Linux and Windows:". The app leaves out lines for other systems, takes the word off the rest and drops a heading left empty (`notesFor`). Lines without a word are for everyone. On GitHub the words stay, so the page says which system each line is about.
Cost. Two lists to write per version. Versions up to 0.5.6 show the whole GitHub text in their update notice, comment included.

## 2026-11-19: Open windows are steps of the back gesture

Context. On Android the back gesture walks the browser history. Settings and other windows added no entry, so back from inside Settings left the app.
Decision. An open window (and, on a phone, an open Settings group) adds one history entry (`web/backlayers.js`). Back takes the top one away; closing a window another way takes its entry back, and page entries wait for that. The first-run screens and the lock screen are left out: they need an answer.
Cost. One more module touching history; the page Back and Forward wait a moment after a window closes.

## 2026-11-19: The computer app updates itself with Tauri's signed updater

Context. Download in the computer app only opened the installer in the browser. The owner wants the app to know how it was installed and install the same kind of file itself.
Decision. Tauri's updater plugin (`tauri-plugin-updater` =2.14.1), used from Rust only (`src/selfupdate.rs`). The kind of install is read from the program (Tauri writes it in when packing: msi, nsis, deb, rpm, AppImage). Each release gets `latest.json` with one entry per kind (`scripts/latest-json.mjs`) and no entry without a kind, so a portable copy or a hand-made build is never given an installer by guess; those keep the browser route. Every file is signed in CI with a private key held as a GitHub secret and checked against the public key in `tauri.conf.json` (the owner chose signed updates over trusting the download alone). On Linux a .deb or .rpm is installed with pkexec; the app restarts afterwards. Windows installers close the app and start it again themselves.
The key pair was made for the owner outside the repository; only the public half is in the code, and the private key and its password exist only as GitHub secrets and in the owner's own safe copy (he asked that they never appear in the code).
Cost. A key that must not be lost (`docs/update-signing.md`). Only versions built with the public key in place can update themselves, so the first in-app update is from the re-released 0.5.6 to the next version. The Rust side is only compiled by CI and not tried on a real computer.

## 2026-11-20: Pen ink keeps its size next to the text

Context. Ink over text was stored as fractions of its block's width and height. The same paragraph is wider and shorter on a computer than on a tablet, so handwriting was stretched sideways and squashed.
Decision. New ink also stores its block's width, height and text size when drawn, and is drawn at the same distance from the block's top left corner, scaled only when the text size changes (a font size or zoom on a phone). Text does not grow with a wider page, so ink does not either. Old ink is drawn as before.
Cost. Where text wraps differently, ink cannot stay on every word; it did not before either, but it was stretched as well. Older app versions ignore the new field and drop it when they change that drawing.

## 2026-11-20: Measure the phone's PDF import before changing it

Context. Adding a PDF as pictures is instant on a computer and about 2 seconds a page on the phone. The same code runs on both, so the slow step could be painting, JPEG, saving across to Rust, or reading the words.
Decision. Time each step and write it to the log, and add "Copy the app's log" to About so the owner can send it from the phone. Change the import once the numbers are in.
Cost. One more round before it is faster.
Result (same day). The phone's log showed the JPEG step taking about 5 seconds a page (0.2 s for 8 pages on a laptop); everything else was fast. Pages are now made with `toDataURL` instead of `toBlob`, see PROGRESS.md.

## 2026-11-20: Sync over Tailscale finds the address by itself

Context. Sync works on home Wi-Fi but not on school and public networks that keep devices apart and drop the discovery messages. ScaleNote has no central server, so the plan names Tailscale (or a typed address) for this.
Decision. Each device detects its own Tailscale address (100.64.0.0/10 on Tailscale's connection, not any 100.64 address, because mobile networks use that range too) and sends it in the greeting after each sync. The other device keeps it per paired device and tries it when the device is not found on the network, so devices that synced once at home keep syncing on a network that keeps devices apart, with nothing typed. The address is shown in Settings, Sync and with the pairing code, so pairing from elsewhere is possible by typing it. A kept address is only accepted from a paired device and only in the Tailscale range; the connection is the same encrypted, key-checked channel as at home.
Cost. One more small file of addresses. The greeting now has extra words after the version; 0.5.6 reads the whole text as the version, finds it invalid and shows no version for a 0.5.7 device until it is updated.

## 2026-11-20: Cover, "Linked from" and the view are per page

Context. The owner wants no global switch for covers or "Linked from", and each page to open as it was left.
Decision. A cover is content and stays in the page's properties, as before; it is added or removed from the page's View menu or its right-click menu. "Linked from" and the view are ways of looking at a page, so they are kept per page in this device's settings (`pageViews`), not in the file and not synced. "Linked from" is off for a page until switched on there (the owner had it off everywhere). Only a view chosen by hand is remembered; "Open pages in" stays the default for pages never opened.
Cost. Another device does not know how a page was left here. Up to 1000 pages are remembered; the oldest are dropped.

## 2026-11-20: Settings show only text needed to use them

Context. The owner found the Sync tab too long, with the paired devices lost between explanations.
Decision. A settings tab is controls first, with a hint only where a control needs one. Explanations of how things work go to the Privacy tab (sync, security, network) or the docs. On Sync the paired devices come first, as cards.

## 2026-11-23: The canvas can have an edge at the top and the left

Context. A tester wants the canvas to work like a page in OneNote: an edge at the top and the left, endless to the right and down, so the ruled paper's margin line stays at the left.
Decision. A device setting under Drawing, off by default: the canvas view is kept from moving past the sheet's corner. The edge moves out to anything already drawn beyond it, so switching it on never hides drawings. The drawing file does not change.
Cost. One setting more.


## 2026-11-24: 0.6 is for every device, not only Android

Context. The spec named 0.6 "Android and offline selection". The owner pointed out that a laptop goes on the road too, and that the storage page and the share target are just as useful on a computer.
Decision. Offline choices per item, the storage page, sharing into ScaleNote and quick capture come to Windows, Linux and Android in 0.6. On a computer everything stays offline unless switched off, so nothing changes for someone who never opens the setting. Sharing into the app uses each system's own route: the share menu on Android, "Send to" and "Open with" on Windows, "Open with" and drag and drop on Linux. Partial sync is built first (0.6.0), because a file a device leaves out by choice must never be taken for a deleted file. Plan: `docs/v0.6-plan.md`.
Cost. Partial sync touches every sync, so it needs its own release and many tests before any screen is built. Windows' own share window is left out: it needs an MSIX-installed app.

## 2026-11-24: How a device keeps only part of the vault

Context. 0.6.0 lets a device leave folders or pages out on purpose. The sync read a file that disappeared since the last sync as deleted, and only the device that starts a sync keeps the list of what both had.
Decision. Each device sends its choices with its file list. A file is left out of a sync when the device does not have it now, did not have it at the last sync, and does not keep it; that rule runs for both sides on whichever device plans the sync. "Free up space" only removes a file a paired device had in the same version, takes it out of this device's saved lists, and lists it as removed; removed files are sent as left out until they are back, which also protects the saved lists of the other devices, including apps before 0.6. The choices live in `.scalenote/offline.txt` of the vault on that device and are never synced. A folder or page with files not here cannot be renamed, moved or deleted on that device.
Cost. A small extra section in the file list. Apps before 0.6 can still send a device files it does not keep, so every device should be on 0.6 before choices are made. A page the person deletes while it is here but no longer kept is not passed on (it looks the same as one freed).

## 2026-11-25: Sync over a hotspot or cable, not Bluetooth

Context. The owner wants to sync two devices that are close together without shared Wi-Fi or internet (school networks, travel, no connection).
Decision. A hotspot (from the phone or the laptop), USB tethering or a cable makes a local network, and sync already works on any local network. 0.6.1 makes sure the device that makes the hotspot announces itself on it, and lets "Wi-Fi only" allow such networks. Bluetooth is not built: real speeds of a few hundred KB per second, and separate native code with its own pairing for Android, Windows and Linux, for something a hotspot or cable already does at full speed. Wi-Fi Direct is not built either: realistic only between two Android devices.
Cost. The person turns on a hotspot or plugs in a cable; nothing is automatic. The discovery note is sent once more per local network each second.

## 2026-11-25: PDFs: warn instead of refuse

Context. "Pages as images" refused PDFs over 100 pages and every PDF over 25 MB. Both were safety guesses from when a page took about 5 seconds on a phone.
Decision. No page limit: a long PDF (over 100 pages or over 100 MB of pictures) is asked about first, with the guessed space. The file limit goes to 64 MB, with a size line above 25 MB. 64 MB stays a hard limit because it is the largest file sync sends (a bigger PDF would never reach the other devices) and because the whole file travels to the interface as one text. Going past it means sending files in parts, in sync and in the interface.
Cost. A very long PDF as pictures can fill a phone; the question says how much before anything is made.

## 2026-11-25: Offline choices in the app; sharing with other people next

Context. 0.6.3 adds the screens for 0.6.0's partial sync. The owner asked for sharing with other people's accounts before 0.6.5.
Decision. Every device keeps everything until a choice is made. Choices are made per folder or page from its menu (Available offline), and for the whole folder in Settings, Files. Pages not here stay listed with a cloud icon and are brought on opening. Sharing with other people becomes 0.6.4: shared pages land in "Shared with me/<name>/" and must be accepted first (both decided by the owner); storage and search move to 0.6.5, sharing into ScaleNote to 0.6.6 and hardening to 0.6.7.
Cost. Sharing needs automatic joining of edits (word by word against the last shared version), which sync does not have yet: today a page changed on two devices is kept twice.

## 2026-11-25: Accounts without a server, and the shares list only for apps that know it

Context. Sharing (0.6.4) is with a person, on all their devices, with no server.
Decision. An account is a name and a random id kept on the person's own devices (`account.txt` in the app's folder), passed between paired devices in their greeting. Being findable by people nearby is off until switched on and needs a name. The list of shares lives in the notes folder (`.scalenote/shares.json`) so all of a person's devices share it, merged share by share like the folder colours. Apps before 0.6.4 refuse a file list that has a file they do not know, so a device only lists the shares file to a device whose greeting says `shares=1`.
Cost. The first sync after pairing two 0.6.4 devices leaves the shares list out; it follows on the next sync, about 30 seconds later. Two people with the same name are told apart only by the id, so the screens must show where a name was heard.

## 2026-11-25: How a share is synced

Context. A shared folder sits in different places in two people's notes, and the other person's devices must never see or change anything else.
Decision. A share is synced under its own names: `s/…` for the shared folder or page (a page with its drawing and conflict copies only) and `a/…` for the pictures and PDFs its pages link to. Each device maps those names to its own places and refuses every other name. A share connection names the share first; the answering device checks the caller's key is in that active share. Both sides keep what they have alike per device and per share, so edits are joined whoever starts. The share of the open page syncs every 5 seconds, a change here at the next round, other shares every 30 seconds. Everyone in a share edits; only the person who shared it adds people or stops it. Stopping or leaving tells the other side and never removes a copy.
Cost. Sharing only works on the same network for now (devices are found by their discovery notes, not over Tailscale). A device a person pairs after accepting gets the shared pages through their other devices, not directly from the other person.

## 2026-11-25: Storage counts sizes only; search asks own devices only

Context. 0.6.5 adds a Storage page and search over pages that are not on this device.
Decision. The Storage count reads file sizes only (no hashing), so it opens quickly; pictures and PDFs count towards the folder of the first page that shows them. Free up space keeps its 0.6.0 rules, and only the saved lists of syncs with one's own devices count as "another device has it" (lists of share syncs with other people never do). Pages not here are found by title from the list of what other devices have. Their text can be searched by asking one's own paired devices (a new request, refused for anyone else), answered within 4 seconds in one message of at most 48 KB.
Cost. The count is an estimate of what freeing does ("up to"), since only freeing checks which files another device has in exactly this version.

## 2026-11-26: One road in for shared things; Open with never takes over a file type

Context. 0.6.6 lets things come in from other apps, the file manager, the clipboard and shortcuts, on three systems.
Decision. Everything that arrives waits in a short list in Rust (it can come while there is no window) and is checked and written by one function in the core, whatever road it came by. One box asks where it goes: a new page in the inbox folder (Settings, Files; Inbox by default) or the end of the open page. On computers a second start of the program hands its files over and ends (official single-instance plugin), so one notes folder is never written by two programs. On Windows, "Open with" is added through `OpenWithProgids` in both installers, not through Tauri's file associations, because those make ScaleNote the default program. On Android, files are copied by the app into its own cache folder, and Rust takes files only from there.
Cost. Two new pinned dependencies (single-instance, global-shortcut), computers only. The installer additions can only be checked on Windows itself.

## 2026-11-26: Ink over the text is reloaded on its own, and blocks the editor draws are fingerprinted by their file

Context. Ink drawn over the text on one device did not show on the other after a sync, while canvas drawings did. Two causes: the open page was only reloaded when its text changed, and the ink sits in the drawing file; and ink beside a PDF was tied to a fingerprint made of what the PDF block showed (page count, the words of the pages drawn near the screen), which differs between devices and moments.
Decision. After an outside change the open page's drawing file is checked too, and its ink is read again when its version changed, unless ink is being drawn or saved (then the save notices the change, as for the canvas). Blocks the editor draws itself (PDF, canvas region) give a fixed fingerprint, their file or id, in `data-ink-text`. Ink saved with an older fingerprint is still found on a fixed block of the same kind at the same place.
Cost. Old ink beside a PDF that has since moved to another place in the page is not found until it is drawn again. Pictures keep their fingerprint as it was (it never changed), so their ink is untouched.

## 2026-11-26: Folders are synced; a folder is only removed when it is empty

Context. Sync listed files only, so a new empty folder never reached the other device, and a folder moved or deleted on one device stayed behind, empty, on the other.
Decision. Each device lists every visible folder next to its files (`/folders` and `/folder <path>` lines in the listing, which older apps skip). Folders are compared like files against what both had last time (`.scalenote/sync-folders-<device>.txt`, plus every folder that held a file both had). A folder on one side only is made on the other side when it is new, or removed on this side when the other side removed it. Removing only happens when the folder is empty after the files of that sync have moved, so a folder never takes a page with it. A folder is not made on a device that keeps nothing in it (Available offline). With an app that sends no folder list, folders are left alone. Only between one's own devices; shares are unchanged. A new request (`0x36`, make or remove) is only sent to devices that listed folders, and its path is checked like every other path from the network (safe names, no links).
Cost. Empty folders left behind by an earlier version cannot be told apart from new ones, so the first sync may copy them to the other device; deleting them once removes them everywhere.

## 2026-11-26: The two sync fixes found in 0.6.6 are released as 0.6.7, hardening moves to 0.6.8

Context. 0.6.6 was already tagged and published when the ink and folder sync fixes were merged.
Decision. A published version is never rebuilt under the same number: the updater compares numbers, so devices on 0.6.6 would never be offered a rebuilt 0.6.6, and a bug report naming 0.6.6 must point to one build. The fixes are 0.6.7; the hardening and release of the 0.6 line becomes 0.6.8; 0.7.0 (animations) follows it.

## 2026-11-26: Sync now waits for a running sync; a sync from another device waits a little

Context. With three devices that each sync every half minute, a sync is often running. Sync now, Compare and an incoming sync gave up at once, so the button said "busy" nearly every time and other devices logged syncs that "did not finish".
Decision. Sync now and Compare wait up to 60 seconds (the button says it is syncing meanwhile). A sync started by another device waits up to 5 seconds before it says busy: if two devices start a sync with each other at the same moment, each holds its own session and waits for the other, so the wait must stay short. The automatic round does not wait; it tries again a few seconds later.
Cost. A Sync now click can take up to a minute before it starts.

## 2026-11-26: Pen buttons that send Page Down and Page Up get a job only while drawing

Context. Some tablet pens have no usual side-button signal. Their buttons send Page Down and Page Up when tapped away from the screen; held on the screen, the tablet's system keeps them for its own shortcuts, and no setting there changes that.
Decision. Two settings under Drawing, one per key: does nothing (the default), switches to the eraser and back, undoes, or redoes. They act only while drawing (the canvas, or the pen out over the text), never in a dialog or a text field, and never with Ctrl, Alt, Shift or Meta held, so a real keyboard keeps its Page Up and Page Down. The settings are named by key, not by pen, because which button sends which key differs between pens; the Pen test shows it.
Alternatives. A system-wide remapping app (works in other apps too, but taps fixed spots on the screen and is outside this app). Off by default rather than on: a keyboard's Page Down while drawing would otherwise suddenly erase.

## 2026-11-26: On a dark page, pen colours too dark to see are drawn lighter

Context. The pen palette was the same in light and dark ("ink" alone follows the theme). Writing in charcoal on a light page nearly vanished when the page turned dark on another device.
Decision. When a pen colour has a contrast below 3 (WCAG's level for graphics) against a dark page, it is mixed with white just until it reaches 3. Only drawing changes; the stored colour name stays. On light pages nothing changes, so the faint colours there (silver, yellow) stay faint on purpose. The owner was asked whether to change only charcoal and grey or to use a general rule and did not answer before asking for 0.6.8 to be finished; this takes the general rule, limited to dark pages, because navy and indigo vanished too.
Alternatives. Only charcoal and grey get a dark-theme shade (simpler, but navy and indigo stay hard to see). The rule on light pages too (would darken silver and yellow, which are meant to be light).

## 2026-11-26: "Available offline" is called "Keep on this device"

Context. All notes are local files, so "available offline" suggested a cloud that ScaleNote does not have and confused the owner.
Decision. The menu item and the box are called "Keep on this device"; they choose what this device keeps a copy of.

## 2026-11-26: Introducing paired devices to each other is not in 0.6

Context. With a computer, a tablet and a phone, the tablet and phone each paired with the computer did not know each other. Each pairing is between two devices by design.
Decision. Not built in a hardening release. The setup guide explains that the computer carries changes between them and how to pair them directly. An offer to introduce two devices that one device already trusts (confirmed on both) can be planned for 0.7 or later if the owner wants it.

## 2026-11-27: Both devices keep the sync list, sent by the device that started the sync
Context. Only the device that started a sync saved the list of what both had. A device that only answered (a phone, when the laptop always started) saw renames as new pages, edits as clashes, and a "first sync" when it started one itself.
Decision. At the end of a sync between one's own devices the starting device sends the list and the folders both have (`KIND_BASE`, the same request share syncs use). The answering device keeps only the files that are exactly so on its side, so a list from the network can never make it think a file it changed is unchanged. Only sent to devices that say `base=1` in their greeting; older apps end a sync on a request they do not know.
Alternatives. Each side working out the list itself from the other's listing at the end: the answering side never sees the caller's final listing, so it would need an extra listing request in the other direction, which is more traffic for the same result.
Cost. One more message per sync. Undoing it means removing the greeting part; older lists stay valid.

## 2026-11-27: Animations are kept in the page's drawing file, and edited as one layer at a time
Context. 0.7.0 adds animations: a box with steps, shown in the text as steps, a video or a loop (plan: `docs/v0.7.0-animation.md`).
Decision. An animation is a list in the page's own drawing file (format 7), with its items relative to the box, so it syncs, keeps history and goes to the trash with its page. The block in the text only holds the id and how to show it (`show`, `fps`), so the same animation can be shown in two ways. While an animation is edited, the canvas tools work on one list: the current step or the background, on the sheet; each change is written back and kept for Undo as a picture of the whole animation, so drawing and step actions undo in one order.
Changed from the plan: drawing outside the box while editing goes into the step, not onto the page. Sending it to the page would mean editing two drawings at once with two undo histories; Done gives the page back in one tap.
Alternatives. A separate file per animation: one more kind of file to sync, move and trash. Storing items on the sheet instead of relative to the box: moving the box would mean moving every item of every step.
Cost. A page with an animation cannot be changed by an app before 0.7.0 (shown read-only); the release notes say to update every device first.


## 2026-11-28: Painting skips work by comparing what it was painted from, and keeps the page as a picture under a line
Context. With a 10-step animation on the page, drawing became unusable: every pen move painted every step of the animation in the text again, copied every animation item, and painted the whole page again under the line.
Decision. An animation block remembers what it was last painted from (the step lists, the box, the paper, the theme, the width) and paints again only when one of them changed. This relies on step lists never being changed in place, which the editing code already keeps to (a change makes new lists). The canvas keeps a picture of the page while a line or shape is drawn and paints only the line on it; items off the screen or outside a block's region are not painted.
Alternatives. Painting in a background thread (OffscreenCanvas in a worker): a much bigger change, and not available the same way on every platform. Throttling repaints to a few a second: the text would lag behind the pen, which the owner asked not to happen.
Cost. If some future code changes a step's items in place, the block in the text would keep showing the old picture until something else changes. To undo, drop the comparison in `paint()` in `animblock.js` and the `state.under` picture in `canvasview.js`.

## 2026-11-28: The Android app is a release build, signed with the earlier test key
Context. The APK was a debug build: about 164 MB, and the Rust code in it was not optimised. The owner asked for a smaller install and no debug build.
Decision. The Android job builds a release APK for arm64 and signs it with the test key the debug builds already used (a GitHub secret). The owner chose this so the new build installs over the installed app, keeping settings and pairing. All release builds use `lto = true`, `codegen-units = 1` and `strip = true`, with speed optimisation kept at the default (not optimised for size), because sync, search and PDFs do heavy work.
Alternatives. A new release key: needed for the Play Store (which refuses debug keys), but every device would have to uninstall once and pair again. Keeping the debug build: it gives developer tools over USB, which have not been needed so far.
Cost. The key is only as safe as the secret file; its passwords are the standard debug ones. Publishing on the Play Store later needs a new key and one uninstall per device. Builds take a few minutes longer, still shorter than the tests that run beside them. To look inside the app again, build a single debug APK by hand or turn on Tauri's devtools feature.

## 2026-11-28: The schedule up to 1.0.0, with the 3DS app before it
Context. After 0.7.0 nothing had a version until 1.0.0. The owner wants at least four things in each .0 version before 1.0.0, and the 3DS app (planned for 1.13) before 1.0.0, as a .3dsx and a .cia.
Decision. 0.8.0 writing for studying (math, footnotes, code blocks, better tables, toggle headings, plus the Fedora install check). 0.9.0 the 3DS app for reading (pairing with the same encryption, the pages chosen to keep synced to the SD card, pages and PDF slides). 0.10.0 the 3DS app for taking notes (drawing over the text and on the page's canvas, synced back). 0.11.0 organising and time (tag colours and tools, archive and bookmarks, reminders, date settings). The 3DS app is barebones on purpose: it is for when the laptop is out of charge, not a full note app. It works on the pages and their drawings as they are; drawings as files of their own are not needed for it and stay unscheduled.
Alternatives. A full note app on the 3DS: far more work in C for every feature, on a slow device. Drawings as their own files first, for the 3DS to open: not needed, since the 3DS writes on existing pages.
Cost. The 3DS app is a separate program in C, built with the homebrew tools, that only the owner can test on real hardware. Its sync has to use the same encryption as the other devices, in C.

## 2026-11-29: One version per feature in 0.7, and 0.8.0 for the finished 3DS reader
Context. The writing-for-studying features were built as 0.8.0 and the first 3DS app as the start of 0.9.0. The 0.7 line only had 0.7.0 and 0.7.1.
Decision. Each feature is its own 0.7 version, so each can be tried and released on its own: 0.7.2 math (with the Fedora check), 0.7.3 code blocks, 0.7.4 footnotes, 0.7.5 headings that fold, 0.7.6 tables, 0.7.7 the first 3DS app (reading pages copied to the SD card). 0.8.0 closes the 0.7 line with the 3DS app for reading finished: pairing by a QR code, which the owner chose over a pairing file, and sync of the chosen pages. The rest moves up one: 0.9.0 writing on the 3DS, 0.10.0 organising and time, then 1.0.0. Release notes for each 0.7 version have one part; 0.8.0 has two (since 0.7.7, and since 0.7.0).
Alternatives. One 0.7.2 with everything: fewer merges, but harder to tell which feature broke something. Keeping 0.8.0 for studying: the owner wanted the 0.7 line used.
Cost. More releases to tag, and more release notes. The What's new tests now compare the screen with whichever version's notes are current, so they do not change with every release.

## 2026-11-29: How the 3DS app is built and what it reads
Context. 0.7.7 (first planned as 0.9.0 slices 1 and 2): the first 3DS app, and pages read from the SD card.
Decision. One C program in `clients/3ds/` (devkitARM r68, libctru 2.7.0, citro2d 1.7.0), built by GitHub in the devkitPro container, which is pinned by digest. The `.cia` is made with makerom v0.18.4, whose download is checked by checksum. It has the app's icon but no animated banner, because bannertool is no longer published. Pages are kept on the SD card as one folder each, with a `page.txt` in a small line format (`H|`, `T|`, `B|`, `I|`, `E|` after a versioned header) and slides as 24-bit BMP files. The laptop does the work: it cuts lines and makes the slide pictures, so the 3DS only draws. The page reader is plain C, so its tests run on a computer with sanitizers before every 3DS build.
Alternatives. PNG or JPEG slides: smaller files, but the 3DS would need a decoder library, which means more code reading untrusted files on a slow device. Markdown on the 3DS: it would need a parser in C that matches the web editor. Text wrapped on the 3DS: possible with citro2d's measuring, and worth revisiting if lines cut on the laptop do not fit the system font.
Cost. BMP files are large (a 320×180 slide is about 170 KB), so a long PDF takes room on the SD card. Line widths on the laptop must allow for the 3DS system font.

## 2026-11-30: Licence: GNU AGPL 3.0 or later, with extra terms
Context. The repository had no licence, so nobody could legally reuse the code. The owner wants ScaleNote to be free for everyone, with nobody making money from it. People may change it to suit themselves, but a changed version must show that the project was his originally, that it is not the official version, and that its bugs are not his problem. He also wants it on F-Droid one day.
Decision. The GNU Affero General Public License, version 3 or later. `LICENSE` holds the text word for word, taken from the SPDX licence list. `NOTICE.md` holds the copyright line and three additional terms, which section 7 allows: keep the line saying who started ScaleNote (7b); mark a changed version as changed and not official, with its problems going to whoever changed it (7c); and no rights to the name "ScaleNote" or its logo, so a changed version needs its own (7e). Settings, About shows the licence, the lack of warranty, who started ScaleNote and a link to the source; these are the licence's "Appropriate Legal Notices". The licence id is in package.json and both Cargo.toml files.
Alternatives. PolyForm Noncommercial 1.0.0, chosen first the same day: it forbids selling, but F-Droid only takes free and open-source software (OSI, FSF or Debian approved), so it would keep ScaleNote off F-Droid. MIT: allows a closed, paid copy. GPL-3.0: like the AGPL, but a changed home server run for others would not have to share its code.
Cost. Selling is allowed. Every seller must hand over the full source under the same licence, though, so anyone can get it free and a closed, paid copy is not allowed. The libraries keep their own licences: npm packages are MIT, BSD-3-Clause or Apache-2.0; Rust crates are MIT or Apache-2.0, five are MPL-2.0 (used unchanged, which MPL allows inside a larger work under another licence), and two also offer LGPL among other choices; the 3DS libraries are zlib. All of these may be part of an AGPL program. The 3DS app shows the licence and who started ScaleNote on its start screen.

## 2026-11-30: The 3DS reads the notes folder itself
Context. 0.7.7 read a small page format that the laptop was going to write for the 3DS (`page.txt` with lines already cut, slides as BMP). After trying it, the owner asked for the same folders as on the laptop, with folder icons, text that grows with zoom, drawings and animations.
Decision. The 3DS reads the notes folder as it is: `.md` pages, `.canvas.json` drawings, pictures in `attachments/` and `.scalenote/folder-icons.json`, in `sdmc:/3ds/ScaleNote/vault/`. It reads markdown and wraps the text itself, so the text size can change on the 3DS. JSON is read with jsmn 1.1.0 and pictures with stb_image v2.34; both are single C files, copied in with their licences (MIT, and public domain or MIT). Sync (0.8.0) will copy the chosen part of the notes folder as it is, so it needs no conversion on the laptop. This replaces the 0.7.7 decision on the page format.
Alternatives. Keep the laptop doing the work (cut lines, BMP slides): the 3DS could not change the text size or show drawings, and every change on the laptop would need a converter. A full markdown library in C: much more code than reading needs.
Cost. The 3DS now reads untrusted markdown, JSON and pictures itself, so each reader has limits and runs under sanitizers in the tests. Opening a long page takes longer on an older 3DS, because every word is measured. The markdown reader is simpler than the laptop's. It shows the words of anything it does not know, but some layouts, such as columns, show as plain text.

## 2026-11-30: Releases are made by GitHub from a tag
Context. Some releases were made by hand on the website and some by the build, so their text varied: some had the release notes, some only a general line. A reader could not tell whether the files were built by GitHub.
Decision. A release is made only by pushing a tag `v<version>` (owner, 2026-11-30). The build job then builds every file from that tag, creates the release, titled "ScaleNote v<version>" like every earlier one, with the text of `docs/release-notes/<version>.md` word for word (so the app's update window also gets the short list hidden in it), and uploads the files and `latest.json`. If the notes file is missing, nothing is published. A release made by hand still gets the files, and gets the notes only when it has no text of its own.
Alternatives. Writing the notes on the website: easy to forget, and the app's update window would not get the short list.
Cost. The notes must be merged before the tag is pushed.

## 2026-11-30: Releases happen when a new version is merged
Context. Releases were made by pushing a tag. GitHub's website can only make a tag together with a release made by hand, which shows the owner as its author, and he wanted releases fully automatic.
Decision. Every push to main runs the whole build. When the version in package.json has no tag yet, the release job makes the tag `v<version>` on that commit, as part of creating the release (`gh release create --target`), and publishes the files and notes as before. A tag that already exists means the version was released, so nothing happens. Pushing a tag by hand still works.
Alternatives. A button under Actions to type the version: still a manual step. A tag made by the build and a second run started from it: GitHub does not start runs from tags made with the build's own token.
Cost. Every merge into main runs the full build (about 20 minutes), also when nothing is released. The tag only exists once the build has passed, so a failed build leaves the version untagged until a fix is merged.

## 2026-12-02: The 3DS syncs as a reader, paired by QR code
Context. 0.8.0: the 3DS gets the pages chosen on the computer. The owner chose pairing by QR code on 2026-11-29. The 3DS app is C; the computer's sync is Rust with snow, and pairs by an 8-digit code with SPAKE2.
Decision. A "reader" kind of paired device (`sync/reader.rs`). It pairs with Noise `XXpsk3`: the QR code holds the computer's address, its public key and 32 random bytes, which is enough to need no SPAKE2. After pairing, it syncs over the same `XX` connection and protocol as every device (LIST, GET, BYE), but its scope (`Scope::Reader`) only lists and gives the files ticked for it, and refuses every change. What it gets is chosen on the computer, per folder or page, in Settings, Sync, and kept next to the trust list, not in the notes folder; unlike "Keep on this device", what is not chosen is not sent. The 3DS starts every sync itself. In C: Monocypher 4.0.2 for X25519 and ChaCha20-Poly1305, SHA-256 and the Noise steps written here, checked byte for byte against snow with recorded test vectors; quirc 1.2 reads the QR code from the camera. A Rust test builds the 3DS sync code with the system's C compiler and runs it against a real service.
Alternatives. Pairing by a file copied to the SD card (offered on 2026-11-29): more steps, and a key file to remember to delete. SPAKE2 in C: matching the Rust crate byte for byte is much more code to get right. The 3DS choosing its pages itself: its screens are small and it would first need the whole list of the computer's pages.
Cost. The 3DS's private key is a file on the SD card, because a 3DS has no secure storage; someone with the card can read the chosen pages until the 3DS is removed in Settings. The 3DS cannot send anything back yet (0.9.0). The C crypto is code to keep correct; the byte-for-byte test is what keeps it tied to the computer's.

## 2026-12-03: The 3DS app updates itself from GitHub, only with signed files
Context. The owner asked for an update button on the 3DS (0.8.1).
Decision. The app reads the public release list over HTTPS with libcurl and Mbed TLS (devkitPro portlibs `3ds-curl` and `3ds-mbedtls`, from the pinned build image; curl licence and Apache 2.0), with Mozilla's certificate list from certifi 2026.11.20 (MPL 2.0) in `data/cacert.bin`. The release job signs the `.cia` and `.3dsx` with the computer app's updater key; the 3DS checks the signature with Monocypher before installing. A check at start is on by default; installing is always asked.
Alternatives. The computer passing the update on over sync: needs the computer on and a recent version there. The 3DS's own web service: too old for GitHub's TLS.
Cost. A bigger app. The certificate list ages and is refreshed by replacing the file. A new signing key would mean installing by hand once.

## 2026-12-03: On Linux the app asks GTK what the pointer is
Context. The owner's pen erases on Windows and not on Linux. WebKitGTK sets the pointer type of every GDK pointer event to "mouse" (`Source/WebKit/Shared/gtk/WebEventFactory.cpp`), so the page cannot tell a pen, its eraser end or a finger apart.
Decision. `src-tauri/src/penbridge.rs` watches the web view's button and motion events, reads the GDK source device and writes one of three fixed words into the page. `web/penbridge.js` treats a "mouse" event from a pen or eraser as that pen: the eraser erases, a middle or right button is the side button, and only the tip starts a line.
Alternatives. An own native interface for Linux: a second app to keep in step. Bundling Chromium: offered by Tauri only in the 3.0 alpha, much bigger, and its pen handling on Linux not checked.
Cost. A Linux-only dependency (gtk 0.18.2, which Tauri already uses). It relies on the system naming the eraser as an eraser device, which is not yet confirmed on the owner's pen.

## 2026-12-03: Pairing needs only the code; the address is the fallback
Context. The owner did not want to type an IP address, or show one by accident in a screenshot.
Decision. With no address typed, the app listens for devices that are showing a code and tries the code on at most four, unpaired ones first. Addresses are drawn only after Show; Copy works without showing. The core and protocol are unchanged.
Alternatives. A QR code: computers cannot scan it. Choosing a device from a list first: one more step, kept out.
Cost. On a network that blocks the announcements the address is still needed. A device that only pretends to show a code can use up the search's tries, and learns at most one guess about the code.

## 2026-12-03: Tabs only where there is room, and a plain click reuses the tab
Context. Tabs were planned for computers.
Decision. A page opened with a plain click takes the place of the one on show; Ctrl+click, the middle button or the menu add a tab. The row shows from two tabs on, not on screens 700 px wide or less. Tabs are kept per folder in the settings file. At most 20.
Alternatives. A tab for every page opened: the row fills up without anyone asking.
Cost. Phones have no tabs. In a browser, Ctrl+W and Ctrl+Tab stay the browser's own.

## 2026-12-03: Smart typing writes the arrow itself, and the font stops drawing look-alikes
Context. Inter draws "->" as an arrow by itself, so typed signs already looked changed.
Decision. A Tiptap input rule puts the Unicode arrow in the note (Backspace undoes it). Contextual ligatures are off in the whole app, so the screen shows what is in the file. On by default.
Alternatives. Keeping "->" in the file and only drawing an arrow: other apps and the 3DS would show something else.
Cost. Other font niceties that depend on context are off too.

## 2026-12-03: Linux, the web view's own pinch zoom is switched off

Context. On a Linux touch screen, pinching beside the canvas magnified the whole window, sidebar included, with parts of the screen going blank. Cancelling touch events (the drawing surfaces already do) only protects those surfaces.

Decision. WebKitGTK keeps its zoom gesture under the name `wk-view-zoom-gesture` (WebKitWebViewBase.cpp, GTK 3 build). `penbridge.rs` takes it and sets it to receive no events. It is the one `unsafe` block there. The app's own zoom (canvas pinch, Ctrl + and Ctrl -) is unchanged.

Alternatives. Claiming the fingers with a gesture of our own (rejected: the web view would then never see them lifted). Cancelling touches on the whole page (rejected: lists could no longer be scrolled with a finger).

Cost. The name is internal to WebKitGTK. If it changes, the window magnifies again and a line is written to the log.

Touchpads. GTK 3.24.41 already asks the X server for touchpad pinches, so no separate reader is needed; whether they now reach the canvas is not confirmed on a device.

## 2026-12-03: 3DS, one camera picture on its way at a time

Context. Pairing froze the console. A wait that runs out of time returns a success code on the 3DS, so a picture that had not arrived was treated as received and a second one was asked for.

Decision. Follow devkitPro's camera/video example: keep one request pending, check for a timeout by name, and restart capture on the buffer error event.

## 2026-12-03: the 3DS reads its update signature from latest.json

Context. A release had a `.minisig` file next to each 3DS file, on top of `latest.json`, which already holds the signatures for computers.

Decision (owner). `latest.json` also lists `3ds-3dsx` and `3ds-cia`, and the 3DS app reads only that. 0.8.2 still publishes `.minisig` files so that 0.8.1 can update to it; later versions do not. The signature and its check are the same as before.

Cost. A 3DS still on 0.8.1 after that has to be updated by hand. If reading `latest.json` fails on a console, 0.8.2 cannot update itself either. The new way is first tried for real when 0.8.3 comes out.

## 2026-12-03: calendar events, daily notes and templates are ordinary pages

Context. The calendar was moved forward to 0.8.3. It has to work offline, sync, and stay readable in Obsidian.

Decision. One event is one page in `Calendar/`: the file name is the title; `date`, `start`, `end` and `folder` are properties; linked pages are `- [[Page]]` lines, so renames and "Linked from" work. Daily notes are `Daily/<date>.md` and templates are pages in `Templates/`, with Obsidian's `{{date}}`, `{{time}}` and `{{title}}`. No new file format and no change in Rust or sync. Times are clock times without a time zone.

Left out. Repeating events, reminders (0.9.0), time zones, calendar import (0.9.0).

Cost. Many events mean many small files, all read when the calendar opens (limit 2000). Events linked to a folder follow a rename or move only while the calendar is on.

## 2026-12-03: 3DS, connect without poll or SO_ERROR

Context. On a real 3DS the connection was set up but the app sent nothing and gave up after 6 seconds. Others have reported that libctru's `SO_ERROR` stays at "in progress" (https://github.com/devkitPro/libctru/issues/412).

Decision. Call `connect` again until it succeeds or reports "already connected", with the same time limit; try each send and receive and wait briefly when it would block.

Cost. A short wait loop in place of `poll`. Not yet tried on a 3DS, and the exact cause on the device was not observed.

## 2026-12-04: events stay files, but are not shown as pages

Context. The owner did not want a Calendar folder in the sidebar, nor an event to be a whole page.

Decision. Events stay one small file each in `Calendar/`, because sync, backups and earlier versions already carry those, and no change in Rust is needed. With the calendar on, the app leaves them and the folder out of the sidebar, search, tags, favourites and "Linked from". The event box is the only place to change one; location is a property and the description is the text under it. Own calendars are a short list in `Calendar/Calendars.md`.

Alternatives. One data file for all events (rejected: two devices changing different events would conflict). A hidden folder (rejected: sync and backups skip names starting with a dot).

Cost. The folder is still there for other programs, for a device with the calendar off and for the 3DS app. A page of the person's own that links to an event does not show in "Linked from" from the event's side.

## 2026-12-04: repeating events are one file

Decision. A repeating event is one file with `repeat`, an optional `until` and a list of left-out days (`skip`). The days are worked out for what is on screen. Changing only one day leaves it out of the series and makes a single event for it.

Cost. No "this and the following ones", and no patterns beyond the six offered.

## 2026-12-04: the calendar is a page, not a window over the app

Context. The owner asked for the sidebar to stay and for the calendar to behave like any other page.

Decision. It is drawn where a note is shown, and takes part in tabs and Back and Forward under the name `scalenote:calendar`, which no note can have since every note ends in `.md`. Its layout follows its own width (CSS container queries), not the window's.

Alternatives. A window that does not cover the sidebar (rejected: no tab, no Back, and every shortcut would need an exception).

## 2026-12-04: 0.8.4 is released again

Decision (owner). The additions ship as 0.8.4, since only his test computer had it.

Cost. The old release and tag have to be deleted first, and an installed first 0.8.4 will not see the new one.

## 2026-12-04: light page colours are OneNote's own

Context. The owner found the colours too strong to see the lines through.

Decision. On light themes a page colour is the measured OneNote colour, no longer multiplied onto the theme. Dark themes are unchanged.

Cost. A warm theme no longer tints the page colours.

## 2026-12-04: old things are kept for a set time, 30 days at first

Context. Pictures removed from pages stayed for ever. The owner wants them recoverable for a while, with a setting.

Decision. One setting per device for history, trash and unused attachments. Unused attachments go to the Trash rather than being deleted. Ages are never counted from before the setting first applied.

Alternatives. Deleting a picture when it is removed from a page (rejected: history and Undo need it). A button that clears at once (not asked).

Cost. A removed picture can stay on disk for about twice the time: while a version still names it, then in the Trash. The one-year limit of page history still applies with "For ever".

## 2026-12-07: calendars from the internet are read only, kept off the vault and not synced

Context. The owner keeps his subjects and self-study blocks in Google Calendar and wants to see them in ScaleNote.

Decision. A subscription by address (Google's "secret address in iCal format"). Events are shown, never made into pages, never written to the vault and never synced; the list is per device. Adding an address is the opt-in, so nothing is fetched before that.

Alternatives. Importing once into `Calendar/` pages (rejected: goes stale, and a second copy that could be edited and conflict). Signing in to Google (rejected: an account, a key to look after and a service that can change its terms).

Cost. Each device needs the address added once. Changes cannot be made from ScaleNote.

## 2026-12-07: the fetch is done in Rust with ureq and rustls

Context. The web layer's security policy blocks outside addresses, and a calendar address is a secret and untrusted input.

Decision. `scalenote-core` fetches with `ureq` 3.2.1 (pinned, rustls, no default features), https only in the app, 8 MiB, 25 s, 4 redirects, and the answer must start with `BEGIN:VCALENDAR`. Only an error code is logged, never the address.

Alternatives. Fetching from the web layer (rejected: would widen the policy to every site). A system HTTP client (rejected: different on each platform).

Cost. A new dependency. Plain http is allowed only in tests.

## 2026-12-07: the secret address is kept in secure storage, not in the vault

Decision. On Windows in the Credential Manager; elsewhere in a private file (mode 0600) under the app's own data folder, outside the vault and outside sync, since there is no common secure store there yet. The vault, logs and repository never hold it.

Cost. On Linux and Android the file is protected by file permissions only. Resetting the secret address in Google makes the old one stop working; the calendar must be added again.

## 2026-12-07: Android developer verification

Context. Google will require apps installed on certified Android phones to be registered by package name and signing-key fingerprint, also for installs from a website (planned for 2027). The APK is signed with a fixed test key.

Decision (pending the owner). Registration needs a package name Google has not seen; `org.scalenote.app` was refused on the free limited-distribution account as already existing. Choices: a full account ($25, identity check, keeps the name) or a new package name (a reinstall and a new pairing). A proper release key is to be made before 2.0.0. Nothing about this is changed in the code yet.

## 2026-12-07: 0.8.5 holds the calendars from the internet, the tag work, the loop over text and white
Context. The owner asked for the calendars from the internet to be 0.8.5, together with the tag work planned for it, a loop tool in the text-view pen bar, and a white pen colour.
Decision. One release, 0.8.5. The plan's later versions keep their numbers (0.8.6 to 0.8.8).
Alternatives. A separate version for the calendars (rejected by the owner).
Cost. A bigger release to try on a device at once.

## 2026-12-07: a tag's colour is kept in the looks file, under a `:tag:` key
Context. Tag colours had to follow the owner to his other devices without a new file or a new sync rule.
Decision. `.scalenote/folder-icons.json` gets entries named `:tag:<lower-case tag name>` with the same shape as a folder's colour. The existing merge keeps them entry by entry. The colour is by tag, not by spelling, and moves with a rename. The page only receives a colour from the fixed list.
Alternatives. A new settings file (more to sync and to merge); the colour written into pages (changes the owner's notes, and Obsidian would show it as text).
Cost. An older version keeps the entries and ignores them. Folder names cannot start with `:tag:`.

## 2026-12-07: archive is a property of the page
Context. The owner wanted pages hidden from the list and search but kept.
Decision. `archived: true` in the page's properties, the same way as `favorite`. The page index reads it; the app keeps the paths in a set. Links to an archived page still resolve; it is left out of the list, search, favourites, Tags and Linked from.
Alternatives. Moving the page into an Archive folder (rejected: breaks links and is a move for every device to sync).
Cost. Obsidian does not hide the page (it only sees a property).

## 2026-12-07: renaming a tag rewrites the pages, and a page changed meanwhile is skipped
Context. A rename touches every page with the tag.
Decision. Each page is written the usual safe way, with the version that was read; a page another program changed in between is skipped and counted, and each changed page keeps a history copy. Only real tags change, in the text and in the properties, with their nested tags. Choosing a name that exists is a merge. The box shows how many pages change before it does it.
Alternatives. One transaction over all pages (not possible with plain files).
Cost. A rename can be left half done if the app is closed in the middle; running it again finishes it.

## 2026-12-07: white is one more name at the end of the pen colours, and the format does not change
Context. The owner asked for a true white pen in every drawing menu.
Decision. `white` is added at the end of the fixed list, so no existing colour changes. The format number stays 7. A drawing that uses white is shown read only by an older version, as for any unknown colour, so nothing is lost there.
Alternatives. Raising the format number (an older version would then refuse the whole file, white or not).
Cost. White ink is invisible on a white page: that is what white is for (erasing by covering, white on a dark page).

## 2026-12-07: the loop over text selects, moves, recolours and deletes
Decision. Ink is picked when at least half of its points are inside the loop, as on the canvas. A move puts every piece on the blocks it lands on again, and is one step in Undo. The colour menu recolours the selection. Resizing and copy and paste are not done here.
Cost. A move to a place where the text is very different can leave ink next to other words, the same as drawing there would.

## 2026-12-07: tag suggestions are opt-in and only offer tags that exist
Decision. Off until switched on in Settings, Look. They read the tags from the page index already in memory; nothing is fetched. At least one letter after the `#`, so a heading's `#` is left alone.

## 2026-12-04: Easier installs and updates

Context. The owner wants updates without passwords or scary windows, and `.deb` updates in the system's update program.

Decision. Recommend `-setup.exe` and `.AppImage`, which update without administrator rights. The `.deb` adds a signed flat apt repository kept on the `apt` branch (free, nothing to switch on; the branch is replaced each release). No rule that lets a `.deb` install without a password: it would give any program administrator rights. Publisher name ScaleNote; no code signing yet. A typed name cannot remove the Windows warning: that needs a certificate. SignPath Foundation is free for open source but shows its own name and must accept the project; Microsoft's signing service is not open to individuals in the EU; other certificates cost money.

Cost. A second signing key to keep safe. The `.deb` still asks for a password unless the system installs updates automatically. The Windows warning stays.

## 2026-12-12: 0.8.7 holds the theme maker group and the home screen group
Context. 0.8.6 was used for calendar and page-list fixes, so the groups planned for 0.8.6 (theme maker, contrast check, theme codes, customisable toolbar and sidebar) and 0.8.7 (home screen, statistics, graph view) had no version. The owner asked for all of it to be one version, 0.8.7, and to start building.
Decision. One release, 0.8.7, built in slices on one branch. The importers move to 0.8.8. The home screen, statistics and graph view stay off until switched on.
Alternatives. Two versions, as the older plan had (rejected by the owner).
Cost. A large release to try on a device at once.

## 2026-12-12: a made theme sits on the built-in theme of its kind
Context. Many rules in style.css are written for `data-theme="light"` and `"dark"`, and some for single theme names.
Decision. A made theme sets `data-theme` to its kind (`light` or `dark`) and `data-custom="true"`, and puts its own colours on the page as inline properties. Choosing a built-in theme removes them. A theme code carries only three colours, the kind and a short name; the other colours are worked out and nudged until readable, so a code can never carry a colour that is not a six-digit hex value or any other content.
Alternatives. A made theme with its own `data-theme` value (every rule written for light or dark would have missed it).
Cost. One made theme at a time. A page colour that does not fit its kind (a dark page called light) can still fail the check; the check then says which pair is too faint instead of hiding it.

## 2026-12-12: home screen, statistics and graph view are off until switched on, and each loads only when used
Context. The opt-in rule says anything that suggests, shows or collects on its own is off until switched on, and when off its code and interface are absent.
Decision. Each has a switch in Settings, Look. While off there is no button, no search command and no code fetched (the views are loaded with a dynamic import). Statistics keeps only counts of words per hour, never text. The graph reads pages only when opened, up to 400.
Alternatives. A home screen and graph always on (rejected: they show and read on their own). Counting statistics from the start so the numbers exist when switched on (rejected: it would collect while off).
Cost. Statistics start empty on the day it is switched on. A large folder is cut at 400 pages in the graph.

## 2026-12-12: "Reset to defaults" switches the opt-in features off but keeps the statistics numbers
Context. The numbers cannot be rebuilt once cleared, and reset is about settings.
Decision. Reset turns off home, statistics and graph view and keeps the counted days. "Clear the numbers" in the Statistics box is the only way to remove them.
Alternatives. Clearing the numbers on reset (rejected: easy to lose a long history by accident).
Cost. Someone who wants a clean start must clear the numbers as a second step.

## 2026-12-12: buttons are customised by hiding and ordering, not by removing
Context. Several buttons have no other way to reach their action on a phone.
Decision. A hidden button gets a `layout-hidden` class and a CSS order; it still exists, and its action stays in the search box. The page list button, back, forward and Settings cannot be hidden, so Settings can always be reached to undo a choice.
Alternatives. Removing the elements (rejected: code elsewhere expects them to exist).
Cost. Moving is by Up and Down, not dragging.

## 2026-12-12: importers read the file in the web part, make a plan, and write only into a new folder
Context. 0.8.8 holds the importers (Notion, Evernote, Word, CSV). There was no plan document for them. The Rust crate cannot be compiled where this was built, and importing needs no more than the functions that already create folders, pages and pictures.
Decision. Each importer is a pure function from file bytes to a plan (folders, titles, markdown, pictures, what was left out). A runner carries the plan out in one new folder named "Imported from ...", through the existing backend calls, after showing the person what will be made. Nothing existing is read for a change or written to. What each one reads: Notion, Markdown & CSV zip (also zip of zips); Evernote, .enex (one folder per notebook file); Word, .docx (one page per file); CSV (one page with a table per file).
Alternatives. Importing in Rust (rejected for now: could not be built or tested here, and more code that parses untrusted files in the part that holds the vault). Writing into the open folder or merging with existing pages (rejected: an import could then change or replace something). Using the browser's XML parser (rejected: the same code must run in the tests, and a hand written reader that never expands entities is simpler to trust).
Cost. Pictures and pages go through the web part one at a time, so a very big import is slower than it would be in Rust. An Evernote file is read whole, so it is limited to 100 MB.

## 2026-12-12: one dependency for zip files, with limits of our own
Context. Word and Notion files are zips. The browser's own DecompressionStream is not in every web view the app runs in.
Decision. fflate 0.8.4, pinned exactly, does the unpacking (pure JavaScript, no dependencies, loaded only when an import starts). `web/ziprules.js` sets the limits (entries, size of one file, size of everything, the zip itself) and checks names; sizes are checked again on what came out, because a zip can state a false size.
Alternatives. Writing an inflate routine by hand (rejected: security code that should not be hand written). DecompressionStream (rejected: not available everywhere).
Cost. One more package in the lock file.

## 2026-12-12: imported text is escaped, links are limited, pictures get lines of their own
Context. Text from other apps can hold anything: `*`, `[`, `$`, `javascript:` links, a picture in the middle of a line. The editor shows a picture as its own block and shows a page it cannot write back byte for byte as one plain text block.
Decision. Plain text is escaped so it stays text. Only http, https and mailto links are kept; other links keep their words. Pictures are put on lines of their own with empty lines around them. Page and folder names lose slashes, control characters, brackets, `#`, `^` and leading dots.
Alternatives. Writing text as it came (rejected: a note about "$5 and $6" would turn into a formula).
Cost. A little extra backslash in the markdown of some imported pages.

## 2026-12-15: internet calendars go between a person's own devices over the encrypted channel, never through the vault
Context. The 2026-12-07 decision kept internet calendars per device. The owner asked for them on every device. Their addresses are secrets, and the notes folder is shared with partners and backed up.
Decision. A new request between paired devices (`KIND_CALENDARS 0x72` / `0x73`) hands over the list with addresses. Each device keeps the address in its own secure storage. A newer name or colour wins; removals are remembered for 180 days so they travel and are not handed back. Readers, share partners and sync that is off or paused are refused. The list is cut to 56,000 bytes.
Alternatives. A file in the vault (rejected: the address would be readable by anyone the folder is shared with). A shared secret on a server (rejected: no server).
Cost. Both devices need 0.8.9 and must reach each other; the fetch happens when the calendar page is open and every 5 minutes then. Not tried between two real devices.

## 2026-12-15: dragging events works for mouse and pen, not for a finger
Context. A finger on the calendar scrolls the page.
Decision. Drag (5 px threshold, 15 minute steps, Escape cancels) for mouse and pen only. A repeating event moves only the day dragged. Events of internet calendars are not movable.
Alternatives. Long press then drag for touch (not now: easily confused with the long-press menu).
Cost. A finger cannot move an event by dragging; the event box still can.

## 2026-12-15: find reads a line as one run of text, not piece by piece
Context. PDFs cut a line into pieces where the font changes, so a phrase across two pieces was never found.
Decision. `findAcross` joins the pieces, matches spaces as any run of spaces, and marks every piece a match touches. Used for PDF pages and for PDF pages imported as pictures.
Alternatives. Fixing it only in the PDF block (rejected: the picture pages use a separate search).
Cost. A match across a line break is not found.

## 2026-12-15: the window state is kept by the official plugin, with size, place and maximised only
Context. After an update the app restarted at a quarter of the screen; the system's window buttons are small and drawn by the desktop, not by ScaleNote.
Decision. tauri-plugin-window-state 2.5.0 (pinned, desktop only) with flags SIZE, POSITION, MAXIMIZED. The updater saves it explicitly before its restart, which does not close the window the usual way.
Alternatives. Our own file (more code to get wrong); drawing our own window buttons (not now: needs undecorated windows, resize edges and drag areas on every desktop). The title bar on Linux is GTK's own, so the buttons are enlarged with a GTK style (44 px, 4 px between) instead (`titlebuttons.rs`).
Cost. Neither can be tried here; the Tauri crate is not built in this environment. If the desktop theme ignores the style the buttons stay as they were.

## 2026-12-15: the sync preview shows the size of the data
Context. The first sync with the home server said "1212 to send", which scared the owner; the folder is 72.5 MB.
Decision. The preview adds the size ("72.5 MB of data") to the files to send and to receive, from the file lists already exchanged. A file changed on both devices is not counted, because both versions are kept.
Alternatives. A progress bar only (rejected: the worry is before the yes).
Cost. None.

## 2026-12-15: the month shows as many events per day as its cell has room for
Context. A tall month cell showed "+1" with room for a third event.
Decision. The room is measured once the cells are on screen (cell height minus number, padding and one line kept for "+n"), at least 2 and at most 8, and the month is drawn again when it changes, also when the window is resized. The narrow (phone) month is unchanged.
Alternatives. A fixed larger number (rejected: too many for a short window).
Cost. One extra draw when the page opens.

## 2026-12-16: resizing events by their bottom edge, and a list of made themes
Context. The owner asked for resizing an event by dragging, and for more than one made theme (both listed as gaps after 0.8.9 and 0.8.7), to go into 0.8.10.
Decision. (1) Week view only: a handle on the bottom edge of a timed event (mouse and pen, not a finger, which scrolls) changes the end in steps of 15 minutes, at least one step long, inside the day; the start stays; the same save as moving is used. A night event (end not after start) has no handle. Escape cancels, and the let-go after Escape no longer counts as a press. (2) Made themes are a list `customThemes` (up to 8), each with an id `custom-N`; the earlier single `customTheme` is read once as id `custom` when there is no list yet, so nobody loses their theme. The maker shows one theme at a time with a "Theme to change" list; a theme code adds a theme.
Alternatives. Resizing the top edge and in the month (not asked, later). A separate editor page per theme (more screens for little gain).
Cost. Settings files from 0.8.10 have `customThemes`; an older version reads them as having no made theme.

## 2026-12-15: the page list says "Opening your notes" until the folder is read
Context. After an update the list could look empty for a moment, like deleted notes.
Decision. The list shows "Opening your notes…" until the first reading, and "could not be listed, nothing was removed" if it fails, never "No pages yet" for either.
Alternatives. Opening the folder before the What's new window (not changed: the dialog order stays).
Cost. None.

## 2026-12-17: date settings, reminders and flashcards in 0.9.0
Context. The owner asked for reminders on every event (Windows, Linux and Android), date settings, and flashcards, quizzes and spaced repetition, all in 0.9.0, so the study tools move from after 1.0 to before it. The 3DS drawing and flashcard review were left for a later 0.9 version (they cannot be tried here beyond screenshots).
Decision. (1) Date settings: date format, 12/24-hour clock, first day of the week and week numbers, kept in the settings as `regional`; the week rules read the first day from one place. (2) Reminders: a `remind` property on the event page (minutes before the start, from a fixed list); an opt-in switch in the settings with a default for new events and one for internet calendars (which cannot hold a property); all-day events count as starting at 09:00. The window works out the next 3 days and hands the list to Rust; on a computer a timer thread shows each one, on Android the list goes to the phone's alarm system. A reminder missed while the program was off is shown late on a computer if the event has not started. With the app lock on, no title is shown. (3) Flashcards: cards are written in pages with `cards: true`, as `Q :: A`, `Q ::: A` (both ways) or `Q`, `?`, `A` over several lines; the schedule is a separate hidden file `.scalenote/study.json` keyed by a code of the page path and the question, so the notes stay plain markdown. Scheduling is a simple Again/Hard/Good/Easy step scheme with an ease factor, not a copy of any other app's algorithm. A quiz gives four choices for short answers (from the same page) and asks the cards that were missed sooner. Flashcards are an opt-in tool like the calendar.
Alternatives. A separate card list or database (rejected: the owner wants pictures in normal pages). Storing the schedule in the pages (rejected: it would change notes on every review). Syncing the study file now (not done: the sync engine merges only the folder look file; a merge by card is its own piece of work).
Cost. Study progress stays on one device for now. A card whose question is edited starts again. Reminders on a computer need the program running (tray). The 3DS parts wait.

## 2026-12-21: writing on the 3DS (0.9.1) is added as strokes, not as a copy of the file
Context. The owner wants 1.0.0 before 2027 and chose to keep the 3DS ink in it. A 3DS is a reader: the computer refuses every change from it. A sync also replaces the 3DS's copy of a drawing with the computer's, which would throw away anything written there.
Decision. (1) One new request, `INK`, sent only by a reader: the strokes drawn since the last sync, for one page's drawing. The computer rebuilds each stroke from known fields, adds the new ones after the existing items, keeps everything else in the file, and only for pages chosen for that reader. It never replaces or removes. A stroke already in the drawing exactly is skipped, so a resend is safe (strokes have no ids in the file format). (2) On the 3DS the waiting strokes live in their own files, are shown with the drawing, and are sent before the file list so the drawings that come back hold them. What the computer takes is forgotten; what it turns down stays. (3) Undo and the eraser work only on strokes drawn on the 3DS since the last sync. (4) Writing is on the page's drawing (the sheet) only. Ink over the text is anchored to blocks of the text by number and tag, and the 3DS cannot be shown to number blocks the way the editor does, so it waits.
Alternatives. Sending the whole drawing file back (rejected: two devices editing means one wins or a conflict copy; strokes only add). Letting a reader `PUT` its own copy (rejected: widens what a reader may do far more than needed). Erasing strokes that are already synced (later: needs ids or a tombstone list in the format).
Cost. Both sides need 0.9.1. An older computer hangs up on `INK`, so the 3DS says its strokes stay. The 3DS screen code could not be built or run here.


## 2026-12-21: 1.0.0 is the 0.9.1 feature set plus an accessibility pass, with the known gaps listed
Context. The owner wants 1.0.0 before 1 January 2027. The 0.9 line already holds the planned features. What is left is hardening and checks, and an honest list of what is not done or not tried on a device.
Decision. 1.0.0 adds no feature. It fixes what an automatic accessibility scan (axe-core, every screen the test backend can show, light and dark) found: a Search button name that left out its visible shortcut, no top heading, a heading skipping a level in Settings, and a scrollable Settings panel the keyboard could not reach. The scan is a tool run by hand; it is not added to the repository, so no dependency is added. The Android package name `org.scalenote.app` is kept and the owner handles the registration with Google.
Alternatives. Adding more features first (rejected: the date matters more and each feature would be untried on a device). Keeping the scan in the repository (rejected for now: a dependency and a test that needs a browser tool the owner does not run).
Cost. "1.0.0" here means complete for the plan, not tried on every device: PROGRESS.md and the README list what no real device has run yet, and the 3DS screens and writing have never been built here. Writing over the text on the 3DS, erasing already-synced strokes there, and flashcards on the 3DS stay open for 1.1.

## 2026-12-27: the assistant on Android, and signing in to Hugging Face (1.0.3)
Context. The owner asked for local models on Android, with their own model list, more computer models and a Hugging Face account kept where models cannot reach it.
Decision. (1) Android uses Google's LiteRT-LM 0.21.0 (Apache-2.0) with `.litertlm` files, in a separate process, with the Kotlin Gradle plugin pinned at 2.4.0 because the library needs it. Phone and computer models are separate lists and neither device sees the other's. (2) Signing in is a pasted read token, not a password; write tokens are refused. It is kept like the sync key. (3) Ministral 3 and Ornith 1.5 9B are added. MedGemma is not hosted: its terms would have to be passed on to everyone who downloads it. (4) The build checks the size of the release list the updater reads.
Alternatives. llama.cpp on Android (more native code to build and keep up). A browser sign-in (needs a registered app). Android's keystore (no phone sign-in yet, so not needed).
Cost. A bigger Android app. Linux keeps the token in a private file that is not encrypted.

- 2026-12-27: a model's language list says what it can speak, not what it is best at, so EuroLLM counts for English and Dutch. Fietje stays Dutch only: it is tuned for Dutch and its card claims nothing for English.

## 2026-12-29: finding the home server, and the phone assistant's secrets (1.0.4)
Context. The owner wants to add a home server from Settings without its terminal, and the Android assistant to do what the computer one does.
Decision. (1) Devices search the network and Tailscale. A new server accepts the first device; paired devices approve the rest (chosen by the owner). (2) On Android the Hugging Face token is encrypted with a Keystore key. (3) Pictures go to the engine's process as files, because a message between processes holds about a megabyte. (4) A phone's engine cannot be held to a shape of answer, so the model is told the shape and the data is picked out of what it writes. (5) Models too large for most phones are listed with a warning.
Alternatives. A server password (one more thing to remember and to guess). A code from the server's terminal (what the owner wants to avoid; it still works).
Cost. Someone on the same network could claim a new, empty server first. The phone model list makes the releases much larger. Linux still keeps the token unencrypted.

## 2026-12-30: tutor, memory, flashcards and study sync (1.0.5)
Context. The owner asked for five things for 1.0.5 and left the choice to the builder.
Decision. (1) Memory is ordinary pages in a `Memory` folder, behind its own switch; the model can only offer a line, written on Accept. (2) The tutor is a switch in the one assistant panel, using a neutral prompt. (3) The model writes cards as plain `Question :: Answer` lines, which every model can do, on computers and phones. (4) The study file is joined card by card, newest answer first, in a separate message after a sync; older apps refuse it and nothing changes. (5) A finger holds an event still before dragging, so swiping still scrolls.
Cost. A card deleted on one device keeps its (unused) progress line. "Newest" depends on the devices' clocks. A repeating event split at a day is two files.

## 2026-12-30: pages inside a page, and notes on Android kept safe (1.0.6)
Context. The owner wants Notion's `/page`, and asked whether the findings of an Android security review could be done without breaking devices or connections.
Decision. (1) A subpage is a page in a folder beside its page with the same name. Nothing is written into the notes for it, and older versions and other programs show the same files. Page and folder are renamed and moved together by the core. (2) Android gets a backup as one .zip through the system's own save screen, so no storage permission is needed. (3) Keys and pairings are left out of Android's own backup, so a copied phone cannot pretend to be this one. (4) The signing key and the package name stay as they are: changing either could stop updates, and the key was never public.
Alternatives. A property in the page that names its parent (invisible to other programs, and lost when a file is moved by hand). Moving the notes on Android to a shared folder (needs its own version: a mistake there loses notes).
Cost. A page that already lay beside a folder of the same name now shows that folder inside it, and takes it along when renamed, moved or deleted. A new phone has to be paired again. The backup file is not encrypted.

## 2027-01-01: the app picks what a model reads (for 1.0.11)
Context. The owner asked whether the assistant can get a harness, as other local assistants have: a program around the model that gives small models better answers without training them.
Decision. First step: pieces of a long page are picked by counting words, rare ones weighing more. No extra model and nothing to download, it works the same on every device, and each piece is word for word, so a suggested change can still be found on the page. The room is divided between the page, other pages and earlier talk. Steps to come, each measured with the model test first: choosing by itself what a question needs, a calculator and a second search, help with exam questions.
Alternatives. Picking pieces by meaning with a small extra model (better with synonyms, but another download and more memory; maybe later). A much larger context for everyone (slow without a graphics card, and small models lose the thread).
Cost. A question that uses quite other words than the page can still miss its piece.
