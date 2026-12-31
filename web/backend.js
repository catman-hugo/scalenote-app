// The only file that talks to the Rust side. Everything else calls these functions.
//
// Rust returns short error codes as text; `BackendError` carries the code so screens can
// show the matching sentence from the language file.

import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";

export class BackendError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function call(command, args) {
  try {
    return await invoke(command, args);
  } catch (error) {
    throw new BackendError(typeof error === "string" ? error : "unknown");
  }
}

export const backend = {
  openVault: (path) => call("open_vault", { path }),
  openDefaultVault: () => call("open_default_vault"),
  // The folder "Use the default folder" would open, as text for the first-run screen.
  defaultVaultPath: () => call("default_vault_path"),
  tree: () => call("vault_tree"),
  // Calendars from the internet (0.8.5). The address goes in once and never comes back out.
  calsubList: () => call("calsub_list"),
  calsubAdd: (name, colour, url) => call("calsub_add", { name, colour, url }),
  calsubRefresh: (id) => call("calsub_refresh", { id }),
  calsubEdit: (id, name, colour) => call("calsub_edit", { id, name, colour }),
  calsubRemove: (id) => call("calsub_remove", { id }),
  // The last copy of a calendar (the file's text), or null.
  calsubRead: (id) => call("calsub_read", { id }),
  calsubSync: () => call("calsub_sync"),
  // Things shared from outside the window (0.6.6): [{ id, kind, label, size }] waiting in Rust.
  capturePending: () => call("capture_pending"),
  captureOfferText: (text, subject) => call("capture_offer_text", { text, subject: subject || null }),
  captureOfferBytes: (name, data) => call("capture_offer_bytes", { name, data }),
  captureAndroidFile: (path, name) => call("capture_android_file", { path, name }),
  // where: { toPage } or { folder }. Resolves to { page, refused: [[name, reason]], newPage }.
  captureAdd: (ids, where) => call("capture_add", { ids, toPage: where.toPage || null, folder: where.folder || null }),
  captureDismiss: (ids) => call("capture_dismiss", { ids }),
  captureNewPage: (folder, title) => call("capture_new_page", { folder, title }),
  shortcutSet: (enabled) => call("shortcut_set", { enabled }),
  // Settings, Storage (0.6.5): sizes per folder and kind; "Free up space".
  storageReport: () => call("storage_report"),
  storageFree: () => call("storage_free"),
  // The text of pages not here, searched on paired devices: [{ device, hits, truncated }].
  searchElsewhere: (query) => call("search_elsewhere", { query }),
  // Shares (0.6.4): [{ id, item, folder, path, state, mine, ownerName, people }].
  shares: () => call("shares_list"),
  shareWith: (path, folder, person) => call("share_with", { path, folder, person }),
  // Resolves to whether the other person's device heard the answer now.
  shareAnswer: (id, accept) => call("share_answer", { id, accept }),
  shareEnd: (id) => call("share_end", { id }),
  // The page open now, so the share it is in is synced every few seconds (0.6.4).
  pageOpen: (path) => call("share_page_open", { path }),
  // Your name for sharing (0.6.4): { id, name, findable }. id is null until a name is set.
  account: () => call("account_get"),
  setAccountName: (name) => call("account_set_name", { name }),
  setFindable: (findable) => call("account_set_findable", { findable }),
  // People nearby who let themselves be found: [{ account, name }].
  peopleNearby: () => call("people_nearby"),
  // What this device keeps offline (0.6.3): { choices: [{ path, kinds }], notHere: [paths] }.
  // kinds are letters: t text, d drawings, i pictures, f other files, "-" nothing.
  offline: () => call("offline_get"),
  // Sets the choice for a folder or page ("" is the whole folder); kinds null follows the folder
  // above. Returns { removed, bytes, onlyHere } of what was freed.
  setOffline: (path, kinds) => call("offline_set", { path, kinds }),
  // The same for several at once ([{ path, kinds }]), and what they would do without doing it:
  // { freeFiles, freeBytes, stays, bringFiles, bringBytes }.
  previewOffline: (changes) => call("offline_preview", { changes }),
  setOfflineMany: (changes) => call("offline_set_many", { changes }),
  // Brings pages that are not on this device from a paired device. Returns the files that came.
  fetchOffline: (paths) => call("offline_fetch", { paths }),
  readNote: (path) => call("read_note", { path }),
  writeNote: (path, text, expected) => call("write_note", { path, text, expected }),
  readCanvas: (path) => call("read_canvas", { path }),
  writeCanvas: (path, text, expected) => call("write_canvas", { path, text, expected }),
  readFolderIcons: () => call("read_folder_icons"),
  writeFolderIcons: (text, expected) => call("write_folder_icons", { text, expected }),
  // How well each flashcard is known (0.9.0): one small hidden file, read and written as text.
  readStudy: () => call("read_study"),
  writeStudy: (text, expected) => call("write_study", { text, expected }),
  createNote: (parent, title) => call("create_note", { parent, title }),
  createFolder: (parent, name) => call("create_folder", { parent, name }),
  // `subpages`: the folder with the page's subpages goes along (subpages.js).
  rename: (path, newName, subpages = false) => call("rename_entry", { path, newName, subpages }),
  // Moves a note or folder into another folder ("" is the top). Returns the new path.
  move: (path, newParent, subpages = false) => call("move_entry", { path, newParent, subpages }),
  // `data` is the picture as base64 text. Returns the path to write into the note.
  saveAttachment: (name, data) => call("save_attachment", { name, data }),
  // Returns the picture as a data: address.
  readAttachment: (path) => call("read_attachment", { path }),
  // The words of an imported PDF page, kept beside its picture (see imagetext.js).
  writePageText: (picture, text) => call("write_page_text", { picture, text }),
  readPageText: (picture) => call("read_page_text", { picture }),
  // Makes a copy of the vault next to it with the colours turned into plain highlights, for
  // Obsidian. Returns { path, notes, changed, files, skipped }. Not available on Android.
  exportObsidianCopy: () => call("export_obsidian_copy"),
  // Backups of the whole vault. make -> { name, when, files, skipped }; list -> [{ name, when }]
  // newest first; restore -> { added, replaced, unchanged, skipped }. Not available on Android.
  // The tray icon and "open at login" (computers only). trayEnabled makes or removes the tray
  // icon; hideWindow hides the window while the tray is on; autostartGet/Set read and change the
  // computer's own login list and answer whether it now holds this program.
  // The zoom of the window (1 is 100%). Computers only; Android's window cannot zoom.
  setZoom: (scale) => call("set_zoom", { scale }),
  // Updating from inside the app, computers only (selfupdate.rs). The kind of file this copy came
  // in ("msi", "nsis", "deb", "rpm", "appimage"), or null when it cannot update itself.
  installKind: () => call("install_kind"),
  // Downloads, checks and installs `version`; the app then closes or restarts, so on success this
  // never resolves. Progress arrives through onUpdateProgress as { done, total } in bytes.
  installUpdate: (version) => call("install_update", { version }),
  onUpdateProgress: (handler) => listen("update-progress", (event) => handler(event.payload || {})),
  // The assistant (see ai/panel.js and src/ai.rs). Used only when it is switched on.
  aiStatus: () => call("ai_status"),
  aiDownload: (model, vision) => call("ai_download", { model, vision }),
  aiSearch: (words) => call("ai_search", { words }),
  aiSignIn: (token) => call("ai_sign_in", { token }),
  aiSignOut: () => call("ai_sign_out"),
  aiRepo: (repo) => call("ai_repo", { repo }),
  aiDownloadHf: (repo, path, vision) => call("ai_download_hf", { repo, path, vision }),
  // keepCopy only matters for a model of one's own; its id is the answer (null for a known file).
  aiImport: (path, keepCopy) => call("ai_import", { path, keepCopy }),
  aiOwnEyes: (model, path) => call("ai_own_eyes", { model, path }),
  aiOwnRename: (model, name) => call("ai_own_rename", { model, name }),
  aiRemove: (model) => call("ai_remove", { model }),
  aiCancel: () => call("ai_cancel"),
  aiOff: () => call("ai_off"),
  aiRelated: (question, open) => call("ai_related", { question, open }),
  aiChangeCheck: (path, { action, find, text }) => call("ai_change_check", { path, action, find, text }),
  aiChangeApply: (path, { action, find, text }) => call("ai_change_apply", { path, action, find, text }),
  aiAsk: (request) => call("ai_ask", request),
  onAiProgress: (handler) => listen("ai-progress", (event) => handler(event.payload || {})),
  onAiPiece: (handler) => listen("ai-piece", (event) => handler(event.payload || {})),
  // The app lock (see applock.js and src/lock.rs). lockStatus -> { enabled, locked, kind,
  // biometric, biometricAvailable }; lockUnlock -> { ok, wait }; lockNow -> whether it locked.
  lockStatus: () => call("lock_status"),
  lockSet: (kind, secret, current) => call("lock_set", { kind, secret, current }),
  lockRemove: (current) => call("lock_remove", { current }),
  lockUnlock: (secret) => call("lock_unlock", { secret }),
  lockNow: () => call("lock_now"),
  lockSetBiometric: (on) => call("lock_set_biometric", { on }),
  lockBiometricUnlock: (title) => call("lock_biometric_unlock", { title }),
  // The app menu entry of an AppImage (appmenu.rs): "none" (another kind of copy), "on" or "off".
  appMenuStatus: () => call("appmenu_status"),
  appMenuSet: (enabled) => call("appmenu_set", { enabled }),
  // Reminders (0.9.0): the list of what to show and when (see reminders.js and src/reminders.rs),
  // the question for the right to show notifications ("granted" or "denied"), and what the
  // program tells the window once it showed one.
  remindersSet: (list) => call("reminders_set", { list }),
  remindersPermission: () => call("reminders_permission"),
  onReminderShown: (handler) => listen("reminder-shown", (event) => handler(String(event.payload || ""))),
  traySet: (enabled, showLabel, newLabel, quitLabel) => call("tray_set", { enabled, showLabel, newLabel, quitLabel }),
  hideWindow: () => call("hide_main_window"),
  autostartGet: () => call("autostart_get"),
  autostartSet: (enabled) => call("autostart_set", { enabled }),
  backupMake: () => call("backup_make"),
  backupZipMake: () => call("backup_zip_make"),
  backupZipRestore: () => call("backup_zip_restore"),
  linkedPreview: () => call("linked_preview"),
  linkedLook: (missing) => call("linked_look", { missing }),
  linkedForget: () => call("linked_forget"),
  backupList: () => call("backup_list"),
  backupRestore: (name) => call("backup_restore", { name }),
  exportPage: (path, drawing = null) => call("export_page", { path, drawing }),
  // This device's sync name and on/off switch: { name, enabled }. Kept outside the vault.
  getSyncSettings: () => call("get_sync_settings"),
  syncStatus: () => call("sync_status"),
  syncStartPairing: () => call("sync_start_pairing"),
  syncStopPairing: () => call("sync_stop_pairing"),
  syncStartReaderPairing: () => call("sync_start_reader_pairing"),
  syncStopReaderPairing: () => call("sync_stop_reader_pairing"),
  syncReaderChoices: (id) => call("sync_reader_choices", { id }),
  syncChooseForReader: (id, path, chosen) => call("sync_choose_for_reader", { id, path, chosen }),
  syncJoin: (address, code) => call("sync_join", { address, code }),
  syncFind: () => call("sync_find"),
  // Home servers: find them, ask to join one, and let another device in (serverjoin.js).
  syncFindServers: (host) => call("sync_find_servers", { host }),
  syncAskJoin: (address, id) => call("sync_ask_join", { address, id }),
  syncPollJoin: () => call("sync_poll_join"),
  syncCancelJoin: () => call("sync_cancel_join"),
  syncJoinRequests: () => call("sync_join_requests"),
  syncAnswerJoin: (server, id, allow) => call("sync_answer_join", { server, id, allow }),
  syncRemovePeer: (id) => call("sync_remove_peer", { id }),
  // What a sync with a paired device would do, without doing it.
  syncCompare: (id) => call("sync_compare", { id }),
  // Syncs with a paired device. The first sync with a device only reports what it would do
  // (needsApproval) until `approved` is true.
  syncRun: (id, approved) => call("sync_run", { id, approved }),
  syncSetPaused: (paused) => call("sync_set_paused", { paused }),
  syncRenamePeer: (id, name) => call("sync_rename_peer", { id, name }),
  syncSetWifiOnly: (id, only) => call("sync_set_wifi_only", { id, only }),
  // Ties a paired device to the notes folder open now; a paired device belongs to one folder.
  syncTieToOpenFolder: (id) => call("sync_tie_to_open_folder", { id }),
  syncSetOnWifi: (onWifi) => call("sync_set_on_wifi", { onWifi }),
  // One text that changes when something in the open folder changes.
  vaultSignature: () => call("vault_signature"),
  // The copies made when two devices changed the same page, and settling one of them.
  conflictsList: () => call("conflicts_list"),
  conflictSettle: (copy, keep) => call("conflict_settle", { copy, keep }),
  setSyncSettings: (patch) => call("set_sync_settings", { name: patch.name ?? null, enabled: patch.enabled ?? null }),
  // Delete moves a page or folder into the hidden trash folder. Returns the trash item.
  trash: (path) => call("trash_entry", { path }),
  // Items in the trash, newest first: { id, name, from, is_folder, deleted_at }.
  trashList: () => call("trash_list"),
  // Puts an item back. Returns the path it now has.
  trashRestore: (id) => call("trash_restore", { id }),
  trashDeleteForever: (id) => call("trash_delete_forever", { id }),
  trashEmpty: () => call("trash_empty"),
  // Returns { hits: [{ path, title, snippet: [[text, matched], ...] }], truncated }.
  search: (query, limit) => call("search_vault", { query, limit }),
  // The pages that link to `path`: { items: [{ path, title, count, snippet: [[text, marked], ...] }], truncated }.
  backlinks: (path) => call("backlinks", { path }),
  // The pages that have tags or are favourites: { pages: [{ path, tags: [name, ...], favorite }], truncated }.
  pageIndex: () => call("page_index"),
  tagRename: (from, to) => call("tag_rename", { from, to }),
  // Older versions of a page, newest first: [{ id, time (seconds), size }]. The id is passed to historyRead.
  historyList: (path) => call("history_list", { path }),
  historyRead: (path, id) => call("history_read", { path, id }),
  // Copies the page as it is now into its history, before an older version is put back.
  historyKeepNow: (path) => call("history_keep_now", { path }),
  historyClear: () => call("history_clear"),
  // The same for the drawing of a page.
  drawingHistoryList: (path) => call("drawing_history_list", { path }),
  drawingHistoryRead: (path, id) => call("drawing_history_read", { path, id }),
  drawingHistoryKeepNow: (path) => call("drawing_history_keep_now", { path }),
  // Removes what is older than `keepDays` days, counted no earlier than `since` (ms).
  cleanUp: (keepDays, since) => call("clean_up", { keepDays, since }),
  log: (level, message) => call("log_line", { level, message }).catch(() => {}),
  logTail: () => call("log_tail"),
  getSettings: () => call("get_settings"),
  setSettings: (json) => call("set_settings", { json }),
  // Returns the chosen folder path, or null when the user cancels.
  pickFolder: async () => {
    const chosen = await open({ directory: true, multiple: false });
    return typeof chosen === "string" ? chosen : null;
  },
  // A model or engine file for the assistant; null when the person cancels.
  pickAssistantFile: async () => {
    const chosen = await open({ directory: false, multiple: false });
    return typeof chosen === "string" ? chosen : null;
  },
};
