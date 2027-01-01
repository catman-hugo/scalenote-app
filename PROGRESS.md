# Progress

Status key: not started, in progress, built (tried only where the builder can run it), tested (tried by the owner on a real device), reviewed (a human has read the code).

Last updated: 2026-12-31 (1.0.10, see below). 2026-12-30: 1.0.9. 2026-12-30: 1.0.8. 2026-12-30: 1.0.7. 2026-12-30: 1.0.6. 2026-12-30: 1.0.5. 2026-12-29: 1.0.4. 2026-12-27: 1.0.3. Before that: 2026-12-21; 1.0.0 (no new features: an accessibility pass, a security check, the 0.9 line's notes) built, not tried on a real device; 2026-12-21: 0.9.1 (writing on the 3DS: the stylus on a page's drawing, sent to the computer at the next sync) built, the screens not built or tried here, not tried on a 3DS; 2026-12-17: 0.9.0 (date settings, reminders on every event, flashcards, quizzes and spaced repetition; the 3DS part not started) built, not tried on a real device; 2026-12-16: 0.8.10 (the sync preview shows the size of the data; the month shows as many events per day as fit; resizing events; more made themes) built, not tried on a real device; 0.8.9 (Home button, Move up and Move down, long events in the month, dragging events, internet calendars on all your devices, paste anywhere on a drawing, window remembered, phrase search in PDFs) built, not tried on a real device; 2026-12-12: 0.8.8 (import from Notion, Evernote, Word and CSV files) built, not tried on a real device; 2026-12-12: 0.8.7 (theme maker with contrast check and theme codes, choose and move buttons, optional home screen, statistics and graph view) built, not tried on a real device; design check of every new screen in light and dark done on screenshots made by `SHOTS_DIR_087`; 2026-12-09; 0.8.6 (update check fixed, your own order in the page list, pages for calendar events, bars for long all-day events, double-click rename, calendar layout) built, not tried on a real device; 2026-12-07: 0.8.5 (calendars from the internet, tag colours, archive, rename and merge tags, tag suggestions, a loop over the text, a white pen colour) built, not tried on a real device; 2026-12-04: 0.8.4 redone after the owner tried it (calendar as a page, repeats, own calendars, live preview), released, the new parts not tried on a real device; 0.8.3 (daily notes, templates, an optional calendar, the 3DS connection fix) built, not tried on a real device; 0.8.2 (tabs, smart typing, hidden addresses and code-only pairing, Linux pen pressure and pinch, two small 3DS changes) built, not tried on a real device; 0.8.1 (the 3DS app updates itself) built, not tried on a 3DS, its Linux eraser and rear button tried by the owner and working on the canvas; 0.8.0 (sync with the 3DS: pairing by QR code, chosen pages, read-only) built, not tried on a 3DS; 0.7.11 (3DS crash on a zoomed drawing fixed, faster opening, a text/drawing button, smoother drawings, a finer line width) built; 0.7.10 (the 3DS shows the notes folder again) tried by the owner on a 3DS; 0.7.9 (copy and paste with the loop, eraser size, releases with their notes) built; 0.7.8 (the 3DS app reads the notes folder itself, the licence, round colour dots) built, the 3DS part not tried on a 3DS; before that 0.7.2, 0.7.3, 0.7.4, 0.7.5, 0.7.6, 0.7.7 (one version per feature: 0.7.2 the Fedora check and math (`$x^2$` and `$$` blocks), 0.7.3 code blocks with a language, colours and folding, 0.7.4 footnotes, 0.7.5 headings that fold, 0.7.6 tables with moving, sorting, alignment and formulas, 0.7.7 the first 3DS app, reading pages copied to its SD card) built, not tried on a real device; 0.7.1 (fixes after trying 0.7.0) built, not tried on a real device (smooth drawing with animations, the line in the text while drawing, Markdown view, double-tap dots, grip cursor, no step count in a video, fast conflict copies on a phone; the Android app as a release build instead of a debug build); 0.7.0 released, not tried on a real device (animations in pages); 0.6.9 merged (fixes after testing 0.6.8: the sync list on both devices, Find in page, ink on slides, the page place, the page list and Settings; not tried on real devices yet); 0.6.8 released (the last hardening version of the 0.6 line: Sync now waits, pen keys, readable dark pen colours, "Keep on this device", security check of the line; not tried on real devices yet); 0.6.7 released (folders sync, ink over the text shows after a sync; tried by the owner on a computer, a tablet and a phone); 0.6.6 released (sharing into ScaleNote and quick capture; not tried on real devices yet); 0.6.5 built (storage and search); 0.6.4 released (sharing with other people); 0.6.3 released (fixes and requests after testing 0.6.1); 0.6.1 released (sync over a hotspot or cable); 0.6.0 built (partial sync in the core, no new screens); 0.6 plan written (`docs/v0.6-plan.md`); 0.5.9 built (canvas edges setting, for a tester); 0.5.8 released (Settings cleanup, per-page options, Tailscale sync, faster phone PDF import, canvas region grip); 0.5.7 released.

## Assistant: the right parts of a long page (branch `feature/assistant-right-pieces`, for the release notes of 1.0.11)

The first step of a better "harness": the program around the model decides what it gets to read.

- Of a page that is too long, the pieces that fit the question are sent (`web/ai/pieces.js`), word for word and in the order of the page. Before, only the first 6,000 characters were sent, whatever the question was. Without a word to go by ("summarise this page"), pieces from all over the page go along.
- Other pages keep their room next to a long page. Before, they got none while the answer still said "Also read". Now only pages that were really sent are named. Finding them goes by rare words first, and by other forms of a word.
- A long talk no longer pushes the page out. A computer with 15 GB of memory and a graphics card of 4 GB or more gets twice as much text.
- What a page does not explain, the model explains from what it knows. A test with exam questions showed strong models stopping at "the page does not say that".
- An answer may be twice as long, because long sums were cut off halfway.
- A model leaves the memory after 3 minutes without a question, not 10.

Tested here with real models on a computer without a graphics card, one run each, so this shows a direction and no exact score:
- A page of 185,000 characters and three questions about something far down on it, Gemma 4 E2B: 0 of 3 right before, 3 of 3 now.
- Qwen 3.5 9B, eight exam questions it had refused to answer: it now answers five or more of them instead of saying that the page does not tell. One question it had right before was cut off by the limit of this trial. One still ends in "the page does not say". A phone number and an amount that are not on the page are still reported as missing.
- Not tried: a graphics card with the larger amount of text, a phone, the packaged app, and the 3 minutes by the clock.

## Assistant: clearer instructions for the models (branch `feature/assistant-instructions`, for the release notes of 1.0.11)

A test of ten models showed that several mistakes came from what ScaleNote told them. Changed: general questions are answered without looking for them in the page (when nothing of the notes goes along, the instructions do not mention notes at all); a correction replaces only the wrong word; flashcards get an example, and cards written without spaces around the colons, or without colons after a question mark, are read too.

Tested here with one real model (Gemma 4 E2B, one run), against the score it had with the old instructions on another computer: correcting a page went from 40 to 100, general knowledge from 67 to 83, flashcards from 100 to 97, Dutch and other languages stayed the same, and "admitting it doesn't know" went from 80 to 60 (one question of five: it made up an enzyme). The marking was made fairer in between, so small differences say nothing. Correcting was measured before the last change to the instructions for general questions. Not tried with the other models or on a real device.

## Assistant: "Suggest a change" with every model (branch `fix/assistant-change-any-model`, for the release notes of 1.0.11)

- With EuroLLM, "Suggest a change to this page" always ended in "That is more text than this model can read at once". The engine cannot hold that model to a fixed shape of answer and refuses. ScaleNote now asks once more without it; the shape is told in words as well.

## Own themes (branch `feature/theme-maker`, for the release notes of 1.0.11)

- Settings, Look, "Your own themes" is a list with small pictures: Use, Edit, and copy, share or remove behind the three dots. A theme is made in a box of its own (`web/thememaker.js`): start from any built-in theme, nine colours, a preview, one line that says whether it is easy to read with "Fix it". Nothing changes until Save.
- Page list, chosen row, code, highlight, grey text and lines are worked out until they are picked (`EXTRAS` in `web/themerules.js`). A code with such colours starts with `SN2.`; ScaleNote 1.0.10 and older refuse it, saying it is not a theme code. Themes with three colours still give `SN1.`.
- Tested in Chromium only; the colour window of Linux, Windows and Android was not tried.

## Assistant: less memory (branch `fix/assistant-memory`, for the release notes of 1.0.11)

- On a computer the engine kept earlier questions in memory, up to 8 GB on top of the model (its own default). That is off now. Seen with the real engine: 2.9 GB in use with a model of 0.5 GB after some seventy questions. How much is left with the change was not measured.

## For the next version (no release of its own)

- Branch `fix/event-delete-button`, for the release notes of 1.0.11; tested in Chromium only, not on a device or in the packaged app:
  - The Delete button of an event has its name on it and is red.
  - Today is a filled round in the calendar.
  - In the week view the lines of the days run straight on into the hours. On Linux they drifted, because only the hours have a scrollbar.
  - Keys in the calendar: 1 to 9 show that many days from the chosen day, W the week, M the month. They are in the list of shortcuts.
  - The assistant's icon is a robot's face; a speech bubble looked like a place for comments.

## Test build: compare the assistant's models (branch `feature/model-test`, not to be released)

- Settings, Assistant, "Test the models": every picked model gets the same questions, one model after another; what is missing is downloaded first. The scores and the wrong answers become two pages in the notes ("Model test" and "Model test, wrong answers").
- The questions and the marking are in `web/ai/testquestions.js`. Tried here with the real 0.8B model only (an earlier set of the questions: 35 out of 100). Larger models did not fit in the memory of the build machine.
- "Your own questions": a file with questions, pictures and right answers of one's own (`web/ai/testpack.js`), such as old exams. The owner has such a file; it must not go into this repository, since exams and lecture slides belong to others. It can also ask on after an answer, to see whether a model helps without giving the answer away.
- Everything each model said is written to pages in the folder "Model test answers", also what was marked right.
- The owner runs it on his computer. From the scores comes what the list of models says about each one, in plain words.
## Assistant: "Suggest a change" with every model (branch `fix/assistant-change-any-model`, for the release notes of 1.0.11)

- With EuroLLM, "Suggest a change to this page" always ended in "That is more text than this model can read at once". The engine cannot hold that model to a fixed shape of answer and refuses. ScaleNote now asks once more without it; the shape is told in words as well.

## 1.0.10: built, not tried on a real device (new settings, movable buttons, your own model files)

Branch `feature/settings-clean-up`; 1.0.9 is merged and released. The owner found the settings chaotic, compared other apps, and approved a sketch of every screen before this was built.

- `web/settings.js` is the window, `web/settingparts.js` the rows, `web/settingstabs.js` what is on each tab. Larger screens: `buttonsettings.js`, `keepsettings.js`, `calendarsettings.js`, `ai/models.js`, `syncpairing.js`.
- `core/src/ai/own.rs`: a `.gguf` file of one's own. `core/src/sync/keep.rs`: `preview` and `set_choices`.
- Pens: `heldTool` in `web/penbridge.js`, used on the canvas and over the text.
- **Tested here:** see the pull request.
- **Not tried:** any of it on a real device. In particular dragging buttons with a finger or a pen, both buttons of real pens (and what the Pen test calls them), a real `.gguf` file with the engine, freeing space with a real second device, and Back on Android from a screen inside a tab.
- **Not built, moved to the next version:** notes from other apps opening properly, the page menu, the `/` menu and the colours of events. A calendar that can be changed on both sides (Nextcloud) is planned later.

## 1.0.9: built, not tried on a real device (a notes folder of your own on Android, test version)

Branch `feature/android-notes-folder`, on top of `feature/v1.0.8`.

- `core/src/sync/linked.rs` decides what is copied, `src-tauri/src/linked.rs` and `scripts/android-folder.mjs` (Kotlin) reach the folder, `web/linkedfolder.js` has the settings and the questions.
- **Tested here:** see the pull request.
- **Not tried:** any of it on a real phone or tablet. In particular Android's folder screen, a folder with many files, an SD card, other apps writing at the same time, and folders of other apps such as Nextcloud. Do not promise Nextcloud or Google Drive before that.
- **Not built:** a guide for using it with other sync apps, and copying the colours of folders.

## 1.0.8: built, not tried on a real device (fixes for lost content, and Android)

Branch `feature/v1.0.8`, on top of `feature/new-readme`.

- Copying and pasting: `web/nodeattrs.js`, `web/copytext.js`, `web/clipboard.js`. Typing with a block selected goes below it.
- Sync: `core/src/sync/samepage.rs`. Saving at least every 10 seconds while typing goes on (`web/autosave.js`).
- Android: the row above the keyboard (`web/keybar.js`), the block menu beside the line, swiping the calendar (`web/swipe.js`), the themed icon.
- The top bar keeps room for the save message. Releases without the pre-release label, and a start check on Arch in `build.yml`.
- "Ctrl K" in the search box was already hidden on Android; nothing was needed.
- **Tested here:** see the pull request.
- **Not tried:** any of it on a real phone or tablet. In particular the row with real on-screen keyboards, typing with a picture selected with such a keyboard, the swipe beside Android's own Back swipe, the themed icon on a home screen, and copying to real Word and email programs.
- The notes folder of your own on Android became 1.0.9.

## README: rewritten (no change to the app)

Branch `feature/new-readme`; 1.0.7 is merged and released. See DECISIONS.md, 2026-12-30.

## 1.0.7: built, not tried on a real device (ink over the text in Split)

Branch `fix/ink-in-split`; 1.0.6 is merged and released. The owner saw in a recording that ink over the text was missing in the Split view and appeared in the Text view. The ink layer was put away whenever the canvas opened; now only when the canvas is shown alone (`showInkBesideCanvas` in main.js).

## 1.0.6: built, not tried on a real device (pages inside a page, Android safety, stress tests)

Branch `feature/v1.0.6`; 1.0.5 is merged and released. Asked for by the owner: `/page` as in Notion, a stable app under stress, and Android safe against attacks and lost files.

- `/page` and "New page inside" (`web/subpages.js`): a subpage lies in a folder with its page's name. Renaming and moving are done together in the core, or not at all.
- Android: backup file (`core/src/backupzip.rs`, `BackupBridge.kt`), update check, backup rules, share check, `RendererGuard.kt`.
- `snow` 0.10.3.
- Linux: own scrollbars (`own-scrollbars` in style.css). Reported by the owner with a screenshot; reproduced and checked in WebKitGTK 2.52, which paints its floating scrollbars above menus. The browser tests use Chromium and cannot show this.
- Linux: the page list keeps its place when it is drawn again (video from the owner; reproduced in WebKitGTK: 900 to 0 before, 900 after).
- Canvas: paper lines scale down with the drawing below 100% (video from the owner). Not tried on a tablet yet.
- New stress tests: `core/tests/stress.rs`, `tests_service.rs` (two devices edited hard) and `tests/stress.spec.mjs` (random presses, typing and dragging).
- **Tested here:** see the pull request.
- **Not tried:** any of the Android parts on a real device or emulator: saving and restoring a backup file, updating from 1.0.6 to a later version, the restart after the page view ends, sharing from another app. The 3DS with the new encryption library was only checked by the recorded handshake test.
- **Open:** the notes on Android are still in the app's private storage. Registering the package name and key with Google is still to be done by the owner; without it, updates may need extra steps once Google's check reaches direct downloads.

## 1.0.5: built, not tried on a real device (tutor and memory, flashcards from a page, study sync, calendar)

Branch `feature/v1.0.5`. 1.0.4 is merged and released. The owner asked for five things, chosen by the builder:
1. Tutor mode and memory in the assistant panel. Built.
2. Flashcards proposed from a page, with the Accept box. Built.
3. Flashcard progress joins across your own devices after a sync. Built.
4. Dragging calendar events with a finger (hold first). Built.
5. "This and later days" for repeating events. Built.

Also fixed: the model copy failed after 1.0.4 was merged, so its nine phone models could not be downloaded.

- **Tested here:** see the pull request.
- **Not tried:** any real model as tutor or card maker; touch dragging on a real tablet or phone; study sync between two real devices.
- **After merging:** the model workflow copies about 46 GB; the phone models can be downloaded when it has finished.

## 1.0.4: built, not tried on a real device (finding the home server, the Android assistant's pictures, changes and models)

Branch `feature/v1.0.4`. It also carries the faster model copying of PR #171.

Asked for by the owner:
1. Android assistant: look at drawings and pictures. Built (the two Gemma E models).
2. Android assistant: suggest changes, with the Accept box. Built.
3. Android: the extra models, including large ones, and the Hugging Face sign-in. Built: nine more phone models (Ministral 3 3B and 8B, Qwen 4B, 8B, 9B and 14B, Gemma 4 E4B and 12B, Ornith 9B), search of Hugging Face for `.litertlm` files, token encrypted with the Keystore.
4. Settings > Sync finds the home server on the network or Tailscale. Built.
5. Fixed: the assistant panel under the status bar on a phone.

- **Tested here:** see the pull request for what was run.
- **Not tried:** anything on a real Android device (no model has run there, no picture or change, no Keystore); finding a server on a real network or over Tailscale; the panel fix on a phone.
- **After merging:** the new phone models can be downloaded only when the model workflow has finished; this is many gigabytes.

## 1.0.3: built, not tried on a real device (Android assistant, Hugging Face sign-in, pens and line colours)

Branch `feature/v1.0.3`; 1.0.2 is merged.

- Canvas: the outline round the sheet is gone; horizontal and vertical paper line colours; up to 5 ready pens and highlighters per drawing (drawing format 8).
- Android: first assistant, text only, no suggested changes, three models on their own list (`phoneModels`), engine LiteRT-LM.
- Computers: Ministral 3 3B and 8B, Ornith 1.5 9B (tagged good for code, never the suggested one), Hugging Face sign-in with a read token.
- Downloads show speed and time left.
- Fixed: every download of a model piece stopped after 60 seconds (seen by the owner with Gemma 4 E4B); it now asks again and carries on.
- Answers are shown with their Markdown; own messages and the model's look different.
- Chat: it stays on the screen, can be scrolled while an answer is written, the box empties on send, speed says tokens per second, and the model is told which part of the page is typed text.
- EuroLLM is offered for English too (it was listed as Dutch only).
- The build fails when the release list the updater reads passes half its size limit.

- After the merge the model upload stalled for over an hour on one piece. The script now copies four files at a time, phone models first, retries a stalled transfer and no longer counts a half-uploaded piece. Tried with stand-ins for `gh` and `curl`, not yet on GitHub.
- **Tested here:** unit and Rust tests; browser tests with stand-ins; the Android release APK builds with the assistant in it (before the Hugging Face and speed work, which change no Android code).
- **Not tried:** anything on a real Android device (no model has ever run there); a real Hugging Face sign-in or gated download; loading Ministral or Ornith; Windows.
- **After merging:** the phone and new computer models can be downloaded only when the model workflow has finished.

## 1.0.2: built (assistant model verdicts, larger models, models from Hugging Face)

Owner, 2026-12-27: 8B models run fine on his computer, but the assistant called them slow. Branch `fix/v1.0.2-model-verdicts`. The speed verdict now looks at the number of processor cores, and the graphics card is read from the system before the engine is downloaded. The limits are still estimates.

Owner, 2026-12-27: keep the project's own list, also let people get models from Hugging Face, and do the choosing on Settings > Assistant and not in the narrow side panel. Built: a search of Hugging Face (`core/src/ai/hub.rs`, `web/ai/models.js`); files cut into several parts are not offered, and gated models are refused. Tested here with a made-up stand-in for Hugging Face only: **no real search or download from it has been tried.**

Also added: EuroLLM 22B, Qwen 3.6 27B and 35B, Gemma 4 26B and 31B. The model workflow now fetches one piece at a time, because the largest files do not fit on its machine.

- **Tested here:** unit and Rust tests; the mirror script against a local file with a stand-in for `gh`.
- **Not tried:** a computer with an NVIDIA or AMD card; Windows; loading any of the five new models. They can be downloaded only after the model workflow has finished.

## 1.0.1: built, not tried on a real device (first version of the AI assistant)

Owner, 2026-12-25: the assistant as 1.0.1. Branch `feature/v1.0.1-ai-assistant`, on top of `feature/v0.9.1-3ds-ink` (which holds 1.0.0; 1.0.0 is not on `main` yet, so merging this to `main` brings 1.0.0 along and releases only v1.0.1). Release notes `docs/release-notes/1.0.1.md`, checklist `docs/security-checklist-1.0.1.md`, decision in DECISIONS.md (2026-12-25).

Built: the switch in Settings (off by default); one panel with a model list, hardware check and fit verdicts; download with resume, checking and "Add a file you have"; asking about the open page, its drawing, pictures and PDF slide text, and other pages; a suggested change with Accept and Reject; the job that copies the models into the project's releases.

- **Tested here:** unit and Rust tests; browser tests with a stand-in engine; design check of the new screens in light and dark; the Rust code against the real llama.cpp b11669 on Linux (processor only) with the 0.8B model (start, refuse a wrong key, answer, fixed-shape change).
- **Not tried:** any real computer of the owner; Windows (engine start, unzip, hardware check); a graphics card; every model except 0.8B; pictures through the app with a real model; the download from the project's release (it does not exist until the models job has run on `main`); the packaged app.
- **Known limits:** the 0.8B model read a test picture badly; a crash can leave `llama-server` running; Stop during the first reading of a long question takes effect when the first word arrives.

## 1.0.0: built, not tried on a real device (accessibility pass and checks)

Owner, 2026-12-21: 1.0.0 before 1 January 2027, with the 3DS ink kept (0.9.1). Branch `feature/v1.0.0-hardening`, stacked on `feature/v0.9.1-3ds-ink` (pull request for 0.9.1 first). Release notes `docs/release-notes/1.0.0.md` (two parts: since 0.9.1, since 0.9.0), checklist `docs/security-checklist-1.0.0.md`, decision in DECISIONS.md (2026-12-21). Version 1.0.0 in every version file; no new dependency.

Built:
1. **Accessibility fixes** found by an axe-core scan of the empty window, an open page and every Settings tab in light and dark (`web/main.js`, `web/settings.js`): the Search button is named by its visible text, a hidden top heading in the sidebar, Settings subheadings are h2, Settings panels have a tab stop.
2. **Checks:** `npm audit --omit=dev` 0 vulnerabilities; no `unwrap()`/`expect()` outside test code in Rust.

- **Tested here:** 645 unit tests; the axe scan shows no violations; the browser suite (`tests/editor.spec.mjs`) passes: 575 tests, none failing.
- **Not tried:** a real screen reader; everything listed for 0.9.1 on a 3DS; Android and Windows builds (the release workflow makes them); all of 0.9.0 and 0.9.1 on real devices.
- **Not done:** writing over the text on the 3DS, erasing synced strokes there, flashcards on the 3DS (1.1).
- **Owner:** the Android package name is kept; he handles the registration with Google.

## 0.9.1: built, the 3DS screens not built here, not tried on a 3DS (writing on the 3DS)

Owner, 2026-12-21: wants 1.0.0 before 1 January 2027 (his reason: Google's new rules for apps outside Google Play), and chose to keep the 3DS ink in it. Branch `feature/v0.9.1-3ds-ink`. Release notes `docs/release-notes/0.9.1.md`, checklist `docs/security-checklist-0.9.1.md`, decision in DECISIONS.md (2026-12-21). Version 0.9.1 in every version file; no new dependency.

Built:
1. **The computer takes strokes from a reader** (`sync/readerink.rs`, `KIND_INK` in `exchange.rs`): checks and rebuilds each stroke, adds it after the existing items of a chosen page's drawing, never replaces or removes, skips strokes already there. Rust tests: eight unit tests and an end-to-end test through a real service.
2. **Waiting strokes on the 3DS** (`clients/3ds/source/ink.c`): one small file per drawing outside the notes; undo and an eraser on those strokes; the text that is sent. C tests with the address and undefined-behaviour checkers.
3. **The sync sends them first** (`sync.c`, `send_ink`): then the list and the drawings come back holding them. What is turned down stays and is counted. Tested with the real C code against a real service (`tests_reader.rs`, commands `draw` and `inksync` of `client_host.c`).
4. **Writing with the stylus** (`write.c`, and `main.c`, mode `MODE_WRITE`): pen, highlighter, eraser, 17 colours, 6 widths, undo, moving over the sheet; X or the Write button on a page; the whole sheet on the top screen with a frame round the bottom screen's part; waiting strokes also show in the page's whole-drawing view. After a sync the open page is read again. The logic in `write.c` has C tests; the screens and keys in `main.c` do not (see below).

- **Tested here:** 645 unit tests and the Rust core tests (409) (including the new ones) pass; the 3DS host tests (`clients/3ds/tests/run.sh`) pass, including the new `ink` and `write` tests.
- **Not tried:** everything on a real 3DS: stylus feel, speed with a big drawing, the SD card (writing the waiting file after every stroke), the buttons. `main.c` could not be built here (no devkitARM): the new code was only checked for syntax against stand-in headers, so the first real build is CI's. A computer older than 0.9.1 hangs up on the new request.
- **Not done (still open for 0.9.x or 1.1):** writing over the text of a page on the 3DS (ink there is anchored to blocks of the text by number and tag), erasing strokes that were already synced, shapes and sticky notes, flashcard review on the 3DS, zoom while writing.

## 0.9.0: built, not tried on a real device (date settings, reminders, flashcards; the 3DS part is not started)

Owner, 2026-12-17: reminders on every event (also Windows), date settings (date and time format, first day of the week), flashcards, quizzes and spaced repetition, all in 0.9.0 so study tools move from after 1.0 to before it. Branch `feature/v0.9.0-reminders-flashcards`. Release notes `docs/release-notes/0.9.0.md` (two parts, since 0.8.10 and since 0.8.0), checklist `docs/security-checklist-0.9.0.md`, decisions in DECISIONS.md (2026-12-17).

Built:
1. **Date settings** (`web/regionalrules.js`, `regionalnow.js`, `regionalsettings.js`): date format, 12/24-hour clock, first day of the week (the week rules read it from `setFirstDay`), week numbers in the month and week view. Applied to the calendar, the home screen and dates shown with `say()`.
2. **Reminders** (`web/reminderrules.js`, `reminders.js`, `remindersettings.js`, `src-tauri/src/reminders.rs`): `remind` property per event, opt-in switch with defaults for new events and internet calendars, a list of the next 3 days handed to Rust; a timer thread on computers, the phone's alarm system on Android (`tauri-plugin-notification` =2.8.1); missed reminders shown late on computers; no title with the app lock on.
3. **Flashcards, quizzes, spaced repetition** (`web/cardrules.js`, `studybox.js`, `src-tauri/core/src/study.rs`): cards in pages with `cards: true` (`Q :: A`, `Q ::: A`, or `Q`, `?`, `A`), a review with Again/Hard/Good/Easy, a quiz with four choices or self-marking and a score, missed cards asked sooner. Progress in `.scalenote/study.json` (this device only for now).

4. **Search in pictures** (`picture_words` in `src-tauri/core/src/search.rs`): the words kept beside imported PDF slides are searched with the page (200 pictures and 400,000 characters per page at most); a Rust test. And the internet event box closes on an outside press (`web/subsbox.js`).

- **Tested here:** 645 unit tests pass (new: regional, reminder rules and text, cards); Rust core tests pass (399, including the study file) and the four `reminders.rs` tests in the Tauri crate, which now compiles on this machine for the desktop; browser tests for date settings, reminders and flashcards. The full browser suite and design check screenshots: see the pull request for the run.
- **Not tried:** the notification plugin on Android (not built here), real notifications on Windows and Linux, a reminder at its real time, the 3DS (nothing changed there), card pictures from a real vault, and the study file on a big vault.
- **Not started (still 0.9.x):** the 3DS ink (drawing over text, canvas, pen tools, undo, ink sync) and flashcard review on the 3DS. The 3DS app builds and runs in an emulator here, so these can be started, but they could not be tried with real input.
- **Known limits:** study progress is not synced; editing a card's question starts the card again; reminders on a computer need the program running; reminders for events more than 3 days away are worked out later.

## 0.8.10: built, not tried on a real device (size in the sync preview, resizing events, more made themes)

Owner, 2026-12-15, after his first sync with the home server: "1212 files" in the preview scared him; showing the data size (his folder is 72.5 MB) is not scary. Branch `feature/sync-preview-size`. The preview now says "{n} to send to {name} ({size} of data)" and the same for receiving (`transfer_bytes` in `sync/engine.rs`, `send_bytes` and `receive_bytes` in the preview, `previewLines` in `web/syncrules.js`). A file changed on both devices is not counted (both versions are kept). The sentence has no size when it is not known (an old reply). Version 0.8.10 in every version file; release notes `docs/release-notes/0.8.10.md`; checklist `docs/security-checklist-0.8.10.md`.

- **Resizing events and more made themes** (owner, 2026-12-16, both from the list of gaps): drag the bottom edge of a timed event in the week (`resizedEnd` in `web/calendarrules.js`, `resizeBlock` in `web/calendarview.js`; mouse and pen; Escape cancels; a night event has no handle). Made themes are now a list `customThemes` of up to 8 (`web/appearance.js`: `normalizeMadeThemes`, `madeTheme`, `nextMadeId`; `web/thememaker.js`: "Theme to change", "Make another theme"); the old single theme is read as id `custom`. Also fixed: letting go after Escape during an event drag opened the box. Tests: `resizedEnd` unit test, three appearance unit tests, browser tests for resizing and the theme maker. Not tried on a real device: dragging with a real pen, the theme list in the packaged apps.
- **Month events per day** (owner, 2026-12-15: a third event fit in a tall cell but "+1" was shown): `monthCapacity` in `web/calendarview.js` measures how many lines the cell has room for (one kept for "+n", between 2 and 8) and draws the month again when that changes; narrow screens are unchanged. Browser test "a tall month cell shows more than two events".
- **Tested here:** unit test for the sentences; Rust test of the totals (`compare_shows_the_plan_and_changes_nothing_anywhere`); browser test of the first-sync panel ("72.5 MB of data"); all 613 unit tests and 396 Rust tests pass.
- **Not tried:** the Tauri crate (CI builds it) and a real first sync.

## 0.8.9: built, not tried on a real device (calendars across devices, dragging, Home button, paste anywhere)

Owner, 2026-12-15: answers to the open questions of the plan (move up and down, month bars, calendar sync, dragging: add; 0.8.6 to 0.8.8 are tagged and released: yes; Android account: later; real devices: he tests every update), plus a Home button, paste anywhere with the loop copy and a pen triple tap, a PDF search bug, an empty-looking list at start and the window size after an update. Branch `feature/v0.8.9-calendar-canvas-home`. Release notes `docs/release-notes/0.8.9.md`, security checklist `docs/security-checklist-0.8.9.md`. Version 0.8.9 in every version file. One new dependency, tauri-plugin-window-state 2.5.0 (pinned, desktop).

Built:
1. **Home button** (`#openHome`, first of the bottom buttons, shown while the home screen is on) and **Move up / Move down** in the page menu with "List this folder by name" (`web/treeorder.js`).
2. **Month bars** for events over several days (`multiDayKeys`, `allDayLanes` in `web/calendarview.js`).
3. **Dragging events** (mouse and pen; week: time and day in 15 minute steps; month: day; Escape cancels; repeating events move one day; internet events are fixed).
4. **Internet calendars across devices**: `calsub.rs` (`changed`, removals list, `export`, `merge`, `decode_shared`), `sync/calsync.rs` and `service.rs` (`KIND_CALENDARS`), the Tauri command `calsub_sync`, called when the calendar page opens and every 5 minutes.
5. **Paste anywhere**: the sheet's menu (right click, or three pen taps, `web/pentaps.js`) with Paste here, Copy, Delete.
6. **PDF phrase search** across pieces (`findAcross`), also for pages imported as pictures.
7. **Bigger window buttons on Linux** (`src-tauri/src/titlebuttons.rs`, a GTK style: 44 px wide and tall, 4 px between). Not tried on a real desktop.
8. **Opening your notes** note in the list at start; **window state** kept (size, place, maximised), saved before the update restart.

- **Design check:** screenshots of the Home button, the page menu and the month bar in light and dark (`SHOTS_DIR_089`, `ONLY=none`) were looked at; nothing off.
- **Tested here:** Rust core tests (396 pass, including two real services handing calendars over and a share partner refused); new unit tests for tree order, find, all-day lanes, move times and pen taps (613 unit tests pass); browser tests for each new part, and the whole browser suite passes.
- **Not tried:** the Tauri crate (it cannot be built here, CI builds it), calendar sync between two real devices, the window state (also after an update restart), the pen triple tap on a real pen, dragging with a real pen, the PDF fix on the owner's real PDF.
- **Known limits:** a finger cannot drag an event; the window buttons are GTK's own and only restyled (a theme may ignore it); the tap dots of a drawing pen are taken back by undo (tried only with the loop tool here); a device older than 0.8.9 cannot hand over calendars.

## 0.8.8: built, not tried on a real device (importers: Notion, Evernote, Word, CSV)

Owner, 2026-12-12: "build v0.8.8", the version the plan had kept for the importers. Branch `feature/v0.8.8-importers`. Release notes `docs/release-notes/0.8.8.md`, security checklist `docs/security-checklist-0.8.8.md`. The version is 0.8.8 in `package.json`, `package-lock.json`, `tauri.conf.json`, both `Cargo.toml` files and `Cargo.lock`. One new dependency, `fflate` 0.8.4 (pinned), for unzipping. No change on the Rust side and none on the 3DS.

No plan document for the importers existed, so what each one reads and writes was chosen here and is in DECISIONS.md (2026-12-12, importers). The owner has not yet said whether it is what he wants.

Built (web side only; everything goes through the existing create folder, create page, write page and save picture functions):

1. **Import box.** Settings, Files, "Import from another app", and "Import notes" in the search box. Choose the app, choose the file(s), see how many pages and pictures will be made and what is left out, then Import. Stop keeps the pages already made. Everything goes into one new folder named "Imported from ...". `web/importbox.js`, `web/importrules.js` (what a plan is, names, limits), `web/importrunner.js` (carries a plan out; the backend is passed in so the tests use a pretend vault).
2. **CSV.** `web/csvrules.js`, `web/importcsv.js`. One page per file with a table; comma, semicolon or tab; quotes and line breaks inside cells; 5 MB, 5000 rows, 60 columns.
3. **Evernote.** `web/xmlrules.js` (small XML reader, no entity expansion), `web/enmlrules.js` (note text to markdown), `web/md5.js` (Evernote names a note's attached files by their MD5), `web/importenex.js`. One folder per notebook file, one page per note, the date as a `created` property, tags as `#tags` on the last line, tasks, tables, links, pictures and PDFs.
4. **Word.** `web/importdocx.js`. Headings (found by Word's own style names, so a Dutch Word file works), bold, italic, strike through, links (web and mail only), lists, tables, pictures.
5. **Notion.** `web/importnotion.js`. Markdown & CSV export, also a zip of zips. Notion's ids are dropped from names, folders are kept, links between pages become `[[links]]`, pictures are kept, CSV databases become pages with tables, the repeated title line is dropped.
6. **Zip reader.** `web/ziprules.js`: limits and name checks around fflate.

- **Tested here:** 597 unit tests pass (new: csv, zip, xml, md5, import rules and runner, Evernote, Word, Notion; including a zip that lies about a size, a file with its own entity, 200000 csv rows, 2000 notes and 20000 paragraphs). Four browser tests (CSV with a bad file, Evernote with tasks and a picture and text that looks like markdown, Word with a heading, list, link and picture, Notion with folders, links, a table and a picture that opens a linked page). Screenshots of the import box in light and dark (`SHOTS_DIR_088`) were looked at.
- **Not tried:** real exports from the apps themselves (the test files were written by hand from the formats), the packaged app, Android file choosing for .enex and .zip, big files on a phone (an Evernote file is read whole into memory; the limit is 100 MB).
- **Known limits:** pages whose markdown the editor cannot write back exactly the same (some Notion markdown) open as one plain text block, nothing is lost; attached files other than pictures and PDFs are not kept, only their names; Word headers, footers, footnotes, text boxes and comments are not read; Notion's HTML export is not read; no import of Notion databases as database views; no page ids or created dates from Notion; Evernote notebooks stacks are not kept as folders in folders.

## 0.8.7: built, not tried on a real device (theme maker, buttons, home screen, statistics, graph view)

Owner, 2026-12-12: "Combine this all into 0.8.7 and start building". 0.8.7 holds both groups that were planned for 0.8.6 and 0.8.7: the theme maker group (theme maker, contrast check, theme codes, customisable toolbar and sidebar) and the opt-in group (home screen with widgets, statistics, graph view). Importers stay for the version after. Branch `feature/v0.8.7-themes-and-home`. Release notes `docs/release-notes/0.8.7.md`, security checklist `docs/security-checklist-0.8.7.md`. The version is 0.8.7 in `package.json`, `package-lock.json`, `tauri.conf.json`, both `Cargo.toml` files and `Cargo.lock`. No 3DS change.

Slices, in build order:

1. **Theme maker: done.** `web/themerules.js` (three colours and a kind become the full colour set, nudged until readable; the contrast check; theme codes `SN1.…`), `web/thememaker.js` (Settings, Look: make a theme, colour pickers, the contrast list, copy a code, use a code), the "custom" theme in `web/appearance.js`. A made theme sits on the built-in light or dark theme of its kind (`data-theme` stays `light` or `dark`, plus `data-custom="true"`) and sets its colours as inline properties, so every rule written for light and dark still applies. A code carries only three colours, the kind and a name of at most 24 letters; anything else is refused.
2. **Customisable top bar and page list buttons: done.** `web/layoutrules.js` (which buttons, their order, hidden ones, the top bar at the top or bottom; unknown ids are dropped, missing ones come back at the end), `web/layoutsettings.js` (Settings, Look, "Buttons": a tick box and Up and Down for each button), applied in `applyLayout` through a CSS order and a `layout-hidden` class, not the `hidden` attribute the app uses itself. Customisable: find, favourite, history, draw over the text, page view and Markdown view in the top bar; daily note, templates, calendar, tags, archive and trash at the bottom of the page list. Pinned and never hideable: the page list button, back, forward and Settings. A hidden button still works from the search box (Ctrl+K) and its shortcut, except Find in page, which has Ctrl+F only. Not done: the "plus menu" the old plan mentioned (moving buttons into a menu), moving the format bar's buttons, arranging the page list's top part, dragging instead of Up and Down.
3. **Home screen with widgets (opt-in): done.** Off until switched on in Settings, Look, "Home screen"; while off nothing of it is on the page and its code (`web/homeview.js`) is never fetched. When no page is open it replaces the plain "no page open" line. Widgets, each with its own switch: this week (seven days, today marked; a day opens its daily note when daily notes are on), today (the events of the calendar and of calendars from the internet, repeats included; a line pointing to Settings when the calendar is off), recent pages, favourites. "Home" in the search box brings it back when a page is open. Rules in `web/homerules.js`, switches in `web/homesettings.js`, "Reset to defaults" turns it off. Not done: a widget for tasks, dragging widgets into another order, showing it on start-up over the last page, a Home button in the page list (the search box command is the only way back).
4. **Statistics (opt-in): done.** Off until switched on in Settings, Look, "Statistics"; while off nothing is counted, no button or search command exists and its code (`web/statsview.js`) is never fetched. What is kept is only the words gained per hour of each day (at most about 400 days), in the settings file on this device, never in a page and never sent anywhere. A page's properties block is not counted as writing, a page that got shorter adds nothing and takes nothing away. The Statistics box (Settings, "Show statistics", or "Statistics" in the search box): today (words, hours with writing, busiest hour), this week against last week, an optional writing streak (its own switch), a heat map of the last 26 weeks, the hours of the day over 30 days, and "Clear the numbers" (asks twice). Turning it off, or "Reset to defaults", stops the counting and keeps the numbers. Rules in `web/statsrules.js`. Not done: words per folder or tag, a goal, pages touched per day (the count is words, not pages), export of the numbers. The numbers are written at most every 30 seconds, so a crash can lose the last half minute of counting.
5. **Graph view (opt-in): done.** Off until switched on in Settings, Look, "Graph view"; while off there is no button or search command and `web/graphview.js` is never fetched. Opening it (Settings, "Show the graph", or "Graph view" in the search box; Settings closes first) reads the pages of the open folder in batches of 20, at most 400 pages and 200000 characters of each, and finds `[[links]]` with the same resolver as the page links (`web/graphrules.js`). Dots sized by number of links, the open page in the accent colour, names beside dots for up to 60 pages or well linked ones, a dot opens its page (click, Enter or Space), a choice between all pages and the pages two links around the open one, and a list of the most linked pages for reading without the picture. A note says how many pages were left out above the limit. The layout is a seeded force layout, so the same pages give the same picture. Not done: dragging dots, zoom and pan, filtering by tag or folder, links from tags, a graph beside the page. A big folder (400 pages) is laid out in under 4 seconds here, but not tried on a phone.
6. **Wrap-up: done** except what is listed under Not tried: version bump, release notes, security checklist, README, this file, the full unit and browser suites, screenshots.

- **Tested here (slice 5):** 9 unit tests for the graph rules (links found once per pair, embeds and links in code ignored, the 400 page cap, neighbourhood, most connected, a deterministic layout inside the box, 400 pages under 4 seconds), one browser test (off: no command and no button; on: four pages and two links, the list, a dot opens its page, the neighbourhood of the open page) and a screenshot checked by eye.

- **Tested here (slice 4):** 11 unit tests for the statistics rules (counting, hours, week against week, heat map levels, streak, cleaning of an untrusted file, reset keeping the numbers), one browser test (nothing counted while off, four words counted after it is turned on and not the six before, the heat map, hours chart, clear asks twice) and a screenshot checked by eye after the hours chart was found clipped and fixed.
- **Tested here (slice 3):** 6 unit tests for the home rules, one browser test (off by default with nothing on the page, on shows four widgets, a widget off, a page opens over it, Home in the search box, off again) and two screenshots checked by eye. The calendar events widget is only unit-tested; the browser test has the calendar off.
- **Tested here (slice 2):** 7 unit tests for the layout rules (including that every button named exists in index.html), one browser test (hide Tags, move Trash up, the bar at the bottom, Settings cannot be listed, a hidden button found from the search box) and a screenshot checked by eye; the whole browser suite (551 pass after fixing two tests that counted the drop-downs on Look).
- **Tested here (slice 1):** unit tests for the rules (12, including 3000 random themes and a set of invalid codes), the look-settings tests, the whole unit suite (489 pass) and a browser test of the theme maker (make, change a colour, bad code, good code, remove) with a dark screenshot checked by eye.
- **Design check (2026-12-12):** home, statistics, graph and Settings, Look, viewed in light and dark (`SHOTS_DIR_087`); the graph's top labels were clipped and the layout margin was raised. The full browser suite and 521 unit tests pass.
- **Not tried:** the packaged app; a real colour picker on Android; any of it on a real device. Not done in slice 1: sharing a theme as a file, more than one made theme, a made theme per kind (Light and Dark at once).

## 0.8.6: built, not tried on a real device

Owner, 2026-12-07 and 2026-12-08, after trying 0.8.5. Branch `feature/v0.8.6-calendar-and-sidebar`. Release notes `docs/release-notes/0.8.6.md`, security checklist `docs/security-checklist-0.8.6.md`.

- Done: "Import calendar" in the top bar (right); calendar fills the height with a thinner header; one bar for all-day events over several days (week view); pop-up beside the pressed event; event titles are not squeezed out; the now line over events; colours and a linked page for events of a calendar on the internet (kept in the looks file); pressing an event with a page opens the page (Shift opens the box); manual order in the page list by dragging between rows (kept per folder in the looks file); double-click renames a page; a new folder starts in rename; pen colours in colour-wheel order and a lighter dark grey; the block handle no longer shows over the calendar or the pen bar.
- Not done: the two screen recordings were only looked at as stills, so anything in them other than the pen bar tip and the stray handle is not known to be fixed; the multi-day bar is only in the week view, not the month; no "move up / move down" menu items or "back to by name" for the list order yet.
- Also in 0.8.6 (2026-12-09): the update check failed with "Could not check for updates" because GitHub's list of 20 releases (525 KB) was above the 512 KiB limit. Now 8 releases and a 1 MiB limit; the log gives the real reason. The owner deletes the v0.8.6 tag and release so CI releases 0.8.6 again from the fixed main. Apps on 0.8.5 or the first 0.8.6 cannot self-update and need a manual install.
- Untested on a device: everything above. The packaged app was not built here; CI builds it.

## 0.8.5: built, not tried on a real device

Owner, 2026-12-07: "I want it to be v0.8.5", with the calendars from the internet, the tag work planned for 0.8.5, a loop tool in the text-view pen bar, and a white pen colour in every drawing menu. Branch `feature/v0.8.5-tags-and-lasso` (it contains the commits of `feature/ics-calendar-subscription`, pull request 156). Release notes `docs/release-notes/0.8.5.md`, security checklist `docs/security-checklist-0.8.5.md`, screenshots made by the browser tests in light and dark (`SHOTS_DIR_085`).

**Calendars from the internet (.ics).** The owner keeps his subjects and self-study blocks in Google Calendar. A calendar is added by its secret iCal address, in "Calendars from the internet" in the calendar toolbar; nothing is fetched until one is added.
- Read only, never written to the vault, never synced, not pages. Events from it open in a read-only box.
- Rust (`calsub.rs`, `calendars.rs`) fetches over https only (8 MiB, 25 s, 4 redirects, must start with `BEGIN:VCALENDAR`) and keeps the last good copy. The address is in the Windows Credential Manager, elsewhere in a private file (see DECISIONS.md).
- JS (`icsrules.js`, `calendarsubs.js`, `subsbox.js`) reads time zones with daylight saving, all-day and multi-day events, repeats (daily, weekly, monthly, yearly, COUNT, UNTIL, EXDATE, changed and cancelled single days). A repeat rule it does not support shows the event once. Window: one year back to two years ahead. Read again when the copy is over 15 minutes old on opening the calendar, and every 5 minutes while it is open.
- New dependency: `ureq` 3.2.1 with rustls, pinned.
- Known limits: no reminders, attendees or attachments; the list is not synced (add it on each device).

**Tags and archive** (answers from the owner: suggestions only offer existing tags and are opt-in; the colour is on the chip only; archived pages are hidden from the list and search but kept in an Archive view).
- Tag colours (`tagcolours.js`, the Tags box, the chip in a page). Stored in `.scalenote/folder-icons.json` under `:tag:<lower-case name>`, so they sync like folder colours.
- Archive (`archived: true` in the page's properties, read by the page index; `archivedialog.js`; page menu and command palette). Hidden from the list, search, favourites, Tags and Linked from; links to archived pages still resolve.
- Rename or merge a tag (`Vault::rename_tag` in `tags.rs`, the `tag_rename` command, `tagsdialog.js`): body tags and the `tags:` property, nested tags follow, a page changed meanwhile is skipped, every change gets a history copy, and the tag's colour moves with it.
- Tag suggestions (`tagsuggest.js`, `tagsuggestrules.js`): off until switched on in Settings, Look. Existing tags only, from one letter on, most-used first, never the tag already typed in full.

**Drawing.**
- Loop tool over the text (`inklayer.js`): select by drawing around ink (a line with at least half its points inside is picked), drag it to other words (it is anchored again to the blocks it lands on), recolour it from the colour menu, delete it (button or Delete key), Escape lets go. Each is one step in Undo. Not done: resizing, copy and paste of the selection over the text.
- White (`canvasrules.js`, CSS `--pen-white`, the 3DS `canvas.c`): added at the end of the colour list, file format number unchanged. A drawing that uses white is read only on an older version, like any unknown colour.

- **Tested here:** unit tests (468 pass), core Rust tests (390 pass) including the new tag, archive and rename tests, 3DS host tests (pass; the known quirc ubsan note is unchanged), the whole browser suite, and a browser test for each new feature. Design check: screenshots of the Tags box (colours, rename), the Archive box, tag suggestions, the loop bar and the colour menu with white, in light and dark; the colour dots in the Tags box were ovals and are now circles.
- **Not tried:** the Tauri app crate (`calendars.rs`, `secure.rs`, the `tag_rename` command and the page index reply) was not compiled here (no WebKit libraries in this environment), so CI must build it. The Windows Credential Manager path. A real fetch from Google over https. All of it on a real device, in the packaged apps, with a pen on the loop tool.

## Also in 0.8.5: easier installs and updates (built, not tried on a real device)

Owner, 2026-12-04. Branch `feature/easier-installs`. It goes out with 0.8.5. Its notes are started in `docs/release-notes/0.8.5.md`.

- AppImage: asks once to add itself to the app menu; switch in Settings, This device (`src-tauri/src/appmenu.rs`).
- `.deb`: adds an update source, published by the release workflow on the `apt` branch. Needs the secret `APT_SIGNING_KEY` (`docs/linux-updates.md`); without it nothing changes.
- Publisher name ScaleNote. This does not code-sign anything.
- README lists and explains every file, recommends `-setup.exe` and `.AppImage`, and gives two ways to install the `.deb` with updates (owner: in the README, not on each release page).
- **Tested here:** unit and browser tests; the two app menu tests in Rust on their own; the two source scripts with a throwaway key, a stand-in package and `apt-get update` and download.
- **Not tried:** the real packaged AppImage menu entry, installing the real `.deb` with the source, the system's update program, the release workflow steps, the publisher name on Windows (also whether an installed copy updates cleanly over it).
- **To check before 0.8.5:** the security checklist for the app menu commands and the update source.

## 0.8.4: redone, released 2026-12-04

Owner, 2026-12-03, after seeing the released 0.8.3: "remake v0.8.3". The owner chose on 2026-12-04 to release it as 0.8.4; what was planned for 0.8.4 to 0.8.7 moves to 0.8.5 to 0.8.8. He then tried that release on Linux, asked for more, and wants it all in 0.8.4 (nobody else had it). Release notes `docs/release-notes/0.8.4.md`, security checklist `docs/security-checklist-0.8.4.md`. No 3DS change.

Asked later on 2026-12-04, also in 0.8.4: page colours like OneNote's, a pixel box for line thickness, history for drawings, a "keep old things for" setting (30 days), and removing pictures nothing uses.

- Daily notes and templates are now off until switched on, like the calendar, and their buttons are at the bottom of the sidebar.
- Week view with hours in a wide page: drag to make an event; a finger scrolls, and a tap makes one hour. A narrow page keeps the list of days.
- New event box (`web/eventbox.js`) with its own date, time, link and colour controls.
- Event colour: chosen by hand, else the linked folder, else the linked page, else the event's calendar.

Asked on 2026-12-04 after trying it:

- Changes to an event show on the calendar before saving.
- No Calendar folder in the sidebar; an event has a location and a description instead of being a page to write in.
- Repeating events, changed or deleted for one day or every time.
- Own calendars (the "Event" menu at the top of the box).
- Links in the event box open the page or folder.
- The calendar is a page beside the sidebar, with a tab and Back and Forward.
- Split view keeps the Find, pen and Markdown buttons (a tablet has no Ctrl+F). The pen and Markdown take the whole width and bring the split view back when closed.

- Light themes use OneNote's page colours (measured from the owner's screenshots), lines on whole screen pixels. Dark colours unchanged.
- Width menu: pixel box, any size from 0.5 to 100.
- Drawing history (`history.rs`, `.drawing` copies); History has a "Page text / Drawing" switch.
- `cleanup.rs`: 30 seconds after start and daily, removes versions and trash older than the setting and moves unused attachments to the Trash.

**Not done:** attachments in a folder per page (asked 2026-12-04). It changes where files are, so every device needs the new version and existing links must be rewritten; waiting for the owner's answer.

**Known limits:** the `Calendar` folder is still on disk (a file manager or Obsidian shows it); a device with the calendar switched off lists it as pages, and so does the 3DS app. No reminders, and an existing event cannot be dragged to move or resize it.

- **Tested here:** unit and browser tests, screenshots in light and dark, wide and narrow.
- **Tried by the owner on Linux:** the first 0.8.4 build, which led to the list above.
- **Not tried:** the new parts in the packaged apps or on a real device; a mouse drag on Linux, a tap and the back gesture on Android in particular.

## 0.8.3: released, not tried on a real device

Owner, 2026-12-03: "build v0.8.3". Branch `feature/v0.8.3-calendar-and-3ds`. Release notes `docs/release-notes/0.8.3.md`, security checklist `docs/security-checklist-0.8.3.md`.

- **Found by the owner on a 3DS with 0.8.2:** updating from inside the app (0.8.1 to 0.8.2) worked and the pairing camera reads the QR code, but the 3DS could not connect to the computer. A packet capture showed it connected, sent nothing and gave up after the 6 second limit.
- **3DS connection fix** (`link.c`): no more `poll` or `SO_ERROR`; `connect` is repeated until it says it is connected, and sends and receives are retried. The exact cause is inferred, not seen. See DECISIONS.md.
- **3DS:** SELECT opens Settings with Sync, About and Update (asked by the owner). A release with a 3DS change also changes another platform (owner's rule), here the three below.
- **Daily notes** (`web/daynotes.js`): `Daily/<date>.md`, from the template `Templates/Daily.md` when there is one.
- **Templates** (`web/templatebox.js`): pages in `Templates/`.
- **Calendar** (`web/calendarrules.js`, `calendarstore.js`, `calendarview.js`): off until switched on; a full-screen page with its button at the bottom of the sidebar (owner, 2026-12-03: not a pop-up); events are pages in `Calendar/`. No repeating events, reminders, time zones or calendar import.
- **3DS update check:** this release has no `.minisig` files, so updating 0.8.2 to 0.8.3 is the first real use of the signature in `latest.json`.
- **Tested here:** unit tests, browser tests, screenshots of the new screens in light and dark on a wide and a narrow window, 3DS host tests (also the sync code against the real service).
- **Not tried:** all of it on real devices. In particular the 3DS connection, and the date and time fields in the Linux and Android apps (they accept typed values where there is no picker).

## 0.8.2: built, not tried on a real device

Owner, 2026-12-03: "build all of that as v0.8.2". Branch `feature/v0.8.2-tabs-and-pen`. Release notes `docs/release-notes/0.8.2.md`, security checklist `docs/security-checklist-0.8.2.md`.

- **Tried by the owner on Linux with 0.8.1:** the pen's eraser button and rear button work on the canvas. The Pen test of 0.8.1 did not show it, which made it look broken.
- **Linux pen and touch:** the GTK route now also passes on pressure, and a two-finger pinch from `GestureZoom` (used only when the web view does not deliver both fingers itself). The Pen test shows "pen" or "Eraser", pressure and whether a pinch was seen. WebKitGTK's current source does deliver touches, so zooming may have worked already; not confirmed on a device.
- **Sync:** addresses are hidden with Show and Copy. Entering a code looks for devices showing one (at most 4) and the address field is only a fallback.
- **Smart typing** (`web/smarttyping.js`): `->`, `<-`, `<->`, `=>`, `<=>` become arrows, not in code, formulas or link names; Settings, Look.
- **Tabs** (`web/tabrules.js`, `web/tabs.js`): computers and wide screens, shown from two tabs, kept per folder. Not on narrow screens.
- **3DS:** a held button keeps moving through lists; after a sync the open folder stays open. Only compiled by GitHub.
- **Found by the owner testing 0.8.1, fixed here before release:** the 3DS pairing camera showed nothing and froze the console; pinching on a Linux touch screen magnified the whole window; "Pair a 3DS" without a usable network said a code was refused. A touchpad pinch did nothing on the canvas in 0.8.1: 0.8.2 listens for it, not confirmed.
- **Asked by the owner, 2026-12-03:** what the pen button's loop selects can be recoloured. The canvas stays on the loop while something is selected, then returns to the tool from before. Browser test only.
- **3DS camera:** the owner still sees the freeze on 0.8.1; the fix is to be tried with the test build of PR #151 before merging.
- **Asked by the owner, 2026-12-03:** the thickest line (12) is back, six widths in all; a tester used it.
- **Asked by the owner, 2026-12-03:** releases no longer carry the 3DS sample notes zip. `clients/3ds/sample/` stays for the tests.
- **Decided by the owner, 2026-12-03:** the 3DS reads its signature from `latest.json`. Only 0.8.2 still publishes `.minisig` files (for 0.8.1, which only the owner has on a 3DS). The first real test of the new way is the update from 0.8.2 to 0.8.3.
- **Asked, not decided:** connecting by device ID instead of an address.
- **Tested here:** unit tests, browser tests, screenshots of tabs, the Look and Sync settings in light and dark, a Linux build of the app, 3DS host tests.
- **Not tried:** a pen or touch screen on Linux with this version, pairing two real devices with only the code (also with an Android phone), Ctrl+W and Ctrl+Tab in the packaged apps, anything on the 3DS, including the camera fix and the first update from inside the app (install 0.8.1 by hand first); the Linux pinch fixes on a touch screen and a touchpad. The 3DS needs a home network or hotspot that does not ask for a username.

## 0.8.1: built, not tried on a 3DS; the Linux eraser and rear button work

Also in 0.8.1 (owner, 2026-12-03):

- Settings: the search box is above the list of groups; explanations removed under Mode, Open pages in, Pen button and everything under Updates; the Zoom line only names the keys. Android shares the screen, so it changed there too.
- Linux pen: WebKitGTK reports every pointer as a mouse, so the eraser and side button did nothing as such. The Rust side now passes on the device GTK reports (see DECISIONS.md). Tested here with simulated events only. Not tried with a pen.
- Still missing on Linux: pen pressure, and zooming with two fingers on a touch screen. Both could go through the same route.
- Brainstormed, not built: pairing without typing or showing an IP address.

The 3DS part (updating from inside the 3DS app):

Owner, 2026-12-03: an update button for the 3DS app. Branch `feature/v0.8.1-3ds-update`. See DECISIONS.md, release notes `docs/release-notes/0.8.1.md`, security checklist `docs/security-checklist-0.8.1.md`.

- `update.c` (which release, signature check), `fetch.c` (HTTPS), `updater.c` (background check, install), an Update screen reached from About with A, a notice on the folder list, and X to turn the check at start off.
- The release job signs the 3DS files (`.minisig`).
- Tested here: 3DS host tests; `fetch.c` on a computer. Not tried on a 3DS: the screens, Wi-Fi, installing a `.cia` or replacing a `.3dsx`. The first real update test needs a release after 0.8.1.

## 0.8.0: built, not tried on a 3DS (sync with the 3DS)

Owner, 2026-12-02: "build v0.8.0 with 3ds sync". The plan is docs/v0.8.0-3ds-plan.md (slices 3 and 4); this is how it was built. Branch `feature/v0.8-3ds-sync`, draft pull request #149, on top of 0.7.11 (#148).

- **Crypto in C** (`clients/3ds/source/noise.c`, `sha256.c`): Noise XX and XXpsk3, initiator only, with Monocypher 4.0.2 for X25519 and ChaCha20-Poly1305. Monocypher's `crypto_aead_write` changes its key after every message, so a fresh context is made per message. `tests_noise3ds.rs` records snow's handshake with fixed test keys in `clients/3ds/tests/noise-vectors.txt`; `noise_test.c` must match it byte for byte. SHA-256 and HMAC are checked with FIPS 180-4 and RFC 4231 vectors.
- **Laptop, readers** (`sync/reader.rs`): a 3DS pairs by QR code (`SN3DS1 <ip:port> <key> <secret>`), Noise XXpsk3; a 48-byte first message starts it, only while a code is open (5 minutes, 5 tries, one pairing). A reader gets only what is ticked for it (stored in `readers/<key>.txt` next to the trust list, in the "Keep on this device" format, but with "not chosen" meaning "not sent"), plus linked pictures and the folder colours, never over 16 MB, never PDFs. `Scope::Reader` in exchange.rs refuses every change. The laptop never starts a sync with a reader. Bug found by the tests: closing the code before trusting the 3DS stopped the listener for a moment.
- **Laptop, screens** (`web/readerpairing.js`): "Pair a 3DS" in Settings, Sync shows the code (qrcode-generator 2.0.4), black on white in every theme, the secret never in the page; a 3DS's row has "Pages on this 3DS" with boxes to tick per folder and page, and no sync buttons. Design check on screenshots in light and dark: the list was fixed to indent pages under folders and drop the row lines.
- **3DS** (`link.c`, `sync.c`, `platform.c`, `qrscan.c`, `main.c`): SELECT on the folder list opens Sync; X pairs with the outer camera (quirc 1.2 reads the code; the camera picture shows on the top screen); A syncs. Files stream to a temporary file while hashed and replace the old one only with the listed SHA-256. Files received before and no longer chosen are removed only when unchanged; notes copied by hand are never removed. The 3DS keeps its key and the computer's address in `sdmc:/3ds/ScaleNote/sync/`.
- **Tested here:** `tests_reader.rs` (pairing, wrong secret, closed code, scope, read-only, and the real 3DS sync code built with `cc` and run against a real service: first sync, unchanged, one change, choices changed, own files kept, refused after unpairing); 3DS host tests under sanitizers (noise, sync, qrscan on a tilted, blurred, noisy picture); browser tests for the Settings parts; all Rust and unit tests.
- **Not tried yet:** anything on a 3DS (camera, Wi-Fi, speed, the screens), and the 3DS screens only compile on GitHub.

## 0.7.11: built, not tried on a 3DS

Feedback from the owner trying 0.7.10 on a 3DS: the notes folder showed (so the 0.7.10 fix works), opening a page with 29 slides and a drawing took very long, and moving around a zoomed-in drawing crashed the app.

- Crash, found with the crash dump and the release build's symbols (a temporary CI job, branch `fix/3ds-crash-symbols`, built the 0.7.10 commit with the same pinned image and ran `addr2line`): `svcBreak` in libctru's `GPUCMD_Add`, called from citro2d's `C2D_DrawEllipse` in `draw.c` `line()`. Each round dot at a bend of a thick line switched citro2d to its circle mode and back, which flushes a draw call; thousands per frame overflowed the GPU command list. Lines now run half their width past both ends instead, and single dots are 8 triangles (same mode as lines).
- Items whose box is off the screen are skipped (each item keeps its box, worked out when the drawing is read).
- Slow opening: `picture_file_size` read up to 256 KB of every picture to learn its size; now 4 KB, then 64 KB, then 256 KB only if needed (a real slide's size is in its first 4 KB). jsmn without `JSMN_PARENT_LINKS` looked back over all earlier points each time a point closed, so long lines cost the square of their length; with it, the owner's 1.3 MB drawing reads in 21 ms instead of 157 ms on this computer.
- A "Y  Drawing" / "Y  Text" button in the bottom right of the bottom screen; Y also goes back from the drawing.
- Laptop and phone: pen lines are painted in runs of one width (`strokeRuns` in canvasrules.js) instead of one paint call per point: on the owner's overview page about 2,900 calls instead of 64,000 at normal zoom.
- Line widths are now 1, 2, 4, 6, 8 (a finer line, the thickest gone); new drawings still start at 4.
- Tested here: 3DS host tests, `npm test`, the browser tests. Not tried on a 3DS or with a pen yet.

## 0.7.10: tried on a 3DS by the owner (the notes show)

- Fixed (found by the owner on a 3DS with 0.7.9): with real notes in `vault`, the 3DS showed "No notes on this 3DS yet". For the top folder, `text_join` made `sdmc:/3ds/ScaleNote/vault/` and then `vault//Year 1`; the 3DS's SD card refuses a double slash, so every entry failed `stat` and was skipped. A computer accepts it, so the tests passed. Now an empty part adds no `/`, and a unit test checks the exact paths. Branch `fix/3ds-top-folder`. Not tried on a 3DS yet.

## 0.7.9: built, not tried on a real device

Release notes `docs/release-notes/0.7.9.md`, security checklist `docs/security-checklist-0.7.9.md`. The feedback arrived after 0.7.8 was tagged, so it is its own version.

- Canvas feedback (2026-11-30): built, not tried on a real device (branch `feature/v0.7.9-canvas-feedback`).
  - A loop selection gets a small bar right above it (or under it near the top) with Copy, Paste and Delete. Paste is also in the toolbar, with Ctrl+C, Ctrl+V and Ctrl+X. A paste lands 24 screen pixels further each time, selected, as one Undo step. The copy is kept in memory for the window, so it can go to another page or step. Writing over the text has no loop tool, so this is canvas only.
  - Eraser size: with the eraser in hand, the width menu sets its size (6, 10, 16, 24 or 36 screen pixels; 10 was the only size before). The canvas and writing over the text share it (`web/erasersize.js`), and it is remembered on the device.
  - Three browser tests. Screenshots checked in light and dark.
- Code blocks look like blocks (owner, 2026-11-30, comparing with Notion): built, not tried on a real device. The block is a card with a 1px edge and a fill 4% towards the text colour (`color-mix`; an older web view keeps `--bg-code`). Before, the fill was nearly the page colour in light themes. A header row above the code holds the language picker on the left and "Copy code" on the right. Colours were already there: "print" alone is not a JavaScript word, so it only gets a colour in Python. Browser test; screenshots checked in light and dark.
- Releases (owner, 2026-11-30): a release is made only by the build from a pushed tag. Its text is the version's notes file, word for word, and the job stops before publishing when the notes file is missing. The release title is "ScaleNote v<version>", the same as every earlier release (owner, 2026-11-30). The 0.7.8 release was made by the old job with a general line instead of its notes; the builder cannot edit releases from here, so the owner pastes `docs/release-notes/0.7.8.md` into it. Since the same day, merging a new version into main is enough: the build makes the tag `v<version>` on the merged commit and publishes the release itself, as github-actions (branch `feature/release-on-merge`). A merge that does not change the version publishes nothing. Not tried yet: the first real run is the merge of this change, which publishes 0.7.9.

## 0.7.8: released, the 3DS part not tried on a 3DS

Release notes `docs/release-notes/0.7.8.md`, security checklist `docs/security-checklist-0.7.8.md`. Asked for by the owner on 2026-11-30 after trying 0.7.7 on a 3DS, to test before 0.8.0 adds sync.

- The 3DS app reads the notes folder itself: built, not tried on a 3DS (branch `feature/v0.8-3ds-reader`). It reads `sdmc:/3ds/ScaleNote/vault/`, with the same folders and `.md` pages as the laptop, in the laptop's order, and folder icons and colours from `.scalenote/folder-icons.json`. This replaces the 0.7.7 page format, which only the sample used. What it reads, its limits and its buttons are in `clients/3ds/README.md`.
  - The page is markdown read on the 3DS (`markdown.c`). It is wrapped to a column the width of the bottom screen (`layout.c`), and runs from the top screen on to the bottom one. L and R change the text size (five sizes) and keep the place; ZL and ZR open the page before or after; the C-stick scrolls fast.
  - Pictures: PNG, JPEG and BMP, read with stb_image v2.34 (`picture.c`). They are loaded when they come on screen and at most 6 are kept. A or a tap shows a picture on its own, at up to 1024 pixels, with zoom and moving around.
  - Drawings: the page's `.canvas.json`, formats 1 to 7, read with jsmn 1.1.0 (`canvas.c`) and drawn with citro2d (`draw.c`). Pen (with pressure), highlighter, shapes and sticky notes. Drawing regions and animations show in the text: steps with D-pad left and right, video and loop at their speed. "Step n of m" only shows for steps. Y shows the whole drawing. Ink written over the text is not shown yet.
  - Fixed from the owner's test of 0.7.7: the circle pad sends small values at rest, which scrolled the page by itself; a dead zone of 24 stops that. The icon's see-through corners showed black, so the same icon is now on white. The licence notice moved from the start screen to About (SELECT). The launcher description is "ScaleNote for the 3DS family".
  - Tests: `clients/3ds/tests/run.sh` runs six test programs on a computer with address and undefined-behaviour checks. They cover markdown, layout, drawings, JSON, pictures, folder listing, and every page of the sample folder. The build passes with `-Werror`: `.3dsx` 256 KB, `.cia` 210 KB. Not tested here: drawing on the screens, buttons, speed on an older 3DS, and memory with large pages or many pictures.
  - The release has `ScaleNote_<version>_3ds-sample-notes.zip`: a sample notes folder with a picture, a coloured folder, a drawing and an animation.
- Licence chosen by the owner: GNU AGPL 3.0 or later, with extra terms on attribution, marking changed versions and the name (`LICENSE`, `NOTICE.md`, `DECISIONS.md`), so ScaleNote can go on F-Droid later. Settings, About shows the licence, that there is no warranty, who started ScaleNote and a link to the source (browser test; screenshots checked in light and dark). The 3DS app shows the licence and who started ScaleNote on its start screen (built by GitHub, not tried on a 3DS). The README is cut down to a short status, a plan, installing (now with the 3DS), building and the licence.
- Fixed: the 0.7.7 release also carried `makerom`, the tool that packs the 3DS `.cia`, because the release took every file the build made. It now takes only the app's own files (`pattern: scalenote-*`). Takes effect at the next tag.
- Fixed: the pen colour dots in the canvas and text-ink colour menus were upright ovals on a phone (10 by 14 pixels): a narrow button squeezed their width but not their height. They now keep their size. Browser tests measure every dot at phone width in both menus; checked on screenshots in light and dark. Not tried on a real phone yet. Branch `fix/round-colour-dots`.

## 0.7.7: built, not tried on a 3DS (the first 3DS app)

Plan: `docs/v0.8.0-3ds-plan.md` (slices 1 and 2 are 0.7.7; pairing by QR code, chosen by the owner, and sync are 0.8.0). Release notes `docs/release-notes/0.7.7.md`, security checklist `docs/security-checklist-0.7.7.md`. From this version the release has the `.3dsx`, the `.cia` and the sample page next to the other installers.

- Slice 1, the app starts: built, not tried on a 3DS (branch `feature/v0.7.7-3ds`). A small app in C in `clients/3ds/` (devkitARM r68, libctru 2.7.0, citro2d 1.7.0): the top screen shows "ScaleNote" and the version, the bottom screen "No pages on this 3DS yet", and START or B quits. Every sentence is in `clients/3ds/include/texts.h`. GitHub builds a `.3dsx` (for the Homebrew Launcher) and a `.cia` (to install on the Home Menu, made with makerom v0.18.4, its download checked by checksum) in the devkitPro container, pinned by digest. The .cia has the app's icon but no animated banner, because bannertool is no longer published. First build: `.3dsx` 97 KB, `.cia` 109 KB.
- Slice 2, reading from the SD card: built, not tried on a 3DS (branch `feature/v0.7.7-3ds`). The bottom screen lists the pages in `sdmc:/3ds/ScaleNote/pages/` (D-pad and A, or a tap); the top screen shows the open page: headings, text, list items and slides (24-bit BMP, up to 1024 pixels a side), scrolled with the circle pad, the D-pad or a drag on the bottom screen, with L and R zooming slides to 100, 150 or 200 % (the circle pad then moves the slide sideways), and B back. The laptop cuts the text into lines, so the 3DS only draws them; the format and limits are in `clients/3ds/README.md`, and a picture name cannot leave the page's folder. A sample page with a slide comes with the build and the release as `ScaleNote_<version>_3ds-sample-page.zip` so the reader can be tried by copying it to the SD card. Tests: `clients/3ds/tests/run.sh` runs the real page reader on a computer with address and undefined-behaviour checks (good, broken and missing files, overlong lines, picture names with `..` or `/`); GitHub runs it before each 3DS build. The BMP reader is not tested here (it needs the 3DS graphics library). Build: `.3dsx` 164 KB, `.cia` 147 KB, no warnings with `-Werror`. Not built yet, for 0.8.0: pairing by QR code, the laptop side that writes these pages and turns PDF slides into BMP pictures, and sync.
- Not done from the plan: an emulator run in the build that checks the app starts. Only the owner can try it on a 3DS.

## 0.7.2 to 0.7.6: built, not tried on a real device (writing for studying, one version per feature)

Plan: `docs/v0.7-studying-plan.md`. Built on 2026-11-29, one pull request per slice; the owner chose to release each feature as its own 0.7 version. Versions so far: 0.7.2 the Fedora check and math (`$x^2$` and `$$` blocks); 0.7.3 code blocks with a language, colours and folding; 0.7.4 footnotes; 0.7.5 headings that fold; 0.7.6 tables with moving, sorting, alignment and formulas. Each has its release notes in `docs/release-notes/` and a security checklist in `docs/`. The design check was done on screenshots in light and dark for each slice.

- Fedora check: built (branch `feature/v0.7.2-math`). A job installs the .rpm on Fedora and starts the app on a virtual screen for 20 seconds. The first two runs failed in the check itself (finding the program in the package); the third, with the package name read from the rpm file, passed: the 0.7.1 rpm installs and starts on Fedora.
- Math: built, not tried on a real device (branch `feature/v0.7.2-math`). `$x^2$` in a sentence and `$$ … $$` blocks (one line, or `$$` lines around the formula) are shown as formulas with KaTeX 0.18.11 as MathML (no style sheet or fonts; the app's content rules forbid KaTeX's inline styles). The `$` rule follows Obsidian, so prices stay text. Click a formula (or Enter on a selected one) to change it in a small box with a live preview; a formula KaTeX cannot read shows its text in the error colour. Typing `$a+b$` makes a formula; `/math` adds a block, and a block left empty is taken away. A paragraph keeps being editable only when every formula comes back exactly (`sameMath` in `web/mathrules.js`); untouched blocks are written byte for byte as before. KaTeX runs with `trust: false` and size limits; formulas over 4000 characters stay text. Also fixed on the way: the text formatting bar no longer shows for a selected formula or link. Tests: `tests/mathrules.test.mjs`, four browser tests; screenshots in light and dark checked.
- Code blocks: built, not tried on a real device (branch `feature/v0.7.3-code-blocks`). A small language picker at the top right of every code block; the fence word is what is saved (` ```python `), and a word the picker does not know (` ```mermaid `) is kept and shown. Colours by language with highlight.js through lowlight 3.3.0 and Tiptap's code-block extension (pinned), with the theme's own colours so every theme stays readable; a block without a language gets no colours (no guessing, which would be slow and often wrong). A block of more than 15 lines can be folded to 6 lines and shown whole again; folding is only on the screen. Tests: three browser tests; screenshots in light and dark checked.
- Footnotes: built, not tried on a real device (branch `feature/v0.7.4-footnotes`). A mark `[^1]` in the text is shown as a small raised label; clicking it shows its note in a small card, with "Go to the note". The notes (`[^1]: ...` lines, also over indented following lines as in Obsidian) stay plain text lines, kept exactly. `/footnote` adds the next free number at the cursor and its note line at the end of the page in one change (one undo), with the cursor on the note. A paragraph with marks stays editable only when every mark comes back exactly (`sameFootnotes` in `web/footnoterules.js`). Tests: `tests/footnoterules.test.mjs`, two browser tests; screenshots in light and dark checked.
- Toggle headings: built, not tried on a real device (branch `feature/v0.7.5-heading-fold`). Every heading with something under it gets a small arrow at the end of its text (shown when the pointer is over the heading, always when folded, and always on a touch screen); it folds everything up to the next heading of the same or a higher level. Folding is only on the screen, like folding a toggle. Folding the section the cursor is in moves the cursor to the heading. Also fixed on the way: a page's remembered place no longer takes the page back after a link to a heading or block has scrolled to it, and small drawn icons no longer count as pictures that finished loading. Tests: `tests/headingfold.test.mjs`, two browser tests; screenshots in light and dark checked.
- Better tables: built, not tried on a real device (branch `feature/v0.7.6-tables`). The table bar gained: move the row up or down, move the column left or right (with its alignment), sort the rows under the header by the cursor's column (numbers by size, text in reading order, empty cells last), and align the column left, centre or right (now also shown in the editor, as the file already kept it). Formulas in a cell: `=SUM(B1:B3)`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, with columns A, B… and rows counted from the first row under the header. The cell shows the result and shows the formula again while the cursor is in it; the formula is what is saved. A wrong formula shows "#?" with the reason as a tooltip; a loop is an error, not a hang. Each change is one undo step. Not built: a colour per cell (a pipe table has no place for it; the text colour of the format bar works inside a cell). Tests: `tests/tableformula.test.mjs`, three browser tests; screenshots in light and dark checked. The full browser run had one known flake (the PDF worker loaded over the test server once); the PDF tests pass on their own.

## 0.7.1: built, not tried on a real device (fixes after the owner tried 0.7.0)

From the owner's test of 0.7.0 on a laptop and a phone on 2026-11-28. Pull requests #119, #120, #121 and #123; version 0.7.1 with release notes (`docs/release-notes/0.7.1.md`) and a security checklist (`docs/security-checklist-0.7.1.md`). The Android build of #121 gave an APK of 10.8 MB signed with the earlier key.

- **Smooth drawing.** With a 10-step animation on the page, drawing became so slow it was unusable. On every move of the pen the animation in the text painted all its steps again, the canvas copied every animation item before painting it, and the whole page was painted again under the line. Now the block in the text only paints again when what it shows changed (`paintedFrom` in `animblock.js`), animation items are painted in place (`paintInBox` in `canvasview.js`, `inBox` in `paintRegion`), the page under a line being drawn is kept as a picture while the line is drawn (`state.under`), and only items on the screen, or in a block's region, are painted (`itemsInside` in `canvaspaint.js`). A /canvas block that the line does not reach is not painted again during the line. Measured here with a scratch script (a 10-step animation, one line of 120 moves in split view): about 8.7 s before, 2.0 s after; the same page with three /canvas blocks: 5.9 s before, 2.0 s after; the canvas alone: 4.0 s before, 2.0 s after. Not measured on the tablet or phone.
- **The animation in the text follows the pen** while a step is drawn in the split view, before the pen is lifted, as /canvas blocks do.
- **"Step 2 of 7" only for steps.** A video or a loop no longer shows the step count under the drawing; a title or text a step has of its own still shows. On paper every step keeps its count.
- **A hand over the grip.** Over the grip of a frame or an animation on the canvas the pointer is an open hand whatever tool is chosen (a closed hand while carrying it), instead of the tool's cross.
- **No dots from a double tap.** A double click or double tap with the pen that opens an animation no longer leaves two dots on the page: quick taps are remembered for a moment and taken away again (with their undo steps) when the double tap opens the animation. A single tap still draws a dot.
- **Markdown view and back.** Going to the Markdown view and back showed "This animation could not be found" until the canvas was opened. The page's drawing now stays loaded while the Markdown is shown. The owner also saw the split view open scrolled to a strange place afterwards; that did not happen here, and may have been the same cause. To check on the laptop.
- **Conflict copies are fast on a phone** (branch `fix/conflicts-fast`, starts from `fix/animation-polish`). Opening Conflict copies, and each "Keep the page", showed "Looking" for seconds on the phone. Listing the copies read every file in the vault to work out its hash, only to look at the names; it also ran every time the page list changed, for the count next to the sync status. It now only walks the names (`Manifest::names`). Measured here on a folder with 200 files of 2 MB: 266 ms before, under 1 ms after; a phone is slower at reading files, so the gain there should be larger. The dialog also keeps the list on screen while it is made again after a choice, instead of going empty, and the rows are made together. Not tried on the phone.
- **The Android app is a release build** (branch `feature/android-release-build`). The APK was a debug build of about 164 MB, with Rust code that was not optimised (slow at sync, search, PDFs and hashing). It is now a release build: smaller and faster, without the developer tools inside. It is signed with the same key the debug builds used (the owner chose this, so it installs over the current app and settings and pairing stay); the build stops if the key differs from the earlier builds. `scripts/patch-android.mjs` adds the signing setup to the generated Gradle file and keep rules so the release build's shrinking does not remove the Kotlin objects the page calls. All release builds (desktop too) now use `lto`, one codegen unit and `strip`. The file is now named `ScaleNote_<version>_arm64.apk`. Size and the install over the debug build: see the pull request; not tried on a device yet.
- **A share sync waits for a sync that is just ending** (branch `fix/share-sync-wait`, starts from `feature/android-release-build`). A share sync with another person refused at once with "sync is busy" when it came right after another sync, while the last sync was still letting go on one side. In the app that meant a sync that failed for no reason and was tried again later; in the tests it made `a_shared_folder_syncs_both_ways_joins_edits_and_never_shows_anything_else` fail now and then on GitHub. Both sides now wait up to 5 seconds, as a sync with an own device already did. On a busy machine here the test failed 2 times in 12 before and 0 in 12 after.
- Tests: browser tests for each fix (each fails without its fix, checked); the onion test now expects items relative to the box. Unit tests 376 pass; full browser run: see the pull request.

## 0.6.9: built, not tried on a real device (fixes and requests after testing 0.6.8)

The list comes from the owner's tests on a laptop and a phone on 2026-11-27 (sync, Find in page, ink on PDF pages, the sidebar, Settings). Each part has its own branch and pull request; they build on each other and are merged in order (#108 to #113).

### Finishing 0.6.9 (branch `feature/v0.6.9-release`, starts from `feature/sidebar-and-menus`)

- Version 0.6.9 everywhere; release notes `docs/release-notes/0.6.9.md`; security checklist `docs/security-checklist-0.6.9.md` (`npm audit` 0, `cargo audit` 0 vulnerabilities with the same 6 allowed warnings as before). What's new tests point at the 0.6.9 notes.
- Packaged: `npx tauri build --bundles deb` made `ScaleNote_0.6.9_amd64.deb` (8.7 MB); the built app started on a virtual screen here and stayed up for 15 seconds with no error. Not opened on a real screen.
- Not done: the Year 1 folder colour that did not reach the phone. It could not be made to happen in a test, and nothing in the code explains it yet. To look at again after testing with 0.6.9 on both devices, with the colours file (`.scalenote/folder-icons.json`) of each.
- The owner's question about the new picture ink setting covering the 0.6.8 dark-ink rule is still open; that rule is unchanged.

### Both devices keep the sync list (branch `fix/sync-base-both-sides`)

Reported by the owner with a laptop and a phone: a new page reached the phone unnamed and, after it was named on the laptop, came back unnamed, so it was there twice; editing a page on the laptop while syncing made a conflict copy; and the first Sync now on the phone showed "First sync with …" although the two had synced for weeks.

Cause: at the end of a sync only the device that started it saved the list of what both had (`sync-base-<device>.txt`), the page texts for joining edits, the folder list and the colours and shares merge bases. The laptop had started every sync, so the phone had an old list or none. (The automatic round only starts syncs with devices it has a list for, so the phone never started one by itself.)

- `engine.rs`: `finish` sends the list and the folders both have (`KIND_BASE`, as a listing) at the end of a sync between one's own devices, when the other device said `base=1`; `keep_own_base` keeps it on the answering side, only the files that are exactly so there, with the page texts, the folders that are there and the colours and shares files. `Pair::base`.
- `exchange.rs`: `Scope::Whole` takes the list (`keep`); `service.rs`: `base=1` in the greeting, `Live::base`, a hello before the first sync after the app started so the first sync already knows.
- Tests (two real services on loopback): a rename, an edit, edits on both devices and a removed folder are right when the device that only answered starts the next sync, and it does not see a first sync; an older device gets no list; the answering side keeps only files that are the same there. The five sync tests fail without the change (checked).

NOT tried on a real device.

### Find in page (branch `fix/find-in-page`, starts from `fix/sync-base-both-sides`)

Found by the owner in a screen recording (computer, a page with an imported PDF as pictures, searching "trans").

- Marks stayed on the PDF pictures and their descriptions after the box was emptied and after the bar was closed: emptying the box only took away the "current" mark and forgot the PDFs and pictures, so closing could not reach them either. Now emptying and closing take the marks off every PDF and picture of the page (`unmarkAll` in `web/pagefind.js`).
- The marks that looked misplaced were left over from that: a block that is reused for another picture (when the page is reloaded after a sync with blocks above it changed) kept the boxes of the old picture's words. A picture block now drops its marks when it shows another picture (`pictureChanged` in `web/imagefind.js`, called from `web/richnodes.js`). While the bar was open the boxes were right.
- Closing the bar jumped to where the text cursor had been. Now the cursor goes to the text hit on show and the page is not scrolled (`closeFind` in `web/main.js`).
- Marks carrying over to another page were not a separate fault: on the recording, Week 1 and Week 2 show no marks; the marks seen were Week 3's, still on screen before the other page opened.
- Browser tests: emptying the box and closing take every mark off pictures and descriptions; closing keeps the page where it is and typing goes to the hit. Both fail without the change (checked). Full browser run: 463 passed.

NOT tried on a real device.

### Ink on pictures (branch `fix/ink-on-pictures`, starts from `fix/find-in-page`)

Found by the owner with a phone and a laptop on the same page: writing across a PDF slide on the phone sat on the empty margin left of the slide on the laptop; writing beside a slide on the laptop did not show on the phone (it lands past the phone's screen); and black writing was pale grey on the white slide on the phone in a dark theme.

- Ink that starts on a picture is kept as shares of the picture (`fit` in the drawing file), so it grows, shrinks and moves with the picture on every screen (`web/textink.js`, `pictureRect` in `web/inklayer.js`, read and written in `web/canvasrules.js`). Ink beside a picture and ink from before are kept as before. An older app reads such ink but places it from the block's edge.
- A setting in Drawing, off by default (the owner's choice): "Writing on pictures keeps its light-page colours". On, writing on a picture in a dark theme uses the colours of a light page (the text colour is black), so black writing stays black on a white slide. Words in `web/strings.js`.
- Not changed: the 0.6.8 rule that lightens dark pen colours on a dark page (the owner was asked whether the new setting should cover it too; no answer yet, so it stays as it was).
- Tests: unit tests for the picture shares and the file flag; browser tests that ink on a picture stays across the middle of it at a narrow and a wide window, that ink beside a picture keeps the old way, and the setting (off by default, then black on the slide). The two browser tests fail without the change (checked). Full browser run: 466 passed.

NOT tried on a real device.

### A page opens where it was left; Apply to all slides (branch `feature/keep-page-place`, starts from `fix/ink-on-pictures`)

Asked by the owner.

- Going to another page and back put the page at the cursor or at the top. Each page now remembers, while the app is open, the first block on screen and its distance from the top, and the cursor; it is put back when the page opens again, also after a sync reloads it. Pictures that load later change the page's height, so the place is put back after each one loads, until the person scrolls, types or touches the page (at most 4 seconds). A page not seen since the app started opens at the top. `web/pageplace.js` (rules), `rememberPlace` and `restorePlace` in `web/main.js`.
- "Apply to all slides": a page of a PDF added as pictures that was given a size has a button next to "Original size" that gives every other page of the same PDF on the page that size, in one undo step. Pages of the same PDF are known by their names (`<pdf>-p<number>.jpg`, `pdfSeries` in `web/imagesize.js`); other pictures are not changed.
- Tests: unit tests for both rules; browser tests for going back to a page (the same line at the same height; a new page at the top) and for Apply to all slides (every page of that PDF, not another picture, one undo). The page place test fails without the change (checked). A full browser run found two older picture tests that broke because the new button first shared the "Original size" button's class; it has its own class now and those two pass.

NOT tried on a real device.

### The page list, menus and Settings (branch `feature/sidebar-and-menus`, starts from `feature/keep-page-place`)

Asked by the owner after looking at a laptop and a phone.

- The inbox and Shared with me are pinned above the other folders when they exist (`pinFirst` in `web/sidebar.js`; the owner chose pinning over always showing them).
- Page rows keep the space of the open/close arrow, so a page's icon sits in the column of the folder icons beside it, one step in from its folder; an empty folder has no arrow and nothing to open.
- Pages have the same "Icon" item and picker as folders (Page, Notebook, Line, and a colour), stored in the same file; "Page" is what pages had before, so old colours stay and older apps still show the colour.
- A ticked menu item (Show "Linked from") has its tick after the words, so it starts where the other items start (`web/contextmenu.js`).
- Settings: Close is at the bottom right on every screen, and on a phone Back sits just left of it inside a group (a footer in `web/settings.js`). The buttons of the other boxes (What's new, Trash, Keep on this device and the rest) were at the bottom left; every box now has its buttons at the bottom right, the closing one last (`.dialog-actions` in `web/style.css`).
- A "N conflicts" button next to the sync status while the notes folder has conflict copies; it opens Review conflict copies and goes away after the last one. Counted again whenever the page list is read (`countConflicts` in `web/main.js`).
- Browser tests for each; the old page-colour test now checks the Icon picker. Design check: screenshots in light and dark of the page list, the page menu, the icon picker, Settings on a phone (list and group), the conflicts button, Apply to all slides and the picture ink setting. Full browser run: 473 passed.

NOT tried on a real device.

## 0.7.0: built, not tried on a real device (animations in pages)

Plan: `docs/v0.7.0-animation.md`. `/animation` makes a box of steps on the page's canvas (duplicate a step, a background shared by all steps, captions, the steps before and after shown faintly while drawing). In the text it is shown as steps, a video that plays once, or a loop, chosen with a right-click together with the speed. Built in the plan's six slices, each on its own branch; each starts from the one before.

### Slice 1: the file format (branch `feature/animation-format`)

- Format 7 of the drawing file (`web/canvasrules.js`): a list `animations`, written only when a page has one. Each has an id, a box, a label, a `background` and `steps` (`{ id, title, text, items }`); items are stored relative to the box's corner. Every field is checked when read, with the plan's limits (50 animations, 300 steps, a title of 120 and a text of 1000 characters), and the items of all steps count towards the limits of the whole file. Anything wrong makes the drawing read-only, as before. An older app sees format 7 as newer and saves nothing over it.
- `web/animrules.js`: a new animation below everything on the sheet; duplicate, add, move, place, caption and delete a step (an animation keeps one step); items between the box and the sheet; a resize from a corner that keeps the drawing in place. Every change gives new lists, so Undo can keep the old ones; `DrawingHistory` puts back a changed, added or removed animation.
- Unit tests call the real functions: reading back, every kind of bad and too big file, the older-app rule, each step action, undo and redo. The tests that used format 7 as "a newer format" now use 8. Browser tests about the canvas pass.

Nothing shows in the app yet: that starts with slice 2.

### Slices 2 and 3: the block, and editing the steps on the canvas (branch `feature/animation-block`, starts from `feature/animation-format`)

Built together, because the block opens the editing and the tests of one need the other.

- `/animation` (slash menu) makes an animation in the page's drawing and a block in the text, and opens the canvas beside the text on it (`createAnimation` and `openAnimation` in `web/main.js`). A double click on the block opens it there again.
- The block in the markdown is a fenced block (`web/animfence.js`): `id`, `show` and `fps`, and lines a later version may add are kept in their order. Anything else with that label stays an ordinary code block. Untouched blocks are written back byte for byte, as every block. In the text it shows the first step and its caption (`web/animblock.js`), or a calm message when the animation is gone; it never changes the drawing.
- On the canvas (`web/canvasview.js`): outside editing, an animation's box shows its first step with "Animation, N steps"; it moves and resizes like a canvas region (a resize from a corner keeps the drawing in place) and Delete removes it (Undo brings it back). While editing, the tools work on the current step only (or on the background, with the "Background (all steps)" switch); the rest of the page shows faintly behind. Undo and Redo go through drawing and step actions in the order they were made (`AnimationHistory` in `web/animrules.js`). The `,` and `.` keys change the step; Escape or Done ends editing.
- The step bar (`web/stepbar.js`): previous and next, "Step 3 of 7" (opens a strip of small pictures: tap to go there, press and drag to reorder), Duplicate step, New step, Move left and right, Delete step, the caption (title and a line of text), the Background switch and Done. It sits under the box when there is room. On a phone it is fixed at the bottom of the canvas and shows one line (moves, Duplicate, More, Done; the rest opens with More), and a sideways swipe on it changes the step.
- Changed from the plan: while an animation is being edited, everything drawn goes into the step or the background, also outside the box (shown there, but cut to the box in the text). The plan said drawing outside the box goes onto the page; that would need two drawings to edit at once, and leaving editing (Done) gives the page back in one tap.
- Tests: unit tests for the fence and the editing history; browser tests for /animation (block, fence, format 7 file), the first step and caption in the text, a calm message for a missing animation, unknown lines kept, a line drawn into one step only, duplicate then erase, Undo and Redo through both, the background, the keys and the step actions, and on a phone: the bar at the bottom, a swipe, and the strip jumping and reordering. Screenshots of editing on a computer and the strip on a phone looked at.

NOT tried on a real device.

### Slice 4: before and after (branch `feature/animation-onion`, starts from `feature/animation-block`)

- A "Before and after" switch on the step bar, off at first: while a step is drawn, the step before shows faintly in a cool colour (blue) and the step after in a warm one (orange), taken from the theme's pen colours (`onionSkin` in `web/animrules.js`, painted in `paintEditing` in `web/canvasview.js`). They are guides only: painted on the canvas while editing and nowhere else, so they cannot be selected or erased and are never printed, exported or saved. Off while drawing the background. Remembered on this device (`onionSkin` setting).
- Tests: a unit test for the tinted copies; a browser test that the step before shows in a cool colour only when the switch is on, that the setting is saved and still on after editing again, and that the drawing file does not change. Screenshots in light and dark looked at.

NOT tried on a real device.

### Slice 5: showing it in the text (branch `feature/animation-show`, starts from `feature/animation-onion`)

- The block (`web/animblock.js`) shows the animation one of three ways, from `show:` in the block:
  - **Steps**: Back and Next, a dot for each step (tap to jump), the caption; the arrow keys when the block has the focus; on a touch screen a sideways swipe on the drawing (40 points, further sideways than up or down, so the page still scrolls). Back, Next and the dots are at least 44 points on a touch screen.
  - **Video**: a Play button; plays once at the set speed and stops on the last step; Pause while playing; Play after the end starts again.
  - **Loop (GIF)**: plays by itself, round and round, unless the system asks for reduced motion (then it waits for Play). It stops when scrolled out of view or the window is hidden, and carries on when back; a Pause is kept.
  - Video and Loop paint each step once into a picture and show those in turn; one timer per block, only while it plays and can be seen.
- Right-click or long press on the block: Show as steps / video / loop (GIF), the speed for video and loop (1, 2, 4, 8, 12, 24 steps a second, or Other speed…, which asks for 0.5 to 30 with up to two decimals, a comma allowed, and refuses anything else with a message), Edit in canvas, Remove from page (the animation stays in the drawing). The choice is written into the block's `show:` and `fps:`.
- Not built from the plan: stopping a loop while the page is being edited around it.
- Tests (browser, a loop and a video run on a controlled clock): the steps with Back, Next, the dots and the keys; the menu writes `show:` and `fps:`, a wrong speed is refused and `1,5` is kept as 1.5, Remove from page keeps the drawing; a loop steps at its speed, waits out of view and carries on, and keeps a pause; a video plays once and starts again; reduced motion waits for Play; on a touch screen a sideways swipe changes the step and an up-and-down one does not. Screenshots in light and dark of the steps and the menu looked at. Full browser run: 486 passed.

NOT tried on a real device.

### Slice 6: paper and finishing 0.7.0 (branch `feature/v0.7.0-release`, starts from `feature/animation-show`)

- On paper (printing, Save as PDF) an animation shows every step one after another, small, with its caption, black ink on white, also for a video or a loop (`printAnimationBlocks` in `web/animblock.js`, called on the browser's print events in `web/main.js`; print styles in `web/style.css`). Browser test.
- Version 0.7.0 everywhere; release notes `docs/release-notes/0.7.0.md` in two parts (since 0.6.9, and since 0.6.0), each with its short list for the app; security checklist `docs/security-checklist-0.7.0.md` (`npm audit` 0, `cargo audit` 0 with the same 6 allowed warnings); DECISIONS. What's new tests point at the 0.7.0 notes.
- Design check: screenshots in light and dark of the block as steps, its menu, editing on a computer, before and after, and the step bar and strip on a phone, looked at; the speed menu said "1 steps", fixed; the strip covered the bar on a phone and the bar took two lines, fixed.

- Packaged: `npx tauri build --bundles deb` made `ScaleNote_0.7.0_amd64.deb` (8.7 MB); the built app started on a virtual screen here and stayed up for 15 seconds with no error. Not opened on a real screen. Full browser run: 487 passed; `npm test`: 376 passed.

NOT tried on a real device: the owner drawing the SRP example on the tablet is the test the plan asks for.

## 0.6.8: built, not tried on a real device (hardening and release of 0.6)

Branch `feature/v0.6.8-release` (starts from `feature/pen-keys`). Release notes `docs/release-notes/0.6.8.md`, security checklists `docs/security-checklist-0.6.8.md` and, for the whole line, `docs/security-checklist-0.6.md`.

Still to do before 0.6 counts as finished: the owner's test of several days with a laptop and a phone that each keep only part of the folder (plan, 0.6.8), and the device tests listed under each 0.6 version below.

### Finishing the line (branch `feature/v0.6.8-release`)

- "Available offline" is now "Keep on this device" (menu item and box title, `web/strings.js`); its two choices sit next to their words (`web/style.css`). Found by the owner on a computer.
- Pen colours too dark for a dark page (charcoal, navy, indigo) are drawn lighter there, only as far as needed for a contrast of 3 (`readableInk` in `web/canvasrules.js`, used by `web/canvaspaint.js` and `web/inklayer.js`). The stored colour stays the same; light pages are unchanged. Found by the owner: charcoal writing nearly vanished on a phone in dark mode. Unit test against every theme and page colour.
- The pen-key hint says to tap once to switch and again to switch back.
- Setup guide: three or more devices, what each device keeps, and three new rows in "When something is odd".
- Security check of the whole line: `npm audit` 0; `cargo audit` found two new advisories in Tauri's own dependencies (`cookie`, `url`), updated to the fixed versions in the lock file, then 0; no `unwrap()`/`expect()` outside tests; one real first name left in a test variable renamed; the app lock covers every new page command.
- Version 0.6.8 everywhere; What's new tests point at the 0.6.8 notes.

NOT tried on a real device.

### Sync now waits for a sync that is running (branch `fix/sync-busy`)

Reported by the owner with a computer, a tablet and a phone: Sync now and Compare on the computer said "A sync is already running" nearly every time, and the tablet often said the computer did not take part. With three devices that each sync every half minute, a sync is running often, and both the button and a sync started by another device gave up at once.

- `sync/service.rs`: Sync now and Compare wait up to 60 seconds for the running sync (`MANUAL_WAIT`); a sync started by another device waits up to 5 seconds (`SERVE_WAIT`; short, so two devices that start a sync with each other at the same moment do not wait for each other long). The automatic round still does not wait. The busy message now says the other sync has been running for over a minute.
- Test (Rust, two services on loopback): a running sync here and one on the other device are waited for; one that goes on longer than the wait is still refused calmly. It fails without the change (checked).

NOT tried on a real device.

### Pen buttons that send keys (branch `feature/pen-keys`)

The tester's pen sends Page Down (front button) and Page Up (back button) when tapped away from the screen; the Pen test showed both reach the app. Two settings under Drawing give each key a job while drawing: does nothing (default), switches to the eraser and back to the tool before it, undoes, or redoes. They act on the canvas and while drawing over the text; anywhere else, in a dialog or in a text field, the keys keep their normal job, so a real keyboard's Page Up and Page Down still scroll.

- `web/penkeys.js` (rules), `penKey` in `web/canvasview.js` and `web/inklayer.js`, `penKeyShortcut` and the settings rows in `web/main.js`, defaults in `web/startrules.js`, words in `web/strings.js`.
- Tests: unit tests for the rules; a browser test for switching and undoing over the text and on the canvas, and for the key keeping its job outside drawing. Design check on screenshots of the Drawing tab, light and dark.

NOT tried on a real device.

### The Pen test records keys (merged)

A tester's tablet pen has two buttons. Held while touching the screen, the system keeps them for its own shortcuts (its note app, a screenshot), and the Pen test showed no barrel button at all. Tapped away from the screen they may send a key (the maker says they turn pages). The Pen test now lists the keys it hears (`web/pentest.js`; key name, code and number only, at most 20), so we can see whether a tap reaches ScaleNote before building "tap the pen button to switch to the eraser". Browser test added.

NOT tried on a real device.

## 0.6.7: folders sync (released)

The two fixes below were found while testing the released 0.6.6 and are released as 0.6.7 (`docs/release-notes/0.6.7.md`, `docs/security-checklist-0.6.7.md`), so the updater offers them; a published version is never rebuilt. The hardening planned as 0.6.7 is now 0.6.8.

### Folders sync

Branch `fix/folder-sync`. Reported by the owner: folders moved into another folder on the computer stayed, empty, at their old place on the phone, and a new empty folder did not reach the phone.

- Core: `sync/foldersync.rs` (the folder plan, the saved folder list per device), `Scan::folders` in `manifest.rs`, `files::make_folder` and `files::remove_empty_folder`, folder lines in the listing and request `KIND_FOLDER` (0x36) in `exchange.rs`, folder steps after the file steps in `engine.rs`, `KeepRules::keeps_folder` in `keep.rs`. `Report::folders` counts in "changed", also in the app (`ReportReply.folders`) and the status line.
- Rules: a folder is only removed when it is empty after the files of that sync; it is not made on a device that keeps nothing in it; with apps that list no folders nothing happens to folders; not used for shares.
- Tests: plan, saved list and offline-choice unit tests; two-device tests on loopback for the owner's case (two folders moved into `Year 2/Course` plus a new empty folder: the same folders on both sides, no empty copy left), for a folder removed on one device while a page was added to it on the other (the page and its folder stay), and for a listing without folders (older apps). All Rust tests pass.

NOT tried on a real device: move a folder and make an empty one on the computer, sync, look at the phone. Both devices need this version.

### Ink over the text after a sync

Branch `fix/text-ink-sync`. Reported by the owner: pen writing over the text of a page reached the other device's files but was not shown there, while canvas drawings were.

- `web/main.js`: after an outside change (a sync, another program) the open page's drawing file is read too, and its ink is shown again when it changed (`reloadOpenInk`, rule `inkAction` in `web/syncrules.js`). Ink being drawn or waiting to be saved is never replaced. A page shown again keeps no ink that was erased elsewhere.
- `web/inklayer.js`, `web/textink.js`, `web/pdfblock.js`, `web/canvasblock.js`: a PDF block and a canvas region are fingerprinted by their file or id (`data-ink-text`) instead of the words they show at the moment. Older ink on such a block is still found at the same place.
- Tests: unit tests for `inkAction` and the fixed-fingerprint matching; browser tests for ink arriving and being erased from elsewhere without reopening, and for ink beside a PDF that stays after other PDF pages are drawn and the text is edited. Both browser tests fail without the fix.

NOT tried on a real device: write over the text on one device, sync, and look at the same open page on the other.

## 0.6.6: released, not tried on a real device (sharing into ScaleNote and quick capture)

Branch `feature/v0.6.6-capture`. Release notes `docs/release-notes/0.6.6.md`; security checklist `docs/security-checklist-0.6.6.md`.

- Core: `core/src/capture.rs` checks and writes everything shared into ScaleNote, whatever road it came by: safe links only (`http`, `https`, `mailto`), pictures and PDFs by their bytes, markdown and text files as UTF-8, size and count limits; to a new page in a folder (made when missing) or to the end of a page (checked against the version read). `Vault::new_page_in` for an empty page in the inbox.
- App: `src-tauri/src/capture.rs` keeps a short waiting list in Rust (things can arrive while there is no window): command-line files ("Open with", "Send to"), text, dropped files, Android copies (only from `cache/scalenote-shared`), "New page". Commands `capture_pending`, `capture_offer_text`, `capture_offer_bytes`, `capture_android_file`, `capture_add`, `capture_dismiss`, `capture_new_page`, `shortcut_set`. New dependencies, pinned, computers only: `tauri-plugin-single-instance =2.5.5` (a second start hands its files over and ends) and `tauri-plugin-global-shortcut =2.4.1` (Ctrl+Alt+N, off by default). The tray menu has "New page".
- Interface: `web/capturebox.js` (the "Add to ScaleNote" box: what came, a new page in the inbox or the end of the open page; the paste box), polling every 2 seconds and when the window comes back, "New page from clipboard" in the search box, files dropped on the page list, Settings, Files: "Shared things go to" and the shortcut.
- Android (`scripts/patch-android.mjs`): share-menu intent filters for text, markdown, pictures and PDFs (one or several) on the singleTask activity (the build stops if it is not singleTask), `ShareBridge.kt` (copies files into its own cache folder with limits, `take()` gives JSON, the "New page" app-icon shortcut named by the page).
- Windows: `src-tauri/windows/hooks.nsh` (the -setup.exe) and `src-tauri/windows/capture.wxs` (the .msi) add "Send to" and "Open with" for pictures, PDFs and markdown, through `OpenWithProgids` only, so ScaleNote never becomes the default program; removed on uninstall. Tauri's own file associations are not used, because they make the app the default.
- Linux: `src-tauri/linux/scalenote.desktop` (Tauri's template plus `%F` and the file types) for the .deb and .rpm.
- Tests: Rust core and app capture tests; patch-script and installer-text tests; browser tests for the box (inbox, end of page, refused file, Cancel), New page, the shortcut switch, the clipboard (read and paste), the Android bridge and dropped files. Screenshots in light and dark checked.
- Tried here on the packaged app: the .deb was built and its desktop entry has `Exec=scalenote %F` and the file types; starting the packaged program a second time with a file ends at once while the first keeps running (under a virtual display).

NOT tried on a real device: Android's share menu and the New page shortcut (the Kotlin is only compiled in CI), Send to and Open with on Windows (both installers), Open with and dropping on Linux, the tray's New page and Ctrl+Alt+N.

## 0.6.5: built, not tried on a real device (storage and search)

Branch `feature/v0.6.5-storage-search`. Release notes `docs/release-notes/0.6.5.md`; security checklist `docs/security-checklist-0.6.5.md`.

- Storage: `core/src/storage.rs` counts the notes folder from file sizes alone, per kind (text, ink, pictures, PDFs, other) and per folder, with pictures and PDFs counted in the folder of the first page that shows them; rows for pages in no folder, unused pictures and files, trash, page history and sync data; what the offline choices do not keep. Settings has a Storage tab (`web/storagepanel.js`): the total, the kinds, a bar per row, looking inside folders, and Free up space (`keep::free_up_space`, unchanged rules) with what was freed and what stayed. App commands `storage_report`, `storage_free`.
- Fix: Free up space read the saved lists of share syncs with other people (0.6.4) as one's own devices; only `sync-base-<16 hex>.txt` counts now.
- Search: pages not on this device are found by title (`search::match_titles`, from `keep::not_here`), shown under "On your other devices" with a cloud icon and brought when opened; the search box says their text was not searched. "Search their text on your other devices" asks the paired devices in reach (`sync/remotesearch.rs`, `Service::search_elsewhere`, message kinds 0x70 and 0x71; answering side `serve_search`, at most 4 seconds, `Vault::search_until`). Only own paired devices may ask. App command `search_elsewhere`.
- The owner's name was replaced by clearly fake names (Alice, Dana) in code, tests and documents, as CLAUDE.md asks.
- Tests: storage and remote-search unit tests, a two-device test for searching through a paired device and a refused share member, a test that share lists never count when freeing space; browser tests for the Storage tab (counts, looking inside, freeing, keeps everything, failure) and for search on other devices (titles, nobody in reach, results by keyboard, opening brings the page). Screenshots in light and dark, computer and phone, checked; the bars were aligned and the buttons put side by side after that check.

Tested here: all Rust core tests, the unit tests and the whole browser suite (counts in the pull request).

NOT tried on a real device: everything in 0.6.5. To try: Settings, Storage on each device; on a device that keeps only part of the notes (Available offline), Free up space; search for a word that is only in a page on another device, then "Search their text on your other devices" with that device in reach.

## 0.6.4: built, not tried on a real device (sharing pages and folders with other people)

Branch `feature/v0.6.4-sharing`. Build plan in slices: `docs/v0.6.4-sharing.md`. Release notes `docs/release-notes/0.6.4.md`; security checklist `docs/security-checklist-0.6.4.md`.

Done:
- Slice 1, joining edits word by word: `core/src/textmerge.rs` (three-way merge on words, spaces and single marks, Myers' method; gives up when both changed the same place) and `core/src/sync/basetext.rs` (the text of each page as both devices had it after their last sync, `.scalenote/sync-text-<device>/`). `engine::conflict` tries joining first for pages; only a clash keeps both versions. `Report.merged`, shown as "N pages were changed on both devices; the changes were joined." Tests: `textmerge` unit tests and a two-service sync test (`a_page_changed_on_both_devices_in_different_places_is_joined_and_a_clash_keeps_both`).

- Slice 2, your name and people nearby: `core/src/sync/account.rs` (a name and a random account id per person, in the app's folder as `account.txt`; paired devices pass it on in their greeting, ` acct=<id>.<name>`, and a device without one takes it). Settings, Sync: "Your name" and "Let people nearby see my name to share with me" (off by default; cannot be turned on without a name). When on, discovery also sends a separate people note (`SNPERSON1`; older apps ignore it), and `Service::people_nearby()` lists the people heard who are not you. App commands `account_get`, `account_set_name`, `account_set_findable`, `people_nearby`. Tests: account unit tests, a two-service test on a loopback route (`a_findable_person_is_heard_nearby_and_a_paired_device_takes_the_same_account`) and a browser test.
- Slice 3, share records: `core/src/sync/shares.rs`, the list in `.scalenote/shares.json` (per share: id, item name, page or folder, owner, people with their device keys, the path here, the state offered/invited/active/declined/left/stopped). Every record is checked when read; a damaged file is never saved over. It syncs between your own devices and is merged share by share (`settings_merge::merge_keyed`, also used for folder colours now). Apps before 0.6.4 refuse a list with a file they do not know, so the greeting now says `shares=1` and the file is only listed for a device that said so (`engine::Pair::shares`, `engine::listing_for`); the very first sync after pairing leaves it out until the devices have greeted. Tests: shares unit tests (offer, receive, accept, end, checks, merge, moving) and a two-service test (`the_list_of_shares_goes_only_to_devices_that_know_it_and_is_merged_share_by_share`).

- Slice 4, invitations: `core/src/sync/invite.rs` (the two messages, their checks and a limit of 10 a minute) and `core/src/sync/service/sharing.rs` (`share_with`, `answer_invitation`, `tell_owners`, `end_share`, `shares`, and taking an invitation or answer from a device that is not paired). A device whose person has a name now listens even with nothing paired, and announces while findable. An invitation is only taken when it is meant for this person, who is findable or already shares with the sender; at most 20 wait at a time; it makes no file. An answer is only taken for a share this person owns, from someone invited to it. Declining or an undelivered invitation takes the person out again. Tests: invite unit tests, a three-device test (Alice's two devices and Dana's tablet: heard, invited, accepted, declined, Alice's other device gets the share, someone not findable gets nothing) and a test of a stranger's messages that do not fit, and of a flood.

- Slice 5, syncing a share: `core/src/sync/space.rs` (the share space: `s/…` for the shared folder or page with its drawing and conflict copies, `a/…` for attachments its pages link to; everything else is outside), `engine::Pair::map`, `engine::share_listing`, `engine::keep_share_base`, and `exchange::Scope` on the answering side. A share connection starts with `KIND_SHARE_OPEN` and the share id; the answering device checks the caller's key is in that active share, then serves only that share's names: an attachment no shared page links to can only be made new, never read, changed or removed. The saved lists are per device and per share (`sync-base-<device>-<share>.txt`), and the calling device sends its list of what both have alike at the end (`KIND_BASE`), checked against the answering device's own files, so edits are joined whichever side starts. `Service::sync_share` and `sync_shares` find the other people's devices on the network (or where they were reached before). Tests: space unit tests, a three-device test (the folder and its linked picture arrive and nothing else, edits joined, a new page both ways, Alice's second device syncs the share directly, a removed page goes to a trash) and a test that a stranger or a name outside the share gets nothing.

- Slice 6, more often: `Service::share_tick` (the app calls it every 2 seconds, `start_share_sync` in lib.rs): the share of the open page every 5 seconds, a change here at the next round once 2 seconds have passed since the last sync, other shares every 30 seconds; answers the owner has not heard are sent again. The interface says which page is open (`share_page_open`). Addresses that worked before are tried before looking on the network. Test: `a_share_is_synced_every_few_seconds_while_its_page_is_open_and_soon_after_a_change_here`.
- Slice 7, screens: `web/sharedialog.js` (the Share box: people nearby, who it is shared with, Stop sharing for the owner, Leave for the others; the invitation box with Accept and No, asked once per start of the app), Share… in the menu of pages and folders, a people mark in the list (`people` icon), Settings, Sync has its own part "Sharing with people". App commands `shares_list`, `share_with`, `share_answer`, `share_end`. A renamed or moved shared item stays shared (`Service::share_moved`). Words in strings.js. Screenshots in light and dark on a computer and a phone were checked (`SHOTS_ONLY=064`); the account rows were moved to their own part after that check.
- Slice 8, wrap-up: a share that was stopped or left is said to be ended to the other side (`KIND_SHARE_ENDED`), which stops too; copies stay. Rust tests with three services (Alice's two devices, Dana's tablet) for invite, accept, decline, edits both ways, joining, removing, a stranger refused, a rename, stop and leave. Version 0.6.4, release notes, security checklist.

Tested here: all Rust core tests (330), the unit tests (334) and the whole browser suite pass; the app crate builds on Linux.

NOT tried on a real device: everything in 0.6.4. To try: two devices on one network (for example a phone's hotspot), a name on each, findable on the receiving one, then Share… on a folder, Accept, edit on both (also with one offline), Stop sharing and Leave. Also try that two of your own devices join edits to one page instead of making a conflict copy.

Known limits: sharing only between devices on the same network (not over Tailscale); a device paired after accepting gets the shared pages through the person's other devices, not directly from the other person (open question in the plan); two people nearby with the same name look the same in the list.

## 0.6.3: released (offline choices in the app)

Branch `feature/v0.6.3-offline-choices`. Release notes `docs/release-notes/0.6.3.md`; security checklist `docs/security-checklist-0.6.3.md`. Plan: `docs/v0.6-plan.md`.

Done:
- Default: every device keeps everything until a choice is made (the open question on a phone's default was not answered; this changes nothing for anyone who never chooses).
- Right-click or long-press menu of folders and pages: **Available offline…** (`web/offlinedialog.js`): follow the folder above (the box says which folder and what it keeps) or choose kinds for this one. Settings, Files: the same for the whole notes folder (`#offlineWhole`).
- Page list: pages that exist on other devices but not here (`keep::not_here`, now quick: no hashing) are listed with a cloud icon, in their folders, also folders that are not here at all (`withMissing` in `web/offlinerules.js`). Opening one brings it with its drawing and the pictures and PDFs it links to (`engine::fetch`, `Service::fetch_files`, waits up to 15 s for a running sync), then opens it. No device in reach: a calm message (`not_available_offline`). Such entries only offer Open and Available offline.
- Saving a choice frees what is no longer kept and another device has (`keep::set_choice`) and says how much space was freed.
- App commands `offline_get`, `offline_set`, `offline_fetch` (`src-tauri/src/lib.rs`, only compiled by CI). Cloud icon in `web/icons.js`.
- Version 0.6.3.

Tried here: `cargo test -p scalenote-core`, `npm test`, and the browser tests after `npm run build` (all passed: 298 core unit tests, 18 integration tests, 334 unit tests, every browser test).

Not done / untried:
- On a device: everything above.
- Searching the text of pages that are not here (0.6.5, see the plan).

## 0.6.2: released (fixes and requests after testing 0.6.1)

All asked for or reported by the owner on 2026-11-25 while testing 0.6.1. Branch `feature/v0.6.2-fixes`. Release notes `docs/release-notes/0.6.2.md`; security checklist `docs/security-checklist-0.6.2.md`. The 0.6 plan moved up one more number: offline choices in the app are now 0.6.3, storage 0.6.4, sharing in 0.6.5, hardening 0.6.6.

Done:
- Folder colours: the colours file is merged folder by folder during a sync (`sync/settings_merge.rs`), against the copy both devices had after the last sync (`.scalenote/sync-settings-<device>.json`). Before, the newer file won whole and wiped colours set on the other device (reported 2026-11-25).
- Two fingers move and zoom the canvas, and scroll a page with ink, while Finger draws is on; a line the first finger began is dropped (`fingerPinch` in canvasview.js, `fingers` in inklayer.js).
- Cancel after Compare closes the panel (`syncrun.js`). Settings, Sync shows this device's network address above the Tailscale line (`pairLocalAddress`). The word "eduroam" is gone from the app and the docs, as asked.
- Paired devices are synced again every 30 seconds when nothing changed here (`RESYNC_AFTER`, was 5 minutes); syncs that change nothing fold into one activity line.
- Sync times in Settings, Sync are shown in local time (`localStamp` in syncpairing.js).
- Tray: closing the window with the tray on destroys the window instead of hiding it, which frees the web view (about 100 MB on Linux); `RunEvent::ExitRequested` is stopped while the tray is on and the exit came from closing, and the tray makes the window again from its start settings (`tray.rs`). Only compiled by CI.
- A divider between the app lock and Reset to defaults.
- PDFs: no page limit for "Pages as images" (was 100). Over 100 pages, or over 100 MB of pictures, a question first says the guessed space (one page from the middle is drawn and made into a picture to measure it, not saved) and Cancel stores nothing (`longPdfNeedsAsking`, `askLongPdf`). A PDF file may be up to 64 MB (was 25 MB; `MAX_PDF_BYTES`, the largest file sync sends); above 25 MB the question how to add it says the size, above 64 MB it is refused before any question. Asked for on 2026-11-25.
- The word "eduroam" is gone from the app and the docs, as asked.
- Version 0.6.2.

Tried here: `cargo test -p scalenote-core` (296 unit tests, 18 integration tests), `npm test` (334), and the browser tests after `npm run build`, all passed.

Not done / untried:
- On a device: the colours merge, the two-finger moves, the PDF warnings, the 30-second checks, and the window coming back from the tray (only compiled by CI).

## 0.6.1: released (sync over a hotspot or a cable, without internet)

Asked for on 2026-11-25. Pull request #94, released as v0.6.1. Release notes `docs/release-notes/0.6.1.md`; security checklist `docs/security-checklist-0.6.1.md`.

Done:
- `core/src/sync/networks.rs`: the local networks a device is on (home Wi-Fi, a hotspot it makes or joins, USB tethering, a cable), leaving out mobile data, Tailscale, loopback and point-to-point links.
- `discovery.rs`: the "I'm here" note also goes to the broadcast address of every local network, from this device's address there, and the listener joins the group on each. Before, it only went along the main connection, which on a phone making a hotspot is mobile data or nothing.
- `service.rs`: "Wi-Fi only" now allows a device reached on a local network (a hotspot or cable never uses mobile data); the check moved from the start of a sync to the moment the address is known. `local_addresses()` lists every nearby address; the pairing screen shows them all (`addresses` in the status, `pairAddressOr`).
- Setup guide: "Without Wi-Fi or internet: a hotspot or a cable".
- Tried by the owner on 2026-11-25: sync between a laptop and an Android phone over the phone's hotspot works.
- Version 0.6.1.

Tried here: `cargo test -p scalenote-core` (unit and integration tests), `npm test`, and the browser tests after `npm run build` (all passed). The sending test had no private network to send on here.

Not done / untried:
- Not yet tried: the laptop making the hotspot, USB tethering, a cable, and pairing over a hotspot.
- Bluetooth and Wi-Fi Direct are not planned (see DECISIONS).

## 0.6.0: built (partial sync, no new screens)

Branch `feature/v0.6.0-partial-sync` (made on top of `feature/v0.6-plan`; merge that first). Plan: `docs/v0.6-plan.md`. Release notes: `docs/release-notes/0.6.0.md`; security checklist: `docs/security-checklist-0.6.0.md`.

Done (tried here: `cargo test -p scalenote-core` 287 unit tests passed, 15 of them new, plus the 18 integration tests; `npm test` 333 passed; the browser tests (`node tests/editor.spec.mjs` after `npm run build`) all passed, with the What's new checks pointed at the 0.6.0 notes):
- `core/src/sync/keep.rs`: choices per folder or page (`.scalenote/offline.txt`, per device, never synced), with kinds text, drawings, pictures and other files. The deepest choice wins; a page choice covers its drawing; files in `attachments/` are kept when a kept page whose choice includes their kind links to them; `x.png.text.json` follows `x.png`. No choices means keep everything, and a damaged file is read that way too.
- The listing a device sends (`exchange.rs`) now carries its choices (`/keep`, `/linked` lines) and the files it removed to free space (after `/not-kept`). An app before 0.6 drops the `/` lines and reads the removed files as ordinary skipped names, so it never deletes them.
- The plan (`engine.rs`) leaves out, on each side, files that side does not have now, did not have at the last sync and does not keep. A page the person deleted on a device that keeps it still syncs as a delete. The preview counts `not_kept_here` and `not_kept_there`.
- `keep::free_up_space`: removes files the choices no longer keep, only when a saved list shows a paired device had the same version; rechecks the hash first. Order: removed list, then saved lists, then the file.
- After each sync the other device's list is kept (`.scalenote/sync-tree-<device>.txt`, removed with the device); `keep::not_here` lists what exists elsewhere but not here (for the cloud icons of 0.6.3).
- Renaming, moving or trashing a folder or page with files not here is refused with the new error `not_all_here` (sentence in `web/strings.js`).
- Version 0.6.0.

Not done / untried:
- The screens came in 0.6.3.
- An app before 0.6 can still send a device files it does not keep (kept there, nothing lost).
- Never tried between two real devices.

## 0.5.9: built (asked for one of the owner's testers, 2026-11-23)

Branch `feature/canvas-edges`. Release notes: `docs/release-notes/0.5.9.md`.

The tester finds the endless canvas annoying: the red margin line of ruled paper can end up in the middle of the screen. They want it like OneNote: an edge at the top and the left, open to the right and down.

Done (tried here: npm test 333 passed, full browser suite 434 passed after the What's new size test was made to hold for short notes; Rust unchanged):
- Settings, Drawing, "Canvas edges": "Open on every side" (default, as before) or "Start at the top left, like a page". With the edge on, the view cannot be moved past the sheet's corner (0, 0), or past anything already drawn further out, so nothing becomes unreachable (`clampView` in `web/canvasview.js`, applied before every paint, so panning, zooming, pinching and scrolling all obey it). It is a device setting and is reset by "Reset to defaults". 2 browser tests.

Not done / untried:
- Not tried on a device, or with a finger or pen pinch.

## 0.5.8: released 2026-11-20 (from the owner's tests and Settings review)

Branch `feature/v0.5.8`. Release notes: `docs/release-notes/0.5.8.md`. Two commits came from after the 0.5.7 release (Tailscale, PDF import).

Done (tried here: npm test 333 passed, Rust core 272 passed, full browser suite 432 passed after one test was updated for the tab order):
- Sync over Tailscale (asked 2026-11-20: sync works on home Wi-Fi but not on a school network that keeps devices apart and drops discovery). `core/src/sync/tailscale.rs` finds this device's Tailscale address (an address in 100.64.0.0/10 on a connection named like Tailscale's: "Tailscale", `tailscale0`, or the VPN `tun` on Android, so a mobile network's 100.64 address is not taken for it; `if-addrs` =0.15.0). The greeting after each sync carries `ts=<address:port>`; the other device keeps it in `sync-tailscale.txt` (paired devices only; forgotten on remove). When a device is not heard on the network, Sync now and the automatic round try its kept Tailscale address (the automatic round only after a 3-second connection check, so a device that is off costs no failed sync). Settings, Sync shows this device's Tailscale address or what Tailscale is for; the pairing code shows it as "From another network", and each paired device shows its own. 4 unit tests, 1 service test, 2 browser tests. Not tried with Tailscale anywhere: only parsing and the kept list are tested; whether Windows' firewall lets connections in on the Tailscale connection is unknown.
- Faster PDF import on the phone: the owner's logs for the same 8-page PDF (`pdf import: …`) showed the phone 27.1 s against 1.5 s on a Linux laptop, and the JPEG step 43.4 s against 0.2 s (the steps overlap, so they add up to more than the whole); painting, saving and reading the words were as fast as on the laptop. Chromium makes a `toBlob` picture in the main thread's idle moments, which a busy phone has few of. Pages are now made with `toDataURL` (at once, and already the base64 that saving needs) in `web/pdfimport.js`; a browser test checks `toBlob` is not used. Not tried on the phone yet: the next log will show it.
- Settings cleanup, from the owner's review of every tab: tick boxes are 20 px and sit in front of their words (`.setting-row:has(> input[type=checkbox])` in style.css); the Pages tab is gone; Drawing no longer repeats its heading; Sync is reordered (paired devices as cards first, then Pair a device and Enter a code, whose fields only show when asked, Pause and conflict copies, then this device's switch, name, fingerprint and Tailscale address, then activity), with the long explanations cut or moved to a new Privacy tab (the three security cards, the sync rules, "What ScaleNote contacts").
- Per page, on this device only (`web/pageprefs.js`, 3 unit tests): each page reopens in the view it was left in (only views chosen by hand are remembered; "Open pages in" is for pages never opened), and "Linked from" is shown per page, off until switched on (the global setting is gone). Kept in the settings as `pageViews`, at most 1000 pages, moved along when a page or folder is renamed or moved.
- Covers per page: a page with a cover shows it; Add cover, Change cover and Remove cover are in the page's View menu and its right-click menu (which opens the page first). The setting for all pages is gone, and a page without a cover shows nothing.
- Ctrl P prints the open page (it was listed in Shortcuts but did nothing).
- Privacy is the last tab, after About (the owner's choice).
- Canvas regions (from the owner's video): each region has a grip left of its top corner, drawn in screen pixels; a press on it moves the region with any tool, and selects it so its corners resize it, also with any tool (`regionGesture` in `web/canvasview.js`). "Scale" was taken as resizing by the corners; the drawing inside a region is not scaled.
- In the split view the canvas blocks in the text repaint after each change and, while a pen line or shape is still being drawn, at most once a frame with the line in it (`onLive`, `liveItems`, `paintRegion(..., { live })`).
- "Copy the app's log" shows "Copied!" on the button for 2 seconds: a toast was hidden behind the Settings window.

Not done / untried:
- Nothing tried on a device. Tailscale is not tried anywhere. The grip and corners were tried with a mouse in the browser tests, not with a pen or finger.

## 0.5.7: released 2026-11-20 (from the owner's device test of 0.5.6)

Branch `fix/sync-ink-pdf-0.5.7`. Release notes: `docs/release-notes/0.5.7.md`.

The owner's report: sync between the computer and the tablet works (pressing Sync now, then reopening the page); handwriting from the tablet looked stretched on the computer; automatic sync was not seen within 30 seconds; adding a PDF as pictures is instant on a computer and very slow on the phone (38 pages, about 2 seconds each).

Done (tried here: npm test 330 passed, Rust core 267 passed, full browser suite 425 passed):
- Automatic sync looks every 5 seconds instead of 20 (`start_auto_sync` in `src/lib.rs`). With the other device needing up to 8 seconds to notice new files (`web/vaultwatch.js`), a change took up to about 35 seconds before, so the owner's 30 seconds was just short; now about 10 to 15. Only compiled by CI.
- Pen ink over text keeps its shape: each new piece stores its block's width, height and text size when drawn (`size` in the drawing file, optional, checked when read) and is drawn at the same distance from the block's corner, scaled only with the text size (`web/textink.js`). Ink from before has no size and is drawn as before. 2 unit tests and the browser test for a narrower window.
- Adding a PDF as pictures writes how long each step took to the log (`pdf import: … (open, painting, jpeg, saving, words; page size)`), and About has "Copy the app's log" (`log_tail`, the last 32 KB, closed while locked; `Logger::tail` with a Rust test). Purpose: the owner copies the log on the phone after an import, so the slow step is measured, not guessed.

Not done / untried:
- Nothing tried on a device. Automatic sync speed, the ink on a tablet and a computer, and copying the log on Android are untried.
- The in-app update from 0.5.6 to 0.5.7 is the first real one.

## 0.5.6: released (re-released twice on 2026-11-19)

Branch `fix/pdf-find-and-width` (fixes reported while testing 0.5.5). Release notes: `docs/release-notes/0.5.6.md`; security checklist: `docs/security-checklist-0.5.6.md`.

Done (tried here: node tests, the browser tests for PDFs and find, screenshots light and dark):
- Words of PDF pages added as pictures are kept beside each picture (`<picture>.text.json`, `web/imagetext.js`, Rust `write_page_text`/`read_page_text`) and found by Ctrl+F, marked on the picture (`web/imagefind.js`). Picture descriptions are found too.
- A PDF in a page has side handles to change its width, saved as `![name|600](file.pdf)`.
- Find in a PDF in a page marks only the found letters.
- Extras (branch `feature/v0.5.6-extras`, on top of the PDF branch): (19) app lock (`core/src/applock.rs` with 5 tests, `src/lock.rs`, `web/applock.js`; fingerprint/face on Android through `tauri-plugin-biometric`), (20) About tab, (21) Shortcuts tab with a printable sheet (`web/shortcuts.js`), (22) zoom shortcuts and a Zoom setting (window zoom on computers, text zoom on Android); the compact layout by width is the phone sizing below.
- (23) Linux drawing zoom and finger bug: the Linux web view (WebKitGTK) ignores CSS `touch-action` and runs its own pinch zoom and scrolling for touches that are not cancelled in script. The canvas sheet and the draw-over-text layer (while on) now cancel touchstart and touchmove (`web/touchhold.js`); pointer events still arrive. Two browser tests fail on the old code and pass now. Not tried on a Linux touch screen (WebKit could not be downloaded here). A touchpad pinch on Linux is a different path and was not looked at.
- (24) Unreliable tests, checked against every failed CI run kept by GitHub (42 runs since 2026-11-04): the search-box test last failed on 2026-11-07 (race fixed then, see 0.4.x); the discovery flood test last failed on 2026-11-15 (fixed that evening); the restart sync-time test and the phone title test were fixed today. What was left was Windows only: `net::ERR_NO_BUFFER_SPACE` on a random browser test (7 times, up to today). Cause: every test opens a new browser that loads every file over a local connection, and Windows keeps closed connections around, so they ran out over a full run. The test browsers now get the files handed over directly (`serveApp` in `tests/editor.spec.mjs`), and the run fails if any file goes over the network. Full suite here: 412 passed, nothing over the network, 579 s.
- Each paired device is tied to one notes folder (`core/src/sync/folders.rs`, 3 unit tests and 2 sync tests with real folders, one of them a phone with two "server vaults"): set at pairing, or at the first finished sync for older pairings; a sync in another folder is refused on both sides (a "no" with the reason `other-folder`; older apps just see a "no"); Settings, Sync shows the folder and can move a pairing (two presses). The install guide's warning became steps.
- Security checklist for the whole 0.5 line (`docs/security-checklist-0.5.md`): npm audit and cargo audit clean (6 warnings inside Tauri's GTK stack), no unwrap/expect, no personal details. It found that pairing and manual sync commands still answered while the app lock was closed; they now refuse (automatic sync keeps running by design).
- Setup guide (`docs/setup-guide.md`), linked from the README.
- (25) the Fedora install check moved to v0.8 (the owner's choice).
- Re-release fixes (branch `fix/short-notes-and-back`, from the owner's phone test of the first 0.5.6): the GitHub page keeps the full release notes; the app shows a short list kept in a hidden comment (`appNotes`), except on a computer right after an update made with its own Download button, which gets the full notes; each system sees only its own lines (`notesFor` in `web/whatsnew.js`; rule in DECISIONS.md); the What's new box keeps clear of the status bar; the phone back gesture now closes Settings and other windows (and steps from a Settings group back to the list) instead of leaving the app (`web/backlayers.js`, 2 browser tests). Not tried on the phone.
- In-app updates on computers (asked during the re-release): `src-tauri/src/selfupdate.rs` (`install_kind`, `install_update`, one Rust test), `tauri-plugin-updater` =2.14.1, `scripts/latest-json.mjs` (3 tests), CI signs the installers and uploads `latest.json` when the key is set up (`docs/update-signing.md`), Download in the computer app uses it (3 browser tests with the mock). What's new after an update shows the full notes only when the app's own Download button was used; otherwise the short list with a button to GitHub. The public key is in `tauri.conf.json` and the two GitHub secrets are set; the v0.5.6 release has a signed `latest.json`. Not tried: anything on a real computer; the Rust side is only compiled by CI.
- Phone sizing: root text size is the chosen size times `--screen-scale` (0.875 at 480 CSS px wide or less, 0.8125 at 360 or less), spacing steps shrink too; full-screen Settings keeps clear of the status bar (safe-area padding). Compared with the owner's phone screenshots at the same size (393 x 873, 2.75x).

Not done / untried:
- PDFs imported as pictures before this change have no words file and are not searchable; nothing adds one afterwards.
- The Rust commands are only compiled by CI. Not tried in the packaged app or on a device. The phone sizing and the status bar fix are only tried in a phone-sized browser, not on the phone. The width handles were tried with a mouse in the browser tests, not with a finger.
- Still planned for 0.5.6: nothing to build; the owner tests on his devices after every update.
- Untried: the lock, fingerprint unlock, zoom and tray commands only compiled by CI; never run in the packaged app. Fingerprint unlock not tried on a phone.

## 0.5.5: built (home server and the six extras), not tried on a real server or device

Branch `feature/v0.5.5-home-server`. Release notes: `docs/release-notes/0.5.5.md`; guide: `docs/home-server.md`; security checklist: `docs/security-checklist-0.5.5.md`.

Done (tried here: 237 Rust tests in the core, 10 new for the server, run against real folders and real loopback connections; the real binary was started, paired by its command and asked to refuse an open data folder):
- `scalenote-server` (`src-tauri/core/src/server.rs`, `bin/scalenote_server.rs`): `run`, `check` and `pair` commands; config file with one `[vault name]` section per vault; one sync service per vault (own port, key, trust list); a vault that cannot start does not stop the others; refuses to start if the data folder is not private, folders overlap, or ports/names repeat. `Service::on_port` (exact port, no fallback) is the only change to the sync service.
- Pairing works through a request file in the private data folder that the running server answers with a code file (no socket, no network command).
- CI: a "Home server (Linux)" job builds the release program, packs it with the config example, service file and guide, starts it once with `check`, and attaches it to tagged releases.
- Settings window about 80% of the screen on a computer (separate branch and PR).

Not done / untried:
- Never run on a real home server or for days; restart, power cut, disk-full and Tailscale tests are still to do. The server stops on a kill signal without a goodbye (safe because writes are atomic).
- Extras built (in this order): (18) last sync time and app version in the device list, (17) the add-only inbox folder, (16) the backup screen (`core/src/backup.rs`, 5 Rust tests; Settings, Files), (15) a colour per folder and Ctrl+Shift+O for the folder menu, (14) three security cards in Settings, Sync, (13) the tray and open at login (`src-tauri/src/tray.rs`, off by default).
- Review fixes (Copilot, checked by hand): the data folder is checked before it is made; the pairing code is written atomically and never shown empty; the guide no longer suggests pairing one device with two server vaults; phone Settings height. The server's own sync timer was removed: it could never start a sync (only the device that starts a sync saves the history it needs), and devices start every sync anyway.
- For 0.5.6: tie each pairing to one local folder, so one device can safely use two server vaults.
- Half done / untried: the tray and the login list are Rust code compiled only by CI (this machine lacks the window toolkit libraries); the interface side is browser-tested with a stand-in. Not tried on Windows, Linux or any device. The window is not started hidden at sign-in. The window-close hook (hide instead of close) cannot be driven in the browser. Server unit file and install guide were written but not tried on a real system.

## 0.5.4: built, not tried on a phone or tablet

Android and the six extras. Branch `feature/v0.5.4-android` (made on top of `feature/v0.5.3-sync`; merge 0.5.3 first). Release notes: `docs/release-notes/0.5.4.md`; security checklist: `docs/security-checklist-0.5.4.md`.

Done (tried here: 227 Rust tests in the core, 1 new for Wi-Fi only; about 30 new node tests; about 12 new browser tests; the Android patch script is tested as text):
- Android: `scripts/patch-android.mjs` adds three permissions, a `NetworkBridge` (multicast lock while the app is open, `isWifi()`), and the activity holds the lock in `onResume`/`onPause`. A message after the app was in the background for a minute or more, and a hint in the Sync tab.
- Sync service: Wi-Fi only per device (`set_wifi_only`, `set_on_wifi`), enforced for manual and automatic syncs; new error code `sync_wifi_only`; app commands `sync_set_wifi_only` and `sync_set_on_wifi`.
- Re-release 2026-11-18: Settings, Look has a mode switch (Auto/Light/Dark) and theme cards with swatches (light and dark lists; matching colours above each other, True white and True black last; True white is new); `appearance.js` gained `lightTheme`/`darkTheme`, `pickMode`, `pickTheme`, `effectiveTheme`, `followSystem`; swatches are painted by `themes.css` through `data-card`, so colours are written once. On a phone Settings is a full-screen list with a Back button per page. Not built, on purpose: custom themes, favourites, theme codes, contrast check. Tried here: 7 new node tests, the browser suite (2 new tests, 6 updated), screenshots. Not tried on a phone.
- Extras: (7) true black theme; (8) Find button in the top bar; (9) Settings search, "This device" tab, Reset to defaults; (10) Wi-Fi only per device; (11) start on the last page; (12) Back and Forward through the pages seen, joined to the browser history so the Android back gesture uses it.

Not done / untried:
- Nothing of the Android work has run on a phone or tablet. CI compiles the Kotlin and builds the apk; it cannot show whether the multicast lock lets the phone hear other devices.
- `lib.rs` is compiled by CI only.
- Back and Forward: a page renamed or deleted since it was seen shows the normal "not found" message when reached.
- The Wi-Fi only choice is kept in the settings and sent to the service when a folder opens; it does not survive an app that is killed before the first folder opens (it is sent again at the next start).
- Phone and tablet screens (extra 7 in the plan) were checked in the browser at phone and tablet widths only.

## 0.5.3: built, not tried on two devices

The sync itself. Branch `feature/v0.5.3-sync`. Release notes: `docs/release-notes/0.5.3.md`; security checklist: `docs/security-checklist-0.5.3.md`.

Done (tried here: 226 Rust tests in the core, about 22 of them new for sync with two real services on loopback, including conflicts, hostile paths, a cut connection, 1500 files plus a 20 MB file, the file size limit, a link in the folder, pause and rename; 13 new node tests; 8 new browser tests; screenshots light and dark, desktop and phone, viewed):
- `sync::files`, `sync::exchange`, `sync::engine`, `sync::watch`, `sync::conflicts`; service additions (Sync now, Compare, pause, rename, automatic sync tick). Every change is a compare-and-set against the hash the other side was seen with.
- App commands `sync_compare`, `sync_run`, `sync_set_paused`, `sync_rename_peer`, `vault_signature`, `conflicts_list`, `conflict_settle`; a background thread for automatic sync.
- Extras: (1) status line, (2) Pause and Compare, (3) rename a device, (4) outside changes noticed (the watcher polls a signature of the folder every 4 s), (5) conflict copies screen, (6) network statement.

Not done / untried:
- Never run between two devices or on a real network. Real discovery, Wi-Fi isolation, Windows and Android are untried.
- `lib.rs` could not be compiled here (system libraries missing); CI compiles it. Check CI before trusting the commands.
- Every sync reads and hashes the whole folder (no cache); may be slow for very large folders.
- A canvas or split view is not reloaded when its file changes outside; folder names that differ only by case are not detected; pause is in memory only.
- Android discovery (multicast lock) is still planned for 0.5.4.
- The older screenshot blocks in `tests/editor.spec.mjs` (for example the 0.2 "what's new" one) fail when run with `ONLY_SHOTS`; the 0.5.3 block was run on its own.

## 0.5.2: built, not tried on two devices

Finding devices. Branch `feature/v0.5.2-discovery` (it also carries the canvas block fix below). Release notes: `docs/release-notes/0.5.2.md`; security checklist: `docs/security-checklist-0.5.2.md`.

Done (tried here: 204 Rust tests in the core, 8 new for discovery with real sockets on loopback, 1 new browser test, screenshots light and dark, desktop and phone):
- `sync::discovery`: announcement notes, strict reading, `Announcer`, `find`; the service announces only while a pairing code shows and stops with it; `Service::find_nearby`.
- App command `sync_find`; Settings, Sync: "Find devices" with a list and "Use".

Not done / untried:
- The real network route (multicast and local broadcast) was only tried on loopback. Not tried on a real Wi-Fi, a router with device isolation, or between two devices.
- Android: receiving notes needs a multicast lock (a few lines of Kotlin), not built; planned for 0.5.4. A phone may not find other devices until then.
- `lib.rs` could not be compiled here; CI compiles it.

## Fix after 0.5.1: canvas block in the Split view

Branch `fix/canvas-block-split-view`. Going from the text to the Canvas or Split view made the page's canvas blocks say "This canvas region could not be found" although the drawing had the region (the text looked the drawing up through a value that was cleared on the way). Fixed; a browser test goes Canvas, Text, Split, Canvas, Split and fails without the fix. The full browser suite passes. For the release notes of the next version: "Fixed: a canvas block no longer says its region could not be found after you open the Split view." Not tried on a device.

## 0.5.1: built, not tried on two devices

Identity and pairing. Branch `feature/v0.5.1-pairing`. Release notes: `docs/release-notes/0.5.1.md`; security checklist: `docs/security-checklist-0.5.1.md`. The app version is 0.5.1 (0.5.0 was published earlier; see DECISIONS.md).

Done (tried here: 196 Rust tests in the core, about 36 of them new and using real connections on one computer; 3 new browser tests and 1 unit test; screenshots light and dark, desktop and phone):
- `sync::identity` (device key pair, fingerprint, secret store trait, private-file store), `sync::trust` (paired devices list), `sync::channel` (encrypted connection), `sync::pairing` (8-digit code, SPAKE2, confirmation tags), `sync::service` (listens only when allowed, pairs, refuses unpaired devices, events), `sync::manager` (the app's one entry point).
- App commands `sync_status`, `sync_start_pairing`, `sync_stop_pairing`, `sync_join`, `sync_remove_peer`; Windows key storage in `src-tauri/src/secure.rs`.
- Settings, Sync: paired devices with Remove, "Pair a device" (code, address, countdown), "Enter a code from another device", Sync activity.

Not done / untried:
- `src-tauri/src/lib.rs` and `secure.rs` could not be compiled here (system libraries missing); CI compiles them. The Windows credential store was never run.
- Pairing was never tried between two real devices, on the real network, or on Android.
- Linux and Android keep the key in a private file, not the system storage (see DECISIONS.md). Android keystore is planned for 0.5.4.
- Nothing is exchanged after pairing yet (0.5.3). Finding the other device without typing its address is 0.5.2.

## 0.5.0: built, not tried on a device

Sync foundations, no network. Branch `feature/v0.5.0-sync-foundations`. Release notes: `docs/release-notes/0.5.0.md`; security checklist: `docs/security-checklist-0.5.0.md`.

Done (tried here: 160 Rust tests in the core, 29 of them new and run on real folders; browser tests for the Sync tab; screenshots light and dark, desktop and phone):
- `scalenote-core::sync::manifest`: the list of files (path, SHA-256, size, time) with a scan that ignores trash, history, hidden folders and half-written files, never follows links, reports skipped files, and has size and count limits; the list as text and read back with strict checks.
- `sync::plan`: the planner (change on one side, both sides, delete against edit, first sync never deletes, skipped files never count as deleted, case clashes reported, conflict copy names).
- `sync::device`: a random device id, a cleaned device name and the on/off switch (on by default), kept in the app's data folder outside the vault, written atomically.
- Settings has a "Sync" tab with the switch and the device name. It says that nothing is sent yet.

Also (branch `feature/pdf-import-background`, not yet merged): adding PDF pages as pictures runs in the background behind a progress card with the time left, and is a little faster. Tried here: browser tests (card, typing during the import, spot kept when text is typed above, going to another page, Stop, a second import refused, page gone) and a 40-page timing in headless Chromium (about 2.5 s before, 2.2 s after; the phone will differ). NOT tried on a phone: the real speed-up, and whether Android keeps the import running when the app is not on screen.

Not done / untried:
- The Tauri commands `get_sync_settings` and `set_sync_settings` are in `src-tauri/src/lib.rs`, which cannot be compiled here (system libraries missing); CI compiles it.
- The Sync tab has not been seen on a real phone or in the packaged app.
- The planner and the list are not connected to any transfer yet (0.5.3). Nothing listens or sends.
- Two dependencies were added with exact versions: sha2 0.10.9 and getrandom 0.3.4 (see DECISIONS.md).

## 0.2.2 plan (built, see "0.2.2: built"; from the owner's test of 0.2.1 on Linux, 2026-11-04)

Tried on Linux and found good: the gear icon, "Open another folder" at the top, the sidebar layout, the handle position (also on the divider), hiding the grabbed handle, and the default folder text. Not yet seen: the What's new box.

1. Switching folders. Clicking the folder name at the top left of the sidebar opens a small menu with the recently used folders (the current one marked), "Open another folder" and "Use the default folder". This lets the owner keep a separate folder for each area of life. Open another folder goes straight to the folder picker. It must no longer show the first-run Welcome screen, which today looks like a fresh install. Recent folders are stored in the settings file only (a short list, validated, a folder that no longer exists gives a calm message). To confirm with the owner: whether the separate "Open another folder" button at the top of the sidebar goes away once the name opens this menu.
2. The first-run Welcome screen can only be closed by choosing, and that stays so on the very first start. Any other time it must be possible to close it (a Close button, the Escape key, and clicking outside). The folder menu in item 1 should make this case rare, but the rule applies to every dialog that is not the first-run disclosure.
3. Text size: add a smaller option, so there are five: Smallest (80 percent), Small, Normal, Large, Largest. The icons in the sidebar buttons (New page, New folder, Open another folder) scale with the text size, which means sizing every icon in text units instead of fixed pixels. If the Open another folder button stays, its text is centred like the other two buttons.
4. Rename "New note" to "New page" in the sidebar and in the sentences that name it. To confirm with the owner: whether "note" becomes "page" everywhere in the interface or only on this button.
5. Toggle block: folding does not work. Clicking the arrow does nothing. Found in the test browser: it is a bug since 0.2.0 (the old text arrow did not fold either), not caused by the new icons. The cause is that the editor sees the fold class change on the block as an edit and puts it back. It needs a test for folding, which did not exist.
6. Toggle look: the box around the toggle title and the outline of the block are only visible while the owner is working in the toggle. Otherwise only the arrow and the title are shown.

## Release table note

0.2.2 is now the release for the list above. The block editing polish that was planned as 0.2.2 (drag preview, selecting several blocks, plus button, block type row in the selection bar) moves to 0.2.3.

## 0.2.1: built, not tried on a device (from the owner's first test of 0.2 on the Windows portable build, 2026-11-04)

Items 1 to 4, 6 and 7 below are built and tried in the test browser only (desktop and phone width, light and dark). Also built: the first-run screen shows the default folder's location (new Rust command `default_vault_path`, not compiled here, GitHub Actions compiles it). Item 8 (a block type row in the selection bar) was not part of this release. Needs a try on a real device: the gear and icons in the real window, the sidebar when narrow (Settings, note list width 200), the What's new box, the default folder path on the first-run screen (Windows, Linux, and Android where the folder is private to the app), the handle position on every block type, and dragging with the handle hidden. Release notes: `docs/release-notes/0.2.1.md`.

A small fix release between 0.2 and 0.3, so these are done well before 1.0.0 and more findings from the other devices can be added to it first. No new features. Each item needs a screenshot check in light and dark at desktop and phone width.

1. The "What's new" box is too small for its text and scrolls inside a small area. Make the box taller and wider (it can use most of the window), and keep the release notes short.
2. The Settings link at the bottom left is hard to see. Replace it with a gear icon drawn as an svg that takes its colour from the theme, with the text label kept as its accessible name. No emoji anywhere in the app. The same pass moves any remaining typed symbols (the block handle dots and the toggle arrow) into the svg icon set, so there is one icon set.
3. Move "Open another folder" to the top of the sidebar.
4. The sidebar items get squished when the list is dragged narrow (the New note and New folder buttons wrap, the bottom links stack). Find a layout that holds up: for example icon-only buttons below a width, a sensible minimum list width, and bottom links that do not wrap.

The note width setting works (checked by the owner with a note open); it only looked unchanged because no note was open. Possible small improvement: say so in the settings or show a preview.

6. Block handle position: it sits at the top edge of its block, so it looks off-centre next to headings, code and lists, and badly placed next to the divider (a 2 pixel line). Centre it on the first line of the block, and give the divider a proper spot.
7. While dragging, the handle that was grabbed stays visible. Hide it (or turn it into the drag preview) during the drag.

8. Selection bar: Notion also shows a block type row there. Notes and a proposed split are in `docs/notion-reference-notes.md`.

Also still open for 0.2.1 or later: the inline styles (decided 2026-11-04, see DECISIONS.md: highlight as `==text==`, colour, underline, sub and superscript as inline html from a fixed palette; not built yet, to be placed in a release), and anything found on the Android phone and Linux.

## 0.2 state (branch feature/v0.2-editor, pull request #9)

Built and tried only where the builder can run it (a test browser with a pretend backend, and Rust tests). Nothing has been run in the real window on any device.

- 0.2.1 Text formatting: selection bar (bold, italic, strike, code, link), Ctrl/Cmd+K. Callouts, toggles and tables are editable blocks. Untouched notes are written back byte for byte (property tests with random notes).
- 0.2.2 Pictures: slash menu, paste and drop. Copied into `attachments/` by the Rust side (type from the first bytes, 10 MiB, atomic, SVG refused).
- 0.2.3 Block handle: menu (move up and down, duplicate, delete, turn into, copy block link), drag with mouse, touch and pen events, Alt+Up and Alt+Down. Block ids use ` ^id`. Touch and pen dragging were tested with synthetic touch and pen events from the test browser only.
- 0.2.4 Markdown source view for the whole note.
- 0.2.5 Eight themes plus "follow the system"; Settings for theme, text size, note width and list width. Contrast is tested.
- 0.2.6 Update check (on by default, one setting), notice with download button, What's new once after an update, first-run text mentions it, `connect-src` added to the page policy. Phone keyboard layout fix (`100dvh`, `interactive-widget`). The note list was already open at the start; a test now covers it on a phone-sized window.

Tests: `npm test` (JS, 53 tests), `cargo test -p scalenote-core --locked` (33 unit, 1 crash test, 14 vault tests), `node tests/editor.spec.mjs` (browser tests, they also fail on any page error or policy violation). The browser tests never reach the real GitHub.

Not done:
- Underline, highlight, colour, subscript and superscript: decided 2026-11-04: highlight as `==text==`, the others as inline html from a fixed palette. Not built yet.
- Automatic installing of updates: needs a signing key in GitHub secrets. Until then the notice opens the download page.
- Following block links (`[[Note#^id]]`): 0.3.
- Only text blocks can be turned into other block types. Callouts, toggles and tables cannot be dragged into each other.

Needs a try on a real device (Windows .msi, Android phone, Linux):
- The real window with the new page policy (`connect-src ipc: http://ipc.localhost https://api.github.com`): if notes will not open, this is the first suspect.
- Dropping a file into the note on Windows (`dragDropEnabled: false`), choosing and pasting pictures on Android.
- Dragging blocks by finger and by pen; the handle next to the on-screen keyboard.
- The phone keyboard no longer pushing the top bar under the status bar.
- The download button in the update notice (opener plugin and its address scope).
- All eight themes on the real screens, sage and lavender first.

Checks written: `docs/security-checklist-0.2.md`, `docs/release-notes/0.2.0.md`. Design check: screenshots of every new screen in light and dark, desktop and phone width, plus one per theme (made with `SHOTS_DIR=... node tests/editor.spec.mjs`).

## 0.1 state (branch feature/v0.1-vault-editor)

Built and tried only where the builder can run it (no device was used):
- Vault: open a folder or use the default one (Documents/ScaleNote on desktop, app-private storage on Android). `scalenote-core` crate: atomic writes, conflict check by content hash, path and symlink escape checks, unique names, size limits, log with rotation. 36 Rust tests pass (Linux), including a test that kills a saving program 40 times at different moments.
- Editor: sidebar tree (collapsible, slides over the note on narrow screens), Tiptap block editor, slash menu (text, headings 1 to 4, bulleted, numbered, to-do, quote, code, divider), autosave 600 ms after typing and on blur or close, rename through the title, conflict copies. Notes opened and left untouched are never rewritten. Syntax the editor does not know (tables, html, wikilinks, callouts, math, images) is shown as a "kept exactly as written" block. 10 splitter tests (including 3000 random documents) and 11 browser tests with a pretend backend pass. The browser tests also check that the content security policy is not violated.
- First-run disclosure, folder choice, logo in the app, pen test page reachable from the sidebar. The assistant is stored as off and has no switch or any element in the interface.
- Design check done on screenshots in light and dark, at desktop and phone width.

Automatic checks on PR #7 (all green on the latest commit): Rust and interface tests on Linux and Windows, and builds of the Linux packages, the Windows installers plus a portable zip, and the Android debug APK. So the Rust glue compiles on all three.

Not done or not tested:
- Nothing has been run inside the real Tauri window, on any device.
- Not tried on a device: Windows folder picker, Android default folder, window-close saving, the .msi and .deb installers, keyboard behaviour on Android (slash menu).
- Not checked here: a note on a network drive or a sync tool changing files while open.
- Known limits: lists with blank lines inside (loose lists), numbered lists using ")" and any block with wikilinks, tags, html or images are kept as raw blocks and edited as plain text. No delete, no move, no search (0.3). Underline is off because markdown has no underline. Release notes are in `docs/release-notes/0.1.0.md` and the security checklist in `docs/security-checklist-0.1.md` (builder-checked, not an outside review). The 0.2 plan is in `docs/v0.2-plan.md`.

## 0.2.2: built
From the owner's test of 0.2.1 on Linux (2026-11-04).
- Folder switcher: the folder name at the top left opens a menu with recent folders (current one marked), Open another folder (straight to the picker) and Use the default folder. Recent folders are kept in settings.json, at most 8, cleaned on load. A folder that cannot be opened is removed from the list with a calm message. The folder name is disabled on the Android phone, which has no picker.
- Settings and What's new close with the close button, Escape or a click outside. The Welcome and disclosure screens stay unclosable at first run.
- Text sizes: Smallest (80 percent), Small (90), Normal (100), Large (112), Largest (125). Icons are sized in rem so they scale.
- "Note" became "page" in the interface (the callout kind "Note" is unchanged).
- Toggle: the fold bug was a class change on the node view being treated as an edit and undone; fixed and covered by a test that fails without the fix. A toggle shows only arrow and title until focus is inside it.
- Tested here: 57 unit tests, the browser tests (including new ones for each item above) and screenshots in light and dark, desktop and phone width, at text sizes 80, 100 and 125. No Rust changes, so the Rust tests are unchanged.
- Not tried on a device: everything above. Needs a real test on Linux, Windows and the Android phone (folder menu on the phone is disabled by design; check that it looks right).
- Moved to 0.2.5: drag preview, multi-select, plus button, block type row in the selection bar.
- Release notes: `docs/release-notes/0.2.2.md`.

## 0.2.3: built
Found on a device (2026-11-04): the update check ignored releases labelled Pre-release, and every release so far has that label, so 0.2.1 said "latest version" while 0.2.2 was out. Setting 0.2.2 to None made it appear, which proved the cause. `newestRelease` in `web/updates.js` now skips only drafts. Tags that are not a plain x.y.z are still ignored. Unit test covers pre-release only lists, drafts and the current version. Block editing polish moved to 0.2.5.
- Not tried on a device. Builds older than 0.2.3 cannot see pre-releases, so 0.2.2 and older need one manual install. Release notes: `docs/release-notes/0.2.3.md`.

## 0.2.4: built
Owner request (2026-11-04): a right-click menu in the page list, like the old server-only ScaleNote, starting with renaming folders. Renaming a folder already worked, but only by double-click, which nobody can discover and which does not work with a finger.
- New `web/contextmenu.js`: a small menu opened by the `contextmenu` event (right-click, long press on a touch screen, menu key). It holds one entry, Rename, for folders and pages. Delete, Duplicate and Share are not offered because they do not exist yet (trash is planned for 0.3).
- Renaming happens in the list. The field replaces the button instead of sitting inside it, because a text field inside a button loses focus when clicked in Chromium. F2 on a focused entry renames it too. An open page is saved before its file is renamed, and the title follows the new name. The Rust `rename` is unchanged.
- Tested here: 57 unit tests, the browser tests (7 new: menu on a folder and a page, Escape and outside click, F2 and clicks inside the field, a taken or empty name, menu kept inside the window) and screenshots in light and dark, desktop and phone width. Rust tests unchanged (no Rust changes).
- Not tried on a device: the long press on the Android phone (it relies on the web view sending the contextmenu event on a long press), the menu key on Linux and Windows, and everything else above.
- Release notes: `docs/release-notes/0.2.4.md`. Block editing polish moved to 0.2.5.

## 0.2.5: built
Owner request (2026-11-04): move pages and folders into other folders by dragging them in the sidebar, together with the planned block editing polish.
- Moving: new `Vault::move_entry` in the Rust core (3 new vault tests: moves of a note and a folder with contents, refusals for a folder into itself or below itself, name clashes, missing or non-folder targets, odd paths, and the no-op case) and a `move_entry` command in `src-tauri/src/lib.rs`, which mirrors `rename_entry`. The command is only proven by GitHub's build, as before. In the app, `web/treedrag.js` drives the drag with pointer events (mouse and pen). A flat label follows the pointer, the receiving folder is outlined, the empty space below the list means the top level, Escape cancels. Touch does not start a drag (it would fight with scrolling); the right-click menu has Move to, which lists only valid folders. An open page is saved before its file moves.
- Block polish: a see-through copy of the block follows the pointer (kept at the grab distance, no ids or editable parts), several blocks selected by text selection move together by drag, by the menu and by Alt+Up/Down and stay selected, one Undo reverts a move, a plus button left of the grip (only when the margin has room, else "Add block below" in the menu), and a block type button at the start of the selection bar (hidden when the selection spans blocks).
- Found and fixed while testing: pressing Undo right after opening a page emptied the editor, because loading a page was an undoable step, and autosave then could save the empty page. Loading now uses `addToHistory: false`. A browser test checks that Undo on an untouched page changes nothing and nothing is written. This bug existed in all versions since 0.1.
- Tested here: 57 unit tests, Rust tests (33 + 1 + 17), the browser tests (7 new for moving, 7 new for blocks, 1 for the Undo fix) and screenshots in light and dark, desktop and phone width.
- Not tried on a device: everything above. In particular the drag in the list with a real mouse and pen, Move to on the Android phone, and the long press that opens the menu.
- Known limits: no auto-opening of a folder while dragging over it (open it first), no dragging with a finger in the list, and the plus button needs a wider window than the smallest ones.
- Release notes: `docs/release-notes/0.2.5.md`.

## 0.2.6: built
Owner request (2026-11-05): on the Android phone, typing in a page slid the whole screen up and out of view. The keyboard should cover the bottom of the page instead, the page should scroll only as far as needed to show what is being typed, and the page title must always stay visible.
- Cause: the Android project that `tauri android init` generates draws edge to edge and sets no keyboard behaviour, so Android pans the whole window. I read this from the Tauri 2.12.4 template embedded in the pinned CLI, not from memory.
- Fix on Android: `scripts/patch-android.mjs` runs in CI right after the init step. It adds `windowSoftInputMode="adjustResize"` to the manifest and replaces the tiny `MainActivity.kt` with one that, on Android 11 and newer, pads the bottom of the content by the keyboard height (the framework does not resize edge to edge windows on its own). The page then ends where the keyboard begins. The script refuses to run, and so fails the build, if the generated files do not look as expected. 7 unit tests call the real patch functions on text shaped like the generated files.
- Fix in the page: when the window gets shorter and the editor has focus, `keepCaretVisible` in `web/main.js` scrolls the cursor into view only if it is outside the visible note area. The top bar is outside the scrolling area, so it stays. 2 browser tests (a phone window shrunk from 860 to 420 pixels): the cursor on the last of 40 lines ends up visible with the top bar on screen, and a cursor that is already visible does not move the note.
- Found while testing: asking ProseMirror to scroll blindly nudged the note by 57 pixels even when the cursor was visible, so the handler checks first.
- Tested here: 64 unit tests, the browser tests, screenshots in light and dark of the shortened phone window (`v026-phone-*`).
- NOT tested, needs the Android phone: the Kotlin file is only compiled by GitHub's Android build, and whether the real keyboard now shortens the window (and where the page ends relative to the navigation bar) is unknown until it runs on the phone. The browser tests only prove what the page does once the window is shorter.
- Release notes: `docs/release-notes/0.2.6.md`.

## 0.2.7: built
Owner request (2026-11-05): after Check now found a newer version there was no way to get it. Wanted: download it directly; if that is not possible a link to the file; if not, a link to the release on GitHub.
- Decided with reasons: the app cannot install by itself yet (updates need signed installers, and an Android install needs a new permission), and it cannot download inside the app (the Rust core has no network code, by design). So the Download button hands the file address to the system browser, which downloads it; the person opens the file to install. Fallbacks, in order: the file for this system, then the release page, then a calm message naming the releases page.
- The file comes from the `assets` list in the one release list the app already reads, so there is no new network request. `pickDownload` chooses by system (from the browser's own description): Android `.apk`, Windows `.msi` then `-setup.exe`, Linux none (a program cannot tell .deb from .rpm, so Linux gets the release page). A file address is accepted only if it is a file under this project's releases (same rule as the release page), and a file still uploading is skipped.
- Settings now shows Download and Open the release page after Check now (the banner is hidden behind that box). The banner button says "Open release page" when there is no file. The settings label "Look for new versions and install them automatically" was untrue and is now "Look for new versions".
- Capability: one added opener address pattern for `releases/download/*/*`, the same project only.
- Tested here: 69 unit tests (12 new on the real functions, including bad addresses), the browser tests (8 new: Android, Windows, Linux, fallback to the page, nothing openable, a file from another site, the Settings buttons), screenshots in light and dark.
- NOT tested, needs devices: that the Android web view really hands the address to the browser and the apk downloads and installs (Android may ask to allow installing from the browser), that the Windows .msi opens, and that the new opener address pattern is accepted by Tauri's permission check (only GitHub's build and a device show that).
- Release notes: `docs/release-notes/0.2.7.md`.

## 0.2.8: built
Owner request (2026-11-05): the Android app showed the default Tauri logo (seen in the list of open apps); it should have the ScaleNote logo like Windows and Linux.
- Cause: `tauri android init` writes Tauri's own launcher icon files into the generated project and does not use `src-tauri/icons/android`, where the ScaleNote icons (logo on a white tile, adaptive foreground inside the safe area) were already committed. I read this from the CLI's embedded template.
- Fix: the Android patch step (`scripts/patch-android.mjs`, run in CI right after init) now copies `src-tauri/icons/android` over the generated `res` folder and checks the adaptive icon file was replaced. It stops the build if the icons are missing. 3 new unit tests on the real function, including that the icon set in the repository is complete.
- Tested here: 72 unit tests, the Rust tests, the whole patch script run on a fake generated project that holds default icon files (the foreground and adaptive icon end up byte for byte ours). A preview of the round, squircle and adaptive-circle shapes was looked at.
- NOT tested, needs the Android phone: how the icon looks on the home screen and in the recents list, and whether Android shows the old icon until the launcher restarts.
- Release notes: `docs/release-notes/0.2.8.md`.

## 0.2.9: built
Owner request (2026-11-05): build inline styles, and make the selection bar appear on Android too.
- Styles: highlight `==text==`, underline `<u>`, subscript `<sub>`, superscript `<sup>`, and colour `<span style="color: #hex">` from a fixed palette of eight real colour codes (each at least 3.4 to 1 contrast on every theme; a unit test checks that against themes.css). Buttons on the selection bar (a colour menu opens from the A button), and shortcuts for underline, highlight, subscript and superscript. Code: `web/inlinestyles.js` (rules, no editor code), `web/inlinemarks.js` (Tiptap marks), changes in `blocks.js`, `compose.js`, `editor.js`, `toolbar.js`, `strings.js`, CSS.
- Safety: the markdown reader silently drops html it does not know (checked in a browser test harness), so a paragraph with style markers is only editable when the markers read back identical after a parse and re-save (`styleSignature`); otherwise it stays raw, byte for byte. Colours outside the palette stay raw. Untouched notes are never rewritten.
- Colour is drawn with CSS classes, not inline styles, because the page policy forbids inline styles.
- Android selection bar: on a finger selection the page never gets a pointer-up (the system takes over), so the bar stayed hidden. Touch no longer waits for it, a cancelled pointer counts as finished, and for touch the bar sits 36 px lower to clear the native selection handles.
- Tested here: 80 unit tests, the whole browser suite (new tests: styles open as styles and stay byte for byte, editing keeps them, unsafe markers stay raw, every button and shortcut, sub/sup exclusive, styles inside callouts, toggles and tables, a simulated touch selection that fails without the fix, phone width), the Rust tests, and screenshots in light and dark, desktop and phone width.
- Obsidian: the docs confirm `==highlight==`. They do not name `<u>`, `<sub>`, `<sup>` or `<span style>`, so that those render is NOT confirmed by documentation and has not been opened in Obsidian. They state Obsidian does not render markdown inside html tags.
- NOT tested, needs the Android phone: the bar on a real finger selection and where it lands relative to the native Cut/Copy menu (the native menu cannot be controlled from the page, so it may overlap in some positions), and the 0.2.6 keyboard change, which has not been installed yet. Also not tested: opening a styled note in Obsidian.
- Release notes: `docs/release-notes/0.2.9.md`.

## 0.2.10: built
Owner request (2026-11-05): the colour menu only had a few text colours and highlight was only yellow; the owner wants Notion's colour scheme for both, and an Obsidian convert button that drops the colours.
- Colours: Notion's palette (Gray, Brown, Orange, Yellow, Green, Blue, Purple, Pink, Red, and Default = none) for text AND background. The shades were measured from the owner's Notion screenshots (light and dark), so they are close but not guaranteed exact. Saved by name in one span, `<span class="sn-text-red sn-bg-yellow">`, with the shade chosen by the theme (pale backgrounds in light themes, dark ones in dark themes). A few text shades are slightly darker or lighter than Notion's so they stay readable on all eight themes (a test lists which). The 0.2.9 text colours (colour codes) are still read as the colour with the same name and are rewritten in the new form when the paragraph is edited.
- The plain `==highlight==` button (H) stays as it was: it is the one Obsidian understands. The owner was not asked whether it should go; it did not seem asked for.
- "Make a copy for Obsidian" in Settings (desktop only): `scalenote_core::obsidian` makes a new folder next to the notes folder ("<name> (Obsidian copy)", then "... 2" and so on, never replacing), converts every page (background colour becomes `==text==`, text colour removed, other syntax byte for byte, code untouched) and copies the other files. Hidden folders and links are skipped. A half-made copy is removed if something fails. The notes folder is never changed.
- Found while testing: the first version of the converter took 25 seconds on a note with 20 000 unclosed spans; it is now a single pass with a depth limit and runs in under 0.1 s (test included).
- Found by the Windows build: on Windows the notes folder path comes back in the long `\\?\C:\...` form, so the message would have shown that prefix. It is now dropped for display (`friendly_path`, tested), and the two copy tests compare real places instead of spellings.
- Tested here: 84 unit tests (new: palette data checked against themes.css, style.css and the Rust name list; contrast of every shade on every theme), 49 Rust tests (15 new on the real converter and a real folder copy, including links, odd files, a second copy, hostile input), the whole browser suite (new: palette menu, text and background together, mixed backgrounds, 0.2.9 colours, shades per theme including a dark theme on a light system, the Settings button and its absence on Android), screenshots in light and dark.
- NOT tested, needs real devices: the new Tauri command (`export_obsidian_copy`) is compiled only by GitHub's build; making a copy on Windows and Linux with a real notes folder; opening the copy in Obsidian; the colour menu and the selection bar with a finger on the Android phone. The button is hidden on Android because the notes live in the app's private storage there.
- Not done: Notion's "Recently used" colour row.
- Release notes: `docs/release-notes/0.2.10.md`.

## 0.3.0: built
Owner request (2026-11-05): "build 0.3.0". Scope he chose: search and command palette, and delete with trash. Wikilinks, backlinks, tags, favorites, covers, export and page history are the next 0.3.x slices (not started). Columns are still waiting for a format decision. The plan is in `docs/v0.3-plan.md`.
- Trash (`scalenote_core::trash`): Delete moves a page or folder to `<notes folder>/.trash/<id>/` with small text files for its name, where it came from and when. Restore returns it (parent gone: top level; name taken: "(restored)" added; nothing replaced). Delete forever and Empty trash remove for good, after a question in the box. The id is digits and "-" only, so it cannot point outside the trash. A damaged entry cannot be used to reach other files (tested). The vault root and `.trash` itself cannot be deleted. No automatic emptying.
- Search (`scalenote_core::search`): no index; each search reads the pages. Case-insensitive, letters of any language, every word must be in the title or the text, titles rank first (exact, then contains), the matching line comes back as pieces marked match / no match so the interface never counts letters. Limits: query 200 letters and 8 words, 50 results, 2,000 collected, 512 MiB read, notes over 8 MiB or not valid text skipped, no hidden folders (so no trash), no links followed. The command does not keep the vault locked while it searches, so saving is never blocked.
- Interface: Search box on Ctrl+K and a Search button (touch), with the ARIA combobox/listbox pattern; Enter right after typing waits for the answer; answers that arrive late for an older query are dropped. Delete in the right-click and long-press menu, Delete key on a page or folder in the list, Trash dialog. Ctrl+K still adds a link when text is selected in a page.
- Found while testing and fixed: `has_md_extension` sliced a name at a fixed byte offset and would panic on a name like "aéé" (it is used for every file in the list); pressing Enter on a button in Settings closed the box (a keyboard click has position 0,0 and looked like a click outside).
- Tested here: Rust 73 core tests (24 new: trash and search on real folders, links, damaged entries, hostile and odd queries, 3,000 pages searched in 0.37 s), 84 unit tests, the whole browser suite (new: delete from the menu and the key, folder delete, restore, name clash, already-gone item, typed-then-deleted text, confirmations and focus, Ctrl+K, ranking, snippet marks, late answers, text from pages shown as text, failed search, commands, link shortcut kept, phone with touch), screenshots in light and dark, desktop and phone width.
- NOT tested, needs real devices: the six new Tauri commands (`trash_entry`, `trash_list`, `trash_restore`, `trash_delete_forever`, `trash_empty`, `search_vault`) are compiled only by GitHub's build, and the browser tests use a stand-in backend; moving to the trash and restoring on a real Windows and Linux folder (including a folder with Obsidian files); the Search button, the box with the on-screen keyboard and the long-press Delete on the Android phone; search speed on a really big notes folder.
- Not done: jumping to the match inside the page; search in picture names; deleting pictures with their page; automatic emptying of the trash; undo button on the "moved to the trash" message.
- Release notes: `docs/release-notes/0.3.0.md`.

## 0.3.1: built
Owner report (2026-11-05): on Android the arrow at the top left does nothing, and every update means deleting the old app and going through the disclaimer and folder choice again. He wants updating as simple as possible, Android first.
- Cause found: the Android job builds a debug app, and the debug key is created fresh on every GitHub runner, so each build has a different signature and Android refuses to install it over the old one. Deleting the old app also deletes the notes, which live in the app's private storage on Android.
- Fix: the build now puts one fixed test key (kept as the GitHub secret `ANDROID_DEBUG_KEYSTORE_BASE64`, set by the owner in the repository settings) where the debug build looks for its key, and prints the SHA-256 of the key that signed the file, so two builds can be compared. Without the secret the build still works but prints a warning and cannot update an older build.
- The arrow next to the vault name is not drawn on Android (the button was already disabled there because the folder is fixed).
- ONE LAST REINSTALL is needed when going from a build before 0.3.1 to the first build signed with the fixed key. Notes in the app's private storage go with the old app.
- NOT tested here (needs the owner): the signing itself. The build runs only on GitHub. It is proven when two builds in a row show the same SHA-256 line and the second one installs over the first on the phone without deleting anything.
- Not done: an in-app install button (download inside the app and open the installer). It needs native Android code and a permission to install apps, so it is its own slice.
- Release notes: `docs/release-notes/0.3.1.md`.

## 0.3.2: built
Owner request (2026-11-05): on Android dragging is laggy, and a drag attempt is seen as a right click. He asked for a quick double tap or a longer hold as the right click, and for new pages and folders to be made at the top level when all folders are closed.
- Finger gestures in the page list (`treedrag.js`): a quick tap opens; moving at once scrolls; holding still 350 ms picks the entry up (short buzz, highlight, scrolling switched off for that touch) and moving then drags it, with the preview above the finger and edge scrolling; holding still 800 ms opens the menu; two taps within 350 ms on the same entry open the menu (matched by path, because the first tap redraws the list), and a folder is not renamed by them. The phone's own long-press menu is dropped inside the list (a finger-made, trusted contextmenu only; mouse, pen and the menu key still work). The click after a held menu or a drag is swallowed.
- Lag and robustness for mouse and pen: moves are handled once per screen refresh, the preview is placed with a transform, the whole-page selector rule was narrowed, a `pointercancel` handler was added (before, a drag the system interrupted left the list stuck), and scrolling is switched off while a pen drag is going.
- New page and folder go into the selected folder only while it and its parents are open (`creationFolder`); otherwise at the top.
- Tested here: the whole browser suite, with new tests that send real touch input through the browser's own touch protocol (pick up and drop on a folder, long hold menu, two taps, scroll first, quick tap opens), the creation rule, and a mouse drag with an interruption. 84 unit tests.
- NOT tested, needs the Android phone and tablet: how the thresholds feel (350 ms, 800 ms, 350 ms, 10 px), whether the phone's own long-press menu really no longer appears (the test browser does not make one), the buzz, edge scrolling on a long list, and how smooth dragging is. The numbers are constants at the top of `treedrag.js` and easy to change.
- Not done: a double tap on a page on a phone cannot work, because the first tap opens the page and closes the list.
- Release notes: `docs/release-notes/0.3.2.md`.

## 0.3.3: built
Owner request (2026-11-06): "Get started on v0.3.3" (wikilinks and backlinks, first slice of the 0.3 plan after the reorder in `docs/v0.3-plan.md`).
- `[[Page]]`, `[[Page|text]]`, `[[Page#Heading]]`, `[[Page#^block-id]]` and `[[#Heading]]` are links. In the page they are one clickable piece (`wikilinks.js`, an editor atom that stores and writes back the exact text), so a save cannot change them. Before, any block with `[[` was a grey "kept exactly as written" box.
- Still raw, on purpose: `![[embeds]]`, links in code, links in table cells and callout or toggle titles, an unclosed `[[`, `\[[`, and a block with more than 5,000 links. `blocks.js` takes well formed links out before its unsafe-syntax check, and `compose.js` keeps a block raw if the links in it would not come back exactly (`wikilinkSignature`).
- Which page a link means (`wikilinkrules.js` in the interface, `links.rs` in the core, same rules, one shared case file `tests/fixtures/wikilinks.txt`): no case, no `.md`, folders must match the end of the path, ties go to the same folder, then fewest folders, then alphabetical.
- Typing `[[` opens a page picker (the slash menu's list, reused). Anything typed after `#` or `|` is kept. A last row links to a page that does not exist yet. Typing a whole `[[..]]` turns it into a link. The short name is written when it is unambiguous, else the path.
- Clicking a link opens the page, makes it if it is missing (top of the vault, or the named folder if it exists), and scrolls to a heading or block id. A double click makes the page once. A missing heading or block shows a short message.
- "Linked from" list under each page (`backlinks.js`): the pages with a link to this one, the line of the first link with the link marked, and a count when there are several. New Rust command `backlinks` (`Vault::backlinks`): no index, same limits as search, no vault lock held, asked for 300 ms after a page opens.
- The list has a Hide button and a Settings switch (`showBacklinks`, on by default, saved with the other settings); off means no backend call. Changing the default is one line in `loadSettings` (`main.js`).
- Fixed on the way: the editor had no `white-space: break-spaces`, so a space typed at the end of a line or right after a link was saved as a no-break space (U+00A0) in the file. The CSS now has it (found by a new test).
- Tested here: 90 interface unit tests (the link rules against the shared cases, blocks and rich blocks), 83 Rust tests in the core (the rules, backlinks over real folders including the trash, same-name pages, hostile input, 2,000 pages in about 20 ms), and the whole browser suite with new tests: links drawn and untouched on save, picker, hand-typed links, delete and undo, following and creating pages, headings and block ids, the backlinks list and its failure message, quick page switching, bold and italic links, a page of 6,000 links, a finger tap.
- NOT tested, needs a device: the picker and link taps with the Android keyboard and a finger; the Tauri `backlinks` command (compiled only by CI); how slow "Linked from" is on a phone with a big folder.
- Not done: renaming or moving a page does not rewrite links to it (they turn dashed); links cannot be edited in place; `[[Page#` does not list headings; embeds (`![[..]]`) are still raw. Tags and favorites came later, as 0.3.6.
- Release notes: `docs/release-notes/0.3.3.md`.

## 0.3.5: built
Owner request (2026-11-06): "Get on with v0.3.5" (covers, as planned and as confirmed earlier: optional, a Settings switch, and per page his own image or none). The plan then listed tags and favorites as 0.3.4; they were not started, and the owner later moved them to 0.3.6 (see "0.3.6: built"). There is no 0.3.4 build.
- Setting `showCovers`, **off by default**. When off, no cover element, picture or "Add cover" button exists in the page (the area is created only while shown). The page's own cover line stays untouched in the file.
- A cover is one property line in the page's frontmatter, `cover: attachments/name.png`, and the picture is a normal attachment saved with the existing picture command (same type and size checks, 10 MB). `coverrules.js` reads, sets and removes that line and leaves every other byte of the block alone; it refuses (and the page says so) when the `cover` entry is a list, block or otherwise spread over lines, when the block is not closed, or when the path is not a picture inside attachments.
- Cover area (`cover.js`) above the text: picture (200 px high, 140 px on a phone, cropped to fill, solid frame, no overlay), then "Change cover" and "Remove cover", or just "Add cover" when there is none. A missing picture file shows a message and the Remove button. The markdown text view hides it and shows the line as written. Saving goes through the normal autosave (a change of the properties block is a change of the page).
- Tested here: 97 interface unit tests (the line rules including CRLF, odd and huge input), and browser tests for off by default and the switch, showing, adding, changing and removing with the real file chooser, other properties kept in order, a refused file, a list-valued entry, a missing picture, the text view, and a phone width. Design screenshots, light and dark, desktop and phone.
- NOT tested, needs a device: choosing a picture with the Android file chooser, how large pictures from a phone camera behave (10 MB limit), and how the strip looks on the real screens.
- Not done: moving or resizing the picture, stock images, deleting the picture file when a cover is removed, a cover for folders, an "Add cover" entry in the search box.
- Release notes: `docs/release-notes/0.3.5.md`.

## 0.3.6: built
Owner request (2026-11-06): "Make 0.3.4 now but label it 0.3.6 ... The existing 0.3.6 moves to 0.3.7". So this is the tags-and-favorites slice, numbered 0.3.6; export and page history are now 0.3.7; there is no 0.3.4. `docs/v0.3-plan.md` and the table below are changed to match.
- Tags: `#name` in a page (Obsidian's rules, `tagrules.js` in the interface and `tags.rs` in the core, one shared case file `tests/fixtures/tags.txt`) and `tags:` in the properties (`tags: a, b`, `[a, b]` or a list; Rust only). A tag stays plain text; `tags.js` only marks it and a click opens the Tags box. Before, any block with `#word` was a grey "kept exactly as written" box. Now a well formed tag is edited like text; `blocks.js` takes tags out before its unsafe-syntax check, and `compose.js` keeps a block raw if its tags would not come back exactly (`tagSignature`). A `#word` that is not a tag (`#1984`, `#tag<b>`) still keeps its block raw. Tags in table cells, callout titles and toggle titles stay raw as before.
- Tags box (`tagsdialog.js`, `tagindex.js`): all tags with page counts, nested tags counted under their parents, no regard to case, a filter, the pages of the chosen tag (a click opens the page). Opened from the page list ("Tags"), the search box ("Open tags") or a click on a tag in a page (the page is saved first so a tag just typed is in the list). At most 300 tags and 300 pages are drawn, with a note.
- New Rust command `page_index` (`Vault::page_index`): tags and favourite mark of every page, no stored index, same limits as search, no vault lock held. It is read after every page-list refresh (for the Favorites list) and when the Tags box opens.
- Favorites: `favorite: true` in the properties, set and removed by the star next to the title (`propertyrules.js`, which now also does the cover line: `coverrules.js` was moved onto it, its tests are unchanged and pass). A Favorites list above the page list shows them, and is not drawn while empty. The star is switched off in the markdown text view. A `favorite` entry written as a list or over several lines is never edited; the page says so. "Add or remove this page from favorites" is in the search box.
- Fixed on the way: the sidebar footer (Settings, Tags, Trash) now wraps to a second line instead of cutting a label short.
- Tested here: 115 interface unit tests (tag rules against the shared cases, hostile input, tag lists, blocks) and the Rust core tests (tag rules against the same cases, properties in all forms, the index over real folders including the trash, a binary and a huge page, 100,000 tags), and the whole browser suite (175 tests) with new tests: tags marked and saved exactly as typed (also at the start of a line, in headings, lists and quotes, none in code), the Tags box (counts, nested, filter, empty, failure, click on a tag, open a page), the star (set, remove, other properties and text kept, list-valued entry refused, text view), the Favorites list, the search-box commands, a phone width, and an index that fails. Design screenshots, light and dark, desktop and phone.
- NOT tested, needs a device: the Tags box and the star with a finger and the Android keyboard (typing `#`); the Tauri `page_index` command (compiled only by CI); how slow reading the whole folder after every list refresh is on a phone with a big folder.
- Not done: tag suggestions while typing `#`, renaming or merging tags, editing the `tags:` property from the interface (use the markdown text view), a favourite toggle for a page that is not open, a refresh of the Favorites list when another program changes a page (it follows the next page-list refresh), the folder-level or tag colours.
- Release notes: `docs/release-notes/0.3.6.md`.

## 0.3.7: built
Owner request (2026-11-06): "Build 0.3.7" (export and page history; the repo plan had no details, so this follows the v1 spec: export to markdown and PDF, older versions at sensible moments, look at one, compare with the current page, restore all or parts, thinned over time).
- Page history (Rust: `history.rs`, hooked into `Vault::write_note`): the replaced text is copied to `.history/<key>/<ms>.md` before the atomic write. Best effort: a failed copy never fails a save. Rules and caps are in `docs/v0.3-plan.md`. Commands `history_list`, `history_read`, `history_keep_now`, `history_clear`. Hidden from the page list, search, links, tags and the Obsidian copy.
- History box (`historydialog.js`, `historyrules.js`): versions with time and size; "Changes" (line comparison, unchanged lines folded, a tick per changed part) and "Whole text" views; put back chosen parts or the whole version. The page is saved first, the page on disk is the comparison base, and at restore it is read again and nothing is written if it differs. `history_keep_now` keeps the current text first so a restore can be undone; the restored text keeps the page's current `id:`. Opened by the clock button, or "Show the history of this page" in the search box. Settings: "Delete all history" (two clicks).
- Export (`export.rs`, command `export_page`): the page (converted like the Obsidian copy) and the pictures it names go to a new folder in `<notes folder> (exports)` beside the notes folder. The interface sends only the page path. Plain picture names only, real files only (no links), picture content checked, 10 MB each, 200 pictures; a half-made folder is removed; nothing is replaced; refused on Android. In the search box: "Export this page as markdown".
- Print / PDF: "Print this page or save it as PDF" calls the system print window; a print style sheet shows only title and text. Not offered on Android.
- DEVIATION from the spec: history is in `.history` inside the notes folder, not "next to the vault" (see DECISIONS.md).
- Tested here: Rust core tests (history: thinning, caps, gap, rename, hostile ids and file names, hidden from listings; export: pictures, links, hostile paths, never replaced, exports folder that is a link), 121 interface unit tests (line comparison, choosing parts, id handling), and the whole browser suite with new tests for the history box (list, changes, restore a part, restore all, empty, page changed, delete all), export (done, failure) and print (print media hides the page list and buttons, a PDF is produced). Design screenshots, light and dark, desktop and phone.
- NOT tested, needs a device: the four history commands and `export_page` as Tauri commands (compiled only by CI); the History box with a finger on an Android phone; the print window and a saved PDF on real Windows and Linux; speed of the line comparison on a very long page; history size on a big folder.
- Not done: whole-folder export, word-level comparison, a history size setting, history for pages changed by other programs.
- After the owner's first test on an Android tablet (2026-11-06; history list, changes view and restore all worked) the box was tidied (released as 0.3.8, because 0.3.7 was already published; see "0.3.8: built"): the put-back buttons are hidden until a version is chosen, a lone version opens at once, the page properties at the top are one folded note, and a failed copy of an older version is now written to the log (`Vault::take_history_problem`, read by `write_note` in the app; the save is still never failed by it; core test added). Not done: telling the person inside the History box that copies are failing.
- Release notes: `docs/release-notes/0.3.7.md`.

## 0.3.8: built
Owner request (2026-11-06): the History box tidy-up was merged after the 0.3.7 release had been built, so it ships as 0.3.8 (a version bump only; the changes are in "0.3.7: built", last bullet). Release notes: `docs/release-notes/0.3.8.md`. Not tried on a device yet; the changes were already seen working in the tidy-up's browser tests.

## 0.4.0: built
Owner request (2026-11-06): "start development of v0.4.0". The repo had no plan for 0.4, so it was cut into slices from the v1 spec (`docs/v0.4-plan.md`), and the owner chose "Canvas page: pen + eraser" as 0.4.0.
- Storage (Rust, `canvas.rs`): the drawing of `Name.md` is `Name.canvas.json`; commands `read_canvas` and `write_canvas` (atomic, 32 MiB limit, exact-version conflict check, a link is never followed, only for an existing page). The drawing follows its page through rename, move, trash and restore (`rename_with_sidecar`, the trash item's `canvas` file; a stale drawing is never replaced), and a folder carries the drawings inside it.
- Rules (`canvasrules.js`, tested alone): format 1 read strictly (any bad stroke makes the whole drawing read-only and never saved over; a newer format is told apart), one stroke per line when written, limits (20,000 strokes, 5,000 points per stroke, 1,000,000 points), eraser geometry, pressure to width, undo/redo history.
- View (`canvasview.js`): pointer events (pen and mouse draw, finger pans and pinch-zooms, "Finger draws" switch, barrel button or eraser end erases, wheel, Ctrl+wheel, space), a toolbar (pen, eraser, move, six colours from the theme's text colours, three widths, undo, redo, Finger draws, Show all), redraw once per screen refresh. The page's Canvas button, the search-box command and the leave-on-page-change rule are in `main.js`; the drawing has its own autosave.
- Tested here: Rust core tests (117, with 8 new for the drawing storage: round trip and version checks, hostile paths, too large, not text, a link, rename and move carry it, a stale drawing stops a rename, trash and restore carry it, a folder), the interface unit tests (new `canvas.test.mjs`), and the whole browser suite with new tests (switch and save beside the page, pen pressure kept, colour and width, eraser with undo and redo by button and key, finger pans and Finger draws, barrel button, unreadable and newer drawings read-only and never written, change elsewhere stops saving, leaving for another page saves first, the command, a long scribble and rapid clicks, phone width). Design screenshots, light and dark, desktop and phone.
- NOT tested, needs a device: everything with a real pen (pressure, tilt, the barrel button and eraser end, palm rejection with the pen near the screen), two-finger zoom with real fingers, how the sheet feels on the Android tablet (lag, redraw speed with thousands of strokes), the Tauri commands `read_canvas` and `write_canvas` (compiled only by CI), speed of the full redraw on a big drawing.
- Not done: highlighter, shapes, sticky notes, lasso, drawing over text, split mode, PDF import, erasing part of a stroke, the drawing in the page history, export or print of a drawing, a rebuild of the sheet when another program changes the file.
- Also fixed: on a phone the page title was squeezed to a few letters by the top bar (star, history, Canvas/Text, status); the title now keeps at least 5.5rem and the status is cut short with an ellipsis (a test checks the title width).
- Release notes: `docs/release-notes/0.4.0.md`.

## 0.4.1: built
Owner request (2026-11-06): "Continue onto v0.4.1". Slice from `docs/v0.4-plan.md`: highlighter, shapes, sticky notes, lasso (select, move, delete), pen button mapping as a setting.
- File format (`canvasrules.js`): a drawing now holds items of several kinds (pen and highlighter strokes, line, arrow, rectangle and ellipse shapes, sticky notes). A drawing with only pen strokes is still written as format 1 (key `strokes`), so a 0.4.0 app on another device can open it; any other drawing is format 2 (key `items`). Both are read strictly as before; format 3 and up is "newer". Note text is a string of at most 2,000 characters, a note is 20 to 2,000 units wide and high, and the 20,000 limit now counts every item. No Rust change: `canvas.rs` never looked inside the file.
- View (`canvasview.js`): toolbar gains select (lasso), highlighter, line, arrow, rectangle, ellipse, sticky note and a delete-selection button. A loop selects items with at least half of their points inside it; a press on the selection moves it, anywhere else starts a new loop; Delete, Escape, the toolbar button. The highlighter is one wide see-through path (4 times the pen width). Shapes are dragged out; a tap smaller than 4 pixels draws nothing. The eraser removes a shape when it touches its outline (not its empty middle) and a note when it touches the note. Undo and redo also cover moves and note text.
- Sticky notes: the note tool puts a text box over the sheet; the note is added when it has text (a stray tap leaves nothing), and ends with Escape, Ctrl+Enter, a click elsewhere, leaving the page, or hiding the window. Tapping a note with the note tool edits it. Text is only ever put in a text box and drawn with `fillText`, never as html.
- Pen button setting (Settings, "Drawing"): the side button of a pen erases (default), selects with a loop, or does nothing. The eraser end always erases.
- Tested here: unit tests for the new rules (`canvas.test.mjs`, 19), and new browser tests for the highlighter, both file formats (a 0.4.0 file opens and grows; a pen-only drawing keeps format 1), each shape, a stray tap, erasing a shape, a sticky note (markup in the text is not read as markup, edit, undo, leaving mid-typing), selecting, moving, deleting, clearing the selection, a pen drawing the loop, the pen button setting in all three states, using every tool in any order, a huge note, and opening a file with every kind of item without changing it. Design screenshots, light and dark, desktop and phone.
- NOT tested, needs a device: a real pen on the tablet with the new tools (the side button with each setting, drawing a loop with a pen), typing a note with the Android on-screen keyboard (does the box stay in view, does the page jump), highlighter and shapes feel and speed with many items.
- Not done: resizing a note or a shape, changing the colour of what is selected, copy and paste of a selection, text on a canvas outside a note, snapping, flowchart connectors, drawing over text, split mode, PDF import.
- Also: the occasionally failing search-box browser test ("typing finds pages by title and text", failed on both a Linux and a Windows runner) was a race in the test, not in the app: it pressed Escape and opened the box again before the first box had closed, so the next typing went into a box that was about to go. The test now waits for the box to be closed. If it fails again, the cause is something else.
- Release notes: `docs/release-notes/0.4.1.md`.

## 0.4.2: built
Owner request (2026-11-06), after trying 0.4.1 on the tablet: "solve the screen being too thin", "some drop downs or toggles would be nice in the drawing tools bar", and "apply the same text/icon logic from the new folder and new page, to the trash and settings and tags". The tidy-up takes the number 0.4.2, so the later slices move up by one (see `docs/v0.4-plan.md`).
- Drawing toolbar (`canvasview.js`): menus for shapes, colour, line width and "more" (Finger draws, Show all), each under its button, showing the current choice; one line on a wide window, two on a phone (was three). The menus close on choosing, Escape, a press elsewhere or the button again. Nothing drawn or saved changes.
- Sidebar foot (`index.html`, `style.css`): Settings, Tags and Trash are outlined buttons with an icon and a label on one line, like New page and New folder; the label is hidden, leaving the icon and the accessible name, below 17 rem (the same rule as New page and New folder).
- Tested here: the existing canvas browser tests, changed only to open the menus first, and new ones for the toolbar height, the shape menu (open, choose, Escape, outside press, button again, shape used last), the colour and width menus, the more menu, menus inside the window on a phone and off for a drawing that cannot be read, and the sidebar foot buttons (icon, label, outline, same height as New page, one line, label hidden when narrow). Design screenshots, light and dark, desktop, tablet-sized and phone.
- NOT tested, needs a device: how the menus feel with a real pen and finger on the tablet (size of the touch targets, opening and closing), and whether the drawing area is now tall enough on the real tablet. The sidebar width on the tablet is the owner's setting; with the list open the sheet is narrower, and hiding the list (the menu button) gives it the full width.
- Release notes: `docs/release-notes/0.4.2.md`.

## 0.4.3: built
Owner request (2026-11-06): "make the pen thickness a 5-stop slider ... just like onenote has", and "when i click a wikilink, i see the id of the page ... i also see the page id in the plain markdown ... as long as you are using the app, you never see the page id". The tidy-up takes the number 0.4.3, so the later slices move up by one again (see `docs/v0.4-plan.md`).
- Line width (`canvasrules.js`, `canvasview.js`): `PEN_WIDTHS` is now 2, 4, 6, 8, 12 (the old thin, medium and thick stay as stops 0, 1 and 3). The width menu holds a range slider with five stops and a line that shows the width; it stays open while the slider moves. A width in a file that is not a stop is kept and shown at the nearest stop (`nearestWidthStop`). The file format did not change.
- Page id hidden (`blocks.js`, `compose.js`, `main.js`, `historydialog.js`, `search.rs`): `hideNoteId` / `restoreNoteId` take the `id:` line out of the plain markdown view and put it back on save (untouched text gives the same bytes; a frontmatter that held only the id is removed whole and restored whole). The same function hides it in the history "Text" view. The search skips the id line (`without_page_id`, same length so snippet positions stay right).
- Cause found for the link click: I could not reproduce it for a normal page (the rendered page never showed the id). It did show for a file that starts with a byte-order mark: the properties block was not recognised and was shown as a kept-as-written block. `splitFrontmatter` now accepts the mark (kept in the properties, saved back unchanged). Also the safety net that shows a whole page as one kept-as-written block now keeps the properties out of that block.
- Tested here: new unit tests (byte-order mark, hide/restore byte for byte for LF, CRLF, mark, extra properties, an id-only page, an edit while hidden, the fallback), a new Rust test for the search, and browser tests for following a link to a normal, a marked and an odd page, the plain markdown view (hidden, other properties shown, typed text saved with the id back in place), a page holding only an id, the slider (five widths drawn, menu stays open, keyboard, eraser goes back to pen, older width shown at the nearest stop). Existing width tests changed only to use the slider.
- NOT tested, needs a device: the slider with a real pen and finger; the owner's real page where the id showed after a link click. If it still shows there, send a screenshot and the first lines of that file in a text editor, because the cause may be a shape I did not find.
- Not changed: the page id still exists in the file (history folders are named by it). Editing the raw file outside the app shows it.
- Release notes: `docs/release-notes/0.4.3.md`.

## 0.4.4: built
Owner requests after trying 0.4.3 on the tablet (2026-11-07). 0.4.3 had already been merged and tagged with the slider and the hidden page id, so this work ships as 0.4.4. The empty-page fix below belongs to the page id work of 0.4.3.
- Second cause, found from a tablet screenshot: a page with an id and no text did not open as an empty page (the blank line after the properties made the open-and-save check fail), so it was shown as an empty kept-as-written block. `loadNote` now treats a body of only blank space as an empty page and keeps those blank bytes in `parts` so saving untouched gives the same bytes. Tested with a unit test and a browser test.
- Shape grid (owner request from the tablet): `snapShapes` setting (on by default, Settings > Drawing). Shape corners are put on a 20 unit grid in drawing space (`snapToGrid`, `SHAPE_GRID` in `canvasrules.js`; `shapePoint` in `canvasview.js`) while drawing, so the same grid applies at every zoom. Only new shapes are affected; the file format is unchanged (corners are just numbers). Tested: unit test, and a browser test with two shapes drawn a few pixels apart that share an edge, the setting turning it off, and the choice being saved. The old exact-corner shape test now runs with snapping off. Not tested on a device. Also: the width preview bar has rounded ends.
- Pen colours (owner request, a OneNote screenshot): `PEN_COLOURS` is now the 16 OneNote pen colours in picker order (6 + 6 + 4), shown as a six-column grid. Fixed colours live in `--pen-*` in `style.css`; ink still follows the theme. The old names (ink, red, blue, green, orange, purple) stay valid and keep their meaning, so no file is refused; they only draw in the brighter colour. A file with a new colour name (yellow, pink, ...) is refused as a whole by 0.4.2 and older (opens read-only there). Tested: unit tests (an unknown colour is now "teal"), the existing colour tests, screenshots light and dark on desktop and phone. Not tested on a device.
- Pinch zoom (owner report, tablet screenshots): the drawing drifted while zooming with two fingers. Cause: the point of the drawing under the fingers was looked up again on every move, in a view that had already changed. It is now found once when the pinch starts (`beginTouchMove`). Tested with a browser test that fails on the old code (a mark under the fingers stays there when zooming in and out). Not tried on a device.
- Sticky notes drawn as boxes (owner request): the note tool now works like a shape (drag a box, corners on the grid when snapping is on); a tap shows "Drag to draw the size of the note." and tapping an existing note still edits it. The stored size is what was drawn and only grows if the text needs more room (`noteTextHeight`; the old `noteHeight` is gone). A tap on a note with the loop tool selects it, and a handle on its bottom right corner resizes it (`resize` gesture, one undo step through the existing `edit` history entry). File format unchanged (`w` and `h` were already stored). Tested: unit test for `noteTextHeight`, browser tests for drawing the box, the grid, resizing, the minimum size, undo, and the old note tests redone with boxes. Not tried on a device (a finger cannot draw by default; use a pen or turn on finger drawing).
- Also: the width preview bar has rounded ends.
- Release notes: `docs/release-notes/0.4.4.md`.

## 0.4.5: built
Owner requests after trying 0.4.4 (2026-11-07). Three parts, one branch (`feature/v0.4.5-paper-and-icons`).
- Lasso moves snap (`moveAnchor`, `snappedShift` in `canvasrules.js`, `moveGesture` in `canvasview.js`): the first shape or note corner in the selection is put on the 20 unit grid and everything selected moves by the same amount, pen lines included. Follows the "Snap shapes to a grid" setting. Tested: unit tests and a browser test that fails when the snapping is removed.
- Paper and page colour (`canvasrules.js`, `canvasview.js`, `icons.js`, `strings.js`, `style.css`): two toolbar menus like OneNote's View tab. Paper: none, four rule line spacings with a red margin line, four grid sizes (spacings 20, 40, 60, 80 drawing units, multiples of the snap grid). Page colour: sixteen colours and "No colour", stored by name and tinted for the theme (multiply on a light theme, a 75 percent mix on a dark one), so all eight themes work from one list. New drawings are plain. Saved as drawing file format 3 only when paper or page is set; ScaleNote 0.4.4 and older open such a drawing read-only (nothing is lost). Changes go through undo and redo. Tested: unit tests (format round trip, unknown values refused, spacings, tints, undo), browser tests (menus, drawn lines measured from pixels, save and reopen, four themes, read-only drawing, rapid clicking and far zoom), screenshots in light, dark, sepia, midnight, forest and sage on desktop and phone.
- Folder icons (`foldericons.js`, `iconmenu.js`, `sidebar.js`, `foldericons.rs`): right-click or long-press a folder, "Icon": style (folder, notebook, line) and one of OneNote's sixteen section colours, or none. Stored in one small hidden file, `.scalenote/folder-icons.json`, so it syncs with the vault and no note is touched. Written atomically with a version check (one retry on a conflict) and a 256 KiB limit; a link in place of the file or folder is not followed. The file is untrusted: values are checked against lists, a damaged or newer file is left alone and shows plain folders, entries this version does not understand are kept when another folder changes, a folder named `__proto__` works. A renamed or moved folder keeps its icon and so do the folders inside it. A deleted folder's entry is left in the file (harmless, and a restore keeps the icon). Tested: 6 Rust tests (version check, size, link, hidden from the page list), 11 unit tests, 8 browser tests, screenshots light, dark, sepia, midnight, forest and sage on desktop and phone. The Tauri side (`read_folder_icons`, `write_folder_icons` in `src-tauri/src/lib.rs`) could not be compiled in this environment (no GTK libraries); it is a copy of the drawing commands and is built by the GitHub release build.
- NOT tested, needs a device: the lasso snapping with a pen on the tablet; paper and page colours on the real screen; the Icon menu with a long press on Android; the hidden file on a real Windows/Android vault; the packaged app (built by the release workflow).
- Not done: "Zoom to 100%" (owner said no). Handwriting to text was asked about (an in-app version of Gboard "Write in text fields"); it needs its own recogniser and is not scheduled.
- Release notes: `docs/release-notes/0.4.5.md`.

## 0.4.6: built
Owner request after 0.4.5 on the tablet (2026-11-07), bundled with split mode, which was chosen from the plan because it needs no file format decision.
- Highlights are drawn behind everything (`paintItems` in `canvasview.js`): layers back to front are sticky note boxes, highlights (also over a note), shapes and pen lines, then the text of notes. The file keeps the order things were drawn in; only the picture changed, so older versions and older drawings are not affected. A highlight in progress is drawn in the same layer.
- Tidy highlights (`highlightFigure`, `figureOf` in `canvasrules.js`): when a highlighter stroke covers a rectangle, ellipse or sticky note (at least 60 percent of it inside) and its farthest point is not more than half its drawn width plus 12 units outside, it is cut at the figure's edge when drawn. A stroke that goes further out, or lies mostly outside, is left as drawn. The smallest fitting figure wins. The stroke in the file is not changed. Judged from at most 64 sample points so long strokes stay fast.
- Split mode (`main.js`, `index.html`, `style.css`): a "Split" button next to Canvas shows the text on the left and the drawing on the right (text above the drawing below 700 px wide). The drawing is the same one as in the Canvas view: switching between Split, Canvas and Text keeps it loaded and saved, and both are saved by their own autosave. The cursor stays in the text when Split opens. The markdown view is not offered beside a drawing. A command "Show the text and the drawing of this page side by side" is in the search box. New setting Drawing > "Open pages in" (Text, Canvas, Split; Text by default, anything else read as Text): a page opens in that view. No file format change.
- Tested here: 5 new unit tests, 3 browser tests for highlights (pixel checks; they fail when the behaviour is removed, checked by hand) and 6 for split mode and the setting (layout measured on desktop and phone, drawing and typing in both halves, switching, the setting saved and a damaged value), screenshots light and dark on desktop and phone.
- NOT tested, needs a device: the feel with a real pen and tablet; whether 12 units of slack is the right amount; Split with a pen and the on-screen keyboard (the half that holds the text may be small on a phone with the keyboard open); the Open pages in setting on the tablet. Overlapping sticky notes: the text of a lower note can show through a note above it (text is one layer above all boxes).

## 0.4.7: built
Owner request after 0.4.6 on the tablet (2026-11-07): do the same for the pen as for the highlight; removing the square must not reveal the overshoot; one long stroke that strays at the end must not become fully visible.
- The cut is saved in the stroke (`clip` on pen and highlighter strokes: `{kind: rect|ellipse, x, y, w, h}`) by `tidyStroke` in `canvasrules.js` when the stroke is finished. Painting uses the saved clip only (`paintClipped` in `canvasview.js`), nothing is computed from the figure at paint time any more, so removing or moving the figure changes nothing. A stroke in progress is shown as it will look after lifting the pen.
- Stray parts: points more than half the drawn width plus 12 units outside the figure are a stray. A stray runs from where the line leaves the figure to where it comes back and becomes a plain stroke of its own (no clip); the rest becomes one or more clipped strokes that share the end points, so the line stays joined. Several strokes from one gesture go in as one undo step (`add` in `DrawingHistory` may be a list; `edit` may be a list).
- A pen stroke only gets a clip when one of its points is really outside the figure; a highlighter stroke always gets one (the wide line would otherwise overflow the edge). So most pen lines in a note are stored as before.
- Format 4 is written only when a stroke has a clip (otherwise 3, 2 or 1 as before); a clip in a file older than 4, or a bad clip, makes the drawing read-only; 0.4.6 and older open format 4 read-only. `moveItem` moves the clip with its stroke.
- Extra feature (my choice): recolour the selection. With the loop tool and something selected, the colour menu recolours the selection (one undo step, no format change).
- Tested here: 179 unit tests (`npm test`), 4 new browser tests (remove the square, long stray stroke with undo/redo, pen cut, recolour with undo), mutation-checked by hand (they fail without the behaviour), screenshots light and dark.
- NOT tested, needs a device: the feel with a real pen on the tablet; whether 12 units of slack is right for stray detection; strokes drawn before 0.4.7 are not cut (by design).
- Found the cause of the flaky search test: the search box reuses one dialog element and the close event of an earlier closing could arrive after a new opening and cancel that box's search. `palette.js` now ignores a close event while the box is open; a test sends such an event and fails without the fix.
- Release notes: `docs/release-notes/0.4.7.md`.

## Top bar View menu (after 0.4.7, not a version of its own)
Owner request (2026-11-08): the Text/Canvas/Split buttons and the Markdown button crowded the top bar, especially on a phone.
- One View button replaces the Canvas and Split buttons. Its menu lists Text, Canvas and Split, named by where you go, and ticks the one you are in (the Markdown view counts as Text).
- The Markdown button stays and shows only with text (not beside a drawing); it has an icon, and on screens up to 560 px wide the icon alone, so the top bar stays on one row on a phone. The title may shrink to about five characters before buttons wrap.
- Tested here: browser tests for the menu (contents in each view, keyboard open and Escape), the old tests changed to use the menu, screenshots light and dark on desktop and phone. Needs the tablet and phone: touch feel of the menu, and the single row on a real phone.
- No release notes yet: they go into the next version's notes.

## 0.4.15 (built 2026-11-14; waiting for the owner's device test and release)
- PDF block: the words of each drawn page are laid over its picture (pdf.js `TextLayer`, own small css `.pdf-text`) so text can be selected and copied. The page policy needed no change (all styles are set from script).
- Find in page (owner request: one search for the whole page, not a PDF-only box, and no button or command: Ctrl+F only). `web/pagefind.js` is the bar, `web/findmarks.js` marks text hits (decorations, so nothing is edited), `web/findrules.js` holds the plain rules (case-insensitive, no offset drift, reading-order merge). It searches every block of text as a whole (a word split by bold is found; a link counts by the name it shows), then asks each PDF block (`pdfFinders()` in `web/pdfblock.js`) for its hits, and joins them in page order. Enter / Shift+Enter or the arrows move between hits, Escape closes. A hit in a folded toggle opens it. A selected word starts the search. The bar closes when another page opens or the page is shown as markdown or canvas (Ctrl+F is left alone there). Editing the page while the bar is open searches again without scrolling. Limits: a PDF hit split over two pieces of text is not found and the whole piece of text is marked; hits in the text of a raw (kept as written) block are not found; there is no way to open find on a phone without a keyboard.
- Print / save as PDF: on `beforeprint` the ink over text is drawn once per text block into a picture that becomes that block's background in print only (rules added with `insertRule` into the app's stylesheet and cut off on `afterprint`; a style element is refused by the page policy). Because ink is stored as shares of its block it stays on its words at paper width, but a block that changes shape a lot on paper stretches its ink a little. Canvas blocks print black on white in any theme. The live ink sheet and bar are hidden in print. Limits: 4 million pixels and 8,000 px per picture, 40 million characters in all; the rest is left out with a message.
- Export: the drawing of the page (the sheet, not ink over text) is painted on white paper by the web side and sent as one PNG; Rust checks it is a PNG within the size limit, writes `attachments/drawing.png` (or `drawing-2.png` ... if the page already has that name) in the export folder and links it at the end of the exported page. Ink over text is not exported (markdown has no place for it); the toast says so.
- Tested here: `npm test` (276), `cargo test -p scalenote-core --locked` (131 unit, 1 crash, 17 vault), browser tests for PDF text selection, page find (text, PDF, bold, links, folded toggle, no button, markdown view), print ink, print canvas block in the dark theme, print text colour in the dark theme, export with and without a drawing. The Tauri app crate (`src-tauri/src/lib.rs`) could not be compiled here (missing system libraries); CI compiles it.
- Not tried on a device: selecting PDF text by touch; printing and saving as PDF from the packaged app on Windows and Linux (the print events `beforeprint`/`afterprint` are what the browser engine sends there); export from the packaged app.
- Design check done on screenshots (`v0415-*` blocks in `tests/editor.spec.mjs`, run with `SHOTS_DIR`): the find bar over a page with a PDF and a page printed with ink, light and dark, desktop and phone. Two things fixed from it: a dark panel showed behind printed text (print now forces a white background). Nothing new that is a gradient, glow or custom colour; the find marks are two solid colours with their own text colour.
- Version number is 0.4.15 everywhere; `docs/release-notes/0.4.15.md` and `docs/security-checklist-0.4.15.md` are written.

## 0.4.14 (built 2026-11-13; waiting for the owner's device test and release)
- `/canvas` is offered inside callouts, toggles and columns. The canvas block is read inside them like images and PDFs (`web/richblocks.js` `readInnerBlock`, `web/richnodes.js` `INNER_BLOCKS`), and written back with the container's own `> ` marks. A page that is opened and not edited keeps its bytes.
- Tested here: unit tests for callout, toggle, column, mixed nesting and a malformed fence; two browser tests (a page with all three opens with no raw block and keeps its text after an edit; `/canvas` inside a callout writes the block inside it).
- Not tried on a device: dragging columns or toggles that hold a canvas block; a block in a narrow column on a phone.
- Settings in tabs (owner request): Look, Pages, Drawing, Updates, Files. Wide box (up to 56 rem) with the tab list on the left on a computer; a row on top on a phone (the tabs wrap onto a second row so none is cut off). The box opens on the tab that was open last. Up/Down (Left/Right) move between tabs. Existing settings tests now pick their tab with `openSettingsTab`. Tested here with browser tests and light/dark screenshots on desktop and phone width; not tried on a device. No settings search yet.
- Version number is 0.4.14 everywhere; `docs/release-notes/0.4.14.md` and `docs/security-checklist-0.4.14.md` are written.

## 0.4.13 (built 2026-11-13; waiting for the owner's device test and release)
- What's new box: the notes are now shown with sub-points, continued lines, and no stray `*` or link marks (`web/whatsnew.js`). The box is a column: title and Close button stay in view, only the notes between them scroll, with a line above and below; its height follows the real screen (`dvh`) (`web/style.css`). Checked in tests at 390x640 and 640x320 and in screenshots (phone, light and dark).
- Setting "Show what's new after an update" (Settings, under Look for new versions), on by default. Off: the box never opens after an update, but the version is still remembered; the What's new button in the update notice still works. Saved as `showWhatsNew` in the settings file.
- Download progress (`web/installbar.js`): in the Android app a bar and "Downloading… 42 of 131 MB (32%)" show in the update notice and in Settings; the Download buttons are off while the file comes in, and come back when Android's installer opens or on an error. The native side (`scripts/patch-android.mjs`, `ApkInstaller`) sends two plain numbers at most four times a second; the page checks them (`cleanProgress` in `web/apkinstall.js`). Where the browser does the download (Windows, Linux) the button rests for 6 seconds with a line saying the browser has it, since a browser cannot report progress back.
- Built and tested here: unit tests for the numbers, the words and the Kotlin source text; browser tests with a stand-in for the native installer. The Kotlin change has NOT been compiled here (CI builds it) and NOT tried on a device: the real bar on the phone is the thing to look at.
- Logo: the mark is now placed so its centre of weight is in the middle (the owner chose this from five placements). Every PNG, the `.ico` and the `.icns` were moved by the offset measured for their own family; masks were left alone. Checked in renders only; the launcher on the phone is the real test.
- Version number is 0.4.13 everywhere; `docs/release-notes/0.4.13.md` and `docs/security-checklist-0.4.13.md` are written.
- Release notes: all 34 files rewritten in a short style (see DECISIONS.md, "Release notes are short").
- Region names: with the Loop tool, picking a region shows a name field in the canvas toolbar (up to 80 characters, empty allowed). Enter or leaving the field saves it; Escape puts the old name back. The name is drawn above the region on the canvas and is the title of the block in the text. A name change is one Undo step. The field floats under the toolbar, so the sheet does not jump and the phone toolbar keeps its two rows. Tested here with browser tests; not tried on a device, and the phone-width toolbar still needs the design check screenshots.
- Page colours: Colour entry in a page's context menu shows only the sixteen colours plus "No colour" (no icon styles). Stored in the same `.scalenote/folder-icons.json` (format stays 1) under the page's path, e.g. `"Plan.md": {"colour": "red"}`; renaming or moving a page carries its colour. Older versions keep the entries when they write the file. Colours of deleted pages stay in the file (harmless). Tested here with a browser test; not tried on a device.

## 0.4.12, canvas block (slice 2; PR #56; released in 0.4.12)
- Typing `/canvas` puts a block in the text that shows one region of the page's drawing, and adds the region (a "frame": id, place, size, label) to the drawing file. The block is a window: it paints the same drawing as the Canvas view, cut to the region, with the paper and page colour. The full Canvas view outlines each region with a dashed line and its name.
- Markdown: a fenced block of exactly three lines, `scalenote-canvas`, `id: abc123xy`, closing fence (owner delegated the choice, option B in `docs/v0.4-plan.md`). Anything else with that label stays an ordinary code block. Obsidian shows it as a small code block.
- File: format 6 adds `frames` (written only when a frame exists; 200 at most; sides 40 to 4000; unique ids). Older versions open such a drawing read-only. Code: `web/canvasblock.js`, `web/canvaspaint.js` (the painting moved out of `web/canvasview.js` so both use it), frames in `web/canvasrules.js`.
- Built and tested here: 6 unit tests for frames, 2 for the block text, 9 new browser tests (region painted and cut, region gone, nothing written on opening, `/canvas`, two blocks, unreadable drawing, full canvas keeps frames); full suites pass; screenshots in light and dark checked. NOT tried on a device.
- Not built yet: drawing inside the block (the block only shows), moving or resizing a region on the full canvas or by the block's bottom edge, editing a region's name, a block that is deleted keeps its region on the canvas (the safe default). The `/canvas` block is not offered inside callouts, toggles or columns.
- Known limit: the drawing is loaded when a page has ink or regions; a page opened in Canvas first and then switched to text shows its blocks once the text view is back (not specifically tested).

## 0.4.12, regions on the canvas (slice 3; PR #58; released in 0.4.12)
- Owner decision (2026-11-13): the canvas block behaves exactly like ScaleNote v1's. The text side is only a window onto part of the canvas: nothing in it can be drawn on or clicked, and it has no drawing bar. All drawing happens in the Canvas view. The earlier idea of drawing inside the block (PR #57) is dropped.
- v1's block, as read from its code: `/canvas` makes a frame on the canvas and puts a block in the text; the block is a read-only snapshot of that frame at the frame's size under a small title; a missing frame says "Canvas region not found"; on the canvas the frame is a dashed outline with a name that can be selected, moved by its edge and resized by its corners, and the block follows live.
- Added here to match: with the Loop tool, a press on a region's dashed border selects and moves it; the four corners of a selected region resize it (the opposite corner stays; 40 to 4000 per side); the bin button deletes it (the drawing inside stays on the sheet, and its block says the region is gone). Each of these is one Undo step. A press inside a region still draws the loop. Back in the text, blocks show the new place and size.
- Fix: coming back from the Canvas view to the text now reloads the saved drawing for the text, so blocks and ink show without reopening the page (before, blocks said the region was gone).
- Built and tested here: 3 unit tests (hit rules, drag rules, undo/redo) and 5 browser tests; full suites pass (259 unit tests, browser suite with 0 failures); screenshots light and dark. NOT tried on a device (dragging with a finger or pen on the tablet).
- Known limit: the Canvas view fits the drawing, not the regions, so a region far from the drawing can start off-screen (zoom out to find it). Not built: naming a region, a block inside callouts or columns.

## 0.4.12, PDF import (slice 4; PR #59; released in 0.4.12)
- Typing `/pdf` (or dropping a PDF on the page) asks how to add the file, as ScaleNote v1 did:
  - **Scroll through** (v1's Embed): the PDF is copied into `attachments/` and shown in the page as a box of fixed height (drag its lower edge to change it) that scrolls through the pages. Pages are drawn by pdf.js only while near the view and freed again when far away. In the file it is `![Name](attachments/Name.pdf)`, which Obsidian also shows as a PDF. It is for looking: no editing, no text selection, no links.
  - **Pages as images** (v1's Import): every page becomes a JPEG in `attachments/` (1.5 times the paper size, quality 0.8, as v1; at most 4 million pixels), placed one after another with an empty line after each, so you can type next to a page and draw on it with the pen over the text. Up to 100 pages (no limit since 0.6.1, asking first when long). A Stop button ends it; nothing is put in the page until every picture is stored.
- pdf.js 6.5.438 (pinned, Apache-2.0), the legacy build for older Android webviews, loaded only when a PDF is first used. Its worker, standard fonts and the script versions of the image decoders are copied into the app (`dist/pdf`, 2.6 MB); nothing comes from the network. WebAssembly is off, so the page policy needs no "unsafe" entry; the only change is `'self'` in `connect-src` so pdf.js can read its own files. See DECISIONS.md.
- Rust: `attachments/` now also holds PDFs, recognised by `%PDF-` at the start (never by name), up to 25 MB (pictures stay at 10 MB); a PDF is stored and handed back as bytes, never opened in Rust. The page export copies PDFs too. 4 new Rust tests (128 pass).
- Code: `web/pdfrules.js` (limits, names), `web/pdfdoc.js` (the only file that touches pdf.js), `web/pdfblock.js` (the scroll view), `web/pdfimport.js` (question box, import), PDF reading in `web/richblocks.js` (a link to a `.pdf` is a PDF block, anywhere a picture may be, also inside callouts and columns).
- Built and tested here: 6 new unit tests (265 pass), 10 new browser tests with a real generated PDF (question box and Cancel, scroll view drawn, only near pages drawn and far pages freed, reopening keeps the file byte for byte, pages as images, 101 pages refused, a fake PDF refused, missing and damaged files, inside a callout, dropping), full browser suite, screenshots light and dark on desktop and phone. NOT tried on a device.
- NOT tried, and the first things to check on the device: (1) the Windows and Android apps with the new page policy, because the browser tests do not apply it: if a PDF shows blank pages, this is the first suspect; (2) a large PDF on the phone (25 MB goes over the app's internal link as one text); (3) scanned PDFs, which decode more slowly without WebAssembly; (4) PDFs with fonts that are not embedded (the standard fonts are shipped) or with Chinese, Japanese or Korean text (the character maps are not shipped, so such text may be missing).
- Not built: text selection and search inside a PDF, links in a PDF, passwords, opening a PDF's own table of contents, importing only some pages.

## Known break in the 0.4.10 apk (fixed after 0.4.10, needs a new release)
The Android apk of 0.4.10 cannot be installed: it declared the same file provider twice. Fixed by `ApkFileProvider` in `scripts/patch-android.mjs`; the Android job now checks the finished apk for duplicate components. Not yet tried on a device: install the apk built after this fix.

## 0.4.11 (version bumped; release notes in docs/release-notes/0.4.11.md; not tried on a device)
- Pen bar: no Done button any more; the pen button on the top bar starts and stops drawing. The sheet now covers the whole text box, padding included, so a pen starting in the margin draws instead of scrolling (`placeSurface` in `web/inklayer.js`).
- Fix: a long stroke from a short block made the saved drawing unreadable on the next opening. A stroke is now cut into one piece per block (`splitByBlock` in `web/textink.js`) and fractions are limited. Browser-tested here (3 new browser tests, 3 new unit tests); NOT tried on a device.
- Fix: ink drawn below the last block flattened into a horizontal line. The 0.4.11 clamp (19 block sizes) was too small for the empty space under the last block; the limit is now 299 (`FRACTION_LIMIT` in `web/textink.js`, `INK_REACH` 300 in `web/canvasrules.js`). Unit-tested and browser-tested here; NOT tried on a device. Known limit: ink far below the last block is stored relative to that block's height, so it moves if that block's height changes.
- Logo recentred: every PNG under `src-tauri/icons`, `icon.ico`, `icon.icns` and `web/logo.png` was shifted so the mark's centre (mean of bounding box, enclosing circle and centre of mass) sits in the middle. Checked in renders with a circular mask here only; the owner must look at the launcher on the device. The macOS `.icns` was rewritten by Pillow and lacks the 32x32 1x size (macOS is not a target).

## 0.4.12, image controls (slice 1; PR #55; released in 0.4.12). Release notes: `docs/release-notes/0.4.12.md`; checks: `docs/security-checklist-0.4.12.md`
- Image controls (branch `feature/v0.4.12-image-controls`). A picture in the page shows eight handles when it is selected (click it): the four corners scale it with its proportions, the four edges stretch one side. Minimum 50 px, never wider than the page. The size is written as `![alt|300](path)` (width) or `![alt|300x200](path)` and read back the same way; any other text after a `|` stays in the description. An "Original size" button next to the description clears the size. Handles work with a mouse, a finger and the arrow keys (10 px a press). Code: `web/imagesize.js` (the arithmetic), the `imageBlock` view in `web/richnodes.js`, reading and writing in `web/richblocks.js`. 8 unit tests for sizes, 7 for the arithmetic, 9 browser tests (one with a touch drag by the browser's touch events); screenshots in light and dark at desktop and phone width taken here. NOT tried on a device.
- Known limits: left and right edges move both sides (the picture stays centred, so the held edge follows the pointer); the top edge cannot move the top of the picture, so dragging it up makes the picture taller downwards. Ctrl+Z only works from the page, not while a handle itself has the keyboard focus. Clicking in the empty space to the right of a line of text under a selected picture does not unselect it (seen in the test browser; not changed here).

## 0.4.10: columns built
- Format: top-level callout `> [!columns]` (no title, no fold) holding 2 to 5 callouts `> > [!column]`. Anything else stays an ordinary callout, byte for byte (`web/richblocks.js`, `readColumns`/`writeColumns`). Columns do not nest. Nodes `Columns`/`Column` in `web/richnodes.js`; slash items "2 columns" and "3 columns"; read-only renderers in `web/pagetext.js`.
- Drag: `web/gutter.js` and `web/columnops.js`. Drop on the side of a block (56 px zone) wraps it into two columns, on the left or right end of a columns block adds a column, between blocks inside a column moves it. New content is inserted first and the source removed after; an emptied column is removed and a one-column set is unwrapped. Inner blocks have their own handle and menu; the columns block has "Turn columns into blocks".
- Tests: 5 new unit tests (`tests/richblocks.test.mjs`) and 7 browser tests ("0.4.10: columns"). Screenshots of 4 columns and a drag to columns, desktop, in the design check.
- NOT tried on a device: dragging with finger or pen. Ink over columns anchors to the whole columns block.

## 0.4.10: Android in-app installer written, NOT tested
- Flow: Download on Android calls `ScaleNoteInstaller.install(url)` (`web/apkinstall.js`). The Kotlin class `ApkInstaller` checks the address again (only `https://github.com/catman-hugo/scalenote-app/releases/download/.../*.apk`), opens the "install unknown apps" settings if not yet allowed, downloads to the cache (15 s connect and 30 s read timeouts, 200 MB limit, temporary name renamed when complete, must start with `PK`), and opens Android's installer through its own FileProvider (`<applicationId>.apkprovider`, only the cache `updates/` folder). Status words (`downloading`, `needs-permission`, `installing`, `error`) go back to the page; `error` falls back to the browser download.
- Build: `scripts/patch-android.mjs` adds the `REQUEST_INSTALL_PACKAGES` permission, the provider, `res/xml/apk_paths.xml`, `ApkInstaller.kt`, and `onWebViewCreate` in the generated activity. Tested here: the patch text (`tests/patch-android.test.mjs`) and the JS (`tests/apkinstall.test.mjs`). The Kotlin was written against the Android and wry documentation but has NEVER been compiled or run here: the CI Android build is the first compile, and only the owner's tablet can show whether it works. If `onWebViewCreate` is not open in the wry version used, the CI build fails and says so.

## 0.4.10: draw over text built
Release notes: `docs/release-notes/0.4.10.md`. Built and tested in a browser here; NOT tried on a device (pen pressure, finger scrolling, Android and Windows touch screens are untested). Columns and the Android in-app installer are built too (next two sections).
- A pen button on the top bar (`#inkButton`) and the command "Draw on the text of this page" start drawing; a pen bar (`.ink-bar`) sits above the text: pen, highlighter, eraser, the sixteen colours, five widths, Undo, Redo, Finger draws (0.4.11 removes Done: the pen button on the top bar closes the bar). Design notes and the reasons for the placement are in `docs/v0.4-plan.md`.
- Ink is stored in `Name.canvas.json` format 5 as a separate `ink` list; each stroke has `anchor: { block, tag }` and points as fractions of that block (`web/textink.js`, `web/canvasrules.js`). Older versions open it read-only. A page with ink shows it over the text when opened (one small read of the drawing file per page; a page without ink loads nothing).
- Screen code: `web/inklayer.js` (sticky zero-height layer in the scroll box, a viewport-sized canvas redrawn on scroll and resize); wiring in `web/main.js` (`loadInk`, `startInk`, `stopInk`, `leaveInk`; the canvas view object holds the drawing for both).
- Tests: 223 unit tests (11 new in `tests/textink.test.mjs` and the format tests in `tests/canvas.test.mjs`) and the browser tests (10 new: save with anchor, narrower window, finger scroll and Finger draws, eraser/undo/redo, colour and width, shown on open, orphaned ink kept, canvas keeps ink, newer file read-only, odd input). Screenshots checked in light, dark and phone width.
- Not done / known: ink is not in print or export; a stroke is not split when it crosses blocks (it belongs to the block it starts in); the bar wraps to two lines on a phone; the theme change does not repaint the ink until the next scroll or stroke.

## 0.4.9: built
Release notes: `docs/release-notes/0.4.9.md`. The owner deleted the earlier 0.4.9 and 0.4.10 releases, so everything since 0.4.8 is one release, 0.4.9. Built and tested in a browser here; not tried on a device.
- Linux text turning bold on long pages: the 0.4.8 change did not work. The owner found that `WEBKIT_DISABLE_DMABUF_RENDERER=1` and `WEBKIT_DISABLE_COMPOSITING_MODE=1` each fix it. The app now sets the first at startup on Linux unless it is already set (`apply_webview_defaults` in `src-tauri/src/lib.rs`). NOT tried on a device. The Rust tests run in the GitHub checks (this workspace has no GTK libraries).
- Lists of different kinds written one after another (bulleted, numbered, to-do) opened as one raw block. `listKind` and `readList` in `web/blocks.js` now start a new list when the kind changes after a blank line.
- A toggle holding a callout opened as one raw "Kept exactly as written" block. `web/richblocks.js` now reads every block inside a callout or toggle with the reader for its kind (`parseInner`, `readInnerBlock`) and writes nested callouts, toggles, tables and images (`serializeInner`); `web/richnodes.js` allows them; nesting over 8 levels stays raw.
- Raw text has no frame or label any more (`web/editor.js` raw block view, `web/style.css`): plain page text that wraps and grows to its text.
- Tests: 212 unit tests and 269 browser tests pass, including the owner's three lists, and his "Skin" toggle with an edit inside its second callout. Screenshots checked in light and dark.
- Not done: loose lists are still raw; other causes of raw text will be fixed as they are found. Two-finger zoom on Linux and finger drawing on the canvas moving the screen are known and not fixed.

## 0.4.8: built
Owner requests (2026-11-11). Release notes: `docs/release-notes/0.4.8.md`. Built and tested in a browser here; nothing tried on a device.
- Bold text on Linux once a page scrolls: scrolling boxes get a solid background. NOT reproducible here (no Linux web engine in the build environment); the owner must confirm on Linux.
- Empty lines are kept as extra blank lines (`compose.js`, "empty lines"); top level of a page only.
- Toggles: outline always visible; folded on first open after the app starts, as left after that (`togglefold.js`, `app.folds` in `main.js`).
- Tags box: a main tag shows or hides its subtags (`tagRows`, `clickTag` in `tagindex.js`); main tags start folded.
- History: from the normal text, versions are shown as the page looks and compared block by block (`pagetext.js`, `splitPageBlocks`); from the Markdown view, markdown as before.
- Renaming a page updates links to it (`renamelinks.js`, `planLinkUpdates` and `applyLinkUpdates` in `main.js`). Not covered: folder renames and moves.
- The View menu (built after 0.4.7) is described in the release notes.
- NOT tested, needs a device: all of the above on a real device; the bold fix on Linux in particular.
- Known and not fixed: two-finger zoom on Linux zooms the whole window instead of the drawing (seen in an owner recording; the cause was not looked into).
- Design check done on screenshots (toggles, History as the page looks, Tags folded; light and dark; phone and desktop; block "048" in `tests/editor.spec.mjs`, run with `SHOTS_DIR`). Nothing new that is a gradient, glow or custom colour.
- Security check: History pages and renamed-link text are built as text nodes, never run as code; the link rewrite touches only pages of the open vault and reports pages it could not write. No new network access, no secrets.
- Tests here: 205 unit tests and 267 browser tests pass (packaged build checked in the browser build, not as an installed app).
- Moved to 0.4.9: draw over text, columns, the Android in-app installer. Handwriting to text is wanted and to be discussed.

## Done in 0.4.8 (was planned)
- Toggle block outline always visible (owner, 2026-11-09, from screenshots of a folded and an unfolded toggle). Today the box around a toggle is only drawn while the cursor is in it (0.2.2 item 6), so a toggle you are not working in looks like loose text and it is unclear where it ends. Build: draw the outline in the same quiet border colour whether the toggle is folded, unfolded, focused or not, in every theme, light and dark, with a screenshot check of a folded and an unfolded toggle in each; the editing highlight, if any, may still be stronger than the resting outline. Check the markdown file is unchanged (this is only style) and that folding still works.

## 0.3 wrap-up
0.3 is complete with 0.3.8 (0.3.4 was never used). Carried over, not started: columns (waits for a format decision, see "Block layout"), renaming a page does not rewrite links to it, the Android in-app installer, a fix for the occasionally flaky search test, a Windows-runner browser-test flake (`ERR_NO_BUFFER_SPACE` once, passed on re-run). Still to be tried on a real device: export and print/PDF (Windows, Linux), everything marked "NOT tested" in the 0.3.x sections. Next version: 0.4, canvas and pressure-sensitive ink.

## Versions

Owner, 2026-12-03: every release that changes the 3DS app also brings an update for another platform (computers or Android).

| Version | What it adds | Status |
|---|---|---|
| 0.0 | Spikes: Tauri on Windows and Linux including pen pressure, an Android hello-world, an editor saving a markdown file | in progress. Builds for Windows, Linux and Android are made by GitHub and published as a release. Tested by hand: Linux (opens, mouse works) and Windows (mouse, touchpad, finger, pen pressure and eraser button work). Android phone: installs, runs and finger drawing works; the top bar was hidden under the status bar (fixed, not yet re-tested). Not tested: Android pen, Fedora, pen barrel button (does not work on the test pen in other apps either), tilt (not reported on the test pen), an editor saving a markdown file |
| 0.1 | Vault, sidebar tree, block editor and slash menu, autosave, logging, the AI off-switch, first-run disclosure, logo | built, not tested on a device (see above) |
| 0.2 | Editor completion, markdown source view, block gutter, themes, settings, update notice (converter dropped) | built, not tested on a device (see above); inline styles decided, not built |
| 0.2.1 | Polish from the first device test of 0.2 (see "0.2.1: built"). No new features | built, not tried on a device; comes before 0.3 |
| 0.2.2 | Folder switcher, five text sizes with scaling icons, "page" wording, toggle fix (see "0.2.2: built") | built, not tried on a device |
| 0.2.3 | Update check also finds pre-releases (see "0.2.3: built") | built, not tried on a device |
| 0.2.4 | Right-click menu with Rename on folders and pages (see "0.2.4: built") | built, not tried on a device |
| 0.2.5 | Move pages and folders by dragging (and Move to), block editing polish (drag copy, several blocks together, plus button, block type row), and an Undo-after-open data-loss fix (see "0.2.5: built") | built, not tried on a device |
| 0.2.6 | Phone keyboard covers the bottom of the page instead of sliding the whole screen away (see "0.2.6: built") | built, not tried on a device |
| 0.2.7 | Download button after Check now: the file for the system in the browser, else the release page (see "0.2.7: built") | built, not tried on a device |
| 0.2.8 | ScaleNote logo as the Android app icon (see "0.2.8: built") | built, not tried on a device |
| 0.2.9 | Inline styles (highlight, underline, sub, superscript, colour) and the selection bar on Android (see "0.2.9: built") | built, not tried on a device |
| 0.2.10 | Notion colour palette for text and background, and a copy for Obsidian in Settings (see "0.2.10: built") | built, not tried on a device |
| 0.3.0 | Search, command palette, delete and trash (see "0.3.0: built") | built, not tried on a device |
| 0.3.1 | Android builds are signed with a fixed key so they update over each other (see "0.3.1: built") | built, not tried on a device |
| 0.3.2 | Finger drag and menu gestures in the page list, new entries at the top when nothing is open (see "0.3.2: built") | built, not tried on a device |
| 0.3.3 | Wikilinks and backlinks (see "0.3.3: built") | built, not tried on a device |
| 0.3.4 | (number not used; tags and favorites were moved to 0.3.6) | no build |
| 0.3.5 | Covers, optional and off by default (see "0.3.5: built") | built, not tried on a device |
| 0.3.6 | Tags and favorites (see "0.3.6: built") | built, not tried on a device |
| 0.3.7 | Export and page history (see "0.3.7: built") | built; history list, changes and restore tried by the owner on an Android tablet (2026-11-06); export and print not tried on a device |
| 0.3.8 | History box tidy-up and logging of failed history copies (see "0.3.8: built") | built, not tried on a device |
| 0.4.0 | Canvas page with a pressure pen and an eraser (see "0.4.0: built" and `docs/v0.4-plan.md`) | built, not tried on a device |
| 0.4.1 | Highlighter, shapes, sticky notes, lasso, pen button setting (see "0.4.1: built") | built, not tried on a device |
| 0.4.2 | Compact drawing toolbar with menus; Settings, Tags and Trash as buttons like New page (see "0.4.2: built") | built, not tried on a device |
| 0.4.3 | Pen width as a five-stop slider; the page id is never shown in the app (see "0.4.3: built") | merged and tagged, not tried on a device |
| 0.4.4 | Sticky notes drawn as boxes and resizable, shapes snap to a grid, the OneNote pen colours, pinch zoom fix (see "0.4.4: built") | built, not tried on a device |
| 0.4.5 | Paper and page colour for drawings, loop moves snap to the grid, folder icons (see "0.4.5: built") | built, not tried on a device |
| 0.4.6 | Highlights behind ink and tidied against figures, split mode and the "Open pages in" setting (see "0.4.6: built") | built, not tried on a device |
| 0.4.7 | Cuts saved in strokes, pen cut too, only stray parts left uncut, recolour the selection (owner request, see "0.4.7: built") | built, not tried on a device |
| 0.4.8 | Bold-text fix, empty lines kept, toggles folded with an always-visible outline, foldable subtags, History as the page looks, links updated on rename, View menu (see "0.4.8: built") | built, not tried on a device |
| 0.4.9 | Linux text-weight fix, lists of different kinds in a row, callouts and toggles inside toggles and callouts, raw text without a frame (see "0.4.9: built") | built, not tried on a device |
| 0.4.10 | Draw over text: ink anchored to blocks (see "0.4.10: draw over text built"), columns, Android in-app installer | draw over text, columns and installer built; none tried on a device (installer never even compiled here, CI builds it) |
| 0.4.11 | Fixes after trying 0.4.10 on a phone: the Android file that could not be installed, no Done button in the pen bar, drawing in the margin, long strokes, ink below the last block, logo centred (see "0.4.11") | released (tag moved to the merged main); not tried on a device |
| 0.4.12 | One big release (owner request, 2026-11-11): the `/canvas` block, image controls (eight resize handles as in v1, size saved as `![alt\|300x200](path)`, see DECISIONS.md) and PDF import as page images to draw on. Built in slices on separate branches: image controls first. Evaluation of v1's `/canvas` is in `docs/v0.4-plan.md`; the markdown storage of the `/canvas` block must be decided with the owner first; PDF import needs a decision on the library | in progress: image controls built, not tried on a device; `/canvas` block and PDF import not started |
| 0.4.13 | Planned (owner, 2026-11-13): fixes from the device test of 0.4.12, then page icon colours (the same sixteen colours as folders, no other icon styles), and names for canvas regions | planned |
| 0.4.14 | The `/canvas` block inside callouts, toggles and columns (see "0.4.14") | built, not tried on a device |
| 0.4.15 | Ink and canvas drawings in print and export; text selection and find inside a PDF block | built, waiting for device test |
| 0.5 | Sync between your own devices: LocalSend-style direct sync and the home server as an always-on device. Slices 0.5.0 to 0.5.6, see `docs/v0.5-plan.md`. 25 extra features were added to 0.5.3 to 0.5.6 on 2026-11-17. The browser client moved to a later release | 0.5.0 to 0.5.2 built, not tried on two devices; 0.5.3 next |
| 0.6 | Offline choices per item, storage page, sharing into ScaleNote and quick capture, on every device (Windows, Linux and Android). Slices 0.6.0 to 0.6.4, see `docs/v0.6-plan.md` | 0.6.0 built (partial sync in the core); 0.6.1 (offline choices in the app) next |
| 0.7.0 | Animations in pages: `/animation`, steps drawn on the canvas, shown as steps, a video or a loop (see `docs/v0.7.0-animation.md`) | released; 0.7.1 (fixes after the owner's first try, Android release build) built |
| 0.7.2 to 0.7.6 | Writing for studying (schedule set by the owner, 2026-11-28, as 0.8.0; one version per feature since 2026-11-29): 0.7.2 math in the text and the automatic Fedora install check, 0.7.3 code blocks with a language, colours and folding, 0.7.4 footnotes, 0.7.5 toggle headings, 0.7.6 better tables (move, sort, align, simple formulas) (plan: `docs/v0.7-studying-plan.md`) | built |
| 0.7.7 | The first 3DS app (owner, 2026-11-29): a .3dsx and a .cia that read pages and slides copied to the SD card (plan: `docs/v0.8.0-3ds-plan.md`) | built |
| 0.8.0 | Sync with the 3DS: pairing by QR code, chosen pages; closes the 0.7 line | built |
| 0.7.11 | Fixes after trying 0.7.10 on a 3DS: crash on a zoomed drawing, slow opening, a text/drawing button; smoother drawings; a finer line width | built |
| 0.7.10 | Fix: the 3DS showed no notes because of a double slash in folder paths | tried on a 3DS |
| 0.7.9 | Canvas feedback (2026-11-30): copy, paste and delete with the loop, and an eraser size | built |
| 0.7.8 | The 3DS app reads the notes folder itself (owner, 2026-11-30): the laptop's folders with their icons, markdown pages over both screens, text size, pictures, drawing regions and animations; to try on a 3DS before sync | built |
| 0.8.0 | The 3DS app, reading, finished (owner, 2026-11-28; moved to 0.8.0 on 2026-11-29): pairing by a QR code the 3DS scans, with the same encryption as the other devices; the pages chosen to keep on the 3DS synced to its SD card; reading pages with their PDF slides, scrolling and zooming. Barebones on purpose: for when the laptop is out of charge (plan: `docs/v0.8.0-3ds-plan.md`) | planned |
| 0.8.1 | The 3DS app updates itself from GitHub; tidier Settings; Linux pen eraser and side button | released |
| 0.8.2 | Tabs, smart typing, hidden addresses and pairing with only the code, Linux pen pressure and pinch zoom, small 3DS changes | built |
| 0.8.3 | Calendar (off until switched on), templates, daily notes; 3DS connection fix and Settings on SELECT | built |
| 0.8.4 | Remade calendar (week with hours, new event box, event colours); daily notes and templates off until switched on | built |
| 0.8.5 | Calendars from the internet (read only), tag colours, archive, rename and merge tags, tag suggestions, the loop over the text, a white pen colour | built |
| 0.8.6 | Your own order in the page list, pages and colours for events of calendars on the internet, bars for long all-day events, double-click rename, calendar layout | built |
| 0.8.7 | Owner, 2026-12-12: the theme maker, contrast check, theme codes, customisable toolbar and sidebar, together with the home screen, statistics and graph view (all opt-in) | built |
| 0.8.8 | Owner, 2026-12-12: importers (Notion, Evernote, Word, CSV) | built |
| 0.9.0 | Merged with 0.10.0 (owner, 2026-12-03), plus reminders, date settings, calendar import, flashcards, quizzes, spaced repetition. The 3DS app, taking notes (owner, 2026-11-28): drawing over the text, drawing on the page's canvas, pen tools (pen, highlighter, eraser, colours, widths, undo), and the new ink synced back and joined like ink from other devices. With it, for computers and Android (moved from 0.10.0 on 2026-12-03): tag colours and tag tools (suggestions while typing `#`, rename and merge), archive and bookmarks | computer and Android part built (date settings, reminders, flashcards, quizzes, spaced repetition), not tried on a real device; the 3DS part not started |
| 0.10.0 | Merged into 0.9.0 | — |
| 1.0.0 | Hardening, accessibility, tests on every device (the 3DS included) | not started |
| 1.1 | Planning and calendar | not started |
| 1.2 | AI assistant and the model picker | not started |
| 1.3 | Memory | not started |
| 1.4 | Study tools: flashcards, quizzes, spaced repetition (moved into 0.9.0, owner, 2026-12-17) | built in 0.9.0 |
| 1.5 | Importers: Notion, Evernote, Rnote, Word, CSV, PDF text | not started |
| 1.6 | Peer-to-peer sharing | not started |
| 1.7 | Server accounts and shared notebooks | not started |
| 1.8 | Comments and suggestions | not started |
| 1.9 | Calendar sync with iCloud and Nextcloud | not started |
| 1.10 | Rich blocks, link paste, saving whole web pages | not started |
| 1.11 | Database views | not started |
| 1.12 | Graph view, canvas polish, handwriting search | not started |
| 1.13 | (moved: the 3DS app is 0.9.0 and 0.10.0) | — |
| 1.14 | OneNote import | not started |
| 1.15 | Dutch translation | not started |
| 2.0.0 | Public release: security gates, outside review, signed builds | not started |
| 2.1 | Community themes and extensions | not started |
| Later | Features the owner wants that have no version yet, all after the sync work: see `docs/features-to-implement.md` | not started |

Not planned: voice calls, and Apple hardware.

## Human review

Nothing has been reviewed by a human yet.

## Block layout: columns (built in 0.4.10; this section is the original request)
Owner request (2026-11-04): drag a block next to another one to make columns. Markdown has no columns, and the notes must stay plain markdown that Obsidian can open. A format has to be chosen first, for example an Obsidian-style callout block holding the columns, or a small html table. The choice affects what other programs show, so it needs the owner's decision before anything is built. Proposed home: after 0.3, as its own slice, once 0.2.3 has the drag preview and multi-select in place.

The owner's Notion screenshots (drop on the left or right edge of a block makes columns, vertical and horizontal drop lines, a half see-through drag preview) are written up in `docs/notion-reference-notes.md`. The format has to hold two or more columns of several blocks each.
