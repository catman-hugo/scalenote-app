// Wires the screens together: settings, the folder, the note list, the editor and saving.

import { cleanPenKey, PEN_KEY_ACTIONS, PEN_KEY_SETTINGS, penKeyAction } from "./penkeys.js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { applyLayout, normalizeLayout } from "./layoutrules.js";
import { attachKeybar } from "./keybar.js";
import { DEFAULT_HOME, normalizeHome } from "./homerules.js";
import { homeSettingsRows } from "./homesettings.js";
import { reminderSettingsRows } from "./remindersettings.js";
import { normalizeReminders } from "./reminderrules.js";
import { regionalSettingsRows } from "./regionalsettings.js";
import { normalizeRegional } from "./regionalrules.js";
import { setRegional } from "./regionalnow.js";
import { DEFAULT_STATS, normalizeStats, recordWriting } from "./statsrules.js";
import { statsSettingsRows } from "./statssettings.js";
import { graphSettingsRows } from "./graphsettings.js";
import { runImport } from "./importrunner.js";
import { applyAppearance, DEFAULT_APPEARANCE, followSystem, nextZoom, normalizeAppearance } from "./appearance.js";
import { writeImage } from "./richblocks.js";
import { openSettingsAt, openSettings } from "./settings.js";
import { shortcutTables } from "./shortcuts.js";
import { cleanLockAfter, lockSettingsRows, showLockScreen, watchForLock } from "./applock.js";
import { checkForUpdate, platformOf, shouldCheck, RELEASE_PAGE, SOURCE_PAGE } from "./updates.js";
import { startInstall } from "./apkinstall.js";
import { createInstallBar, isInstallBusy, paintInstallButton, setInstallState } from "./installbar.js";
import { appNotes, notesFor, renderNotes } from "./whatsnew.js";
import { cleanPagePrefs, movePages, prefsOf, rememberPage } from "./pageprefs.js";
import { backThroughLayers, closeOnBack, whenSettled } from "./backlayers.js";
import { openFolderMenu } from "./foldermenu.js";
import { addRecent, cleanFolderColours, cleanRecent, removeRecent, withFolderColour } from "./recent.js";
import { backend, BackendError } from "./backend.js";
import { composeNote, loadNote } from "./compose.js";
import { hideNoteId, newNoteId, restoreNoteId, splitFrontmatter, withNoteId } from "./blocks.js";
import { Autosave } from "./autosave.js";
import { createEditor } from "./editor.js";
import { applyFolds, foldFlags } from "./togglefold.js";
import { placeOf, scrollFor } from "./pageplace.js";
import { createPageText } from "./pagetext.js";
import { createNavHistory } from "./navhistory.js";
import { cleanKeepDays, cleanLastPage, resetSettings, KEEP_CHOICES, KEEP_DEFAULT } from "./startrules.js";
import { rewriteLinks } from "./renamelinks.js";
import { createBacklinks } from "./backlinks.js";
import { createCover } from "./cover.js";
import { readCover, withCover, withoutCover } from "./coverrules.js";
import { updateWikilinks } from "./wikilinks.js";
import { createResolver, linkNameFor } from "./wikilinkrules.js";
import { movedPages, nestSubpages, parentPage, subpageFolder } from "./subpages.js";
import { icon } from "./icons.js";
import { buildTree, renderTree } from "./sidebar.js";
import { openIconMenu } from "./iconmenu.js";
import { COLOURS, COLOUR_HEX, has, parseIcons, withIcon, withRenamed } from "./foldericons.js";
import { ORDER_PREFIX, neighbourOf, ordersOf, withOrderMoved, withPlacement, withStep, withoutOrder } from "./treeorder.js";
import { colourOfEvent, pageOfEvent, withEventColour, withEventPage } from "./eventpages.js";
import { hexOfTag, tagColours, withTagColour, withTagMoved } from "./tagcolours.js";
import { openArchive } from "./archivedialog.js";
import { openContextMenu } from "./contextmenu.js";
import { openPalette, SEARCH_LIMIT } from "./palette.js";
import { openTrash } from "./trashdialog.js";
import { openTags } from "./tagsdialog.js";
import { historyKinds, openDrawingHistory, openHistory } from "./historydialog.js";
import { createCanvasView } from "./canvasview.js";
import { createInkLayer } from "./inklayer.js";
import { createPageFind } from "./pagefind.js";
import { ANIMATION_LIMITS, FRAME_LIMITS, makeFrameId, nextFrameRect, parseCanvas, serializeCanvas } from "./canvasrules.js";
import { drawingPicture, drawingPreview, paintForPaper, repaintCanvasBlocks as repaintRegionBlocks } from "./canvasblock.js";
import { printAnimationBlocks, repaintAnimationBlocks } from "./animblock.js";
import { newAnimation, takenIds } from "./animrules.js";
import { parseFps } from "./animfence.js";
import { keepPageId } from "./historyrules.js";
import { buildTagList, favoritePaths, pageTitle } from "./tagindex.js";
import { findTags } from "./tagrules.js";
import { readArchived, readFavorite, withArchived, withFavorite } from "./propertyrules.js";
import { canMoveInto, enableTreeDrag } from "./treedrag.js";
import { choosePicture, pathForVault, storePicture } from "./images.js";
import { pairingRows, privacyRows } from "./syncpairing.js";
import { openOfflineDialog } from "./offlinedialog.js";
import { openInvitationDialog, openShareDialog } from "./sharedialog.js";
import { storageRows } from "./storagepanel.js";
import { openCaptureDialog, openPasteDialog, refusedLine } from "./capturebox.js";
import { readAsBase64 } from "./images.js";
import { withMissing } from "./offlinerules.js";
import { describeSize } from "./pdfrules.js";
import { canTellNetwork, cleanWifiOnly, watchNetwork, withWifiOnly } from "./netstate.js";
import { startSyncLine } from "./syncline.js";
import { openConflictReview } from "./conflictreview.js";
import { inkAction, pageAction, sameEntries } from "./syncrules.js";
import { askPlace, createLinkedFolder } from "./linkedfolder.js";
import { watchVault } from "./vaultwatch.js";
import { cleanTabs, closeTab, dropTabs, newTab, noTabs, remapTabs, showTab, tabAlong } from "./tabrules.js";
import { drawTabs } from "./tabs.js";
import { strings } from "./strings.js";

const SAVE_DELAY_MS = 600;
const BACKLINK_DELAY_MS = 300;
// How often the list of shares is read again for invitations and changes (one small file).
const SHARE_CHECK_MS = 4000;
// How often things shared from outside the window are looked for (a short list in Rust).
const INCOMING_CHECK_MS = 2000;
const isAndroid = /Android/i.test(navigator.userAgent);
// The Linux app's web view (WebKitGTK, never Chrome): see "own-scrollbars" in style.css.
document.documentElement.classList.toggle("own-scrollbars", /Linux/.test(navigator.userAgent) && !/Android|Chrome|Firefox/.test(navigator.userAgent));
// Whether the Android app offers an engine. Asked here so that no assistant code is loaded to
// find out.
const hasPhoneEngine = () => typeof window.ScaleNoteAssistant?.ask === "function";

const el = (id) => document.getElementById(id);


// The blocks in the text that show part of the page's drawing: canvas regions and animations.
function repaintCanvasBlocks() {
  repaintRegionBlocks();
  repaintAnimationBlocks();
}

const app = {
  // True while the app lock's screen is shown (applock.js).
  locked: false,
  // The pages seen in this run, for Back and Forward; `navigating` is true while one of them is being opened.
  nav: createNavHistory(),
  navigating: false,
  // The pages with a tab in this folder (tabrules.js), and the page that was last put on show.
  tabs: noTabs(),
  tabShown: null,
  // The calendar while it is the page on show (calendarview.js), otherwise null.
  calendar: null,
  // The page that was in split view before its Markdown or the pen over its text was opened.
  backToSplit: null,
  settings: { vaultPath: null, recentVaults: [], folderColours: {}, keepInTray: false, disclosureAccepted: false, aiEnabled: false, assistant: cleanAssistant(), ...DEFAULT_APPEARANCE, updates: true, pageViews: {}, penButton: "erase", penKeyDown: "none", penKeyUp: "none", openIn: "text", smartTyping: true, tagSuggest: false, snapShapes: true, pictureInk: false, onionSkin: false, canvasEdge: "open", showWhatsNew: true, wifiOnly: [], reopenLast: true, lastPage: null, tabs: {}, lastSeenVersion: null, downloadedInApp: "", lastUpdateCheck: 0, lastBackup: "", linkedFolder: false, linkedLast: "", dismissedUpdate: "", inboxFolder: "Inbox", quickShortcut: false, calendar: false, dailyNotes: false, templates: false, study: false, home: DEFAULT_HOME, stats: DEFAULT_STATS, graphView: false, keepDays: KEEP_DEFAULT, keepSince: 0, reminders: normalizeReminders(null) },
  entries: [],
  // Everything in the folder, and what of it belongs to the calendar and is not shown as pages.
  allEntries: [],
  calendarHidden: new Set(),
  // Pages with `archived: true` (read with the page index) and the page list without the calendar's
  // event pages but with the archived ones, which links still need to find their pages.
  archived: new Set(),
  noCalendar: [],
  // What this device keeps offline: { choices, notHere } (offlinerules.js). Empty where the
  // backend has no such list (the browser) or before the first answer.
  offline: { choices: [], notHere: [] },
  // Shares of this notes folder (sharedialog.js, 0.6.4), and invitations already asked about
  // since the app started (closed without an answer: asked again after a restart).
  shares: [],
  askedInvites: new Set(),
  // How folders look (see foldericons.js): the parsed file, read again with every page list.
  folderIcons: parseIcons(null),
  expanded: new Set(),
  selectedFolder: "",
  // The open note: path, last known version on disk, and the parts kept for saving.
  current: null,
  lastSavedText: null,
  editor: null,
  autosave: null,
  // "editor" shows blocks, "source" shows the whole note as markdown text. The choice stays
  // when another note is opened.
  // "canvas" shows the page's drawing (see the canvas section below); it is left again when another
  // page is opened, because a drawing belongs to one page.
  mode: "editor",
  canvasView: null,
  canvasSave: null,
  canvasVersion: null,
  // The ink drawn over the text (inklayer.js). It lives in the page's drawing file, so the page the
  // drawing was read for is remembered: the drawing in canvasView is the ink's only while this is
  // the open page.
  ink: null,
  inkPath: null,
  // The line ending of the note in source view; a text box always uses "\n" inside.
  lineEnding: "\n",
  // Pages opened in this session, newest first, for the search box before anything is typed.
  recent: [],
  // The "Linked from" list under the open page, and a counter that lets a slow answer for a
  // page that is no longer open be dropped.
  backlinks: null,
  cover: null,
  // The pages marked as favourites (paths), read from the page index and kept up to date when
  // the open page is marked or unmarked. A counter drops the answer of a slow, older request.
  favorites: new Set(),
  // Every tag with its pages, for the "#" suggestions. Only filled while they are switched on.
  tagList: [],
  indexRun: 0,
  backlinkRun: 0,
  backlinkTimer: 0,
  following: false,
  // Which toggles are folded, per page (path -> true or false for each toggle, top to bottom).
  // Kept only while the app is open: a page seen for the first time has every toggle folded.
  folds: new Map(),
  // Where each page was left (pageplace.js): a block and its distance from the top of the window,
  // and the cursor. Kept only while the app is open.
  places: new Map(),
  placingPage: false,
  pageInEditor: null,
  // Draws markdown as the page looks, for reading only (pagetext.js).
  pageText: null,
};

// ---------- small helpers ----------

function errorText(error) {
  const code = error instanceof BackendError ? error.code : "unknown";
  return strings.errors[code] || strings.errors.unknown;
}

function logProblem(what, error) {
  const code = error instanceof BackendError ? error.code : "unexpected";
  backend.log("warn", `${what}: ${code}`);
}

// The log says why an update check failed ("update list answered 403", "update list too large",
// "Failed to fetch"). Those messages come from this app or the browser and hold no page text.
function logUpdateProblem(error) {
  const why = error instanceof BackendError ? error.code : String(error?.message || "unexpected").slice(0, 120);
  backend.log("warn", `ui: update check failed: ${why}`);
}

function showBanner(text) {
  el("bannerText").textContent = text;
  el("banner").hidden = false;
}

function hideBanner() {
  el("banner").hidden = true;
}

let toastTimer = null;
// A short message that goes away by itself (for example "Block link copied").
function showToast(text) {
  el("toast").textContent = text;
  el("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el("toast").hidden = true), 3500);
}

function setStatus(kind) {
  const labels = {
    saved: strings.editor.saved,
    saving: strings.editor.saving,
    unsaved: strings.editor.unsaved,
    failed: strings.messages.saveFailed,
  };
  el("status").textContent = labels[kind] || "";
  el("status").dataset.state = kind;
}

function noteTitle(path) {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

function parentOf(path) {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

// ---------- settings ----------

// Hands the date and time settings to the screens that show dates (and the week start to the calendar rules).
function applyRegional() {
  setRegional(app.settings.regional);
  if (app.calendar) void app.calendar.reload?.();
}

async function loadSettings() {
  try {
    const raw = await backend.getSettings();
    const parsed = raw ? JSON.parse(raw) : {};
    app.settings = {
      vaultPath: typeof parsed.vaultPath === "string" ? parsed.vaultPath : null,
      recentVaults: cleanRecent(parsed.recentVaults),
      folderColours: cleanFolderColours(parsed.folderColours, COLOURS),
      // Minutes away before the app lock closes again (only used when a lock is set).
      lockAfter: cleanLockAfter(parsed.lockAfter),
      // Off unless turned on. Computers only; Android never reads it.
      keepInTray: parsed.keepInTray === true && !isAndroid,
      disclosureAccepted: parsed.disclosureAccepted === true,
      ...normalizeAppearance(parsed),
      // One switch for both looking for updates and installing them. On unless turned off.
      updates: parsed.updates !== false,
      // The "Linked from" list under pages. On unless turned off.
      pageViews: cleanPagePrefs(parsed.pageViews),
      // Covers are off until turned on.
      // What the side button of a pen does on the canvas.
      penButton: PEN_BUTTONS.includes(parsed.penButton) ? parsed.penButton : "erase",
      // What a pen button that sends Page Down or Page Up does while drawing (penkeys.js). Off.
      penKeyDown: cleanPenKey(parsed.penKeyDown),
      penKeyUp: cleanPenKey(parsed.penKeyUp),
      // The view a page opens in: its text, its drawing, or both side by side.
      openIn: OPEN_IN.includes(parsed.openIn) ? parsed.openIn : "text",
      // Arrows as they are typed (smarttyping.js). On unless turned off.
      smartTyping: parsed.smartTyping !== false,
      // The tabs of each folder.
      tabs: Object.fromEntries(Object.entries(parsed.tabs && typeof parsed.tabs === "object" ? parsed.tabs : {}).slice(0, 20).map(([vault, tabs]) => [vault, cleanTabs(tabs)])),
      // The calendar, daily notes and templates. Each off unless turned on.
      calendar: parsed.calendar === true,
      dailyNotes: parsed.dailyNotes === true,
      templates: parsed.templates === true,
      study: parsed.study === true,
      // The home screen, shown when no page is open. Off until turned on.
      home: normalizeHome(parsed.home),
      // Date format, clock, first day of the week, week numbers.
      regional: normalizeRegional(parsed.regional),
      reminders: normalizeReminders(parsed.reminders),
      // Statistics: nothing is counted until turned on.
      stats: normalizeStats(parsed.stats),
      // The graph view: off until turned on.
      graphView: parsed.graphView === true,
      // Shapes snap to a grid unless turned off.
      snapShapes: parsed.snapShapes !== false,
      // Ink on a picture keeps the colours of a light page in a dark theme. Off unless turned on.
      pictureInk: parsed.pictureInk === true,
      // Suggest tags that already exist while typing "#". Off unless turned on.
      tagSuggest: parsed.tagSuggest === true,
      onionSkin: parsed.onionSkin === true,
      canvasEdge: CANVAS_EDGES.includes(parsed.canvasEdge) ? parsed.canvasEdge : "open",
      // How long old versions, deleted items and unused pictures stay (see cleanUpOld).
      keepDays: cleanKeepDays(parsed.keepDays),
      keepSince: Number.isFinite(parsed.keepSince) && parsed.keepSince > 0 ? parsed.keepSince : 0,
      // The notes box after an update is shown unless turned off.
      showWhatsNew: parsed.showWhatsNew !== false,
      // The AppImage asks once whether it should be in the app menu.
      appMenuAsked: parsed.appMenuAsked === true,
      lastSeenVersion: typeof parsed.lastSeenVersion === "string" ? parsed.lastSeenVersion.slice(0, 20) : null,
      downloadedInApp: typeof parsed.downloadedInApp === "string" ? parsed.downloadedInApp.slice(0, 20) : "",
      lastUpdateCheck: Number.isFinite(parsed.lastUpdateCheck) ? parsed.lastUpdateCheck : 0,
      lastBackup: typeof parsed.lastBackup === "string" ? parsed.lastBackup.slice(0, 20) : "",
      linkedFolder: parsed.linkedFolder === true,
      linkedLast: typeof parsed.linkedLast === "string" && !Number.isNaN(Date.parse(parsed.linkedLast)) ? parsed.linkedLast.slice(0, 30) : "",
      dismissedUpdate: typeof parsed.dismissedUpdate === "string" ? parsed.dismissedUpdate.slice(0, 20) : "",
      // Start on the page that was open last (on unless turned off), and which page that was.
      reopenLast: parsed.reopenLast !== false,
      lastPage: cleanLastPage(parsed.lastPage),
      // Devices that sync only on Wi-Fi (their ids).
      wifiOnly: cleanWifiOnly(parsed.wifiOnly),
      // Where shared things go (0.6.6), and the global shortcut (computers only, off by default).
      inboxFolder: cleanInboxFolder(parsed.inboxFolder),
      quickShortcut: parsed.quickShortcut === true && !isAndroid,
      // The assistant is off unless it is switched on in Settings (computers only).
      // On Android only the app has an engine; a browser there does not.
      aiEnabled: parsed.aiEnabled === true && (!isAndroid || hasPhoneEngine()),
      assistant: cleanAssistant(parsed.assistant),
    };
  } catch (error) {
    logProblem("settings unreadable", error);
  }
}

// ---------- the assistant (ai/panel.js) ----------

// Which model was chosen and what was asked of it, checked like every other setting.
function cleanAssistant(value) {
  const need = value?.need || {};
  return {
    model: typeof value?.model === "string" ? value.model.slice(0, 40) : "",
    // The tutor and its memory are off until switched on in the assistant's panel.
    tutor: value?.tutor === true,
    memory: value?.memory === true,
    need: { language: ["both", "en", "nl"].includes(need.language) ? need.language : "both", vision: need.vision === true, think: need.think === true },
  };
}

let assistantLoading = null;

// Loads the assistant when it is switched on and takes it away when it is switched off. Its
// code is a separate file that is not even read while it is off.
async function syncAssistant() {
  if (!app.settings.aiEnabled) {
    app.assistant?.destroy();
    app.assistant = null;
    return;
  }
  if (app.assistant || assistantLoading) return;
  assistantLoading = import("./ai/panel.js");
  try {
    const { createAssistant } = await assistantLoading;
    // It may have been switched off again while the file was read.
    if (app.settings.aiEnabled && !app.assistant) {
      app.assistant = createAssistant({
        settings: () => app.settings,
        save: saveSettings,
        page: openPageForAssistant,
        flush: async () => {
          if (app.autosave) await app.autosave.flush();
          if (app.canvasSave) await app.canvasSave.flush();
        },
        attachment: (address) => backend.readAttachment(pathForVault(address)),
        slideText: (address) => backend.readPageText(pathForVault(address)),
        reload: reloadOpenPage,
        changed: async () => {
          await refreshTree();
          await reloadOpenPage();
        },
        pickFile: () => backend.pickAssistantFile(),
        chooseModel: () => {
          openSettingsAt("assistant");
          el("openSettings").click();
        },
      });
    }
  } catch (error) {
    logProblem("assistant not loaded", error);
  } finally {
    assistantLoading = null;
  }
}

// The open page as it is now, including what was typed a moment ago.
function openPageForAssistant() {
  if (!app.current) return null;
  return { path: app.current.path, title: noteTitle(app.current.path), markdown: app.lastSavedText || "" };
}

function assistantSettingsRows() {
  if (isAndroid && !hasPhoneEngine()) return [];
  const s = strings.assistant;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "aiEnabled";
  box.checked = app.settings.aiEnabled;
  // The list of models is there only while the assistant is on.
  const holder = document.createElement("div");
  const showModels = () => {
    holder.replaceChildren();
    if (!app.settings.aiEnabled || !app.assistant) return;
    const models = document.createElement("div");
    models.className = "ai-choose";
    models.id = "aiModels";
    holder.append(models);
    void app.assistant.mountModels(models);
  };
  box.addEventListener("change", async () => {
    app.settings.aiEnabled = box.checked;
    await saveSettings();
    await syncAssistant();
    showModels();
  });
  showModels();
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.setting, "setting-label"), box);
  return [row, textElement("p", isAndroid ? s.settingHintPhone : s.settingHint, "setting-hint"), textElement("p", s.disclaimer, "setting-hint"), holder];
}

// ---------- sync on Wi-Fi only ----------

// The list is kept in the settings. The sync service forgets it when the app closes, so it is
// sent again when a folder opens (see sendWifiOnly).
async function changeWifiOnly(id, on) {
  await backend.syncSetWifiOnly(id, on);
  app.settings.wifiOnly = withWifiOnly(app.settings.wifiOnly, id, on);
  await saveSettings();
}

async function sendWifiOnly() {
  for (const id of app.settings.wifiOnly) {
    try {
      await backend.syncSetWifiOnly(id, true);
    } catch (error) {
      logProblem("restoring Wi-Fi only failed", error);
    }
  }
}

// ---------- updates ----------

const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
const RELEASE_NOTES = typeof __RELEASE_NOTES__ === "string" ? __RELEASE_NOTES__ : "";
let offered = null; // the newer release the notice is about
// How this computer copy was installed ("msi", "deb", …), when it can update itself; null otherwise.
let selfUpdateKind = null;

// What the download button says: "Update" when the app installs it itself, like other desktop apps.
function downloadLabel(release, plain, openPage) {
  if (selfUpdateKind) return strings.update.updateNow;
  return release.downloadUrl ? plain : openPage;
}

async function learnSelfUpdate() {
  if (isAndroid) return;
  try {
    selfUpdateKind = await backend.installKind();
  } catch (error) {
    logProblem("could not ask how the app was installed", error);
  }
}

function fill(text, values) {
  return text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
}

/**
 * Shows release notes, only the lines for this system (Android is not told about a Linux fix).
 * `full` shows the full notes, as on GitHub; otherwise the short list with a button to the
 * full notes on `page`. A phone always gets the short list.
 */
function showNotes(title, notes, { full = false, page = RELEASE_PAGE } = {}) {
  const dialog = el("whatsnew");
  dialog.replaceChildren(textElement("h2", title));
  const body = document.createElement("div");
  body.className = "notes";
  const platform = platformOf(navigator.userAgent);
  const short = !full || isAndroid;
  renderNotes(body, notesFor(appNotes(notes, short ? "short" : "full"), platform));
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  if (short) {
    const more = buttonElement(strings.update.fullNotes, () => openUrlOrWarn(page));
    more.id = "whatsNewFull";
    actions.append(more);
  }
  actions.append(buttonElement(strings.update.close, () => dialog.close(), true));
  dialog.append(body, actions);
  if (!dialog.open) dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", resolve, { once: true }));
}

function showUpdateNotice(release) {
  offered = release;
  el("updateText").textContent = fill(strings.update.available, { version: release.version });
  el("updateDownload").textContent = downloadLabel(release, strings.update.download, strings.update.openPage);
  el("updateNotice").hidden = false;
}

async function runUpdateCheck() {
  const { release } = await checkForUpdate({ current: APP_VERSION, platform: platformOf(navigator.userAgent) });
  app.settings.lastUpdateCheck = Date.now();
  await saveSettings();
  return release;
}

async function checkQuietly() {
  if (!shouldCheck({ enabled: app.settings.updates, lastCheck: app.settings.lastUpdateCheck })) return;
  try {
    const release = await runUpdateCheck();
    if (release && release.version !== app.settings.dismissedUpdate) showUpdateNotice(release);
  } catch (error) {
    // Offline or GitHub unreachable is normal; it is logged and nothing is shown.
    logUpdateProblem(error);
  }
}

// ---------- covers ----------

// Draws the cover of the open page, or nothing when it has none.
function drawCover() {
  if (!app.cover) return;
  if (!app.current) return app.cover.hide();
  app.cover.show(readCover(app.current.parts.front));
}

const currentCover = () => (app.current ? readCover(app.current.parts.front) : null);

// ---------- what each page remembers on this device (pageprefs.js) ----------

// The view and "Linked from" of a page: as it was left, or Settings' "Open pages in" and off.
const pagePrefs = (path) => prefsOf(app.settings.pageViews, path, { view: app.settings.openIn, linkedFrom: false });

function rememberForPage(path, patch) {
  app.settings.pageViews = rememberPage(app.settings.pageViews, path, patch);
  saveSettings();
}

// After a view was chosen by hand (the View menu or its shortcuts), the page remembers it.
async function chooseView(run) {
  app.backToSplit = null;
  await run();
  if (app.current) rememberForPage(app.current.path, { view: app.mode === "canvas" || app.mode === "split" ? app.mode : "text" });
}

function setLinkedFrom(path, on) {
  rememberForPage(path, { linkedFrom: on });
  if (app.current && app.current.path === path) loadBacklinks(path);
}

// Writes a new properties block into the open page and saves it like any other change.
function applyCoverFront(front) {
  if (front === null) {
    showToast(strings.cover.cannotChange);
    return false;
  }
  app.current.parts.front = front;
  app.autosave.touch();
  drawCover();
  return true;
}

async function chooseCover() {
  const open = app.current;
  if (!open) return;
  try {
    const file = await choosePicture();
    if (!file) return;
    const path = await storePicture(file);
    if (app.current !== open) return; // another page was opened while the picture was being chosen
    applyCoverFront(withCover(open.parts.front, path));
  } catch (error) {
    logProblem("cover failed", error);
    const code = error && error.code === "too_large" ? "too_large_picture" : error && error.code;
    showBanner(strings.errors[code] || strings.cover.failed);
  }
}

function removeCover() {
  if (app.current) applyCoverFront(withoutCover(app.current.parts.front));
}


const PEN_BUTTONS = ["erase", "select", "none"];
const CANVAS_EDGES = ["open", "topLeft"];
const OPEN_IN = ["text", "canvas", "split"];

function canvasSettingsRows() {
  const s = strings.settings;
  const choice = document.createElement("select");
  for (const value of PEN_BUTTONS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = s.penButtonOptions[value];
    choice.append(option);
  }
  choice.value = app.settings.penButton;
  choice.setAttribute("aria-label", s.penButton);
  choice.addEventListener("change", () => {
    app.settings.penButton = PEN_BUTTONS.includes(choice.value) ? choice.value : "erase";
    saveSettings();
  });
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.penButton, "setting-label"), choice);
  const open = document.createElement("select");
  for (const value of OPEN_IN) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = s.openInOptions[value];
    open.append(option);
  }
  open.value = app.settings.openIn;
  open.setAttribute("aria-label", s.openIn);
  open.addEventListener("change", () => {
    app.settings.openIn = OPEN_IN.includes(open.value) ? open.value : "text";
    saveSettings();
  });
  const openRow = document.createElement("label");
  openRow.className = "setting-row";
  openRow.append(textElement("span", s.openIn, "setting-label"), open);
  const snap = document.createElement("input");
  snap.type = "checkbox";
  snap.checked = app.settings.snapShapes;
  snap.addEventListener("change", () => {
    app.settings.snapShapes = snap.checked;
    saveSettings();
  });
  const snapRow = document.createElement("label");
  snapRow.className = "setting-row";
  snapRow.append(textElement("span", s.snapShapes, "setting-label"), snap);
  const pictureInk = document.createElement("input");
  pictureInk.type = "checkbox";
  pictureInk.id = "pictureInk";
  pictureInk.checked = app.settings.pictureInk;
  pictureInk.addEventListener("change", () => {
    app.settings.pictureInk = pictureInk.checked;
    saveSettings();
    if (app.ink) app.ink.refresh();
  });
  const pictureInkRow = document.createElement("label");
  pictureInkRow.className = "setting-row";
  pictureInkRow.append(textElement("span", s.pictureInk, "setting-label"), pictureInk);
  // Where the sheet ends: open on every side, or an edge at the top and left like a page.
  const edge = document.createElement("select");
  edge.id = "canvasEdge";
  for (const value of CANVAS_EDGES) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = s.canvasEdgeOptions[value];
    edge.append(option);
  }
  edge.value = app.settings.canvasEdge;
  edge.setAttribute("aria-label", s.canvasEdge);
  edge.addEventListener("change", () => {
    app.settings.canvasEdge = CANVAS_EDGES.includes(edge.value) ? edge.value : "open";
    saveSettings();
    if (app.canvasView) app.canvasView.redraw();
  });
  const edgeRow = document.createElement("label");
  edgeRow.className = "setting-row";
  edgeRow.append(textElement("span", s.canvasEdge, "setting-label"), edge);
  const keyRows = Object.entries(PEN_KEY_SETTINGS).map(([key, name]) => {
    const pick = document.createElement("select");
    pick.id = name;
    for (const value of PEN_KEY_ACTIONS) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = s.penKeyOptions[value];
      pick.append(option);
    }
    pick.value = app.settings[name];
    pick.setAttribute("aria-label", s.penKeyLabels[key]);
    pick.addEventListener("change", () => {
      app.settings[name] = cleanPenKey(pick.value);
      saveSettings();
    });
    const keyRow = document.createElement("label");
    keyRow.className = "setting-row";
    keyRow.append(textElement("span", s.penKeyLabels[key], "setting-label"), pick);
    return keyRow;
  });
  return [openRow, row, ...keyRows, textElement("p", s.penKeyHint, "setting-hint"), snapRow, textElement("p", s.snapShapesHint, "setting-hint"), pictureInkRow, textElement("p", s.pictureInkHint, "setting-hint"), edgeRow];
}


// How typing works, shown with the look settings.
function writingRows() {
  const s = strings.settings;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "smartTyping";
  box.checked = app.settings.smartTyping;
  box.addEventListener("change", () => {
    app.settings.smartTyping = box.checked;
    saveSettings();
  });
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.smartTyping, "setting-label"), box);

  // Suggests tags that exist while typing "#". Off: nothing is read for it. Turning it on reads
  // the tags of the pages once; they are kept in memory only.
  const suggest = document.createElement("input");
  suggest.type = "checkbox";
  suggest.id = "tagSuggest";
  suggest.checked = app.settings.tagSuggest;
  suggest.addEventListener("change", () => {
    app.settings.tagSuggest = suggest.checked;
    saveSettings();
    if (suggest.checked) void refreshIndex();
    else app.tagList = [];
  });
  const suggestRow = document.createElement("label");
  suggestRow.className = "setting-row";
  suggestRow.append(textElement("span", s.tagSuggest, "setting-label"), suggest);

  // The three extra tools: each adds its own button at the bottom of the page list.
  const optional = [["calendar", "calendarOn", strings.calendar.setting], ["dailyNotes", "dailyOn", strings.daily.setting], ["templates", "templatesOn", strings.templates.setting], ["study", "studyOn", strings.study.setting]];
  const rows = optional.map(([key, id, label]) => {
    const check = document.createElement("input");
    check.type = "checkbox";
    check.id = id;
    check.checked = app.settings[key];
    check.addEventListener("change", () => {
      app.settings[key] = check.checked;
      paintToolButtons();
      saveSettings();
      if (key === "calendar") {
          void refreshTree();
          if (!app.settings.calendar) void closeTabOf(CALENDAR_TAB);
          void refreshReminders();
        }
    });
    const line = document.createElement("label");
    line.className = "setting-row";
    line.append(textElement("span", label, "setting-label"), check);
    return line;
  });
  const homeRows = homeSettingsRows(
    () => app.settings.home,
    (next) => {
      app.settings.home = normalizeHome(next);
      saveSettings();
      paintToolButtons();
      if (!app.current && !app.calendar) void showHomeOrEmpty();
    },
  );
  const statsRows = statsSettingsRows(
    () => app.settings.stats,
    (next) => {
      app.settings.stats = normalizeStats(next);
      saveSettings();
    },
    () => void openStatsDialog(),
  );
  const graphRows = graphSettingsRows(
    () => app.settings.graphView,
    (on) => {
      app.settings.graphView = on === true;
      saveSettings();
    },
    () => {
      // Settings makes way for the graph, so the pages behind it can be opened from it.
      if (el("settings").open) el("settings").close();
      void openGraphDialog();
    },
  );
  const regionalRows = regionalSettingsRows(
    () => app.settings.regional,
    (next) => {
      app.settings.regional = normalizeRegional(next);
      applyRegional();
      saveSettings();
    },
  );
  const reminderRows = reminderSettingsRows(
    () => app.settings.reminders,
    (next) => {
      app.settings.reminders = normalizeReminders(next);
      saveSettings();
      void refreshReminders();
    },
    async () => {
      try {
        return (await backend.remindersPermission()) === "granted";
      } catch (error) {
        logProblem("the permission for reminders could not be asked for", error instanceof BackendError ? error.code : error);
        return false;
      }
    },
  );
  return [row, suggestRow, ...rows, homeRows, statsRows, graphRows, regionalRows, reminderRows];
}

function updateSettingsRows() {
  const s = strings.settings;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = app.settings.updates;
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.updates, "setting-label"), box);
  const result = textElement("p", "", "setting-hint");
  // The banner is behind this box, so a newer version gets its buttons here as well.
  const actions = document.createElement("div");
  actions.className = "setting-actions";
  const showRelease = (release) => {
    actions.replaceChildren();
    if (!release) return;
    const download = buttonElement(downloadLabel(release, s.downloadNow, s.openPage), openDownload, true);
    paintInstallButton(download);
    actions.append(download);
    if (release.downloadUrl && !selfUpdateKind) {
      actions.append(buttonElement(s.openPage, () => openUrlOrWarn(release.url)));
    }
  };
  const check = buttonElement(s.checkNow, async () => {
    result.textContent = s.checking;
    showRelease(null);
    try {
      const release = await runUpdateCheck();
      result.textContent = release ? fill(s.newVersion, { version: release.version }) : s.upToDate;
      if (release) showUpdateNotice(release);
      showRelease(release);
    } catch (error) {
      logUpdateProblem(error);
      result.textContent = s.checkFailed;
    }
  });
  box.addEventListener("change", () => {
    app.settings.updates = box.checked;
    saveSettings();
  });
  const notes = document.createElement("input");
  notes.type = "checkbox";
  notes.checked = app.settings.showWhatsNew;
  notes.addEventListener("change", () => {
    app.settings.showWhatsNew = notes.checked;
    saveSettings();
  });
  const notesRow = document.createElement("label");
  notesRow.className = "setting-row";
  notesRow.append(textElement("span", s.showWhatsNew, "setting-label"), notes);
  return [row, notesRow, check, result, actions, createInstallBar()];
}

// Import from other apps (0.8.8). The box and the importers are loaded only when it is opened.
async function openImportDialog() {
  try {
    if (el("settings").open) el("settings").close();
    const { openImport } = await import("./importbox.js");
    openImport(el("importBox"), {
      run: (plan, rootName, progress, stopped) => runImport(plan, backend, { rootName, progress, stopped }),
      done: () => void refreshTree(),
    });
  } catch (error) {
    logProblem("import box failed", error);
    showToast(strings.import.errors.failed);
  }
}

function importRows() {
  const s = strings.settings.import;
  return [textElement("h3", s.heading, "setting-heading"), textElement("p", s.hint, "setting-hint"), buttonElement(s.button, () => void openImportDialog())];
}

// The converted copy for Obsidian (see DECISIONS.md). Not offered on Android: the notes live in
// the app's private storage there, so another app could not open a copy made beside them.
function obsidianRows() {
  if (isAndroid) return [];
  const s = strings.settings;
  const result = textElement("p", "", "setting-hint");
  const make = buttonElement(s.obsidianButton, async () => {
    make.disabled = true;
    result.textContent = s.obsidianWorking;
    try {
      const report = await backend.exportObsidianCopy();
      result.textContent = fill(s.obsidianDone, report) + (report.skipped ? fill(s.obsidianSkipped, report) : "");
    } catch (error) {
      logProblem("obsidian copy failed", error);
      result.textContent = errorText(error);
    } finally {
      make.disabled = false;
    }
  });
  return [textElement("h3", s.obsidianHeading, "setting-heading"), textElement("p", s.obsidianHint, "setting-hint"), make, result];
}

// Android's backup (1.0.6): one .zip that the person keeps outside the app, because removing the app
// removes the notes. The native side only copies the file (BackupBridge in patch-android.mjs).
function androidBackupRows() {
  const s = strings.settings;
  const bridge = window.ScaleNoteBackup;
  if (!bridge) return [];
  const result = textElement("p", "", "setting-hint");
  const last = textElement("p", "", "setting-hint");
  last.id = "backupLast";
  const showLast = () => (last.textContent = app.settings.lastBackup ? fill(s.backupLast, { when: app.settings.lastBackup }) : s.backupNone);
  showLast();
  const choose = (start) =>
    new Promise((done) => {
      window.__scalenoteBackup = done;
      start();
    });
  const buttons = [];
  const job = (working, failed, work) => async () => {
    buttons.forEach((b) => (b.disabled = true));
    result.textContent = working;
    try {
      if (app.autosave) await app.autosave.flush();
      if (app.canvasSave) await app.canvasSave.flush();
      result.textContent = await work();
    } catch (error) {
      logProblem("backup file failed", error);
      result.textContent = error instanceof BackendError && error.code === "unsupported_type" ? s.backupWrongFile : failed;
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  const stamp = () => new Date().toISOString().slice(0, 16).replace("T", " ");
  const make = buttonElement(s.backupSaveFile, job(s.backupWorking, s.backupFileFailed, async () => {
    const report = await backend.backupZipMake();
    const status = await choose(() => bridge.save(`ScaleNote ${stamp().replace(":", "-")}`));
    if (status === "cancelled") return "";
    if (status !== "saved") return s.backupFileFailed;
    app.settings.lastBackup = stamp();
    await saveSettings();
    showLast();
    return fill(s.backupFileSaved, report) + (report.skipped ? fill(s.backupSkipped, report) : "");
  }));
  make.id = "backupSaveFile";
  const open = buttonElement(s.backupOpenFile, job(s.backupRestoring, s.backupRestoreFailed, async () => {
    const status = await choose(() => bridge.open());
    if (status === "cancelled") return "";
    if (status !== "opened") return s.backupRestoreFailed;
    const report = await backend.backupZipRestore();
    await refreshTree();
    await reloadOpenPage();
    return fill(s.backupRestoreDone, report) + (report.skipped ? fill(s.backupRestoreSkipped, report) : "");
  }));
  open.id = "backupOpenFile";
  buttons.push(make, open);
  return [textElement("h3", s.backupHeading, "setting-heading"), textElement("p", s.backupFileHint, "setting-hint"), make, last, open, result];
}

// Backups of the whole vault as a folder beside it. On Android it is a file instead (above).
// Restoring takes two presses and never deletes (see core/src/backup.rs).
// Settings, Files: what this device keeps of the whole notes folder.
function offlineSettingsRows() {
  const t = strings.offline;
  const button = buttonElement(t.settingsButton, () => {
    el("settings").close();
    chooseOffline("", "");
  });
  button.id = "offlineWhole";
  const row = document.createElement("div");
  row.className = "setting-row";
  row.append(textElement("span", t.settingsLabel, "setting-label"), button);
  return [row, textElement("p", t.settingsHint, "setting-hint")];
}

function backupRows() {
  if (isAndroid) return androidBackupRows();
  const s = strings.settings;
  const result = textElement("p", "", "setting-hint");
  const last = textElement("p", "", "setting-hint");
  last.id = "backupLast";
  const list = document.createElement("ul");
  list.id = "backupList";
  list.className = "backup-list";
  const heading = textElement("h3", s.backupListHeading, "setting-subheading");

  const paint = (backups) => {
    last.textContent = backups.length ? fill(s.backupLast, { when: backups[0].when }) : s.backupNone;
    heading.hidden = !backups.length;
    list.replaceChildren(...backups.map(restoreRow));
  };
  const refresh = async () => {
    try {
      paint(await backend.backupList());
    } catch (error) {
      logProblem("backup list failed", error);
      last.textContent = errorText(error);
    }
  };
  const restoreRow = (backup) => {
    const item = document.createElement("li");
    item.className = "setting-row";
    const button = buttonElement(s.backupRestore, async () => {
      if (!button.dataset.armed) {
        button.dataset.armed = "1";
        button.textContent = s.backupRestoreAsk;
        setTimeout(() => {
          delete button.dataset.armed;
          button.textContent = s.backupRestore;
        }, 5000);
        return;
      }
      delete button.dataset.armed;
      button.textContent = s.backupRestore;
      button.disabled = true;
      try {
        const report = await backend.backupRestore(backup.name);
        result.textContent = fill(s.backupRestoreDone, report) + (report.skipped ? fill(s.backupRestoreSkipped, report) : "");
      } catch (error) {
        logProblem("backup restore failed", error);
        result.textContent = errorText(error);
      } finally {
        button.disabled = false;
      }
    });
    item.append(textElement("span", backup.when, "setting-label"), button);
    return item;
  };
  const make = buttonElement(s.backupButton, async () => {
    make.disabled = true;
    result.textContent = s.backupWorking;
    try {
      const report = await backend.backupMake();
      result.textContent = fill(s.backupDone, report) + (report.skipped ? fill(s.backupSkipped, report) : "");
      await refresh();
    } catch (error) {
      logProblem("backup failed", error);
      result.textContent = errorText(error);
    } finally {
      make.disabled = false;
    }
  });
  make.id = "backupMake";
  refresh();
  return [textElement("h3", s.backupHeading, "setting-heading"), textElement("p", s.backupHint, "setting-hint"), make, last, result, heading, list];
}

// History keeps old text, including text deleted since, so there is a way to wipe it. Two clicks,
// because it cannot be undone.
// The Sync tab: this device's name and the on/off switch. Both are kept by the Rust side outside
// the vault. Each change is saved at once and the screen shows what was actually saved (the name
// is cleaned there), so the person always sees the result. Nothing is sent over a network yet.
// The "This device" tab: what is about this device alone and not about the notes.
// The Shortcuts tab: every shortcut, and a button that prints them on one sheet.
function shortcutRows() {
  const t = strings.shortcuts;
  const print = buttonElement(t.print, printShortcuts);
  print.id = "printShortcuts";
  return [textElement("p", t.hint, "setting-hint"), ...shortcutTables(), print];
}

// Printing the list: a copy of it is put straight in the page with a class that the print
// style sheet (style.css) shows on its own; it is taken away again after the print window.
function printShortcuts() {
  el("printSheet")?.remove();
  const sheet = document.createElement("div");
  sheet.id = "printSheet";
  sheet.append(textElement("h1", strings.shortcuts.sheetTitle), ...shortcutTables());
  document.body.append(sheet);
  document.body.classList.add("print-sheet");
  const done = () => {
    document.body.classList.remove("print-sheet");
    sheet.remove();
  };
  window.addEventListener("afterprint", done, { once: true });
  window.print();
}

// The About tab: which version this is, when it was built, its notes and how it is made.
const BUILD_DATE = typeof __BUILD_DATE__ === "string" ? __BUILD_DATE__ : "";
function aboutRows() {
  const t = strings.about;
  const version = textElement("p", fill(t.version, { version: APP_VERSION }), "about-version");
  version.id = "aboutVersion";
  const rows = [version];
  if (BUILD_DATE) rows.push(textElement("p", fill(t.built, { date: BUILD_DATE }), "setting-hint"));
  const notes = buttonElement(t.whatsNew, () => showNotes(fill(t.whatsNewTitle, { version: APP_VERSION }), RELEASE_NOTES, { page: releasePageOf(APP_VERSION) }));
  notes.id = "aboutWhatsNew";
  const all = buttonElement(t.allChanges, () => openUrlOrWarn(RELEASE_PAGE));
  all.id = "aboutAllChanges";
  // The answer shows on the button itself for a moment: a toast would sit behind Settings.
  let copyReset = 0;
  const copyLog = buttonElement(t.copyLog, async () => {
    let done = false;
    try {
      await navigator.clipboard.writeText(await backend.logTail());
      done = true;
    } catch (error) {
      logProblem("log copy failed", error);
    }
    copyLog.textContent = done ? t.logCopied : t.logCopyFailed;
    clearTimeout(copyReset);
    copyReset = setTimeout(() => {
      copyLog.textContent = t.copyLog;
    }, 2000);
  });
  copyLog.id = "aboutCopyLog";
  rows.push(notes, all, textElement("p", t.allChangesHint, "setting-hint"), copyLog, textElement("p", t.copyLogHint, "setting-hint"), textElement("h3", t.howMade, "setting-heading"));
  for (const point of strings.disclosure.points) rows.push(textElement("p", point, "setting-hint"));
  // The licence's "Appropriate Legal Notices": the licence, no warranty, who started ScaleNote
  // (an additional term in NOTICE.md), and where the source is, which the AGPL asks a program
  // used over a network (the home server) to offer.
  const licence = buttonElement(t.licenceButton, () => openUrlOrWarn(SOURCE_PAGE));
  licence.id = "aboutLicence";
  rows.push(textElement("h3", t.licenceHeading, "setting-heading"), textElement("p", t.licence, "setting-hint"), textElement("p", t.origin, "setting-hint"), licence, textElement("p", t.licenceHint, "setting-hint"));
  return rows;
}

// Ctrl P prints the open page (or saves it as PDF from the print window). The app's window does
// not do this by itself, so the Shortcuts list promised something that did nothing until 0.5.8.
function printShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "p" || event.isComposing) return;
  if (document.querySelector("dialog[open]") || !app.current) return;
  event.preventDefault();
  void printCurrentPage();
}

// Ctrl / opens Settings on the Shortcuts tab.
function shortcutsShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key !== "/" || event.isComposing) return;
  if (document.querySelector("dialog[open]")) return;
  event.preventDefault();
  openSettingsAt("shortcuts");
  el("openSettings").click();
}

// ---------- app lock (applock.js) ----------

async function unlockAtStart() {
  let status = null;
  try {
    status = await backend.lockStatus();
  } catch (error) {
    logProblem("lock status unreadable", error);
  }
  if (status && status.locked) await showLocked(status);
  watchForLock({
    minutes: () => app.settings.lockAfter,
    // The open page is saved before the lock closes, so nothing typed waits behind it.
    beforeLock: async () => {
      if (app.autosave) await app.autosave.flush();
    },
    onLocked: showLocked,
  });
}

async function showLocked(status) {
  app.locked = true;
  app.assistant?.reset();
  await showLockScreen(status);
  app.locked = false;
  void refreshReminders();
}

// The tray and the login list. Both are off until turned on. The tray switch is kept in the
// settings and applied again at every start; the login switch is only the computer's own list,
// so what is shown is always what that list says.
function trayRows() {
  const s = strings.settings;
  const status = textElement("p", "", "setting-hint");
  const tray = document.createElement("input");
  tray.type = "checkbox";
  tray.id = "keepInTray";
  tray.checked = app.settings.keepInTray;
  tray.addEventListener("change", async () => {
    const wanted = tray.checked;
    status.textContent = "";
    try {
      await applyTray(wanted);
      app.settings.keepInTray = wanted;
      await saveSettings();
    } catch (error) {
      logProblem("tray change failed", error);
      tray.checked = app.settings.keepInTray;
      status.textContent = s.trayFailed;
    }
  });
  const login = document.createElement("input");
  login.type = "checkbox";
  login.id = "openAtLogin";
  login.disabled = true;
  login.addEventListener("change", async () => {
    login.disabled = true;
    status.textContent = "";
    try {
      login.checked = await backend.autostartSet(login.checked);
    } catch (error) {
      logProblem("login list change failed", error);
      login.checked = !login.checked;
      status.textContent = s.loginFailed;
    } finally {
      login.disabled = false;
    }
  });
  // Shows what the computer's list says. If it cannot be read the switch stays off and unusable.
  backend.autostartGet().then((on) => {
    login.checked = on === true;
    login.disabled = false;
  }).catch((error) => logProblem("login list unreadable", error));
  // Only an AppImage needs this switch: an installed copy is in the menu already.
  const menu = document.createElement("input");
  menu.type = "checkbox";
  menu.id = "inAppMenu";
  const menuRow = document.createElement("label");
  menuRow.className = "setting-row";
  menuRow.append(textElement("span", s.appMenu, "setting-label"), menu);
  const menuHint = textElement("p", s.appMenuHint, "setting-hint");
  menuRow.hidden = menuHint.hidden = true;
  backend.appMenuStatus().then((state) => {
    menu.checked = state === "on";
    menuRow.hidden = menuHint.hidden = state !== "on" && state !== "off";
  }).catch((error) => logProblem("app menu unreadable", error));
  menu.addEventListener("change", async () => {
    menu.disabled = true;
    status.textContent = "";
    try {
      menu.checked = (await backend.appMenuSet(menu.checked)) === "on";
    } catch (error) {
      logProblem("app menu change failed", error);
      menu.checked = !menu.checked;
      status.textContent = s.appMenuFailed;
    } finally {
      menu.disabled = false;
    }
  });
  const trayRow = document.createElement("label");
  trayRow.className = "setting-row";
  trayRow.append(textElement("span", s.keepInTray, "setting-label"), tray);
  const loginRow = document.createElement("label");
  loginRow.className = "setting-row";
  loginRow.append(textElement("span", s.openAtLogin, "setting-label"), login);
  return [
    textElement("h3", s.trayHeading, "setting-heading"),
    trayRow,
    textElement("p", s.keepInTrayHint, "setting-hint"),
    loginRow,
    textElement("p", s.openAtLoginHint, "setting-hint"),
    menuRow,
    menuHint,
    status,
  ];
}

function applyTray(enabled) {
  return backend.traySet(enabled, strings.settings.trayShow, strings.settings.trayNew, strings.settings.trayQuit);
}

// ---------- things shared from outside the window (0.6.6) ----------

// A folder path from the settings file: plain parts only, never hidden or `..`; else "Inbox".
function cleanInboxFolder(value) {
  if (typeof value !== "string") return "Inbox";
  const parts = value.split("/").map((p) => p.trim());
  const ok = value.length <= 255 && parts.length && parts.every((p) => p && p !== "." && p !== ".." && !p.startsWith(".") && !/[\\:*?"<>|]/.test(p));
  return ok ? parts.join("/") : "Inbox";
}

let incomingBusy = false;

// Android hands what was shared to the page through a small bridge (patch-android.mjs): text goes
// to Rust's waiting list as text, files as copies in the app's own share folder.
async function takeFromAndroid() {
  const bridge = window.ScaleNoteShare;
  if (!bridge || typeof bridge.take !== "function") return false;
  let list = [];
  try {
    list = JSON.parse(bridge.take() || "[]");
  } catch (error) {
    logProblem("shared items unreadable", error);
    return false;
  }
  let newPage = false;
  for (const item of Array.isArray(list) ? list.slice(0, 50) : []) {
    try {
      if (item.kind === "text" && typeof item.text === "string") await backend.captureOfferText(item.text, typeof item.subject === "string" ? item.subject : null);
      else if (item.kind === "file" && typeof item.path === "string") await backend.captureAndroidFile(item.path, typeof item.name === "string" ? item.name : "");
      else if (item.kind === "newPage") newPage = true;
    } catch (error) {
      logProblem("shared item not taken", error);
    }
  }
  return newPage;
}

// A new empty page in the inbox, opened with its title ready to type.
async function newPageInInbox() {
  try {
    const path = await backend.captureNewPage(app.settings.inboxFolder, strings.newNoteTitle);
    for (let dir = parentOf(path); dir; dir = parentOf(dir)) app.expanded.add(dir);
    await refreshTree();
    await openNote(path);
    el("title").focus();
    el("title").select();
  } catch (error) {
    logProblem("new page failed", error);
    showBanner(errorText(error));
  }
}

// Says what could not be added, if anything.
function tellRefused(refused) {
  if (!refused || !refused.length) return;
  showToast(fill(strings.capture.addedWithProblems, { list: refused.map(([name, reason]) => refusedLine(name, reason)).join("; ") }));
}

// Opens the page things were added to; the open page is read again so the addition shows.
async function showAdded(page) {
  if (!page) return;
  for (let dir = parentOf(page); dir; dir = parentOf(dir)) app.expanded.add(dir);
  await refreshTree();
  await openNote(page);
}

// Looks for things shared from outside. Called every few seconds and when the window comes back.
// Nothing is asked while another box is open, while the app is locked or without a notes folder.
async function checkIncoming() {
  if (incomingBusy || app.locked || !app.settings.vaultPath || document.querySelector("dialog[open]")) return;
  incomingBusy = true;
  try {
    const androidNewPage = await takeFromAndroid();
    const waiting = (await backend.capturePending()) || [];
    const newPages = waiting.filter((w) => w.kind === "newPage");
    const things = waiting.filter((w) => w.kind !== "newPage");
    if (newPages.length) await backend.captureDismiss(newPages.map((w) => w.id));
    if (things.length) {
      if (app.autosave) await app.autosave.flush();
      const ids = things.map((w) => w.id);
      const result = await openCaptureDialog(el("captureBox"), {
        items: things,
        inbox: app.settings.inboxFolder,
        openPage: app.current ? app.current.path : null,
        add: (where) => backend.captureAdd(ids, where),
        dismiss: () => backend.captureDismiss(ids).catch((error) => logProblem("dismiss failed", error)),
      });
      if (result) {
        await showAdded(result.page);
        tellRefused(result.refused);
      }
    } else if (newPages.length || androidNewPage) {
      await newPageInInbox();
    }
  } catch (error) {
    logProblem("shared things not checked", error);
  } finally {
    incomingBusy = false;
  }
}

function startIncomingCheck() {
  // Android: the "New page" shortcut on the app icon, named from the language file.
  if (window.ScaleNoteShare && typeof window.ScaleNoteShare.offerShortcut === "function") {
    try {
      window.ScaleNoteShare.offerShortcut(strings.capture.shortcutName);
    } catch (error) {
      logProblem("shortcut not offered", error);
    }
  }
  setInterval(checkIncoming, INCOMING_CHECK_MS);
  window.addEventListener("focus", checkIncoming);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkIncoming();
  });
  checkIncoming();
}

// "New page from clipboard": the copied text (or link) becomes a page in the inbox. Where the
// clipboard cannot be read directly, a field to paste into is shown instead.
async function newPageFromClipboard() {
  let text = null;
  try {
    text = navigator.clipboard && navigator.clipboard.readText ? await navigator.clipboard.readText() : null;
  } catch {
    text = null;
  }
  if (text === null) text = await openPasteDialog(el("captureBox"));
  if (text === null) return;
  if (!text.trim()) {
    showToast(strings.capture.clipboardEmpty);
    return;
  }
  try {
    const id = await backend.captureOfferText(text, null);
    const result = await backend.captureAdd([id], { folder: app.settings.inboxFolder });
    await showAdded(result.page);
    tellRefused(result.refused);
  } catch (error) {
    logProblem("page from clipboard failed", error);
    showBanner(errorText(error));
  }
}

// Files dropped on the page list go through the same box as files from other apps.
async function dropOnPageList(event) {
  const files = [...(event.dataTransfer?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  try {
    for (const file of files.slice(0, 20)) await backend.captureOfferBytes(file.name || "file", await readAsBase64(file));
  } catch (error) {
    logProblem("dropped files not taken", error);
    showToast(error && strings.errors[error.code] ? strings.errors[error.code] : strings.capture.droppedFailed);
  }
  await checkIncoming();
}

// Settings, Files: where shared things go, and the global shortcut on computers.
function captureSettingsRows() {
  const t = strings.capture;
  const select = document.createElement("select");
  select.id = "inboxFolder";
  const folders = ["Inbox", ...app.entries.filter((e) => e.kind === "folder").map((e) => e.path)];
  if (!folders.includes(app.settings.inboxFolder)) folders.push(app.settings.inboxFolder);
  for (const path of [...new Set(folders)]) {
    const option = document.createElement("option");
    option.value = path;
    option.textContent = path;
    select.append(option);
  }
  select.value = app.settings.inboxFolder;
  select.addEventListener("change", async () => {
    app.settings.inboxFolder = cleanInboxFolder(select.value);
    await saveSettings();
  });
  const inboxRow = document.createElement("label");
  inboxRow.className = "setting-row";
  inboxRow.append(textElement("span", t.inboxLabel, "setting-label"), select);
  const rows = [textElement("h3", t.heading, "setting-heading"), inboxRow, textElement("p", t.inboxHint, "setting-hint")];
  if (!isAndroid) {
    const status = textElement("p", "", "setting-hint");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "quickShortcut";
    box.checked = app.settings.quickShortcut;
    box.addEventListener("change", async () => {
      const wanted = box.checked;
      status.textContent = "";
      try {
        await backend.shortcutSet(wanted);
        app.settings.quickShortcut = wanted;
        await saveSettings();
      } catch (error) {
        logProblem("shortcut change failed", error);
        box.checked = app.settings.quickShortcut;
        status.textContent = t.shortcutFailed;
      }
    });
    const row = document.createElement("label");
    row.className = "setting-row";
    row.append(textElement("span", t.shortcutLabel, "setting-label"), box);
    rows.push(row, textElement("p", t.shortcutHint, "setting-hint"), status);
  }
  return rows;
}

function deviceSettingsRows() {
  const s = strings.settings;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "reopenLast";
  box.checked = app.settings.reopenLast;
  box.addEventListener("change", () => {
    app.settings.reopenLast = box.checked;
    saveSettings();
  });
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.reopenLast, "setting-label"), box);
  const hint = textElement("p", s.reopenLastHint, "setting-hint");
  const keepRows = isAndroid ? [] : trayRows();
  const lockRows = lockSettingsRows({
    settings: () => app.settings,
    save: (patch) => {
      Object.assign(app.settings, patch);
      saveSettings();
    },
  });

  const reset = document.createElement("button");
  reset.type = "button";
  reset.id = "settingsReset";
  reset.textContent = s.reset;
  let armed = null;
  reset.addEventListener("click", async () => {
    // Two presses, so a stray tap changes nothing; the second must come within five seconds.
    if (!armed) {
      reset.textContent = s.resetAsk;
      armed = setTimeout(() => {
        armed = null;
        reset.textContent = s.reset;
      }, 5000);
      return;
    }
    clearTimeout(armed);
    armed = null;
    app.settings = resetSettings(app.settings);
      paintToolButtons();
    applyLook();
    repaintCanvasBlocks();
    await saveSettings();
    // Draw the window again so every control shows the reset values.
    el("openSettings").click();
    showToast(s.resetDone);
  });
  const resetHint = textElement("p", s.resetHint, "setting-hint");
  // A line between the app lock and Reset, so the two parts read as separate.
  const divider = document.createElement("hr");
  divider.className = "setting-divider";
  return [row, hint, ...keepRows, lockRows, divider, reset, resetHint];
}

// Your name for sharing with other people (0.6.4), and whether people nearby may see it. The
// name is the same on all your paired devices; finding is off until switched on.
function accountRows() {
  const t = strings.sharing;
  const heading = textElement("h3", t.accountHeading, "setting-heading");
  const name = document.createElement("input");
  name.type = "text";
  name.id = "accountName";
  name.maxLength = 40;
  name.disabled = true;
  name.autocomplete = "off";
  name.placeholder = t.accountPlaceholder;
  const nameRow = document.createElement("label");
  nameRow.className = "setting-row";
  nameRow.append(textElement("span", t.accountName, "setting-label"), name);
  const findable = document.createElement("input");
  findable.type = "checkbox";
  findable.id = "accountFindable";
  findable.disabled = true;
  const findRow = document.createElement("label");
  findRow.className = "setting-row";
  findRow.append(textElement("span", t.findable, "setting-label"), findable);
  const hint = textElement("p", t.accountHint, "setting-hint");
  hint.id = "accountHint";
  const show = (account) => {
    name.value = account.name || "";
    findable.checked = Boolean(account.findable);
    findable.disabled = !account.name;
    name.disabled = false;
  };
  const run = async (work) => {
    try {
      show(await work());
      hint.textContent = t.accountHint;
    } catch (error) {
      logProblem("saving the account failed", error);
      hint.textContent = errorText(error);
    }
  };
  name.addEventListener("change", () => run(() => backend.setAccountName(name.value)));
  findable.addEventListener("change", () => run(() => backend.setFindable(findable.checked)));
  backend.account().then(show).catch((error) => logProblem("reading the account failed", error));
  return [heading, nameRow, findRow, hint];
}

function syncSettingsRows() {
  const s = strings.settings;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "syncEnabled";
  box.disabled = true;
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.syncOn, "setting-label"), box);
  const name = document.createElement("input");
  name.type = "text";
  name.id = "syncName";
  name.maxLength = 40;
  name.disabled = true;
  name.autocomplete = "off";
  const nameRow = document.createElement("label");
  nameRow.className = "setting-row";
  nameRow.append(textElement("span", s.syncName, "setting-label"), name);
  const status = textElement("p", "", "setting-hint");
  status.id = "syncStatus";
  status.setAttribute("role", "status");
  const show = (settings) => {
    box.checked = settings.enabled;
    name.value = settings.name;
  };
  const save = async (patch) => {
    try {
      show(await backend.setSyncSettings(patch));
      status.textContent = s.syncSaved;
    } catch (error) {
      logProblem("saving sync settings failed", error);
      status.textContent = s.syncFailed;
    }
  };
  box.addEventListener("change", () => save({ enabled: box.checked }));
  name.addEventListener("change", () => save({ name: name.value }));
  backend
    .getSyncSettings()
    .then((settings) => {
      show(settings);
      box.disabled = false;
      name.disabled = false;
    })
    .catch((error) => {
      logProblem("reading sync settings failed", error);
      status.textContent = s.syncLoadFailed;
    });
  // The paired devices and the buttons come first; this device's switch and name further down.
  const deviceRows = [row, nameRow, status, ...(isAndroid ? [textElement("p", s.androidSleepHint, "setting-hint")] : [])];
  const rows = pairingRows(logProblem, { onVaultChanged: () => refreshAfterOutsideChange(true), wifi: { available: canTellNetwork(), change: changeWifiOnly }, deviceRows });
  // Sharing with people is its own part, after this device and before the activity list.
  const activity = rows.findIndex((r) => r.textContent === strings.settings.activityHeading);
  rows.splice(activity === -1 ? rows.length : activity, 0, ...accountRows());
  return rows;
}

// The Privacy tab (0.5.8): what sync does with your pages and everything the app contacts.
// Explanation only, moved out of the Sync tab so that one is buttons and devices.
function privacySettingsRows() {
  return [securityCards(), textElement("p", strings.settings.syncNotYet, "setting-hint"), textElement("p", strings.settings.syncRules, "setting-hint"), ...privacyRows()];
}

// Three short cards that say where the pages are, who can reach them and what is encrypted.
// Plain text only: this is explanation, there is nothing to press.
function securityCards() {
  const s = strings.settings;
  const box = document.createElement("section");
  box.className = "security-cards";
  box.id = "securityCards";
  box.append(textElement("h3", s.securityHeading, "setting-subheading"));
  for (const card of s.securityCards) {
    const item = document.createElement("div");
    item.className = "security-card";
    item.append(textElement("p", card.title, "security-card-title"), textElement("p", card.text, "setting-hint"));
    box.append(item);
  }
  return box;
}

// Removes what is older than the setting says. Quietly: a failure is only logged. Nothing
// counts as older than the first time this ran, so an update never clears years at once.
async function cleanUpOld() {
  if (!app.settings.vaultPath || app.locked || !app.settings.keepDays) return;
  try {
    if (!app.settings.keepSince) {
      app.settings.keepSince = Date.now();
      await saveSettings();
    }
    await backend.cleanUp(app.settings.keepDays, app.settings.keepSince);
  } catch (error) {
    logProblem("cleaning up old things failed", error);
  }
}

// A while after starting, so opening the app is not slowed down, then once a day while open. A
// changed setting is used from the next run, which leaves time to change it back.
const CLEAN_FIRST_MS = 30_000;
const CLEAN_EVERY_MS = 24 * 60 * 60 * 1000;
function scheduleCleanUp() {
  setTimeout(cleanUpOld, CLEAN_FIRST_MS);
  setInterval(cleanUpOld, CLEAN_EVERY_MS);
}

function keepRow() {
  const s = strings.settings;
  const select = document.createElement("select");
  select.id = "keepDays";
  for (const days of KEEP_CHOICES) {
    const option = document.createElement("option");
    option.value = String(days);
    option.textContent = s.keepOptions[days];
    select.append(option);
  }
  select.value = String(app.settings.keepDays);
  select.setAttribute("aria-label", s.keepLabel);
  select.addEventListener("change", () => {
    app.settings.keepDays = cleanKeepDays(Number(select.value));
    saveSettings();
  });
  const row = document.createElement("label");
  row.className = "setting-row";
  row.append(textElement("span", s.keepLabel, "setting-label"), select);
  return [textElement("h3", s.keepHeading, "setting-heading"), row, textElement("p", s.keepHint, "setting-hint")];
}

function historySettingsRows() {
  const s = strings.settings;
  const result = textElement("p", "", "setting-hint");
  let armed = false;
  const button = buttonElement(s.historyButton, async () => {
    if (!armed) {
      armed = true;
      button.textContent = s.historyConfirm;
      return;
    }
    armed = false;
    button.textContent = s.historyButton;
    try {
      await backend.historyClear();
      result.textContent = s.historyDone;
    } catch (error) {
      logProblem("clearing history failed", error);
      result.textContent = errorText(error);
    }
  });
  return [textElement("h3", s.historyHeading, "setting-heading"), textElement("p", s.historyHint, "setting-hint"), button, result];
}

// Opens an address in the system browser. Resolves to false (and logs) when that is not possible.
async function tryOpen(url) {
  try {
    await openUrl(url);
    return true;
  } catch (error) {
    logProblem("could not open " + url, error);
    return false;
  }
}

// The GitHub page of one version (the tag names are "v" and the version).
const releasePageOf = (version) => `${RELEASE_PAGE}/tag/v${encodeURIComponent(version)}`;

async function openUrlOrWarn(url) {
  if (!(await tryOpen(url))) showBanner(strings.update.openFailed);
}

// The browser does the downloading. First choice is the file for this system; if there is none, or
// it cannot be opened, the release page (which lists every file) is the fallback.
async function openDownload() {
  if (!offered || isInstallBusy()) return;
  // Android app: download and install from inside the app, with a progress bar. If that cannot
  // start, or fails, the browser route below is used.
  if (offered.downloadUrl && startInstall(window, offered.downloadUrl, onInstallStatus, onInstallProgress)) {
    setInstallState({ kind: "downloading", done: 0, total: 0 });
    return;
  }
  // Computer app: download, check and install the same kind of file this copy came in.
  if (!isAndroid && (await installOnComputer(offered.version))) return;
  if (offered.downloadUrl && (await tryOpen(offered.downloadUrl))) {
    // Remembered so that after this update What's new shows the full notes: the person did not
    // see them on GitHub. (Opening the release page instead does not count; that is GitHub.)
    app.settings.downloadedInApp = offered.version;
    saveSettings();
    // The browser does the downloading and cannot report back, so the buttons rest for a moment:
    // pressing them again would only open the same download again.
    setInstallState({ kind: "browser" });
    setTimeout(() => setInstallState(null), BROWSER_REST_MS);
    return;
  }
  await openUrlOrWarn(offered.url);
}

const BROWSER_REST_MS = 6000;

/**
 * Installs `version` from inside the app on a computer (selfupdate.rs). Returns false when this
 * copy cannot update itself (no key, or not installed from an installer), so the browser is used.
 * A failed download falls back to the browser too; a refused password just says so.
 */
async function installOnComputer(version) {
  if (!selfUpdateKind) return false;
  // After the restart What's new shows the full notes: the person did not see them on GitHub.
  app.settings.downloadedInApp = version;
  await saveSettings();
  setInstallState({ kind: "downloading", done: 0, total: 0 });
  showToast(strings.update.installDesktopStarting);
  let stop = null;
  try {
    stop = await backend.onUpdateProgress(onInstallProgress);
  } catch (error) {
    logProblem("could not follow the update download", error);
  }
  try {
    await backend.installUpdate(version);
  } catch (error) {
    setInstallState(null);
    app.settings.downloadedInApp = "";
    saveSettings();
    if (error.code === "install") showBanner(strings.update.installDesktopRefused);
    else {
      logProblem("in-app update failed", error);
      showBanner(strings.update.installFailed);
      openDownloadInBrowser();
    }
  } finally {
    if (stop) stop();
  }
  return true;
}

function onInstallProgress({ done, total }) {
  setInstallState({ kind: "downloading", done, total });
}

function onInstallStatus(status) {
  const s = strings.update;
  if (status === "downloading") setInstallState({ kind: "downloading", done: 0, total: 0 });
  else if (status === "installing") {
    setInstallState({ kind: "ready" });
    showToast(s.installReady);
  } else if (status === "needs-permission") {
    setInstallState(null);
    showToast(s.installAllow);
  } else if (status === "untrusted") {
    // Not offered in the browser instead: it would be the same file.
    setInstallState(null);
    showBanner(s.installUntrusted);
  } else {
    setInstallState(null);
    showBanner(s.installFailed);
    if (offered) openDownloadInBrowser();
  }
}

async function openDownloadInBrowser() {
  if (offered.downloadUrl && (await tryOpen(offered.downloadUrl))) return;
  await openUrlOrWarn(offered.url);
}

// The first time an AppImage runs it asks whether it should be listed with the other apps.
// Either answer, and closing the box, is remembered; Settings has the switch afterwards.
async function offerAppMenu() {
  if (isAndroid || app.settings.appMenuAsked) return;
  let state;
  try {
    state = await backend.appMenuStatus();
  } catch (error) {
    logProblem("app menu unreadable", error);
    return;
  }
  if (state !== "off") return;
  const s = strings.settings;
  const dialog = document.createElement("dialog");
  dialog.id = "appMenuOffer";
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  const later = buttonElement(s.appMenuLater, () => dialog.close());
  const add = buttonElement(s.appMenuAdd, async () => {
    dialog.close();
    try {
      await backend.appMenuSet(true);
    } catch (error) {
      logProblem("app menu change failed", error);
      showBanner(s.appMenuFailed);
    }
  }, true);
  actions.append(later, add);
  dialog.append(textElement("p", s.appMenuAsk), actions);
  document.body.append(dialog);
  const closed = new Promise((resolve) => dialog.addEventListener("close", resolve, { once: true }));
  dialog.showModal();
  await closed;
  dialog.remove();
  app.settings.appMenuAsked = true;
  await saveSettings();
}

// After an update the new version's notes are shown once. A fresh install sees nothing.
async function showWhatsNewOnce(freshInstall) {
  if (app.settings.lastSeenVersion === APP_VERSION) return;
  // The version is remembered even when the box is off, so turning it on later does not show old notes.
  const show = !freshInstall && RELEASE_NOTES !== "" && app.settings.showWhatsNew;
  // Downloaded with the app's own Download button: the full notes (on a computer). Downloaded
  // from GitHub: the short list, as the full notes were on the page the file came from.
  const full = app.settings.downloadedInApp === APP_VERSION;
  app.settings.lastSeenVersion = APP_VERSION;
  app.settings.downloadedInApp = "";
  await saveSettings();
  if (show) await showNotes(fill(strings.update.whatsNewTitleUpdated, { version: APP_VERSION }), RELEASE_NOTES, { full, page: releasePageOf(APP_VERSION) });
}

function appearanceOf(settings) {
  const { theme, lightTheme, darkTheme, customThemes, layout, fontSize, editorWidth, sidebarWidth, zoom } = settings;
  return { theme, lightTheme, darkTheme, customThemes, layout, fontSize, editorWidth, sidebarWidth, zoom };
}

// Puts the look settings on the page, and the zoom on the window. On a computer the window itself
// zooms (everything grows together, drawings included); Android's window cannot, so there the
// text and everything sized by it grow instead (the --zoom part of the text size, appearance.js).
let shownZoom = null;
function applyLook() {
  applyAppearance(document.documentElement, app.settings);
  applyLayout(document, app.settings.layout);
  const zoom = app.settings.zoom || 100;
  document.documentElement.style.setProperty("--zoom", isAndroid ? String(zoom / 100) : "1");
  if (isAndroid || zoom === shownZoom) return;
  shownZoom = zoom;
  backend.setZoom(zoom / 100).catch((error) => logProblem("zoom not set", error));
}

// Ctrl + and Ctrl - zoom in and out a step, Ctrl 0 goes back to 100%. The keys work everywhere,
// also while typing, like in a browser; the new size is shown for a moment.
function zoomShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
  const step = { "+": 1, "=": 1, "-": -1, _: -1 }[event.key];
  const reset = event.key === "0";
  if (!step && !reset) return;
  event.preventDefault();
  const next = reset ? 100 : nextZoom(app.settings.zoom, step);
  if (next !== app.settings.zoom) {
    app.settings.zoom = next;
    applyLook();
    saveSettings();
  }
  showToast(fill(strings.zoom.now, { zoom: next }));
}

async function saveSettings() {
  try {
    await backend.setSettings(JSON.stringify(app.settings));
  } catch (error) {
    logProblem("settings not saved", error);
  }
}

// ---------- dialogs ----------

function askDialog(dialog, build) {
  dialog.replaceChildren();
  return new Promise((resolve) => {
    build(dialog, (value) => {
      dialog.close();
      resolve(value);
    });
    // Escape must not skip the disclosure or leave the app without a folder.
    dialog.addEventListener("cancel", (event) => event.preventDefault(), { once: true });
    dialog.showModal();
  });
}

function textElement(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function buttonElement(text, onClick, primary) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  if (primary) button.className = "primary";
  button.addEventListener("click", onClick);
  return button;
}

function showDisclosure() {
  return askDialog(el("disclosure"), (dialog, done) => {
    const d = strings.disclosure;
    const list = document.createElement("ul");
    for (const point of d.points) list.append(textElement("li", point));
    dialog.append(
      textElement("h2", d.title),
      list,
      buttonElement(d.accept, () => done(true), true),
    );
  });
}

// Resolves to "default", or a folder path chosen by the user.
function showWelcome() {
  return askDialog(el("welcome"), (dialog, done) => {
    const w = strings.welcome;
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    actions.append(
      buttonElement(w.chooseFolder, async () => {
        try {
          const chosen = await backend.pickFolder();
          if (chosen) done(chosen);
        } catch (error) {
          logProblem("folder picker failed", error);
        }
      }, true),
      buttonElement(w.useDefault, () => done("default")),
    );
    dialog.append(
      textElement("img", "", "logo-large"),
      textElement("h2", w.title),
      textElement("p", w.body),
      actions,
    );
    // The real location of the default folder, so the choice is not blind. If it cannot be
    // read the line is left out; the buttons still work.
    const where = textElement("p", "", "hint default-path");
    where.hidden = true;
    dialog.append(where, textElement("p", w.defaultHint, "hint"));
    backend.defaultVaultPath().then(
      (path) => {
        if (typeof path !== "string" || !path) return;
        where.textContent = fill(w.defaultPath, { path });
        where.hidden = false;
      },
      (error) => logProblem("default folder path unavailable", error),
    );
    const logo = dialog.querySelector("img");
    logo.src = "logo.png";
    logo.alt = "";
    logo.width = 48;
    logo.height = 48;
  });
}

// ---------- vault and note list ----------

async function openVaultFrom(choice) {
  app.assistant?.reset();
  const opened = choice === "default" ? await backend.openDefaultVault() : await backend.openVault(choice);
  app.settings.vaultPath = opened.path;
  app.settings.recentVaults = addRecent(app.settings.recentVaults, opened.path);
  await saveSettings();
  el("vaultName").textContent = opened.name || strings.appName;
  paintVaultColour();
  app.expanded = new Set();
  app.selectedFolder = "";
  app.folds = new Map();
  app.places = new Map();
  app.nav = createNavHistory();
  // The folder's tabs come back, unless the app is set to start without the last page.
  app.tabs = app.settings.reopenLast ? cleanTabs(app.settings.tabs[opened.path]) : noTabs();
  app.tabShown = null;
  await showNoNote();
  await refreshTree();
  // A new folder starts a new baseline for noticing outside changes.
  if (app.watcher) app.watcher.reset();
}

// Switching to another folder from the folder menu. `choice` is "default" or a path. The page
// that is open is saved first. If the folder cannot be opened, the old folder stays in place
// (the Rust side only swaps on success) and a recent entry that no longer works is dropped.
async function switchFolder(choice) {
  await closeCurrentNote();
  hideBanner();
  try {
    await openVaultFrom(choice);
  } catch (error) {
    logProblem("switch folder failed", error);
    if (choice !== "default") {
      app.settings.recentVaults = removeRecent(app.settings.recentVaults, choice);
      await saveSettings();
    }
    showBanner(error && error.code === "not_found" ? strings.folders.missing : errorText(error));
    await showNoNote();
  }
}

async function openAnotherFolder() {
  let chosen = null;
  try {
    chosen = await backend.pickFolder();
  } catch (error) {
    logProblem("folder picker failed", error);
    return;
  }
  if (chosen) await switchFolder(chosen);
}

// The colour of the open folder shows as a square beside its name at the top of the page list.
function paintVaultColour() {
  const colour = app.settings.folderColours[app.settings.vaultPath] || "none";
  const button = el("vaultButton");
  if (colour === "none") button.style.removeProperty("--vault-colour");
  else button.style.setProperty("--vault-colour", COLOUR_HEX[colour]);
  button.classList.toggle("has-colour", colour !== "none");
}

function showFolderMenu() {
  if (isAndroid) return;
  openFolderMenu(el("vaultButton"), {
    recent: app.settings.recentVaults,
    current: app.settings.vaultPath,
    colours: app.settings.folderColours,
    onColour: (colour) => {
      app.settings.folderColours = withFolderColour(app.settings.folderColours, app.settings.vaultPath, colour, COLOURS);
      paintVaultColour();
      saveSettings();
    },
    canPick: !isAndroid,
    onPick: switchFolder,
    onOther: openAnotherFolder,
    onDefault: () => switchFolder("default"),
  });
}

async function chooseVault() {
  while (true) {
    // On Android the notes are always in ScaleNote itself; the choice is whether a folder of the
    // person's own holds them too.
    const alsoFolder = isAndroid && (await askPlace(el("welcome"), { withFolder: Boolean(app.linked) }));
    const choice = isAndroid ? "default" : await showWelcome();
    try {
      await openVaultFrom(choice);
      if (alsoFolder) await app.linked.link();
      return;
    } catch (error) {
      logProblem("open folder failed", error);
      showBanner(errorText(error));
    }
  }
}

// Events are not pages to the person: with the calendar on, they and their folder are left out
// of the list, search, favourites, tags and link suggestions. The files stay, and sync as before.
async function hideCalendarPages(entries) {
  let hidden = new Set();
  if (app.settings.calendar) {
    try {
      const store = await import("./calendarstore.js");
      hidden = await store.calendarPaths(backend, entries);
    } catch (error) {
      logProblem("reading the calendar failed", error);
    }
  }
  app.allEntries = entries;
  app.calendarHidden = hidden;
  app.noCalendar = entries.filter((entry) => !hidden.has(entry.path));
  applyArchive();
}

// The page list is every page except the calendar's events and the archived pages. Archived pages
// stay in `noCalendar`, so a link to one still finds it.
function applyArchive() {
  app.entries = app.archived.size ? app.noCalendar.filter((entry) => !app.archived.has(entry.path)) : app.noCalendar;
}

// Lists the user did not ask to see these pages in: search, favourites, tags and "Linked from".
const withoutCalendar = (list) => list.filter((item) => !app.calendarHidden.has(item.path) && !app.archived.has(item.path));

async function refreshTree() {
  try {
    treeFailed = false;
    const tree = await backend.tree();
    await hideCalendarPages(tree.entries);
    if (tree.truncated) showBanner(strings.sidebar.truncated);
    // A tab goes with its page (deleted, or moved by another device). A cut-off list says
    // nothing about what is gone.
    else pruneTabs();
  } catch (error) {
    logProblem("list failed", error);
    showBanner(errorText(error));
    app.entries = [];
    app.noCalendar = [];
    app.allEntries = [];
    // A list that could not be read says so; it must not look like an empty folder.
    treeFailed = true;
  }
  await loadOffline();
  await loadShares();
  await loadFolderIcons();
  drawTree();
  syncLinks();
  refreshIndex();
  void countConflicts();
}

// ---------- the conflicts button next to the sync status (0.6.9) ----------

// The bar at the bottom of the page list shows while it has something to show.
function paintSyncBar() {
  el("syncBar").hidden = el("syncLine").hidden && el("conflictsButton").hidden;
}

// Counts the conflict copies in the notes folder now (not only those of the last sync), so the
// button stays until each one is dealt with, on any device, and goes away by itself after the
// last. Asked again whenever the page list changes; one count at a time.
let counting = null;
async function countConflicts() {
  if (counting) return counting;
  counting = (async () => {
    let count = 0;
    try {
      count = app.settings.vaultPath ? (await backend.conflictsList()).length : 0;
    } catch (error) {
      logProblem("counting conflict copies failed", error);
    }
    const button = el("conflictsButton");
    const t = strings.syncLine;
    button.textContent = count === 1 ? t.conflictsOne : t.conflictsMany.replace("{n}", String(count));
    button.hidden = count === 0;
    paintSyncBar();
  })();
  try {
    await counting;
  } finally {
    counting = null;
  }
}

// ---------- offline choices (0.6.3) ----------

async function loadOffline() {
  try {
    const answer = await backend.offline();
    app.offline = { choices: answer.choices || [], notHere: answer.notHere || [] };
  } catch {
    app.offline = { choices: [], notHere: [] };
  }
}

// ---------- sharing with other people (0.6.4) ----------

async function loadShares() {
  try {
    app.shares = (await backend.shares()) || [];
  } catch {
    app.shares = [];
  }
}

// The paths that show the shared mark: shares being synced or waiting for an answer.
function sharedPaths() {
  return new Set(app.shares.filter((s) => s.state === "active" || s.state === "offered").map((s) => s.path));
}

// The share a page or folder is (or is inside), if any.
function shareOf(path) {
  return app.shares.find((s) => (s.state === "active" || s.state === "offered") && (s.path === path || (s.folder && path.startsWith(`${s.path}/`))));
}

async function chooseShare(node) {
  if (app.autosave) await app.autosave.flush();
  let account = null;
  try {
    account = await backend.account();
  } catch (error) {
    logProblem("reading the account failed", error);
  }
  const folder = node.kind === "folder";
  const changed = await openShareDialog(el("shareBox"), {
    path: node.path,
    name: node.name.replace(/\.md$/i, ""),
    folder,
    share: shareOf(node.path) || null,
    account,
    backend,
  });
  if (changed) await refreshTree();
}

// Asks about invitations that are waiting, one at a time, once per start of the app. Called by
// the share check every few seconds; does nothing while another box is open.
async function askInvitations() {
  if (document.querySelector("dialog[open]")) return;
  const waiting = app.shares.find((s) => s.state === "invited" && !app.askedInvites.has(s.id));
  if (!waiting) return;
  app.askedInvites.add(waiting.id);
  let told = true;
  const result = await openInvitationDialog(el("inviteBox"), {
    share: waiting,
    answer: async (accept) => {
      told = await backend.shareAnswer(waiting.id, accept);
    },
  });
  if (result === "accepted" && !told) showToast(fill(strings.sharing.acceptedNotTold, { person: waiting.ownerName }));
  if (result !== "later") await refreshTree();
}

// Looks for new invitations and changes to shares every few seconds. Cheap: one small file.
function startShareCheck() {
  setInterval(async () => {
    const before = JSON.stringify(app.shares);
    await loadShares();
    if (JSON.stringify(app.shares) !== before) drawTree();
    await askInvitations();
  }, SHARE_CHECK_MS);
}

// Opens a page that is only on another device: it is brought here first, then opened.
async function openMissing(path, button) {
  if (button) {
    button.disabled = true;
    button.title = strings.offline.bringing;
  }
  showToast(strings.offline.bringing);
  try {
    await backend.fetchOffline([path]);
    await refreshTree();
    await openNote(path);
  } catch (error) {
    logProblem("bring page failed", error);
    showBanner(errorText(error));
    if (button && button.isConnected) {
      button.disabled = false;
      button.title = strings.offline.notHere;
    }
  }
}

// The Available offline box for a folder or page ("" is the whole notes folder).
async function chooseOffline(path, name) {
  const saved = await openOfflineDialog(el("offlineBox"), {
    path,
    name,
    choices: app.offline.choices,
    save: async (kinds) => {
      if (app.autosave) await app.autosave.flush();
      const freed = await backend.setOffline(path, kinds);
      const said = [];
      if (freed && freed.removed) said.push(fill(strings.offline.freed, { size: describeSize(freed.bytes) }));
      if (freed && freed.onlyHere) said.push(fill(strings.offline.onlyHere, { count: freed.onlyHere }));
      if (said.length) showToast(said.join(" "));
    },
  });
  if (saved) await refreshTree();
}

// ---------- changes made outside ScaleNote ----------

// Another program saved a page, or a sync wrote files, while the app is open. The page list is
// redrawn when the names changed, the favourites and tags are read again (not more than once a
// minute unless asked), and the open page is reloaded when it changed on disk and nothing of it
// is unsaved. If the person is typing, nothing is replaced: saving notices the change, as it
// always did, and keeps both texts.
async function refreshAfterOutsideChange(force) {
  let tree;
  try {
    tree = await backend.tree();
  } catch {
    return;
  }
  const namesChanged = !sameEntries(app.allEntries, tree.entries);
  if (force || namesChanged) {
    await refreshTree();
    app.lastIndexRefresh = Date.now();
  } else if (Date.now() - (app.lastIndexRefresh || 0) > 60000) {
    app.lastIndexRefresh = Date.now();
    refreshIndex();
  }
  await reloadOpenPage();
  // Events may have changed on another device. Not while one is being edited: its box holds it.
  if (app.calendar && !el("eventBox").open) await app.calendar.reload();
}

async function reloadOpenPage() {
  const shown = app.current;
  if (!shown) return;
  let fresh;
  try {
    fresh = await backend.readNote(shown.path);
  } catch (error) {
    // The page was deleted somewhere else (it is in the trash there and here).
    if (error instanceof BackendError && error.code === "not_found" && app.current === shown && !app.autosave.pending && !app.autosave.running) {
      await showNoNote();
      showToast(strings.messages.pageRefreshed);
    }
    return;
  }
  if (app.current !== shown) return;
  const busy = Boolean(app.autosave.pending || app.autosave.running);
  if (pageAction({ onDisk: fresh.version, shown: shown.version, busy }) === "reload") {
    rememberPlace();
    showNote(shown.path, fresh);
    showToast(strings.messages.pageRefreshed);
    return;
  }
  await reloadOpenInk(shown);
}

// The ink over the text is kept in the page's drawing file, so a sync can bring new ink while the
// text stayed the same. Without this the other device only showed it after the page was opened
// again. The canvas view is not reloaded here: it reads the file each time it is opened.
async function reloadOpenInk(shown) {
  if (drawingOpen() || pagePrefs(shown.path).view !== "text") return;
  let file;
  try {
    file = await backend.readCanvas(shown.path);
  } catch (error) {
    logProblem("reading the drawing after an outside change failed", error);
    return;
  }
  if (app.current !== shown || drawingOpen()) return;
  const loaded = app.inkPath === shown.path;
  const action = inkAction({ onDisk: file ? file.version : null, shown: app.canvasVersion, loaded, busy: inkBusy() });
  if (action === "load") await loadInk(shown.path, loaded, file);
}

// ---------- folder icons ----------

// A missing or unreadable file only means the plain look; nothing here may stop the list.
async function loadFolderIcons() {
  try {
    const file = await backend.readFolderIcons();
    app.folderIcons = parseIcons(file ? file.text : null);
  } catch (error) {
    logProblem("folder icons failed", error);
    app.folderIcons = parseIcons(null);
  }
}

// Changes the file and saves it. The file is read again just before, so a change made on another
// device in the meantime is kept; if it still changes underneath, one more try is made.
async function changeFolderIcons(compute) {
  const f = strings.folderIcon;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = await backend.readFolderIcons();
      const parsed = parseIcons(file ? file.text : null);
      if (parsed.readOnly) {
        showBanner(f.readOnly);
        return false;
      }
      const text = compute(parsed);
      if (text === null) return false;
      await backend.writeFolderIcons(text, file ? file.version : null);
      app.folderIcons = parseIcons(text);
      return true;
    } catch (error) {
      const conflict = error instanceof BackendError && error.code === "conflict";
      if (conflict && attempt === 0) continue;
      logProblem("folder icons save failed", error);
      showBanner(conflict ? f.conflict : f.saveFailed);
      return false;
    }
  }
  return false;
}

// A renamed or moved folder keeps its icon, and so do the folders inside it.
async function carryFolderIcons(oldPath, newPath) {
  const known = Object.keys(app.folderIcons.raw).some((path) => path === oldPath || path.startsWith(`${oldPath}/`) || path.startsWith(ORDER_PREFIX));
  if (!known) return;
  await changeFolderIcons((parsed) => {
    // The look of the entry follows it, and so does its place in the lists of hand-set order.
    const first = withRenamed(parsed, oldPath, newPath);
    const second = withOrderMoved(first ? parseIcons(first) : parsed, oldPath, newPath);
    return second ?? first;
  });
}

function openFolderIconMenu(node, x, y, button) {
  const look = has(app.folderIcons.icons, node.path) ? app.folderIcons.icons[node.path] : { style: "folder", colour: "none" };
  const isPage = node.kind !== "folder";
  openIconMenu(x, y, look, {
    returnFocus: button,
    page: isPage,
    async choose(style, colour) {
      await changeFolderIcons((parsed) => withIcon(parsed, node.path, style, colour));
      drawTree();
      const now = app.folderIcons.icons;
      return has(now, node.path) ? now[node.path] : { style: "folder", colour: "none" };
    },
    onClose() {
      // The list was drawn again, so the old button is gone; focus goes to the new one.
      const again = [...el("tree").querySelectorAll("button.tree-button")].find((b) => b.dataset.path === node.path);
      if (again) again.focus();
    },
  });
}

// ---------- tags and favorites ----------

// The tags the "#" suggestions can offer: the ones read from every page (kept in app.tagList), plus
// any in the open page that were typed since, so a tag used a moment ago is offered again.
function suggestionNames() {
  const known = new Set(app.tagList.map((tag) => tag.key));
  const extra = [];
  const open = app.current ? app.current.path : "";
  for (const { name } of app.editor ? findTags(app.editor.getText({ blockSeparator: "\n" })) : []) {
    const key = name.toLowerCase();
    if (known.has(key)) continue;
    known.add(key);
    extra.push({ key, name, pages: [open] });
  }
  return extra.length ? [...app.tagList, ...extra] : app.tagList;
}

// Reads which pages are favourites. It runs in the background after the page list is read; if it
// fails the list simply keeps what it had, and the Tags box reads the files again when opened.
async function refreshIndex() {
  const run = ++app.indexRun;
  try {
    const index = await backend.pageIndex();
    if (run !== app.indexRun) return;
    const archived = new Set(index.pages.filter((page) => page.archived).map((page) => page.path));
    const changed = archived.size !== app.archived.size || [...archived].some((path) => !app.archived.has(path));
    app.archived = archived;
    app.favorites = new Set(favoritePaths(withoutCalendar(index.pages)));
    app.tagList = app.settings.tagSuggest ? buildTagList(withoutCalendar(index.pages)) : [];
    if (changed) {
      applyArchive();
      drawTree();
    }
  } catch (error) {
    logProblem("page index failed", error);
    return;
  }
  drawArchiveButton();
  drawFavorites();
}

// ---------- archive (0.8.5) ----------

// The Archive button at the bottom of the page list shows only while there is something in it.
function drawArchiveButton() {
  el("openArchive").hidden = app.archived.size === 0;
}

const archivedPaths = () => [...app.archived].filter((path) => !app.calendarHidden.has(path)).sort((a, b) => pageTitle(a).localeCompare(pageTitle(b), undefined, { sensitivity: "base" }) || (a < b ? -1 : 1));

// Puts a page in the archive or takes it out: one line in its properties. The open page is
// changed in memory and saved with the page; another page is read, changed and written back
// with the version that was read, so a change made elsewhere in between is not lost.
async function setArchived(path, on) {
  const c = strings.archive;
  if (app.current && app.current.path === path) {
    if (app.mode === "source") return showToast(strings.favorites.sourceView);
    const front = withArchived(app.current.parts.front, on);
    if (front === null) return showToast(c.cannotChange);
    app.current.parts.front = front;
    app.autosave.touch();
    await app.autosave.flush();
  } else {
    try {
      const note = await backend.readNote(path);
      const { front, body } = splitFrontmatter(note.text);
      const next = withArchived(front, on);
      if (next === null) return showToast(c.cannotChange);
      await backend.writeNote(path, next + body, note.version);
    } catch (error) {
      logProblem("archive failed", error);
      return showToast(c.failed);
    }
  }
  if (on) app.archived.add(path);
  else app.archived.delete(path);
  applyArchive();
  drawTree();
  drawArchiveButton();
  drawFavorites();
  showToast(on ? c.archived : c.unarchived);
}

async function openArchiveDialog() {
  if (app.autosave) await app.autosave.flush();
  // Read again, so a page archived on another device is in the list.
  await refreshIndex();
  return openArchive(el("archiveBox"), {
    paths: archivedPaths,
    open: (path) => openNote(path),
    restore: async (path) => {
      const note = await backend.readNote(path).catch(() => null);
      if (!note) return false;
      const { front, body } = splitFrontmatter(note.text);
      const next = withArchived(front, false);
      if (next === null) return false;
      try {
        await backend.writeNote(path, next + body, note.version);
      } catch (error) {
        logProblem("archive restore failed", error);
        return false;
      }
      app.archived.delete(path);
      return true;
    },
    changed: () => {
      applyArchive();
      drawTree();
      drawArchiveButton();
      drawFavorites();
    },
  });
}

// The Favorites list above the page list. Nothing is drawn while there are no favourites.
function drawFavorites() {
  const box = el("favorites");
  const existing = new Set(notePaths());
  const paths = favoritePaths([...app.favorites].filter((path) => existing.has(path)).map((path) => ({ path, favorite: true })));
  box.hidden = paths.length === 0;
  if (!paths.length) return box.replaceChildren();
  const list = document.createElement("ul");
  list.className = "tree-list";
  list.setAttribute("aria-label", strings.favorites.listLabel);
  for (const path of paths) {
    const item = document.createElement("li");
    const row = document.createElement("div");
    row.className = "tree-row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tree-button";
    button.dataset.path = path;
    button.dataset.kind = "favorite";
    button.title = path.replace(/\.md$/i, "");
    const label = document.createElement("span");
    label.className = "tree-label";
    label.textContent = pageTitle(path);
    button.append(icon("star"), label);
    if (app.current && app.current.path === path) {
      row.classList.add("current");
      button.setAttribute("aria-current", "page");
    }
    button.addEventListener("click", () => openNote(path));
    row.append(button);
    item.append(row);
    list.append(item);
  }
  box.replaceChildren(textElement("p", strings.favorites.title, "side-heading"), list);
}

// The star next to the page title. Switched off in the markdown view, where the properties are
// part of the text being edited.
function drawFavorite() {
  const button = el("favorite");
  button.hidden = !app.current;
  if (!app.current) return;
  const on = readFavorite(app.current.parts.front);
  if (on) app.favorites.add(app.current.path);
  else app.favorites.delete(app.current.path);
  const text = app.mode === "source" ? strings.favorites.sourceView : on ? strings.favorites.remove : strings.favorites.add;
  button.replaceChildren(icon("star"));
  button.classList.toggle("is-on", on);
  button.setAttribute("aria-pressed", String(on));
  button.setAttribute("aria-label", text);
  button.title = text;
  button.disabled = app.mode === "source";
  drawFavorites();
}

function toggleFavorite() {
  if (!app.current || app.mode === "source") return;
  const front = withFavorite(app.current.parts.front, !readFavorite(app.current.parts.front));
  if (front === null) return showToast(strings.favorites.cannotChange);
  app.current.parts.front = front;
  app.autosave.touch();
  drawFavorite();
}

// The tag colours out of the folder looks file, worked out again only when the file was read again.
let tagColourSource = null;
let tagColourCache = Object.create(null);
function currentTagColours() {
  if (tagColourSource !== app.folderIcons) {
    tagColourSource = app.folderIcons;
    tagColourCache = tagColours(app.folderIcons);
  }
  return tagColourCache;
}

// Renames a tag in every page (or merges it into another). The colour of the old tag moves to the
// new one, unless the new one already has its own. Pages are read again afterwards, since the
// open one may have changed too.
async function renameTag(from, to) {
  if (app.autosave) await app.autosave.flush();
  const report = await backend.tagRename(from, to);
  await changeFolderIcons((parsed) => withTagMoved(parsed, from, to));
  await refreshAfterOutsideChange(true);
  return report;
}

// The Tags box. The open page is saved first, so a tag that was just typed is in the list.
async function openTagsDialog(select) {
  if (app.autosave) await app.autosave.flush();
  await loadFolderIcons();
  const done = () => app.editor?.commands.refreshTags();
  el("tags").addEventListener("close", done, { once: true });
  return openTags(el("tags"), {
    rename: renameTag,
    colours: currentTagColours,
    setColour: async (name, colour) => {
      const saved = await changeFolderIcons((parsed) => withTagColour(parsed, name, colour));
      return saved ? currentTagColours() : null;
    },
    load: async () => {
      const index = await backend.pageIndex();
      return { ...index, pages: withoutCalendar(index.pages) };
    },
    open: (path) => openNote(path),
    onError: (error) => {
      logProblem("tags failed", error);
      return strings.tags.loadFailed;
    },
    select,
  });
}

// ---------- page history ----------

// The History box for the open page. The page is saved first, so the newest older version is
// the text from before the last save. A page with a drawing can switch between the history of
// its text and of its drawing; the canvas view starts on the drawing.
async function openHistoryDialog(kind) {
  if (!app.current) return;
  if (app.autosave) await app.autosave.flush();
  if (app.canvasView) app.canvasView.finish();
  if (app.canvasSave) await app.canvasSave.flush();
  const path = app.current.path;
  let drawing = false;
  try {
    drawing = (await backend.readCanvas(path)) !== null;
  } catch (error) {
    logProblem("looking for a drawing failed", error);
  }
  const shown = !drawing ? "page" : typeof kind === "string" ? kind : app.mode === "canvas" ? "drawing" : "page";
  const header = drawing ? historyKinds(shown, openHistoryDialog) : null;
  if (shown === "drawing") {
    return openDrawingHistory(el("historyBox"), {
      header,
      list: () => backend.drawingHistoryList(path),
      read: (id) => backend.drawingHistoryRead(path, id),
      picture: (text) => {
        const read = parseCanvas(text);
        return read.canvas ? drawingPreview(read.canvas, Math.min(640, window.innerWidth - 64)) : null;
      },
      restore: (text) => putBackDrawing(path, text),
      onError: (error) => {
        logProblem("drawing history failed", error);
        return strings.history.drawingFailed;
      },
    });
  }
  return openHistory(el("historyBox"), {
    header,
    list: () => backend.historyList(path),
    read: (id) => backend.historyRead(path, id),
    current: async () => (await backend.readNote(path)).text,
    restore: (text, base) => putBackVersion(path, text, base),
    // From the normal text an older version reads like the page; from the Markdown view it is
    // shown as the file, like the view it was opened from.
    render: app.mode === "source" ? undefined : app.pageText,
    onError: (error) => {
      logProblem("history failed", error);
      if (error instanceof Error && error.message === "page changed") return strings.history.changed;
      return strings.history.restoreFailed;
    },
  });
}

// Puts text into the page. The page is read again first: if it is no longer what the box was
// comparing with, nothing is written, because the chosen parts were picked against old text.
// The text as it is now goes into the history first, so a restore can itself be undone.
async function putBackVersion(path, text, base) {
  const now = await backend.readNote(path);
  if (now.text !== base) throw new Error("page changed");
  await backend.historyKeepNow(path);
  await backend.writeNote(path, keepPageId(text, now.text), now.version);
  if (app.autosave) app.autosave.cancel();
  app.current = null;
  app.lastSavedText = null;
  await openNote(path);
  showToast(strings.history.restored);
}

// Makes an older drawing the page's drawing again. The one there now goes into the history
// first, so this can be undone the same way.
async function putBackDrawing(path, text) {
  const now = await backend.readCanvas(path);
  await backend.drawingHistoryKeepNow(path);
  const version = await backend.writeCanvas(path, text, now ? now.version : null);
  if (app.current && app.current.path === path) {
    const read = parseCanvas(text);
    if (app.canvasView && (drawingOpen() || app.inkPath === path)) {
      if (app.canvasSave) app.canvasSave.cancel();
      app.canvasVersion = version;
      app.canvasView.show(read.canvas || null, read.problem || "");
      if (app.ink) app.ink.redraw();
      repaintCanvasBlocks();
    } else await loadInk(path, false);
  }
  showToast(strings.history.drawingRestored);
}

// Export: one page and its pictures go to a folder Rust picks (beside the notes folder). The
// page is saved first so the export is what is on screen.
async function exportCurrentPage() {
  if (!app.current) return;
  try {
    if (app.autosave) await app.autosave.flush();
    // The drawing of the page goes along as one picture; a page without a drawing sends none.
    const d = inkDrawing();
    const picture = d ? await drawingPicture(d.canvas) : null;
    const report = await backend.exportPage(app.current.path, picture);
    const e = strings.exportPage;
    showToast(fill(e.done, report) + (report.drawing ? e.drawing : "") + (report.missing ? fill(e.missing, report) : ""));
  } catch (error) {
    logProblem("export page failed", error);
    showBanner(strings.exportPage.failed);
  }
}

// Printing uses the system's print window, which can also save a PDF. The print style sheet
// (style.css, @media print) leaves out everything but the page itself.
async function printCurrentPage() {
  if (!app.current) return;
  if (app.mode === "source") toggleSource();
  await leaveCanvas();
  if (app.autosave) await app.autosave.flush();
  window.print();
}

// Drawings are made ready for paper just before the print window opens and put back when it is
// closed. This is done on the browser's own before/after-print events, so it also holds when
// printing is started with the keyboard and not from the menu.
function getReadyForPaper() {
  paintForPaper(true);
  printAnimationBlocks(true);
  if (!app.ink) return;
  const report = app.ink.printPrepare();
  if (report.skipped) showToast(strings.printPage.inkSkipped);
}
function backFromPaper() {
  paintForPaper(false);
  printAnimationBlocks(false);
  if (app.ink) app.ink.printClear();
}
window.addEventListener("beforeprint", getReadyForPaper);
window.addEventListener("afterprint", backFromPaper);

function drawHistoryButton() {
  const button = el("historyButton");
  button.hidden = !app.current;
  button.replaceChildren(icon("clock"));
  button.setAttribute("aria-label", strings.history.button);
  button.title = strings.history.button;
}

// ---------- links between pages ----------

const notePaths = () => app.noCalendar.filter((entry) => entry.kind === "note").map((entry) => entry.path);

// Tells the editor which pages exist, so it can mark links to pages that do not.
function syncLinks() {
  showParentPage();
  if (app.editor) updateWikilinks(app.editor, { pages: notePaths(), from: app.current ? app.current.path : "" });
}

// A link to a page that does not exist creates it, at the top of the vault (or in the folder the
// link names, when that folder exists), the way Obsidian does.
async function createLinkedPage(page) {
  const clean = page.trim().replace(/^\/+/, "").replace(/\.md$/i, "");
  const slash = clean.lastIndexOf("/");
  const folder = slash === -1 ? "" : clean.slice(0, slash).toLowerCase();
  const parent = folder ? (app.entries.find((entry) => entry.kind === "folder" && entry.path.toLowerCase() === folder) || { path: "" }).path : "";
  try {
    const path = await backend.createNote(parent, clean.slice(slash + 1));
    await refreshTree();
    return path;
  } catch (error) {
    logProblem("create linked page failed", error);
    showToast(strings.wikilinks.createFailed);
    return null;
  }
}

// Does this piece of the page hold the heading or the block id a link points at? Blocks the
// editor keeps as raw text are checked by their text.
function holdsAnchor(node, blockId, heading) {
  if (node.type.name === "rawBlock") {
    const lines = node.attrs.src.split("\n");
    if (blockId) return lines.some((line) => line.trimEnd().endsWith(` ^${blockId}`));
    return lines.some((line) => /^#{1,6}[ \t]+/.test(line) && line.replace(/^#{1,6}[ \t]+/, "").trim().toLowerCase() === heading);
  }
  if (blockId) return Boolean(node.attrs && node.attrs.blockId === blockId);
  return node.type.name === "heading" && node.textContent.trim().toLowerCase() === heading;
}

// Scrolls to a heading or to a block ("^id") of the open page.
function goToAnchor(anchor) {
  const view = app.editor.view;
  const blockId = anchor.startsWith("^") ? anchor.slice(1) : null;
  const heading = blockId ? null : anchor.split("#").pop().trim().toLowerCase();
  let found = null;
  view.state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (holdsAnchor(node, blockId, heading)) found = pos;
    return found === null && !node.isTextblock;
  });
  const dom = found === null ? null : view.nodeDOM(found);
  if (!(dom instanceof Element)) {
    showToast((blockId ? strings.wikilinks.missingBlock : strings.wikilinks.missingHeading).replace("{anchor}", anchor));
    return;
  }
  // The link's heading or block is where the page should be: the page's remembered place
  // must not take it back while pictures load.
  if (placeWatch) placeWatch();
  dom.scrollIntoView({ block: "start" });
}

// Follows a link written in the page: open the page it means (making it if it is missing),
// then go to the heading or block it names.
async function followLink({ page, anchor }) {
  // A double click must not make the page twice.
  if (app.following) return;
  app.following = true;
  try {
    await followLinkNow(page, anchor);
  } finally {
    app.following = false;
  }
}

async function followLinkNow(page, anchor) {
  const from = app.current ? app.current.path : "";
  let target = createResolver(notePaths()).resolve(page, from);
  if (!target) target = await createLinkedPage(page);
  if (!target) return;
  if (target !== from) await openNote(target);
  if (anchor && app.current && app.current.path === target) goToAnchor(anchor);
}

// Looks for the pages that link here. It waits a moment first, so clicking quickly through
// several pages does not start a search for each of them.
function loadBacklinks(path) {
  clearTimeout(app.backlinkTimer);
  const run = ++app.backlinkRun;
  app.backlinks.clear();
  // Off for this page (the default): the pages are not searched at all.
  if (!pagePrefs(path).linkedFrom) return;
  app.backlinkTimer = setTimeout(async () => {
    try {
      const result = await backend.backlinks(path);
      if (run === app.backlinkRun && app.current && app.current.path === path) app.backlinks.show({ ...result, items: withoutCalendar(result.items) });
    } catch (error) {
      logProblem("backlinks failed", error);
      if (run === app.backlinkRun) app.backlinks.fail();
    }
  }, BACKLINK_DELAY_MS);
}

// The folder that things shared with you arrive in (shares.rs, SHARED_FOLDER). Its name is the
// same on every device, so it is not translated.
const SHARED_WITH_ME = "Shared with me";

// Set when the folder could not be listed, until it can be.
let treeFailed = false;

function showTreeNote(text) {
  const note = document.createElement("p");
  note.className = "tree-empty";
  note.textContent = text;
  el("tree").replaceChildren(note);
}

function drawTree() {
  if (treeFailed) {
    showTreeNote(strings.sidebar.notRead);
    return;
  }
  // The list is made anew, and the Linux app's web view then starts it at the top again. The place
  // it was scrolled to is put back, so opening a page does not move the list.
  const top = el("tree").scrollTop;
  renderTree(
    el("tree"),
    withMissing(app.entries, app.offline.notHere),
    {
      expanded: app.expanded,
      currentPath: app.current ? app.current.path : null,
      selectedFolder: app.selectedFolder,
      icons: app.folderIcons.icons,
      orders: ordersOf(app.folderIcons),
      shared: sharedPaths(),
      // The inbox and Shared with me go above the other folders, so they are noticed (0.6.9).
      pinned: [app.settings.inboxFolder, SHARED_WITH_ME].filter((path) => path && !path.includes("/")),
    },
    {
      openNote: (path) => openNote(path),
      openInNewTab: (path) => (roomForTabs() ? openInNewTab(path) : openNote(path)),
      openMissing: (path, button) => openMissing(path, button),
      toggleFolder(path) {
        app.selectedFolder = path;
        if (app.expanded.has(path)) app.expanded.delete(path);
        else app.expanded.add(path);
        drawTree();
      },
      toggleSubpages(folder, page) {
        if (app.expanded.has(folder)) app.expanded.delete(folder);
        else app.expanded.add(folder);
        const focused = el("tree").contains(document.activeElement);
        drawTree();
        if (focused) [...el("tree").querySelectorAll(".tree-button")].find((b) => b.dataset.path === page)?.focus();
      },
      renameEntry: (node, button) => renameEntryInline(node, button),
      trashEntry: (node, button) => trashEntry(node, button),
      entryMenu: (node, x, y, button) => openEntryMenu(node, x, y, button),
    },
  );
  el("tree").scrollTop = top;
}

// The page's own items, in its View menu and its right-click menu: add, change or remove the
// cover, and show or hide "Linked from". For a page that is not open, the cover items open it
// first, since the cover is written into the page.
function pageItems(path) {
  const c = strings.pageMenu;
  const open = app.current && app.current.path === path;
  const withPage = (run) => async () => {
    if (!open) await openNote(path);
    if (app.current && app.current.path === path) await run();
  };
  const items = [];
  if (open && currentCover()) items.push({ label: c.changeCover, run: chooseCover }, { label: c.removeCover, run: removeCover });
  else items.push({ label: c.addCover, run: withPage(chooseCover) });
  const linked = pagePrefs(path).linkedFrom;
  items.push({ label: c.linkedFrom, current: linked, run: () => setLinkedFrom(path, !linked) });
  const archived = open ? readArchived(app.current.parts.front) : app.archived.has(path);
  items.push({ label: archived ? c.unarchive : c.archive, run: () => setArchived(path, !archived) });
  return items;
}

// The menu for one entry: Rename, Move to when there is somewhere to move it, and Delete. A page
// also gets its own items (cover, Linked from).
function openEntryMenu(node, x, y, button) {
  const c = strings.contextMenu;
  const offlineItem = { label: c.offline, run: () => chooseOffline(node.path, node.name.replace(/\.md$/i, "")) };
  // An entry that is only on another device can be brought here or have its choice changed.
  if (node.missing) {
    const items = node.kind === "folder" ? [offlineItem] : [{ label: c.bringHere, run: () => openMissing(node.path, button) }, offlineItem];
    openContextMenu(x, y, items, { returnFocus: button });
    return;
  }
  const items = [];
  const page = node.kind !== "folder" && /\.md$/i.test(node.path);
  if (page && roomForTabs()) items.push({ label: c.newTab, run: () => openInNewTab(node.path) });
  if (page) items.push({ label: strings.subpages.add, run: () => void createSubpage(node.path) });
  // The folder itself is not in the list, so what can be done with a folder (sharing it, keeping
  // it on this device) is one step further.
  if (node.folder) items.push({ label: strings.subpages.folder, run: () => openEntryMenu(node.folder, x, y, button) });
  items.push({ label: c.rename, run: () => renameEntryInline(node, button) });
  if (node.kind !== "folder" && /\.md$/i.test(node.path)) items.push(...pageItems(node.path));
  items.push({ label: c.icon, run: () => openFolderIconMenu(node, x, y, button) });
  const targets = moveTargets(node.path);
  if (targets.length) {
    const choose = () =>
      openContextMenu(x, y, targets.map((t) => ({ label: t.label, indent: t.depth, run: () => moveEntry(node.path, t.folder) })), {
        returnFocus: button,
        label: c.moveLabel,
      });
    items.push({ label: c.move, run: choose });
  }
  // Move up and down only show where there is a place to move to; Back to by name only in a
  // folder whose order was set by hand.
  const parent = parentOf(node.path);
  const siblings = renderedChildren(parent) || [];
  const pinned = pinnedNames(parent);
  const name = node.path.slice(node.path.lastIndexOf("/") + 1);
  if (!pinned.includes(name)) {
    if (neighbourOf(siblings, name, -1, pinned) !== null) items.push({ label: c.moveUp, run: () => stepEntry(node.path, -1) });
    if (neighbourOf(siblings, name, 1, pinned) !== null) items.push({ label: c.moveDown, run: () => stepEntry(node.path, 1) });
  }
  if (ordersOf(app.folderIcons).has(parent)) items.push({ label: c.byName, run: () => resetOrder(parent) });
  items.push(offlineItem);
  if (node.kind === "folder" || /\.md$/i.test(node.path)) items.push({ label: c.share, run: () => chooseShare(node) });
  // No question is asked: Delete only moves the entry to the trash, where it can be restored.
  items.push({ label: c.delete, run: () => trashEntry(node, button) });
  openContextMenu(x, y, items, { returnFocus: button });
}

// Every folder `path` could be moved into, the top of the vault first, in list order.
function moveTargets(path) {
  const inside = /\.md$/i.test(path) ? subpagesOf(path) : null;
  const list = [];
  if (canMoveInto(path, "")) list.push({ folder: "", label: strings.contextMenu.moveTop, depth: 0 });
  for (const entry of app.entries) {
    if (entry.kind === "folder" && canMoveInto(path, entry.path) && !(inside && isInside(entry.path, inside))) list.push({ folder: entry.path, label: entry.name, depth: entry.path.split("/").length });
  }
  return list;
}

// Moves a page or folder into another folder (from a drag or from the menu).
// `position` ({ place: "before" | "after", ref: path }) puts the entry next to another one, in
// the folder `folder`, and keeps that order (0.8.6). Without it the entry is only moved.
async function moveEntry(path, folder, position = null) {
  const inside = /\.md$/i.test(path) ? subpagesOf(path) : null;
  // A page cannot go into its own subpages.
  if (inside && isInside(folder, inside)) return;
  try {
    // An open page is saved first, so nothing typed so far is written to the old place.
    if (app.autosave) await app.autosave.flush();
    let newPath = path;
    if (parentOf(path) !== folder) {
      const plan = inside ? await planLinkUpdates(path, inside) : null;
      newPath = await backend.move(path, folder, Boolean(inside));
      await followMove(path, newPath, inside);
      if (plan) await applyLinkUpdates(plan, path, newPath);
    }
    if (position) await placeEntry(newPath, folder, position);
    if (folder) app.expanded.add(folder); // so the result can be seen
  } catch (error) {
    logProblem("move failed", error);
    showBanner(errorText(error));
  }
  await refreshTree();
}

// Puts an entry before or after another in a folder's list. What is shown now becomes the saved
// order, so only the entry that was dragged changes place.
async function placeEntry(path, folder, { place, ref }) {
  const shown = (renderedChildren(folder) || []).map((name) => name);
  const moved = path.slice(path.lastIndexOf("/") + 1);
  const refName = ref.slice(ref.lastIndexOf("/") + 1);
  await changeFolderIcons((parsed) => withPlacement(parsed, folder, shown.includes(moved) ? shown : [...shown, moved], moved, place, refName));
}

// The names inside a folder in the order the sidebar shows them now.
function renderedChildren(folder) {
  const root = buildTree(withMissing(app.entries, app.offline.notHere), ordersOf(app.folderIcons));
  let node = root;
  for (const part of folder ? folder.split("/") : []) node = node?.children.find((child) => child.kind === "folder" && child.name === part);
  // A folder that is drawn inside its page has no place of its own in the list.
  return node ? nestSubpages(node.children, fixedFolders()).map((child) => child.name) : null;
}

// The top folders that always go first (the inbox, Shared with me): they cannot be moved up or
// down, and no other entry is moved past them.
const pinnedNames = (folder) => (folder === "" ? [app.settings.inboxFolder, SHARED_WITH_ME].filter((name) => name && !name.includes("/")) : []);

// Moves an entry one place up or down in its folder (the menu items Move up and Move down).
async function stepEntry(path, step) {
  const folder = parentOf(path);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const shown = renderedChildren(folder);
  if (!shown) return;
  if (app.autosave) await app.autosave.flush();
  await changeFolderIcons((parsed) => withStep(parsed, folder, shown, name, step, pinnedNames(folder)));
  await refreshTree();
}

// Lists a folder by name again (the menu item Back to by name).
async function resetOrder(folder) {
  await changeFolderIcons((parsed) => withoutOrder(parsed, folder));
  await refreshTree();
}

// Renames a folder or a page in the list, in place. Enter keeps the new name, Escape or
// leaving the field is handled below. The vault refuses names that already exist.
function renameEntryInline(node, button) {
  const path = node.path;
  const isFolder = node.kind === "folder";
  const label = button.querySelector(".tree-label");
  if (!label) return;
  const input = document.createElement("input");
  input.type = "text";
  input.className = "inline-rename";
  input.value = label.textContent;
  input.maxLength = 100;
  input.setAttribute("aria-label", isFolder ? strings.contextMenu.renameFolderLabel : strings.contextMenu.renamePageLabel);
  // A text field inside a button does not work properly (a click in it counts as a click on the
  // button and takes the focus away), so the button is swapped for a plain box with the same
  // icons and the field.
  const holder = document.createElement("div");
  holder.className = "tree-button tree-renaming";
  for (const child of [...button.children]) if (child !== label) holder.append(child.cloneNode(true));
  holder.append(input);
  button.replaceWith(holder);
  input.focus();
  input.select();
  let finished = false;
  const finish = async (commit) => {
    if (finished) return;
    finished = true;
    const wanted = input.value.trim();
    if (commit && wanted && wanted !== label.textContent) {
      try {
        // An open page is saved first, so nothing typed so far is written to the old name.
        if (app.autosave) await app.autosave.flush();
        const inside = isFolder ? null : subpagesOf(path);
        const plan = await planLinkUpdates(path, inside);
        const newPath = await backend.rename(path, wanted, Boolean(inside));
        await followMove(path, newPath, inside);
        if (app.current) el("title").value = noteTitle(app.current.path);
        await applyLinkUpdates(plan, path, newPath);
      } catch (error) {
        logProblem("rename failed", error);
        showBanner(errorText(error));
      }
    }
    await refreshTree();
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") finish(true);
    if (event.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

// After a folder is renamed, paths that started with the old name must follow it.
function remapPaths(oldPath, newPath) {
  const fix = (p) => (p === oldPath || p.startsWith(oldPath + "/") ? newPath + p.slice(oldPath.length) : p);
  app.recent = app.recent.map(fix);
  app.nav.remap(fix);
  app.expanded = new Set([...app.expanded].map(fix));
  app.selectedFolder = fix(app.selectedFolder);
  if (app.current) app.current.path = fix(app.current.path);
  app.folds = new Map([...app.folds].map(([path, flags]) => [fix(path), flags]));
  app.places = new Map([...app.places].map(([path, place]) => [fix(path), place]));
  if (app.pageInEditor) app.pageInEditor = fix(app.pageInEditor);
  if (app.tabShown) app.tabShown = fix(app.tabShown);
  setTabs(remapTabs(app.tabs, fix));
  // What the moved pages remember goes along (pageprefs.js).
  app.settings.pageViews = movePages(app.settings.pageViews, oldPath, newPath);
  saveSettings();
}


// ---------- links after a rename ----------

// Before a page is renamed: which pages link to it, found by the same search as "Linked from",
// and the same for the pages inside it (a link such as [[Biology/Cells]] names the page above).
// Nothing is changed yet. Returns null for a folder (renaming a folder keeps every page name, so
// links by name still work) or when the search fails; the rename goes on either way.
const MAX_SUBPAGE_PLANS = 200;

async function planLinkUpdates(path, folder = null) {
  if (!/\.md$/i.test(path)) return null;
  try {
    const pages = notePaths();
    const moving = movedPages(pages, path, path, folder);
    const holders = new Map();
    let truncated = moving.length > MAX_SUBPAGE_PLANS;
    for (const { oldPath } of moving.slice(0, MAX_SUBPAGE_PLANS)) {
      const result = await backend.backlinks(oldPath);
      holders.set(oldPath, result.items.map((item) => item.path));
      truncated ||= Boolean(result.truncated);
    }
    return { pages, folder, holders, truncated };
  } catch (error) {
    logProblem("links before rename failed", error);
    return null;
  }
}

// Pictures made by a background PDF import go at the end of the page they were asked for. When
// that page is open they go in through the editor (or the source box), so the page's own saving
// stays in charge of the file; when it is not open the file is read and written back with the
// version it had, like any other change to a page that is not open.
async function addPicturesToPage(path, pages) {
  const blocks = pages.map((page) => writeImage({ attrs: { alt: page.alt, path: page.path } }));
  if (app.current && app.current.path === path) {
    if (app.mode === "source") {
      const box = el("source");
      box.value = `${box.value.replace(/\s*$/, "")}\n\n${blocks.join("\n\n\n")}\n`;
      box.dispatchEvent(new Event("input"));
    } else {
      const content = pages.flatMap((page) => [{ type: "imageBlock", attrs: { alt: page.alt, path: page.path } }, { type: "paragraph" }]);
      app.editor.commands.insertContentAt(app.editor.state.doc.content.size, content);
    }
    return;
  }
  const note = await backend.readNote(path);
  const added = `\n\n${blocks.join("\n\n\n")}\n`;
  const text = note.text.replace(/\s*$/, "") + (note.text.includes("\r\n") ? added.replace(/\n/g, "\r\n") : added);
  await backend.writeNote(path, text, note.version);
}

// After the page was renamed: points the links in the pages found by `planLinkUpdates` at the new
// name. A page that cannot be written (it changed meanwhile, say) is skipped and counted, and the
// rename itself is never undone. The open page is reloaded if it was one of the changed ones.
async function applyLinkUpdates(plan, oldPath, newPath) {
  if (!plan) return;
  const moved = movedPages(plan.pages, oldPath, newPath, plan.folder);
  const placeNow = new Map(moved.map((m) => [m.oldPath, m.newPath]));
  const changed = new Set();
  let failed = 0;
  let reopen = false;
  // One page after the other: `pages` is the list as if only the ones before had moved.
  let pages = plan.pages;
  const done = new Map();
  for (const step of moved) {
    const found = plan.holders.get(step.oldPath);
    if (!found) continue;
    // The renamed page may link to itself; it is not in the list of pages linking to it.
    for (const holder of new Set([...found, step.oldPath])) {
      const now = placeNow.get(holder) || holder;
      const from = done.get(holder) || holder;
      try {
        const note = await backend.readNote(now);
        const text = rewriteLinks(note.text, { pages, oldPath: step.oldPath, newPath: step.newPath, from, fromAfter: holder === step.oldPath ? step.newPath : from });
        if (text === null) continue;
        await backend.writeNote(now, text, note.version);
        changed.add(now);
        if (app.current && app.current.path === now) reopen = true;
      } catch (error) {
        failed++;
        logProblem("link update failed", error);
      }
    }
    pages = pages.map((p) => (p === step.oldPath ? step.newPath : p));
    done.set(step.oldPath, step.newPath);
  }
  if (reopen) {
    const open = app.current.path;
    if (app.autosave) app.autosave.cancel();
    app.current = null;
    app.lastSavedText = null;
    await openNote(open);
  }
  if (failed || plan.truncated) showBanner(strings.links.someNotUpdated);
  else if (changed.size) showToast(changed.size === 1 ? strings.links.updatedOne : fill(strings.links.updated, { count: changed.size }));
}

// ---------- pages inside a page (1.0.6, see subpages.js) ----------

// The top folders that are never drawn inside a page of the same name.
const fixedFolders = () => pinnedNames("");
// The folder with a page's subpages, or null when it has none.
const subpagesOf = (path) => (fixedFolders().includes(path.replace(/\.md$/i, "")) ? null : subpageFolder(app.entries, path));

// A page (with its subpages) or a folder has a new path: everything the app remembers follows.
async function followMove(oldPath, newPath, folder) {
  remapPaths(oldPath, newPath);
  await carryFolderIcons(oldPath, newPath);
  await carryEventFolders(oldPath, newPath);
  if (folder) await followMove(folder, newPath.replace(/\.md$/i, ""), null);
}

let makingSubpage = false;

// Makes a page inside `parent` and opens it. `link(name)` is called once the page exists, to write
// the link to it where the person was typing (the "/page" menu item).
async function createSubpage(parent, link = null) {
  // Two quick presses must not make two pages.
  if (makingSubpage || !parent) return;
  makingSubpage = true;
  try {
    if (app.autosave) await app.autosave.flush();
    const wanted = parent.replace(/\.md$/i, "");
    const { entries } = await backend.tree();
    let folder = entries.find((e) => e.kind === "folder" && e.path === wanted)?.path;
    if (!folder) {
      folder = await backend.createFolder(parentOf(parent), noteTitle(parent));
      // Another folder already has this name in other capitals: the page would not be found there.
      if (folder !== wanted) {
        await backend.trash(folder);
        throw new BackendError("already_exists");
      }
    }
    const path = await backend.createNote(folder, strings.newNoteTitle);
    for (let dir = folder; dir; dir = parentOf(dir)) app.expanded.add(dir);
    await refreshTree();
    // Only while the page the person was typing in is still the one on screen.
    if (link && app.current && app.current.path === parent) {
      link(linkNameFor(path, parent, createResolver(notePaths())));
      await app.autosave.flush();
    }
    await openNote(path);
    closeSidebarOnPhone();
    el("title").focus();
    el("title").select();
  } catch (error) {
    logProblem("create subpage failed", error);
    showBanner(errorText(error));
  } finally {
    makingSubpage = false;
  }
}

// The way back up, before the title of a page that lies in another page.
function showParentPage() {
  const button = el("parentPage");
  const parent = app.current ? parentPage(notePaths(), app.current.path, fixedFolders()) : null;
  button.hidden = !parent;
  if (!parent) return;
  button.textContent = `${noteTitle(parent)} /`;
  button.title = fill(strings.subpages.up, { name: noteTitle(parent) });
  button.onclick = () => void openNote(parent);
}

// ---------- trash ----------

const isInside = (path, folder) => path === folder || path.startsWith(folder + "/");

// Moves a page or folder to the trash. The open page is saved first, so what was typed last is
// in the trash copy too, and is closed afterwards if it was the one deleted (or inside it).
async function trashEntry(node, button) {
  try {
    if (app.autosave) await app.autosave.flush();
    // The pages inside a page go with it. They are an item of their own in the trash, and go first:
    // if that fails, the page is still there to hold them.
    const inside = node.kind === "folder" ? null : subpagesOf(node.path);
    if (inside) await backend.trash(inside);
    const isGone = (path) => isInside(path, node.path) || Boolean(inside && isInside(path, inside));
    if (inside && app.current && isGone(app.current.path) && app.current.path !== node.path) app.autosave.cancel();
    await backend.trash(node.path);
    const closing = app.current && isGone(app.current.path);
    // The page is gone from its place, so a save must not be tried for it again.
    if (closing) {
      app.autosave.cancel();
      app.current = null;
    }
    app.recent = app.recent.filter((p) => !isGone(p));
    setTabs(dropTabs(app.tabs, (p) => isGone(p)));
    app.expanded = new Set([...app.expanded].filter((p) => !isGone(p)));
    if (isGone(app.selectedFolder)) app.selectedFolder = parentOf(node.path);
    if (inside) showToast(fill(strings.subpages.trashed, { name: node.name.replace(/\.md$/i, "") }));
    else showToast(fill(strings.trash.movedToTrash, { name: node.name.replace(/\.md$/i, "") }));
    // With other tabs open, the next one takes the deleted page's place.
    if (closing) await (app.tabs.list.length ? openNote(app.tabs.list[app.tabs.active]) : showNoNote());
  } catch (error) {
    logProblem("trash failed", error);
    showBanner(errorText(error));
  }
  await refreshTree();
  // The entry that had the focus is gone; the list is the next best place for it.
  if (button && !button.isConnected) el("tree").querySelector(".tree-button")?.focus();
}

function openTrashDialog() {
  return openTrash(el("trash"), {
    api: {
      list: () => backend.trashList(),
      restore: (id) => backend.trashRestore(id),
      deleteForever: (id) => backend.trashDeleteForever(id),
      empty: () => backend.trashEmpty(),
    },
    onRestored(path, name) {
      for (let dir = parentOf(path); dir; dir = parentOf(dir)) app.expanded.add(dir);
      showToast(fill(strings.trash.restored, { name }));
    },
    onChanged: () => refreshTree(),
    onError(error) {
      logProblem("trash action failed", error);
      return error instanceof BackendError && error.code === "not_found" ? strings.trash.gone : errorText(error);
    },
  });
}

// ---------- search and commands ----------

function openSearch() {
  const c = strings.search.commands;
  const commands = [
    { label: c.newNote, run: createNote },
    { label: c.fromClipboard, run: newPageFromClipboard },
    { label: c.newFolder, run: createFolder },
    { label: c.settings, run: () => el("openSettings").click() },
    { label: c.trash, run: openTrashDialog },
    { label: c.tags, run: () => openTagsDialog() },
    { label: c.archive, run: openArchiveDialog },
    { label: c.sidebar, run: toggleSidebar },
  ];
  commands.push({ label: strings.import.command, run: () => void openImportDialog() });
  if (app.settings.graphView) commands.push({ label: strings.graph.command, run: () => void openGraphDialog() });
  if (app.settings.stats.on) commands.push({ label: strings.stats.command, run: () => void openStatsDialog() });
  if (app.settings.home.on) commands.push({ label: strings.home.command, run: () => void showNoNote() });
  if (app.settings.dailyNotes) commands.push({ label: c.daily, run: () => openDailyNote() });
  if (app.settings.templates) commands.push({ label: c.template, run: openTemplatesDialog });
  if (app.settings.study) commands.push({ label: strings.study.label, run: openStudyDialog });
  if (app.settings.calendar) commands.push({ label: c.calendar, run: showCalendar });
  if (app.current) commands.push({ label: c.favorite, run: toggleFavorite }, { label: c.archivePage, run: () => setArchived(app.current.path, !readArchived(app.current.parts.front)) }, { label: c.history, run: () => openHistoryDialog() }, { label: strings.ink.command, run: () => (app.ink?.active ? null : pressInk()) }, { label: c.canvas, run: toggleCanvas }, { label: c.split, run: toggleSplit }, { label: c.source, run: pressMarkdown });
  if (app.current && !isAndroid) commands.push({ label: c.exportPage, run: exportCurrentPage }, { label: c.printPage, run: printCurrentPage });
  openPalette(el("palette"), {
    recent: () => app.recent.filter((p) => p !== (app.current && app.current.path) && !app.archived.has(p)),
    commands,
    search: async (query) => {
      const found = await backend.search(query, SEARCH_LIMIT);
      return { ...found, hits: withoutCalendar(found.hits) };
    },
    searchElsewhere: (query) => backend.searchElsewhere(query),
    // A page that is not here (found by its title, or by another device) is brought first.
    openPage: (path, away) => (away || app.offline.notHere.includes(path) ? openMissing(path) : openNote(path)),
  });
}

// Ctrl+K opens the search box from anywhere. In the editor with text selected it keeps its
// older job, adding a link, so that shortcut does not change.
// Ctrl+Shift+O opens the folder menu from the keyboard, so another folder is two keys away.
function folderShortcut(event) {
  const wanted = (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === "o";
  if (!wanted || event.isComposing || isAndroid) return;
  if (document.querySelector("dialog[open]")) return;
  event.preventDefault();
  if (document.querySelector(".folder-menu")) return;
  showFolderMenu();
}

function searchShortcut(event) {
  const wanted = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k";
  if (!wanted || event.isComposing) return;
  if (app.editor && app.editor.isFocused && !app.editor.state.selection.empty) return;
  if (document.querySelector("dialog[open]:not(#palette)")) return;
  event.preventDefault();
  const palette = el("palette");
  if (palette.open) palette.querySelector("input")?.select();
  else openSearch();
}

// Ctrl+F finds a word in the text of the open page and in the PDFs shown in it. It is only
// there while the page is shown as text; in the markdown view and on the canvas the keys keep
// their usual job. There is no button for it: the shortcut is the whole feature.
function findShortcut(event) {
  const wanted = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f";
  if (!wanted || event.isComposing || !app.find) return;
  if (!app.current || !app.editor || el("editor").hidden) return;
  if (document.querySelector("dialog[open]")) return;
  event.preventDefault();
  // Text that is selected on one line is where the search starts. The browser's own selection is
  // read (not the editor's copy of it, which can be a moment behind a double click).
  const selection = window.getSelection();
  const picked = selection && selection.anchorNode && el("editor").contains(selection.anchorNode) ? selection.toString().trim() : "";
  app.find.open(picked && picked.length <= 100 && !picked.includes("\n") ? picked : "");
}

// ---------- starting on the page that was open last ----------

let lastPageTimer = null;

// The page is written to the settings a moment after it opens, not at once, so clicking quickly
// through pages does not write the settings file for each one.
function rememberLastPage(path) {
  if (!app.settings.vaultPath) return;
  app.settings.lastPage = { vault: app.settings.vaultPath, path };
  clearTimeout(lastPageTimer);
  lastPageTimer = setTimeout(saveSettings, 1500);
}

// Only at the start of the app (also after Android closed it to free memory), and only when the
// page is still in this folder. A page that is gone is simply not opened, with no message.
async function reopenLastPage() {
  const last = app.settings.lastPage;
  if (!app.settings.reopenLast || !last || last.vault !== app.settings.vaultPath) return;
  if (last.path !== CALENDAR_TAB && !app.entries.some((entry) => entry.kind === "note" && entry.path === last.path)) return;
  await openNote(last.path);
}

// ---------- Back and Forward ----------

// Every page the person opens gets an entry in the browser's own history, carrying its position
// in `app.nav`. That is what makes the Android back gesture useful: it goes to the page seen
// before instead of leaving the app, and only leaves from the first page. Back and Forward
// here use the same history, so the buttons and the gesture always agree.
// Open windows such as Settings add their own entries on top (backlayers.js), so the gesture
// closes them first. A page entry waits until a window that just closed has taken its entry back.
function recordVisit(path) {
  if (!app.navigating) {
    const position = app.nav.visit(path);
    whenSettled(() => {
      if (position === 0) history.replaceState({ nav: 0 }, "");
      else if (position !== null) history.pushState({ nav: position }, "");
    });
  }
  drawNavButtons();
}

function drawNavButtons() {
  el("navBack").disabled = !app.nav.canBack();
  el("navForward").disabled = !app.nav.canForward();
}

async function goThroughHistory(event) {
  if (backThroughLayers(event)) return;
  const path = app.nav.goto(event.state && event.state.nav);
  if (path === null) return;
  app.navigating = true;
  try {
    await openNote(path);
  } finally {
    app.navigating = false;
    drawNavButtons();
  }
}

// ---------- tabs ----------

let tabsTimer = null;

function setTabs(tabs) {
  app.tabs = tabs;
  paintTabs();
  const vault = app.settings.vaultPath;
  if (!vault || JSON.stringify(app.settings.tabs[vault]) === JSON.stringify(tabs)) return;
  app.settings.tabs[vault] = tabs;
  clearTimeout(tabsTimer);
  tabsTimer = setTimeout(saveSettings, 1500);
}

function paintTabs() {
  drawTabs(el("tabbar"), {
    list: app.tabs.list,
    current: shownPath(),
    title: (path) => (path === CALENDAR_TAB ? strings.calendar.button : noteTitle(path)),
    open: openNote,
    close: closeTabOf,
  });
}

function pruneTabs() {
  const there = new Set(notePaths());
  const calendar = (path) => path === CALENDAR_TAB && app.settings.calendar;
  setTabs(dropTabs(app.tabs, (path) => path !== shownPath() && !calendar(path) && !there.has(path)));
}

// A narrow screen has no room for a row of tabs, so none is offered there (style.css hides it).
const roomForTabs = () => !window.matchMedia("(max-width: 700px)").matches;

async function openInNewTab(path) {
  // The page on show gets its tab first, if it somehow has none.
  setTabs(newTab(app.tabs, path));
  await openNote(path);
}

async function closeTabOf(path) {
  const open = shownPath() === path;
  setTabs(closeTab(app.tabs, path));
  if (!open) return;
  app.tabShown = null;
  const next = app.tabs.list[app.tabs.active];
  await (next ? openNote(next) : showNoNote());
}

// Ctrl+W closes the open tab; Ctrl+Tab and Ctrl+Shift+Tab move along them. A browser keeps
// these keys for its own tabs, so they only do something in the app.
function tabShortcut(event) {
  if (!event.ctrlKey || event.altKey || event.metaKey || app.tabs.list.length < 2) return;
  if (document.querySelector("dialog[open]") || !roomForTabs()) return;
  const closing = !event.shiftKey && event.key.toLowerCase() === "w";
  if (!closing && event.key !== "Tab") return;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat || !shownPath()) return;
  if (closing) closeTabOf(shownPath());
  else openNote(tabAlong(app.tabs, event.shiftKey ? -1 : 1));
}

// ---------- the open note ----------

async function showNoNote() {
  await closeCurrentNote();
  tellOpenPage(null);
  hideNoteParts();
  await showHomeOrEmpty();
}

// With nothing open the page shows the home screen when it is switched on, and a short line when not.
// The home screen's code is fetched only the first time it is wanted.
async function showHomeOrEmpty() {
  const home = normalizeHome(app.settings.home);
  if (!home.on) {
    hideHome();
    el("empty").hidden = false;
    return;
  }
  try {
    const [{ drawHome }, rules, { isoDate }] = await Promise.all([import("./homeview.js"), import("./homerules.js"), import("./daynotes.js")]);
    // A page was opened while this was loading.
    if (app.current || app.calendar) return;
    const today = isoDate(new Date());
    const have = new Set(app.entries.filter((entry) => entry.kind === "note").map((entry) => entry.path));
    const titled = (paths) => rules.listedPages(paths, (path) => have.has(path)).map((path) => ({ path, title: noteTitle(path) }));
    let events = null;
    if (app.settings.calendar && home.widgets.today) events = rules.todaysEvents(await homeEvents(), today);
    if (app.current || app.calendar) return;
    drawHome(el("homePage"), { widgets: home.widgets, strip: rules.weekStrip(today), events, recent: titled(app.recent), favourites: titled([...app.favorites]), dailyOn: app.settings.dailyNotes }, { openPage: (path) => openNote(path), openDay: (iso) => openDailyNote(iso) });
    el("empty").hidden = true;
    el("homePage").hidden = false;
    el("openHome").setAttribute("aria-current", "page");
  } catch (error) {
    logProblem("home screen failed", error);
    el("homePage").hidden = true;
    el("empty").hidden = false;
  }
}

// The events of the calendar and of calendars from the internet, for the home screen's Today.
// Reminders (0.9.0). Nothing of them is loaded until they are switched on.
let remindersRunner = null;
async function refreshReminders() {
  const config = normalizeReminders(app.settings.reminders);
  if (!remindersRunner) {
    if (!config.on || !app.settings.calendar) return;
    const { createReminders } = await import("./reminders.js");
    remindersRunner = createReminders({
      backend,
      loadEvents: homeEvents,
      settings: () => ({ calendar: app.settings.calendar, reminders: app.settings.reminders }),
    });
    await remindersRunner.start();
    return;
  }
  await remindersRunner.refresh();
}

async function homeEvents() {
  const [store, subscribed, { entries }] = await Promise.all([import("./calendarstore.js"), import("./calendarsubs.js"), backend.tree()]);
  const own = await store.loadEvents(backend, entries, app.offline.notHere);
  const others = await subscribed.loadSubscribed({ list: backend.calsubList, read: backend.calsubRead });
  return subscribed.mergeEvents(own.events, others.events);
}

function hideHome() {
  el("homePage").hidden = true;
  el("openHome").removeAttribute("aria-current");
}

// Everything that belongs to a note: its text, drawing and the buttons above it.
function hideNoteParts() {
  el("editor").hidden = true;
  el("source").hidden = true;
  el("sourceToggle").hidden = true;
  el("findButton").hidden = true;
  el("viewButton").hidden = true;
  el("inkButton").hidden = true;
  el("canvasHost").hidden = true;
  el("title").hidden = true;
  // The block handle is fixed on screen, so it would stay over the calendar once the note is gone.
  for (const node of document.querySelectorAll(".gutter-handle, .gutter-plus, .gutter-menu")) node.hidden = true;
  drawFavorite();
  drawHistoryButton();
  setStatus("");
}

// The find bar was closed: back to the text without moving the page. With a text hit on show the
// cursor goes to it (that is where the person is looking); otherwise it stays where it was, but
// the page is not scrolled to it, which used to jump far away from what was being read.
function closeFind(place) {
  if (!app.editor) return;
  const chain = app.editor.chain();
  if (place) chain.setTextSelection(place.to);
  chain.focus(null, { scrollIntoView: false }).run();
}

// ---- the place a page was left (pageplace.js) ----

// The tops and bottoms of the text's blocks, and the top of the box the text scrolls in.
function blockEdges() {
  const nodes = [...app.editor.view.dom.children];
  const boxes = nodes.map((node) => node.getBoundingClientRect());
  return { tops: boxes.map((b) => b.top), bottoms: boxes.map((b) => b.bottom), viewTop: el("editor").getBoundingClientRect().top };
}

// Remembers where the open page is, before it is left or loaded again.
function rememberPlace() {
  if (!app.current || app.pageInEditor !== app.current.path || el("editor").hidden) return;
  const { tops, bottoms, viewTop } = blockEdges();
  const place = placeOf(tops, bottoms, viewTop);
  if (!place) return;
  const { from, to } = app.editor.state.selection;
  app.places.set(app.current.path, { ...place, from, to });
}

// Puts the page back where it was left, or at the top for a page not seen since the app started.
// Pictures above the place change the page's height as they load, so the place is put back again
// each time one loads, until the person scrolls, types or touches the page.
let placeWatch = null;
function restorePlace(path) {
  if (placeWatch) placeWatch();
  placeWatch = null;
  const scroller = el("editor");
  const place = app.places.get(path);
  if (!place) {
    scroller.scrollTop = 0;
    return;
  }
  const size = app.editor.state.doc.content.size;
  const clamp = (n) => Math.max(0, Math.min(n, size));
  try {
    app.editor.commands.setTextSelection({ from: clamp(place.from), to: clamp(place.to) });
  } catch {
    // A place that is no text any more: the cursor stays where the page put it.
  }
  // Once stopped (by scrolling, a key, a link to a heading, or after a while), a frame that was
  // already asked for does nothing either.
  let stopped = false;
  const apply = () => {
    if (stopped || app.current?.path !== path) return;
    const { tops, viewTop } = blockEdges();
    const top = scrollFor(place, tops, viewTop, scroller.scrollTop);
    if (top !== null) scroller.scrollTop = top;
  };
  apply();
  requestAnimationFrame(apply);
  const root = app.editor.view.dom;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    root.removeEventListener("load", onPicture, true);
    for (const name of ["wheel", "touchstart", "keydown", "pointerdown"]) scroller.removeEventListener(name, stop, true);
    if (placeWatch === stop) placeWatch = null;
  };
  // Only a picture that finished loading moves the page; small drawn icons (an SVG fires
  // "load" too when it is put on the page) must not pull the page back.
  function onPicture(event) {
    if (event.target instanceof HTMLImageElement) apply();
  }
  root.addEventListener("load", onPicture, true);
  for (const name of ["wheel", "touchstart", "keydown", "pointerdown"]) scroller.addEventListener(name, stop, true);
  // Long enough for the pictures of a long PDF to load; after that the page is left alone.
  const timer = setTimeout(stop, 4000);
  placeWatch = stop;
}

async function closeCurrentNote() {
  hideCalendar();
  rememberPlace();
  if (app.find) app.find.close({ quiet: true });
  await leaveInk();
  await leaveCanvas();
  if (app.autosave) await app.autosave.flush();
  if (app.autosave) app.autosave.cancel();
  app.current = null;
  app.lastSavedText = null;
  paintTabs();
}

// Tells the sync which page is open, so a shared page is synced every few seconds while it is
// open. Not being able to tell changes nothing else.
function tellOpenPage(path) {
  backend.pageOpen(path).catch((error) => logProblem("telling the open page failed", error));
}

async function openNote(path) {
  if (path === CALENDAR_TAB) return showCalendarPage();
  if (app.current && app.current.path === path) return;
  app.backToSplit = null;
  await closeCurrentNote();
  hideBanner();
  try {
    const note = await backend.readNote(path);
    showNote(path, note);
    // A page opens in the view it was left in on this device, or the one chosen in Settings.
    const view = pagePrefs(path).view;
    if (view !== "text") await enterCanvas(view);
  } catch (error) {
    logProblem("open note failed", error);
    showBanner(errorText(error));
    setTabs(closeTab(app.tabs, path));
    await showNoNote();
  }
  closeSidebarOnPhone();
}

// Puts a loaded page into the editor. This must not count as an edit the user can undo: if it
// did, pressing Undo straight after opening a page would go back to the empty editor, and
// autosave would then write that empty page over the real one.
function putInEditor(doc) {
  // What was remembered is read first: putting the page in changes the editor, and that must
  // not be taken for the person unfolding everything.
  const remembered = app.current ? app.folds.get(app.current.path) : undefined;
  app.placingPage = true;
  try {
    app.editor.chain().setMeta("addToHistory", false).setContent(doc, { emitUpdate: false }).run();
    // Toggles are folded the first time a page is opened since the app started, and as they
    // were left after that.
    applyFolds(app.editor, remembered);
    app.pageInEditor = app.current ? app.current.path : null;
  } finally {
    app.placingPage = false;
  }
  rememberFolds();
}

// Keeps which toggles of the open page are folded, for as long as the app is open. While a
// page is being opened the editor still holds the page before it for a moment; what is seen
// then says nothing about the new page.
function rememberFolds() {
  if (app.placingPage || !app.current || app.pageInEditor !== app.current.path) return;
  app.folds.set(app.current.path, foldFlags(app.editor.state));
}

function showNote(path, note) {
  const { parts, doc } = loadNote(note.text, {
    parse: (md) => app.editor.markdown.parse(md),
    serialize: (json) => app.editor.markdown.serialize(json),
  });
  hideCalendar();
  app.current = { path, version: note.version, parts };
  setTabs(showTab(app.tabs, path, app.tabShown));
  app.tabShown = path;
  tellOpenPage(path);
  recordVisit(path);
  rememberLastPage(path);
  app.recent = [path, ...app.recent.filter((p) => p !== path)].slice(0, 20);
  app.lastSavedText = note.text;
  syncLinks();
  putInEditor(doc);
  el("empty").hidden = true;
  hideHome();
  el("title").hidden = false;
  el("sourceToggle").hidden = false;
  fillSource(note.text);
  applyMode();
  el("title").value = noteTitle(path);
  setStatus("");
  app.selectedFolder = parentOf(path);
  for (let dir = parentOf(path); dir; dir = parentOf(dir)) app.expanded.add(dir);
  drawTree();
  drawCover();
  drawHistoryButton();
  loadBacklinks(path);
  restorePlace(path);
  // A page that has ink shows it over the text; a page without costs one small read.
  // The same page shown again (changed on disk) also takes the drawing again, even when the ink
  // was all erased elsewhere, so no ink from before stays on the screen.
  if (pagePrefs(path).view === "text") void loadInk(path, app.inkPath === path);
}

// ---------- canvas (drawing) ----------

// The drawing of the open page lives in its own file next to the page (see canvas.rs), saved
// by its own autosave so drawing never waits for the text, and the text never waits for drawing.
function ensureCanvasView() {
  if (app.canvasView) return app.canvasView;
  app.canvasView = createCanvasView(el("canvasHost"), {
    // In the split view the canvas blocks in the text show each change at once (0.5.8), and
    // follow the pen while it draws, instead of waiting for the drawing to be saved.
    onChange: () => {
      app.canvasSave.touch();
      repaintCanvasBlocks();
    },
    onLive: () => {
      if (app.mode === "split") repaintCanvasBlocks();
    },
    onNotice: (text) => showToast(text),
    penButton: () => app.settings.penButton,
    snapShapes: () => app.settings.snapShapes,
    topLeftEdge: () => app.settings.canvasEdge === "topLeft",
    // The steps before and after an animation's step, while drawing it (0.7.0); this device only.
    onionSkin: {
      get: () => app.settings.onionSkin,
      set(on) {
        app.settings.onionSkin = on;
        saveSettings();
      },
    },
  });
  app.canvasSave = new Autosave({ delayMs: SAVE_DELAY_MS, save: saveCanvas, onStatus: setStatus });
  // Leaving the window (or the app being put away on a phone) ends a note being typed, so its
  // text reaches the autosave instead of waiting for a click that may never come.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) app.canvasView.finish();
  });
  return app.canvasView;
}

async function saveCanvas() {
  if (!app.current || !app.canvasView || app.canvasView.readOnly) return;
  const path = app.current.path;
  try {
    app.canvasVersion = await backend.writeCanvas(path, serializeCanvas(app.canvasView.canvas), app.canvasVersion);
  } catch (error) {
    if (error instanceof BackendError && error.code === "conflict") {
      // The file on disk wins, as for pages. Saving is switched off so it is never overwritten.
      app.canvasView.lock(strings.canvas.conflict);
      app.canvasSave.cancel();
      if (app.ink && app.ink.visible) {
        // Beside the canvas the canvas says it itself.
        if (!drawingOpen()) showBanner(strings.canvas.conflict);
        app.ink.redraw();
      }
      return;
    }
    logProblem("saving the drawing failed", error);
    throw error;
  }
}

// The drawing is on screen in two views: alone ("canvas") or beside the text ("split").
const drawingOpen = () => app.mode === "canvas" || app.mode === "split";

// A pen button that sends Page Down or Page Up (penkeys.js) does its chosen job while drawing:
// on the canvas, or with the pen out over the text. Anywhere else, in a dialog or in a text
// field, the key keeps its normal job.
function penKeyShortcut(event) {
  const target = event.target;
  const inTextField = Boolean(target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)));
  const action = penKeyAction({ key: event.key, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey, repeat: event.repeat, inTextField }, app.settings);
  if (!action || document.querySelector("dialog[open]")) return;
  let done = false;
  if (drawingOpen() && app.canvasView) done = app.canvasView.penKey(action);
  else if (app.ink && app.ink.active) done = app.ink.penKey(action);
  if (done) {
    event.preventDefault();
    event.stopPropagation();
  }
}

async function enterCanvas(mode = "canvas") {
  if (!app.current || app.mode === mode) return;
  if (!drawingOpen()) await leaveInk();
  if (drawingOpen()) {
    // Already loaded for this page: only the layout changes.
    app.mode = mode;
    applyMode();
    showInkBesideCanvas();
    repaintCanvasBlocks();
    if (mode === "canvas") app.canvasView.focus();
    return;
  }
  await leaveInk();
  if (app.mode === "source") await toggleSource();
  await app.autosave.flush();
  const view = ensureCanvasView();
  const path = app.current.path;
  let canvas = null;
  let problem = "";
  try {
    const file = await backend.readCanvas(path);
    app.canvasVersion = file ? file.version : null;
    if (file) {
      const read = parseCanvas(file.text);
      canvas = read.canvas || null;
      problem = read.problem || "";
    }
  } catch (error) {
    logProblem("opening the drawing failed", error);
    showBanner(strings.canvas.loadFailed);
    return;
  }
  if (!app.current || app.current.path !== path) return;
  app.mode = mode;
  applyMode();
  view.show(canvas, problem);
  // The canvas blocks in the text look the drawing up through inkPath. leaveInk cleared it, so
  // without this the split view showed "region could not be found" beside a drawing that has it.
  app.inkPath = path;
  showInkBesideCanvas();
  repaintCanvasBlocks();
  // In the split view the text keeps the cursor; the drawing is only looked at until it is touched.
  if (mode === "canvas") view.focus();
}

// With the text beside the canvas, the ink over the text is shown too (looking only; the pen button
// draws on it). It is in the same drawing the canvas has open. On the canvas alone there is no text.
function showInkBesideCanvas() {
  if (!app.ink) return;
  if (app.mode === "split") app.ink.show();
  else app.ink.hide();
}

// Saves what was drawn and goes back to the text. Safe to call when the canvas is not open.
async function leaveCanvas() {
  if (!drawingOpen()) return;
  // A sticky note still being typed is put into the drawing first, so it is part of the save.
  if (app.canvasView) app.canvasView.finish();
  if (app.canvasSave) await app.canvasSave.flush();
  if (app.canvasSave) app.canvasSave.cancel();
  app.mode = "editor";
  applyMode();
  // The text shows the drawing again (its regions in canvas blocks, and ink) as it was just saved.
  // Without a drawing for the text to use, the text has nothing to look regions up in.
  if (app.current && !(await loadInk(app.current.path, false))) {
    app.inkPath = null;
    if (app.ink) app.ink.hide();
  }
}

async function toggleCanvas() {
  await chooseView(() => (app.mode === "canvas" ? leaveCanvas() : enterCanvas("canvas")));
}

// The View button opens a menu of the ways to show this page. The names are the places you
// will go; the one you are in is ticked. The Markdown view counts as Text.
function openViewMenu() {
  const button = el("viewButton");
  const c = strings.canvas;
  const places = [
    ["text", c.viewText, leaveCanvas],
    ["canvas", c.viewCanvas, () => enterCanvas("canvas")],
    ["split", c.viewSplit, () => enterCanvas("split")],
  ];
  const here = app.mode === "canvas" || app.mode === "split" ? app.mode : "text";
  const rect = button.getBoundingClientRect();
  // The view, then what this page shows: its cover and its "Linked from" list (0.5.8, per page).
  const items = places.map(([name, label, run]) => ({ label, run: () => chooseView(run), current: name === here }));
  if (app.current) items.push(...pageItems(app.current.path));
  openContextMenu(Math.max(8, Math.min(rect.left, window.innerWidth - 168)), rect.bottom + 4, items, { returnFocus: button, label: c.viewMenuLabel });
}

async function toggleSplit() {
  await chooseView(() => (app.mode === "split" ? leaveCanvas() : enterCanvas("split")));
}

// ---------- drawing over the text ----------

// The ink of a page is kept in the same drawing file as the canvas (as `ink`), so it is read and
// saved by the same code. The canvas view object holds the drawing in memory for both; the ink
// layer only draws it over the text and adds strokes to it.
// Whether the ink of the open page has something the file does not: a stroke being drawn, or one
// waiting to be saved. Reading the file again then would lose it.
const inkBusy = () => Boolean((app.ink && app.ink.active) || (app.canvasSave && (app.canvasSave.pending || app.canvasSave.running)));

const inkDrawing = () =>
  app.canvasView && app.inkPath && app.current
    ? { canvas: app.canvasView.canvas, readOnly: app.canvasView.readOnly, live: app.canvasView.liveItems(), editing: app.canvasView.editing }
    : null;

// Reads the drawing of the open page for the text view. Without `force` it is only used when it
// already holds ink (a page nobody drew on costs nothing); with `force` an empty drawing is made
// ready to be drawn on. Returns whether the ink layer now has a drawing.
async function loadInk(path, force, given) {
  if (drawingOpen()) return false;
  // Ink being drawn or not yet saved is never replaced by the file (see inkBusy).
  if (app.inkPath === path && inkBusy()) return true;
  let file = null;
  if (given !== undefined) file = given;
  else {
    try {
      file = await backend.readCanvas(path);
    } catch (error) {
      logProblem("opening the drawing for the ink failed", error);
      if (force) showBanner(strings.canvas.loadFailed);
      return false;
    }
  }
  if (!app.current || app.current.path !== path || drawingOpen()) return false;
  if (app.inkPath === path && inkBusy()) return true;
  let canvas = null;
  let problem = "";
  if (file) {
    const read = parseCanvas(file.text);
    canvas = read.canvas || null;
    problem = read.problem || "";
  }
  // A drawing is also needed for the text when it holds regions that canvas blocks show.
  if (!force && !(canvas && (canvas.ink.length || canvas.frames.length || canvas.animations.length))) return false;
  const view = ensureCanvasView();
  app.canvasVersion = file ? file.version : null;
  view.show(canvas, problem);
  app.inkPath = path;
  app.ink.show();
  repaintCanvasBlocks();
  return true;
}

// Makes a new region in the page's drawing for a canvas block and gives its id, or null (with a
// calm message) when the drawing cannot take one. The drawing is loaded first when it is not yet.
async function createCanvasRegion() {
  const path = app.current && app.current.path;
  if (!path) return null;
  if (app.inkPath !== path && !(await loadInk(path, true))) return null;
  const d = inkDrawing();
  if (!d || d.readOnly) {
    showToast(strings.canvasBlock.readOnly);
    return null;
  }
  const canvas = d.canvas;
  if (canvas.frames.length >= FRAME_LIMITS.count) {
    showToast(strings.canvasBlock.full);
    return null;
  }
  canvas.frames.push({ id: makeFrameId(takenIds(canvas)), ...nextFrameRect(canvas), label: "" });
  app.canvasSave.touch();
  repaintCanvasBlocks();
  return canvas.frames[canvas.frames.length - 1].id;
}

// Makes a new animation in the page's drawing for an animation block and gives its id, or null
// (with a calm message) when the drawing cannot take one.
async function createAnimation() {
  const path = app.current && app.current.path;
  if (!path) return null;
  if (app.inkPath !== path && !(await loadInk(path, true))) return null;
  const d = inkDrawing();
  if (!d || d.readOnly) {
    showToast(strings.animationBlock.readOnly);
    return null;
  }
  const canvas = d.canvas;
  if (canvas.animations.length >= ANIMATION_LIMITS.count) {
    showToast(strings.animationBlock.full);
    return null;
  }
  const animation = newAnimation(canvas);
  canvas.animations.push(animation);
  app.canvasSave.touch();
  repaintCanvasBlocks();
  // The canvas opens beside the text on the new animation, ready to draw its first step.
  setTimeout(() => void openAnimation(animation.id), 0);
  return animation.id;
}

// Asks for a speed of one's own for an animation block (0.5 to 30 steps a second, decimals
// allowed). Resolves to the number, or null when the box was closed without one.
function askSpeed(now) {
  const t = strings.animationBlock;
  const dialog = el("speedBox");
  return new Promise((resolve) => {
    const form = document.createElement("form");
    form.method = "dialog";
    const heading = textElement("h2", t.speedTitle);
    const label = document.createElement("label");
    label.className = "dialog-field";
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.id = "speedInput";
    input.value = String(now);
    label.append(textElement("span", t.speedLabel), input);
    const wrong = textElement("p", t.speedWrong, "dialog-error");
    wrong.hidden = true;
    wrong.setAttribute("role", "alert");
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    let answer = null;
    const cancel = buttonElement(t.speedCancel, () => dialog.close());
    const ok = buttonElement(t.speedOk, () => {}, true);
    ok.type = "submit";
    actions.append(cancel, ok);
    form.append(heading, label, wrong, actions);
    form.addEventListener("submit", (event) => {
      const fps = parseFps(input.value);
      if (fps === null) {
        // Nothing is saved until the number is one the block can use.
        event.preventDefault();
        wrong.hidden = false;
        input.focus();
        return;
      }
      answer = fps;
    });
    dialog.replaceChildren(form);
    dialog.addEventListener("close", () => resolve(answer), { once: true });
    dialog.showModal();
    input.select();
  });
}

// Opens the canvas beside the text (the split view) and starts editing an animation there.
async function openAnimation(id, step = 0) {
  if (!app.current) return;
  if (app.canvasSave) await app.canvasSave.flush();
  if (!drawingOpen()) await enterCanvas("split");
  if (app.canvasView && !app.canvasView.editAnimation(id, step)) showToast(strings.animationBlock.cannotEdit);
}

async function startInk() {
  if (!app.current || !app.ink || app.ink.active) return;
  if (drawingOpen()) await leaveCanvas();
  if (app.mode === "source") await toggleSource();
  if (app.inkPath !== app.current.path && !(await loadInk(app.current.path, true))) return;
  app.ink.start();
  applyMode();
}

// Stops drawing and saves what was drawn. The ink stays on the text.
async function stopInk() {
  if (!app.ink || !app.ink.active) return;
  app.ink.stop();
  if (app.canvasSave) await app.canvasSave.flush();
  applyMode();
}

// Takes the ink off the screen (another page is opening) after saving it. Safe to call when it is not shown.
async function leaveInk() {
  if (!app.ink || !app.ink.visible) return;
  // Beside the canvas the drawing is the canvas's: leaveCanvas saves it and lets it go.
  if (drawingOpen()) {
    app.ink.hide();
    return;
  }
  app.ink.stop();
  if (app.canvasSave) {
    await app.canvasSave.flush();
    app.canvasSave.cancel();
  }
  app.ink.hide();
  app.inkPath = null;
}

// ---------- Markdown and the pen, also from the split view ----------

// Both are offered in the split view too, because the text is on show there. They need the whole
// width (and the pen over the text uses the same drawing as the canvas beside it), so the split
// view makes way and comes back when they are closed.
async function pressMarkdown() {
  if (!app.current) return;
  const path = app.current.path;
  if (app.mode === "split") {
    await leaveCanvas();
    await toggleSource();
    app.backToSplit = path;
    return;
  }
  const back = app.mode === "source" && app.backToSplit === path;
  if (!back) app.backToSplit = null;
  await toggleSource();
  if (back) await returnToSplit();
}

async function pressInk() {
  if (!app.current || !app.ink) return;
  const path = app.current.path;
  if (app.ink.active) {
    await stopInk();
    if (app.backToSplit === path) await returnToSplit();
    return;
  }
  const split = app.mode === "split";
  await startInk();
  app.backToSplit = split && app.ink.active ? path : null;
}

async function returnToSplit() {
  app.backToSplit = null;
  if (app.current && app.mode === "editor") await enterCanvas("split");
}

// ---------- markdown source view ----------

// A text box turns every line ending into "\n" inside. A note with Windows line endings
// (all "\r\n") is shown with "\n" and gets "\r\n" back when saved, so nothing changes. A note
// that mixes both cannot be given back exactly, so it is shown read-only.
// The page id is left out of the box and put back when the box is read (hideNoteId).
function fillSource(fullText) {
  const box = el("source");
  const { text, hidden } = hideNoteId(fullText);
  app.hiddenId = hidden;
  const crlfCount = (text.match(/\r\n/g) || []).length;
  const lfCount = (text.match(/\n/g) || []).length;
  const loneCr = /\r(?!\n)/.test(text);
  const consistent = !loneCr && (crlfCount === 0 || crlfCount === lfCount);
  app.lineEnding = crlfCount > 0 && consistent ? "\r\n" : "\n";
  box.readOnly = !consistent;
  box.value = text;
  box.setAttribute("aria-label", strings.source.textLabel);
}

function sourceText() {
  const value = el("source").value;
  return restoreNoteId(app.lineEnding === "\r\n" ? value.replace(/\n/g, "\r\n") : value, app.hiddenId);
}

// The text the open note has right now, without adding anything (no id is created here).
function plainCurrentText() {
  return composeNote(app.current.parts, app.editor.getJSON(), {
    serialize: (json) => app.editor.markdown.serialize(json),
    assignId: false,
  });
}

function applyMode() {
  const source = app.mode === "source" && app.current;
  const canvas = app.mode === "canvas" && app.current;
  const split = app.mode === "split" && app.current;
  el("editor").hidden = !app.current || source || canvas;
  el("source").hidden = !source;
  el("canvasHost").hidden = !canvas && !split;
  el("panes").classList.toggle("split", Boolean(split));
  // The find bar goes when the text is not on show (markdown view, canvas).
  if (app.find && (source || canvas)) app.find.close({ quiet: true });
  const view = el("viewButton");
  view.hidden = !app.current;
  const viewLabel = document.createElement("span");
  viewLabel.textContent = strings.canvas.view;
  view.replaceChildren(viewLabel, icon("chevronDown"));
  view.setAttribute("aria-label", strings.canvas.viewLabel);
  const inking = Boolean(app.ink && app.ink.active);
  const inkButton = el("inkButton");
  inkButton.hidden = !app.current || source || canvas;
  inkButton.replaceChildren(icon("pen"));
  inkButton.setAttribute("aria-label", strings.ink.buttonLabel);
  inkButton.title = strings.ink.button;
  inkButton.setAttribute("aria-pressed", String(inking));
  el("sourceToggle").hidden = !app.current || canvas || inking;
  el("findButton").hidden = !app.current || source || canvas;
  const toggle = el("sourceToggle");
  const sourceLabel = document.createElement("span");
  sourceLabel.className = "btn-label";
  sourceLabel.textContent = source ? strings.source.hide : strings.source.show;
  toggle.replaceChildren(icon("code"), sourceLabel);
  toggle.setAttribute("aria-label", source ? strings.source.hideLabel : strings.source.showLabel);
  toggle.setAttribute("aria-pressed", String(Boolean(source)));
  if (source && el("source").readOnly) showBanner(strings.source.mixedLineEndings);
  drawFavorite();
}

async function toggleSource() {
  if (!app.current) return;
  // The page's drawing stays loaded while the Markdown is shown, so the animations and canvas
  // blocks find it at once when the blocks come back. Without it they said "could not be found".
  const drawingPath = app.inkPath;
  await leaveInk();
  await leaveCanvas();
  if (app.mode === "editor") {
    // Only the ink over the text is put away; the drawing itself stays the page's drawing.
    app.inkPath = drawingPath;
    // The note on screen is the truth: show exactly what saving it would write.
    fillSource(plainCurrentText());
    app.mode = "source";
    applyMode();
    el("source").focus();
    return;
  }
  // Back to blocks. Whatever is in the box is saved first, then read again as blocks.
  await app.autosave.flush();
  const text = sourceText();
  const { parts, doc } = loadNote(text, {
    parse: (md) => app.editor.markdown.parse(md),
    serialize: (json) => app.editor.markdown.serialize(json),
  });
  app.current.parts = parts;
  if (app.inkPath === app.current.path && app.canvasView) app.ink.show();
  putInEditor(doc);
  app.mode = "editor";
  applyMode();
  drawCover();
}

function currentText() {
  const { current } = app;
  // The id is created once per open note, so every later save writes the same one.
  current.parts.front = withNoteId(current.parts.front, newNoteId());
  return composeNote(current.parts, app.editor.getJSON(), {
    serialize: (json) => app.editor.markdown.serialize(json),
    assignId: false,
  });
}

async function saveCurrent() {
  const { current } = app;
  if (!current) return;
  const path = current.path;
  // In source view the box is saved exactly as it is: no id is added, nothing is tidied.
  const text = app.mode === "source" ? sourceText() : currentText();
  if (text === app.lastSavedText) return;
  try {
    const before = app.lastSavedText;
    current.version = await backend.writeNote(path, text, current.version);
    app.lastSavedText = text;
    countWriting(before, text);
  } catch (error) {
    if (error instanceof BackendError && error.code === "conflict") {
      await resolveConflict(path, text);
      return;
    }
    logProblem("save failed", error);
    throw error;
  }
}

// Statistics (off until turned on): the words a save added are counted for today and this hour. The numbers
// are written to the settings at most once in half a minute, not on every save.
let statsTimer = null;
function countWriting(before, after) {
  if (!app.settings.stats.on || typeof before !== "string") return;
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  app.settings.stats = recordWriting(app.settings.stats, { iso, hour: now.getHours(), before, after });
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    saveSettings();
  }, 30000);
}

// The graph view reads the pages of the open folder (up to a limit) the first time it is opened, and not before.
async function openGraphDialog() {
  try {
    if (app.autosave) await app.autosave.flush();
    const { openGraph } = await import("./graphview.js");
    const { MAX_NODES } = await import("./graphrules.js");
    await openGraph(el("graphBox"), {
      load: async () => {
        const paths = app.entries.filter((entry) => entry.kind === "note" && !app.offline.notHere.includes(entry.path)).map((entry) => entry.path);
        const pages = [];
        for (let i = 0; i < Math.min(paths.length, MAX_NODES + 25); i += 20) {
          const batch = await Promise.all(paths.slice(i, i + 20).map(async (path) => ({ path, text: (await backend.readNote(path).catch(() => ({ text: "" }))).text })));
          pages.push(...batch);
        }
        return pages;
      },
      current: () => app.current?.path ?? null,
      open: (path) => openNote(path),
    });
  } catch (error) {
    logProblem("graph failed", error);
    showToast(strings.graph.failed);
  }
}

async function openStatsDialog() {
  try {
    const { openStats } = await import("./statsview.js");
    openStats(el("statsBox"), {
      stats: () => app.settings.stats,
      today: () => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      },
      clear: async () => {
        app.settings.stats = { ...app.settings.stats, days: {} };
        await saveSettings();
      },
    });
  } catch (error) {
    logProblem("statistics failed", error);
    showToast(strings.stats.failed);
  }
}

// Another program changed the file while it was open here. The file on disk wins, and
// what the user typed is kept as a separate note so nothing they wrote is lost.
async function resolveConflict(path, ownText) {
  let copied = true;
  try {
    const copyPath = await backend.createNote(parentOf(path), `${noteTitle(path)} (${strings.conflictCopySuffix})`);
    const empty = await backend.readNote(copyPath);
    await backend.writeNote(copyPath, ownText, empty.version);
  } catch (error) {
    copied = false;
    logProblem("conflict copy failed", error);
  }
  app.autosave.cancel();
  try {
    const fresh = await backend.readNote(path);
    showNote(path, fresh);
  } catch (error) {
    logProblem("reload after conflict failed", error);
    await showNoNote();
  }
  showBanner(copied ? strings.messages.conflict : strings.messages.conflictCopyFailed);
  await refreshTree();
}

// ---------- creating and renaming ----------

// Where "New page" and "New folder" put the new entry: in the selected folder, but only while
// that folder can be seen (it and every folder around it are open). With everything folded
// shut the new entry goes at the top, where it can be found and then dragged where it belongs,
// instead of landing in a folder that was only left selected earlier.
function creationFolder() {
  for (let dir = app.selectedFolder; dir; dir = parentOf(dir)) {
    if (!app.expanded.has(dir)) return "";
  }
  return app.selectedFolder;
}

async function createNote() {
  try {
    const path = await backend.createNote(creationFolder(), strings.newNoteTitle);
    for (let dir = parentOf(path); dir; dir = parentOf(dir)) app.expanded.add(dir);
    await refreshTree();
    await openNote(path);
    el("title").focus();
    el("title").select();
  } catch (error) {
    logProblem("create note failed", error);
    showBanner(errorText(error));
  }
}

async function createFolder() {
  try {
    const parent = creationFolder();
    const path = await backend.createFolder(parent, strings.newFolderName);
    app.selectedFolder = path;
    for (let dir = parentOf(path); dir; dir = parentOf(dir)) app.expanded.add(dir);
    await refreshTree();
    // The name is ready to type over straight away, like a new page's title.
    const made = [...el("tree").querySelectorAll("button.tree-button")].find((b) => b.dataset.path === path);
    if (made) renameEntryInline({ path, kind: "folder" }, made);
  } catch (error) {
    logProblem("create folder failed", error);
    showBanner(errorText(error));
  }
}

async function renameCurrent() {
  const { current } = app;
  const input = el("title");
  if (!current) return;
  const wanted = input.value.trim();
  if (!wanted || wanted === noteTitle(current.path)) {
    input.value = noteTitle(current.path);
    return;
  }
  try {
    await app.autosave.flush();
    const oldPath = current.path;
    const inside = subpagesOf(oldPath);
    const plan = await planLinkUpdates(oldPath, inside);
    const newPath = await backend.rename(oldPath, wanted, Boolean(inside));
    await followMove(oldPath, newPath, inside);
    // Another page may have been opened while the file was renamed.
    if (app.current) input.value = noteTitle(app.current.path);
    await refreshTree();
    await applyLinkUpdates(plan, oldPath, newPath);
  } catch (error) {
    logProblem("rename failed", error);
    showBanner(errorText(error));
    input.value = noteTitle(current.path);
  }
}

// ---------- daily notes, templates and the calendar (0.8.3) ----------

// Opens a page that was just made, with its folders unfolded.
async function showMade(path) {
  for (let dir = parentOf(path); dir; dir = parentOf(dir)) app.expanded.add(dir);
  await refreshTree();
  await openNote(path);
  closeSidebarOnPhone();
}

let openingDaily = false;

async function openDailyNote(day) {
  // Two quick presses must not make "2026-03-15" and "2026-03-15 2".
  if (openingDaily || !app.settings.dailyNotes) return;
  openingDaily = true;
  try {
    // Fetched only when used, like the calendar.
    const { dailyNote, isoDate } = await import("./daynotes.js");
    const iso = day || isoDate(new Date());
    if (app.autosave) await app.autosave.flush();
    // The list is asked again: a sync may just have brought today's note.
    const { entries } = await backend.tree();
    const path = await dailyNote(backend, entries, iso, new Date());
    if (app.offline.notHere.includes(path)) await openMissing(path);
    else await showMade(path);
  } catch (error) {
    logProblem("daily note failed", error);
    showBanner(strings.daily.failed);
  } finally {
    openingDaily = false;
  }
}

async function openTemplatesDialog() {
  if (!app.settings.templates) return;
  // Read now: the folder the page will go in is the one chosen when the box was opened.
  const parent = creationFolder();
  try {
    const [{ newPage, templatesIn }, { openTemplates }] = await Promise.all([import("./daynotes.js"), import("./templatebox.js")]);
    if (el("templateBox").open) return;
    openTemplates(el("templateBox"), templatesIn(app.entries), async (template, title) => {
      try {
        if (app.autosave) await app.autosave.flush();
        await showMade(await newPage(backend, { parent, title: title || strings.newNoteTitle, template, now: new Date() }));
      } catch (error) {
        logProblem("new page from template failed", error);
        showBanner(strings.templates.failed);
      }
    });
  } catch (error) {
    logProblem("templates failed", error);
    showBanner(strings.templates.failed);
  }
}

// Flashcards (0.9.0). Off until switched on; the code is only fetched when the box is opened.
// The pages are read to find the ones that hold cards, so a big vault takes a moment.
const MAX_PAGES_READ = 3000;
async function openStudyDialog() {
  if (!app.settings.study || el("studyBox").open) return;
  try {
    if (app.autosave) await app.autosave.flush();
    const [{ parseCards, parseStudy, studyText, joinStudy }, { openStudy }] = await Promise.all([import("./cardrules.js"), import("./studybox.js")]);
    const notes = app.allEntries.filter((entry) => entry.kind === "note" && !entry.path.startsWith("Trash/")).slice(0, MAX_PAGES_READ);
    const decks = [];
    for (const entry of notes) {
      const text = (await backend.readNote(entry.path))?.text;
      const cards = parseCards(entry.path, text);
      if (cards.length) decks.push({ path: entry.path, name: entry.path.replace(/\.md$/i, ""), cards });
    }
    let file = await backend.readStudy();
    let version = file ? file.version : null;
    openStudy(el("studyBox"), {
      decks,
      study: parseStudy(file ? file.text : null),
      today: new Date().toLocaleDateString("sv-SE"),
      loadImage: (path) => backend.readAttachment(pathForVault(path)),
      save: async (study) => {
        try {
          version = await backend.writeStudy(studyText(study), version);
        } catch {
          // A sync changed the file meanwhile: join the two and save that.
          const now = await backend.readStudy();
          version = await backend.writeStudy(studyText(joinStudy(study, parseStudy(now ? now.text : null))), now ? now.version : null);
        }
      },
    });
  } catch (error) {
    logProblem("flashcards failed", error);
    showBanner(strings.study.failed);
  }
}

function paintToolButtons() {
  el("openHome").hidden = !normalizeHome(app.settings.home).on;
  el("openDaily").hidden = !app.settings.dailyNotes;
  el("openTemplates").hidden = !app.settings.templates;
  el("openStudy").hidden = !app.settings.study;
  el("openCalendar").hidden = !app.settings.calendar;
}

const folderPaths = () => app.entries.filter((entry) => entry.kind === "folder").map((entry) => entry.path);
const calendarState = {};

// The calendar's place in tabs and in Back and Forward. Every note ends in ".md", so no note can
// ever have this name.
const CALENDAR_TAB = "scalenote:calendar";

// What the main part of the window shows: a note's path, the calendar, or null.
const shownPath = () => app.current?.path ?? (app.calendar ? CALENDAR_TAB : null);

const showCalendar = () => openNote(CALENDAR_TAB);

// The calendar is a page like any other: it takes the note's place, so the sidebar stays, and it
// has a tab and a step in Back and Forward. Its code is only fetched when it is used, so a
// switched-off calendar costs nothing.
async function showCalendarPage() {
  if (!app.settings.calendar || app.calendar) return;
  try {
    const [{ openCalendar }, store, subscribed] = await Promise.all([import("./calendarview.js"), import("./calendarstore.js"), import("./calendarsubs.js")]);
    await closeCurrentNote();
    // Another press, or another page, got here first.
    if (app.calendar || app.current) return;
    hideBanner();
    hideNoteParts();
    tellOpenPage(null);
    el("empty").hidden = true;
    hideHome();
    el("panes").hidden = true;
    el("viewTitle").hidden = false;
    el("calendarImport").hidden = false;
    el("calendarPage").hidden = false;
    app.calendar = openCalendar(el("calendarPage"), el("eventBox"), calendarApi(store, subscribed), calendarState);
    setTabs(showTab(app.tabs, CALENDAR_TAB, app.tabShown));
    app.tabShown = CALENDAR_TAB;
    recordVisit(CALENDAR_TAB);
    rememberLastPage(CALENDAR_TAB);
    el("openCalendar").setAttribute("aria-current", "page");
    drawTree();
  } catch (error) {
    logProblem("calendar failed", error);
    showBanner(strings.calendar.failed);
  }
  closeSidebarOnPhone();
}

// Takes the calendar off the screen, before a note (or nothing) is shown in its place.
function hideCalendar() {
  if (!app.calendar) return;
  app.calendar.close();
  app.calendar = null;
  el("calendarPage").hidden = true;
  el("viewTitle").hidden = true;
  el("calendarImport").hidden = true;
  el("panes").hidden = false;
  el("openCalendar").removeAttribute("aria-current");
}

function calendarApi(store, subscribed) {
  // The open page may be the event being changed: save it first, and read it again after.
  const change = async (work) => {
    if (app.autosave) await app.autosave.flush();
    await work();
    await refreshTree();
    await reloadOpenPage();
    void refreshReminders();
  };
  return {
    load: async () => {
      const { entries } = await backend.tree();
      const loaded = await store.loadEvents(backend, entries, app.offline.notHere);
      // Events of calendars from the internet (0.8.5) come from the copies on this device.
      const others = await subscribed.loadSubscribed({ list: backend.calsubList, read: backend.calsubRead });
      return { ...loaded, events: subscribed.mergeEvents(loaded.events, others.events), calendars: await store.loadCalendars(backend, entries) };
    },
    subs: () => backend.calsubList(),
    subAdd: (name, colour, address) => backend.calsubAdd(name, colour, address),
    subRefresh: (id) => backend.calsubRefresh(id),
    subRemove: (id) => backend.calsubRemove(id),
    // Reads the calendars whose copy is old again. True when one of them was read.
    refreshStale: async () => {
      // First ask this person's other devices for calendars they added or removed (0.8.9);
      // a device that cannot be reached is not a problem.
      let read = false;
      try {
        read = await backend.calsubSync();
      } catch (error) {
        logProblem("calendars from the other devices could not be fetched", error instanceof BackendError ? error.code : error);
      }
      const old = subscribed.staleOnes(await backend.calsubList());
      for (const sub of old) {
        try {
          await backend.calsubRefresh(sub.id);
          read = true;
        } catch (error) {
          // The list of calendars shows what went wrong; here it is only noted.
          logProblem("a calendar from the internet could not be read", error instanceof BackendError ? error.code : error);
        }
      }
      return read;
    },
    saveCalendars: async (list) => {
      const { entries } = await backend.tree();
      const saved = await store.saveCalendars(backend, entries, list);
      await refreshTree();
      return saved;
    },
    pages: notePaths,
    folders: folderPaths,
    // The colour chosen for a folder or page in the list, or "".
    // The colour of one event of a calendar from the internet, and the page it is linked to, are
    // kept in the looks file (see eventpages.js), so they follow the event when the calendar is
    // read again, and sync.
    subEventColour: (event) => colourOfEvent(app.folderIcons, event),
    setSubEventColour: (event, colour) => changeFolderIcons((parsed) => withEventColour(parsed, event, colour)),
    // Reminders (0.9.0): the event box offers one only while they are switched on.
    remindersOn: () => app.settings.calendar && app.settings.reminders.on,
    remindNew: () => app.settings.reminders.forNew,
    opensLinkedPage: () => true,
    subEventPage: (event) => pageOfEvent(app.folderIcons, event),
    setSubEventPage: (event, page) => changeFolderIcons((parsed) => withEventPage(parsed, event, page)),
    colourOf: (path) => {
      const look = has(app.folderIcons.icons, path) ? app.folderIcons.icons[path] : null;
      return look && look.colour !== "none" ? look.colour : "";
    },
    save: (event, title, fields, only) =>
      change(async () => {
        const name = title || (event ? event.title : strings.calendar.untitled);
        // The title is the file name, so changing it is a rename, links and all.
        const rename = async (from, to) => {
          await reloadOpenPage();
          const plan = await planLinkUpdates(from);
          const path = await backend.rename(from, to);
          remapPaths(from, path);
          if (app.current) el("title").value = noteTitle(app.current.path);
          await refreshTree();
          await applyLinkUpdates(plan, from, path);
        };
        const { entries } = await backend.tree();
        if (!(await store.saveEvent(backend, entries, event, name, fields, only, rename))) throw new Error("cannot change");
      }),
    // Deleting one day of a repeating event leaves that day out, "this and later" ends it the day
    // before (from the first day nothing would be left); otherwise the file goes to the trash.
    remove: (event, only) => {
      if (only === true) return change(() => store.skipDay(backend, event));
      if (only === "after" && event.date > event.series.date) return change(() => store.endSeries(backend, event));
      return trashEntry({ path: event.path, name: `${event.title}.md` });
    },
    openPage: (path) => (app.offline.notHere.includes(path) ? openMissing(path) : openNote(path)),
    openFolder: (path) => {
      for (let dir = path; dir; dir = parentOf(dir)) app.expanded.add(dir);
      app.selectedFolder = path;
      drawTree();
      document.body.classList.add("sidebar-open");
    },
    openDaily: app.settings.dailyNotes ? openDailyNote : null,
    failed: (error) => {
      logProblem("calendar action failed", error);
      if (error instanceof Error && error.message === "cannot change") return strings.calendar.cannotChange;
      return error instanceof BackendError ? errorText(error) : strings.calendar.failed;
    },
  };
}

// A renamed or moved folder takes the events linked to it along.
async function carryEventFolders(oldPath, newPath) {
  if (!app.settings.calendar || /\.md$/i.test(oldPath)) return;
  try {
    const store = await import("./calendarstore.js");
    await store.carryFolder(backend, app.allEntries, oldPath, newPath);
  } catch (error) {
    logProblem("updating event folders failed", error);
  }
}

// ---------- layout ----------

function toggleSidebar() {
  document.body.classList.toggle("sidebar-open");
}

function closeSidebarOnPhone() {
  if (window.matchMedia("(max-width: 700px)").matches) document.body.classList.remove("sidebar-open");
}

function fillStaticText() {
  // Each sidebar button is an icon plus a label. The label can be hidden when the list is
  // narrow, so the text is also the tooltip and the accessible name.
  const withIcon = (id, name, text) => {
    const button = el(id);
    const label = document.createElement("span");
    label.className = "btn-label";
    label.textContent = text;
    button.replaceChildren(icon(name), label);
    button.title = text;
    button.setAttribute("aria-label", text);
  };
  withIcon("newNote", "plus", strings.sidebar.newNote);
  withIcon("newFolder", "folder", strings.sidebar.newFolder);
  // These three show a short word; the full sentence is the tooltip and accessible name.
  for (const [id, name, text, label] of [["openHome", "home", strings.home.button, strings.home.label], ["openDaily", "today", strings.daily.button, strings.daily.label], ["openTemplates", "template", strings.templates.button, strings.templates.label], ["openStudy", "cards", strings.study.button, strings.study.label], ["openCalendar", "calendar", strings.calendar.button, strings.calendar.button]]) {
    withIcon(id, name, text);
    el(id).title = label;
    el(id).setAttribute("aria-label", label);
  }
  // The page needs one top heading for screen readers; it is not shown.
  const pageHeading = document.createElement("h1");
  pageHeading.className = "visually-hidden";
  pageHeading.textContent = strings.appName;
  el("sidebar").prepend(pageHeading);
  withIcon("openSettings", "settings", strings.settings.open);
  withIcon("openTags", "tag", strings.sidebar.tags);
  withIcon("openArchive", "archive", strings.sidebar.archive);
  withIcon("openTrash", "trash", strings.sidebar.trash);
  // The search button shows its shortcut where there is a keyboard to use it.
  const search = el("openSearch");
  const searchLabel = document.createElement("span");
  searchLabel.className = "btn-label";
  searchLabel.textContent = strings.sidebar.search;
  search.replaceChildren(icon("search"), searchLabel);
  if (!isAndroid) search.append(Object.assign(document.createElement("kbd"), { className: "shortcut", textContent: strings.search.shortcut }));
  // No aria-label here: the name comes from the visible text (label and shortcut), so a voice
  // control user can say what they see.
  el("penTest").textContent = strings.sidebar.penTest;
  // The folder name opens the folder menu. On Android the folder is fixed, so it is plain text.
  if (!isAndroid) el("vaultButton").append(icon("chevronDown"));
  el("vaultButton").title = strings.folders.switchLabel;
  el("vaultButton").disabled = isAndroid;
  el("updateDownload").textContent = strings.update.download;
  el("updateDetails").textContent = strings.update.details;
  el("updateLater").textContent = strings.update.later;
  el("updateDownload").addEventListener("click", openDownload);
  paintInstallButton(el("updateDownload"));
  el("updateNotice").append(createInstallBar());
  // Before updating, a computer shows the full notes: the person has not been to GitHub.
  el("updateDetails").addEventListener("click", () => offered && showNotes(fill(strings.update.whatsNewTitle, { version: offered.version }), offered.notes, { full: true, page: offered.url }));
  el("updateLater").addEventListener("click", () => {
    if (offered) app.settings.dismissedUpdate = offered.version;
    el("updateNotice").hidden = true;
    saveSettings();
  });
  el("openSettings").addEventListener("click", () => {
    openSettings(
      el("settings"),
      appearanceOf(app.settings),
      (next) => {
        Object.assign(app.settings, next);
        applyLook();
        repaintCanvasBlocks();
        saveSettings();
      },
      {
        look: writingRows(),
        drawing: canvasSettingsRows(),
        updates: updateSettingsRows(),
        sync: syncSettingsRows(),
        privacy: privacySettingsRows(),
        files: [...offlineSettingsRows(), ...captureSettingsRows(), ...keepRow(), ...historySettingsRows(), ...importRows(), ...obsidianRows(), ...(app.linked ? app.linked.rows() : []), ...backupRows()],
        assistant: assistantSettingsRows(),
        storage: storageRows({
          backend,
          logProblem,
          chooseOffline: () => {
            el("settings").close();
            chooseOffline("", "");
          },
        }),
        device: deviceSettingsRows(),
        shortcuts: shortcutRows(),
        about: aboutRows(),
      },
    );
  });
  el("empty").textContent = strings.editor.noNoteOpen;
  el("viewTitle").textContent = strings.calendar.button;
  el("calendarImport").textContent = strings.calendar.subs.button;
  el("calendarImport").addEventListener("click", () => app.calendar?.importCalendar());
  el("title").setAttribute("aria-label", strings.editor.titleLabel);
  el("toggle").replaceChildren(icon("menu"));
  for (const [id, name, text] of [["navBack", "arrowLeft", strings.navigation.back], ["navForward", "arrowRight", strings.navigation.forward], ["findButton", "search", strings.navigation.find]]) {
    el(id).replaceChildren(icon(name));
    el(id).setAttribute("aria-label", text);
    el(id).title = text;
  }
  el("toggle").setAttribute("aria-label", strings.sidebar.toggle);
  el("bannerClose").textContent = strings.messages.dismiss;
}

// Android stops an app that is not on screen, and with it any sync. Coming back after a while,
// the app says so (on Android only), looks at the folder again and lets the status line catch up,
// so a person is never left wondering why nothing synced while the phone was in a pocket.
const AWAY_MS = () => globalThis.__scalenoteAwayMs || 60000;

function startResumeNotice() {
  let hiddenAt = null;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    if (away < AWAY_MS() || !app.settings.vaultPath) return;
    if (isAndroid) showToast(strings.messages.backFromSleep);
    refreshAfterOutsideChange(false);
    document.dispatchEvent(new Event("scalenote-sync-changed"));
  });
}

function startFlushTriggers() {
  const flush = () => app.autosave && app.autosave.flush();
  window.addEventListener("blur", flush);
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  // Closing the desktop window: wait for the save before the window goes away.
  import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().onCloseRequested(async (event) => {
      await flush();
      // With the tray on, closing only hides the window; the program keeps running for sync.
      if (app.settings.keepInTray) {
        event.preventDefault();
        try {
          await backend.hideWindow();
        } catch (error) {
          // Could not hide it: close normally rather than leave a window that will not go away.
          logProblem("hiding the window failed", error);
          await getCurrentWindow().destroy();
        }
      }
    }))
    .catch((error) => logProblem("close hook missing", error));
}

// A file dropped anywhere in the window must never be opened by the browser (which would
// replace the app with the file). Dropping on the note is handled by the editor.
function guardFileDrops() {
  const hasFiles = (event) => event.dataTransfer && Array.from(event.dataTransfer.types || []).includes("Files");
  for (const type of ["dragover", "drop"]) {
    window.addEventListener(type, (event) => {
      if (hasFiles(event)) event.preventDefault();
    });
  }
}

// When the on-screen keyboard opens, the window gets shorter and the page shrinks with it (the
// top bar stays where it is). The text cursor is then scrolled back into view if the keyboard
// would have covered it; a cursor that is already visible is not moved.
function keepCaretVisible() {
  let waiting = false;
  window.addEventListener("resize", () => {
    if (waiting || !app.editor || !app.editor.isFocused) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      if (!app.editor.isFocused) return;
      const box = el("editor").getBoundingClientRect();
      const caret = app.editor.view.coordsAtPos(app.editor.state.selection.head);
      if (caret.top < box.top || caret.bottom > box.bottom) app.editor.view.dispatch(app.editor.state.tr.scrollIntoView());
    });
  });
}

function wireEvents() {
  guardFileDrops();
  enableTreeDrag(el("tree"), moveEntry);
  // Two clicks on a page start renaming it, as on a folder. This listens on the whole list, since
  // the first click opens the page and the list may be drawn again before the second one.
  el("tree").addEventListener("dblclick", (event) => {
    const button = event.target instanceof Element ? event.target.closest('.tree-button[data-kind="note"]') : null;
    if (button?.dataset.path) renameEntryInline({ path: button.dataset.path, kind: "note" }, button);
  });
  el("openSearch").addEventListener("click", openSearch);
  el("openTrash").addEventListener("click", openTrashDialog);
  el("openTags").addEventListener("click", () => openTagsDialog());
  el("openArchive").addEventListener("click", () => openArchiveDialog());
  el("favorite").addEventListener("click", toggleFavorite);
  el("navBack").addEventListener("click", () => whenSettled(() => app.nav.canBack() && history.back()));
  el("navForward").addEventListener("click", () => whenSettled(() => app.nav.canForward() && history.forward()));
  el("findButton").addEventListener("click", () => app.find && app.find.open(""));
  window.addEventListener("popstate", goThroughHistory);
  el("historyButton").addEventListener("click", () => openHistoryDialog());
  el("inkButton").addEventListener("click", pressInk);
  document.addEventListener("keydown", searchShortcut, true);
  document.addEventListener("keydown", folderShortcut, true);
  document.addEventListener("keydown", zoomShortcut, true);
  document.addEventListener("keydown", shortcutsShortcut, true);
  document.addEventListener("keydown", printShortcut, true);
  document.addEventListener("keydown", findShortcut, true);
  document.addEventListener("keydown", penKeyShortcut, true);
  document.addEventListener("keydown", tabShortcut, true);
  el("newNote").addEventListener("click", createNote);
  el("newFolder").addEventListener("click", createFolder);
  el("openHome").addEventListener("click", async () => {
    await showNoNote();
    closeSidebarOnPhone();
  });
  el("openDaily").addEventListener("click", () => openDailyNote());
  el("openTemplates").addEventListener("click", openTemplatesDialog);
  el("openStudy").addEventListener("click", openStudyDialog);
  el("openCalendar").addEventListener("click", (event) => ((event.ctrlKey || event.metaKey) && roomForTabs() ? openInNewTab(CALENDAR_TAB) : showCalendar()));
  el("openCalendar").addEventListener("mousedown", (event) => {
    if (event.button === 1) event.preventDefault();
  });
  el("openCalendar").addEventListener("auxclick", (event) => {
    if (event.button === 1 && roomForTabs()) openInNewTab(CALENDAR_TAB);
  });
  el("openCalendar").addEventListener("contextmenu", (event) => {
    if (!roomForTabs()) return;
    event.preventDefault();
    openContextMenu(event.clientX, event.clientY, [{ label: strings.contextMenu.newTab, run: () => openInNewTab(CALENDAR_TAB) }], { returnFocus: el("openCalendar") });
  });
  el("vaultButton").addEventListener("click", showFolderMenu);
  // Settings and What's new can be closed by clicking outside the box (or Escape, or Close).
  // The first-run screens cannot: they need an answer.
  // The phone's back gesture closes these the way Escape does. The first-run screens are left out.
  for (const id of ["settings", "whatsnew", "trash", "tags", "historyBox", "palette", "pdfBox", "templateBox", "eventBox", "statsBox", "graphBox", "importBox"]) closeOnBack(el(id));
  for (const id of ["settings", "whatsnew", "trash", "tags", "palette", "templateBox"]) {
    const dialog = el(id);
    dialog.addEventListener("click", (event) => {
      // Pressing Enter on a button also sends a click, with its position at 0,0, which would
      // look like a click outside the box. Only a click on the box itself (its backdrop) counts.
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) dialog.close();
    });
  }
  el("toggle").addEventListener("click", toggleSidebar);
  el("sourceToggle").addEventListener("click", pressMarkdown);
  el("viewButton").addEventListener("click", openViewMenu);
  el("source").addEventListener("input", () => app.autosave.touch());
  el("scrim").addEventListener("click", toggleSidebar);
  el("bannerClose").addEventListener("click", hideBanner);
  el("title").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      el("title").blur();
    }
  });
  el("title").addEventListener("blur", renameCurrent);
}

// ---------- start ----------

async function start() {
  fillStaticText();
  wireEvents();
  // Until the folder has been read the list says so, and never "No pages yet": a blank or
  // empty-looking list for a moment (while a dialog is open, say) looks like lost notes.
  showTreeNote(strings.sidebar.opening);
  // With no note open there is nothing else to look at, so the list starts open.
  document.body.classList.add("sidebar-open");

  app.autosave = new Autosave({ delayMs: SAVE_DELAY_MS, save: saveCurrent, onStatus: setStatus });
  app.editor = createEditor(el("editor"), () => app.autosave.touch(), {
    smartTyping: () => app.settings.smartTyping,
    suggestTags: () => app.settings.tagSuggest,
    tagNames: suggestionNames,
    loadImage: (path) => backend.readAttachment(pathForVault(path)),
    loadWords: (path) => backend.readPageText(pathForVault(path)),
    canvasDrawing: inkDrawing,
    createCanvasRegion,
    createAnimation,
    createSubpage: (link) => void createSubpage(app.current ? app.current.path : null, link),
    editAnimation: (id) => void openAnimation(id),
    askSpeed,
    noteKey: () => (app.current ? app.current.path : null),
    noteTitle: () => (app.current ? noteTitle(app.current.path) : ""),
    notify: showToast,
    followLink,
    openTag: (name) => openTagsDialog(name),
    tagColour: (name) => hexOfTag(currentTagColours(), name),
    onProblem: (code) => showBanner(strings.errors[code === "too_large" ? "too_large_picture" : code] || strings.errors.unknown),
    pdfDialog: () => el("pdfBox"),
    jobCard: () => el("pdfJob"),
    pageToken: () => app.current,
    addToPage: addPicturesToPage,
  });
  app.editor.on("transaction", rememberFolds);
  // Only Android: elsewhere there is a keyboard with Tab and Ctrl.
  if (isAndroid) {
    app.keybar = attachKeybar(app.editor, el("keyBar"), () => normalizeLayout(app.settings.layout).keyRow);
    applyLayout(document, app.settings.layout);
  }
  app.ink = createInkLayer({
    scroller: el("editor"),
    panes: el("panes"),
    body: () => app.editor.view.dom,
    drawing: inkDrawing,
    onChange: () => app.canvasSave.touch(),
    onNotice: (text) => showToast(text),
    pictureColours: () => app.settings.pictureInk,
  });
  app.editor.on("update", () => app.ink.refresh());
  app.find = createPageFind({ editor: () => app.editor, after: document.querySelector(".topbar"), onClose: closeFind });
  app.editor.on("update", () => app.find.refresh());
  app.pageText = createPageText(app.editor);
  app.cover = createCover(el("editor"), {
    loadImage: (path) => backend.readAttachment(pathForVault(path)),
    loadWords: (path) => backend.readPageText(pathForVault(path)),
    onChange: chooseCover,
    onRemove: removeCover,
  });
  app.backlinks = createBacklinks(el("editor"), { open: (path) => openNote(path), hide: () => app.current && setLinkedFrom(app.current.path, false) });
  keepCaretVisible();
  startFlushTriggers();
  startResumeNotice();
  startSyncLine(el("syncLine"), paintSyncBar);
  el("conflictsButton").addEventListener("click", () => openConflictReview({ logProblem, onSettled: () => refreshAfterOutsideChange(true) }));
  el("conflictsButton").setAttribute("aria-label", strings.syncLine.conflictsLabel);
  void countConflicts();
  startShareCheck();
  startIncomingCheck();
  el("sidebar").addEventListener("dragover", (event) => {
    if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault();
  });
  el("sidebar").addEventListener("drop", dropOnPageList);
  if (isAndroid && window.ScaleNoteFolder) {
    app.linked = createLinkedFolder({
      bridge: window.ScaleNoteFolder,
      backend,
      dialog: el("folderBox"),
      settings: () => app.settings,
      save: saveSettings,
      flush: async () => {
        if (app.autosave) await app.autosave.flush();
        if (app.canvasSave) await app.canvasSave.flush();
      },
      changed: () => refreshAfterOutsideChange(true),
      usable: () => Boolean(app.settings.vaultPath) && !app.locked,
      toast: showToast,
      logProblem,
    });
    app.linked.start();
  }
  app.watcher = watchVault({
    signature: () => backend.vaultSignature(),
    onChange: () => refreshAfterOutsideChange(false),
    isUsable: () => app.settings.vaultPath !== null && !app.locked,
  });

  await loadSettings();
  applyRegional();
  // A little later, so the start-up is not slowed down; the first look also needs the vault.
  setTimeout(() => void refreshReminders(), 4000);
  paintToolButtons();
  applyLook();
  // In Auto with a chosen card the attribute depends on the system setting, so repaint when it flips.
  followSystem(() => applyLook());
  repaintCanvasBlocks();
  // The tray comes back at every start while it is switched on. If it cannot be made, the switch
  // is turned off again so closing the window never hides it with no way to get it back.
  // The new-page shortcut comes back at every start while it is on; if this computer refuses it,
  // it is turned off so the setting never says something that is not true.
  if (app.settings.quickShortcut) {
    backend.shortcutSet(true).catch(async (error) => {
      logProblem("shortcut not started", error);
      app.settings.quickShortcut = false;
      await saveSettings();
    });
  }
  if (app.settings.keepInTray) {
    applyTray(true).catch(async (error) => {
      logProblem("tray not started", error);
      app.settings.keepInTray = false;
      await saveSettings();
    });
  }
  // With the app lock on, nothing of the pages is opened before it is unlocked (Rust refuses it).
  await unlockAtStart();
  void syncAssistant();
  const freshInstall = !app.settings.disclosureAccepted;
  scheduleCleanUp();
  if (freshInstall) {
    await showDisclosure();
    app.settings.disclosureAccepted = true;
    await saveSettings();
  }
  // Tells the sync service what kind of network this is (and again when it changes).
  watchNetwork((onWifi) => backend.syncSetOnWifi(onWifi));
  await showWhatsNewOnce(freshInstall);
  await offerAppMenu();
  // Not awaited: looking for an update must never hold up opening the notes.
  learnSelfUpdate().then(checkQuietly);
  if (app.settings.vaultPath) {
    try {
      await openVaultFrom(app.settings.vaultPath);
      await reopenLastPage();
      sendWifiOnly();
      if (app.linked) void app.linked.look();
      return;
    } catch (error) {
      logProblem("saved folder missing", error);
      showBanner(errorText(error));
    }
  }
  await chooseVault();
}

start().catch((error) => {
  logProblem("start failed", error);
  showBanner(errorText(error));
});
