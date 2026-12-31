// The app logic lives in a library so desktop and Android can share one entry point.
//
// This file is only glue: every rule about files lives in `scalenote-core`, where it has
// real tests. Commands return an error *code* (see `VaultError::code`) as text, and the
// interface turns the code into a sentence from the language file.

#[cfg(target_os = "linux")]
mod penbridge;
#[cfg(target_os = "linux")]
mod titlebuttons;
mod ai;
mod appmenu;
mod linked;
mod lock;
mod secure;
mod selfupdate;
mod tray;
mod calendars;
mod capture;
mod reminders;

use scalenote_core::atomic::write_atomic;
use scalenote_core::attachments::MAX_ATTACHMENT_BASE64;
use scalenote_core::base64;
use scalenote_core::logger::{Level, Logger};
use scalenote_core::sync::service::JoinState;
use scalenote_core::sync::conflicts::{self, Keep};
use scalenote_core::sync::engine::{Outcome, Preview, Report};
use scalenote_core::sync::files::Done;
use scalenote_core::sync::keep;
use scalenote_core::sync::manager::Manager;
use scalenote_core::sync::plan::Action;
use scalenote_core::sync::service::{local_address_hint, local_addresses, Event, EventKind, Nearby, PeerView, Status, SyncingView};
use scalenote_core::sync::watch;
use scalenote_core::sync::SyncError;
use scalenote_core::{EntryKind, NoteVersion, Vault, VaultError};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Manager as _, State};

/// Settings are a small piece of text owned by the interface. The limit stops a bug from
/// filling the disk.
const MAX_SETTINGS_BYTES: usize = 64 * 1024;
const LOG_MAX_BYTES: u64 = 1024 * 1024;
const LOG_FILES_KEPT: usize = 3;

struct AppState {
    vault: Mutex<Option<Vault>>,
    logger: Logger,
    settings_file: PathBuf,
    default_vault: PathBuf,
    /// The app's own folder (outside any vault): settings, logs and this device's sync identity.
    data_dir: PathBuf,
    /// This device's sync: name, switch, keys, paired devices and the listening service.
    sync: Arc<Manager>,
    /// True while the app lock is closed: nothing that reads or writes pages answers (lock.rs).
    locked: std::sync::atomic::AtomicBool,
}

#[derive(Serialize)]
struct OpenedVault {
    /// Only the folder's own name, for the title bar. The full path never goes to the log.
    name: String,
    path: String,
}

#[derive(Serialize)]
struct TreeEntry {
    path: String,
    name: String,
    kind: &'static str,
}

#[derive(Serialize)]
struct TreeReply {
    entries: Vec<TreeEntry>,
    truncated: bool,
}

#[derive(Serialize)]
struct NoteReply {
    text: String,
    version: String,
}

// A 64-bit hash does not fit in a JavaScript number without losing digits, so versions
// travel as text.
fn version_to_text(version: NoteVersion) -> String {
    format!("{:x}-{:x}", version.len, version.hash)
}

fn version_from_text(text: &str) -> Result<NoteVersion, String> {
    let (len, hash) = text.split_once('-').ok_or("invalid_path")?;
    let len = u64::from_str_radix(len, 16).map_err(|_| "invalid_path")?;
    let hash = u64::from_str_radix(hash, 16).map_err(|_| "invalid_path")?;
    Ok(NoteVersion { len, hash })
}

fn code(error: VaultError, state: &AppState, action: &str) -> String {
    // Log the action and the error code only, never a path or a title.
    state.logger.log(Level::Warn, &format!("{action} failed: {error}"));
    error.code().to_string()
}

fn with_vault<T>(
    state: &AppState,
    action: &str,
    work: impl FnOnce(&Vault) -> Result<T, VaultError>,
) -> Result<T, String> {
    lock::refuse_if_locked(state)?;
    let guard = state.vault.lock().map_err(|_| "io".to_string())?;
    let vault = guard.as_ref().ok_or_else(|| "no_vault".to_string())?;
    work(vault).map_err(|error| code(error, state, action))
}

fn install_vault(state: &AppState, vault: Vault) -> Result<OpenedVault, String> {
    lock::refuse_if_locked(state)?;
    let removed = vault.clean_up_leftovers();
    let reply = OpenedVault {
        name: vault
            .root()
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        path: vault.root().to_string_lossy().into_owned(),
    };
    let root = vault.root().to_path_buf();
    let mut guard = state.vault.lock().map_err(|_| "io".to_string())?;
    *guard = Some(vault);
    drop(guard);
    // Sync always works on the folder the app has open.
    if let Some(service) = state.sync.service() {
        service.set_vault(Some(root));
    }
    state.logger.log(Level::Info, &format!("vault opened, {removed} leftover files removed"));
    Ok(reply)
}

#[tauri::command]
fn open_vault(path: String, state: State<AppState>) -> Result<OpenedVault, String> {
    let vault = Vault::open(&PathBuf::from(path)).map_err(|e| code(e, &state, "open vault"))?;
    install_vault(&state, vault)
}

#[tauri::command]
fn open_default_vault(state: State<AppState>) -> Result<OpenedVault, String> {
    let vault =
        Vault::open_or_create(&state.default_vault).map_err(|e| code(e, &state, "open default vault"))?;
    install_vault(&state, vault)
}

/// Where "Use the default folder" will put the notes. The first-run screen shows it so the
/// choice is not blind. It only reads a path; nothing is created or opened here.
#[tauri::command]
fn default_vault_path(state: State<AppState>) -> String {
    state.default_vault.to_string_lossy().into_owned()
}

#[tauri::command]
fn vault_tree(state: State<AppState>) -> Result<TreeReply, String> {
    with_vault(&state, "list vault", |vault| {
        let tree = vault.tree()?;
        Ok(TreeReply {
            truncated: tree.truncated,
            entries: tree
                .entries
                .into_iter()
                .map(|e| TreeEntry {
                    path: e.path,
                    name: e.name,
                    kind: if e.kind == EntryKind::Folder { "folder" } else { "note" },
                })
                .collect(),
        })
    })
}

#[tauri::command]
fn read_note(path: String, state: State<AppState>) -> Result<NoteReply, String> {
    with_vault(&state, "read note", |vault| {
        let note = vault.read_note(&path)?;
        Ok(NoteReply { text: note.text, version: version_to_text(note.version) })
    })
}

/// `expected` is the version text from the last read or write, or `None` for a new file.
/// Returns the new version text.
#[tauri::command]
fn write_note(
    path: String,
    text: String,
    expected: Option<String>,
    state: State<AppState>,
) -> Result<String, String> {
    let expected = match expected {
        Some(text) => Some(version_from_text(&text)?),
        None => None,
    };
    with_vault(&state, "save note", |vault| {
        let version = vault.write_note(&path, &text, expected).map(version_to_text);
        // Keeping an older version is best effort and never fails the save, but a failure is logged.
        if let Some(problem) = vault.take_history_problem() {
            state.logger.log(Level::Warn, &format!("could not keep an older version: {problem}"));
        }
        version
    })
}

/// The drawing of a page (see `scalenote_core::canvas`), or nothing when the page has none yet.
#[tauri::command]
fn read_canvas(path: String, state: State<AppState>) -> Result<Option<NoteReply>, String> {
    with_vault(&state, "read canvas", |vault| {
        Ok(vault.read_canvas(&path)?.map(|c| NoteReply { text: c.text, version: version_to_text(c.version) }))
    })
}

/// `expected` is the version text from the last read or write, or `None` when there was no drawing.
#[tauri::command]
fn write_canvas(
    path: String,
    text: String,
    expected: Option<String>,
    state: State<AppState>,
) -> Result<String, String> {
    let expected = match expected {
        Some(text) => Some(version_from_text(&text)?),
        None => None,
    };
    with_vault(&state, "save canvas", |vault| {
        let version = vault.write_canvas(&path, &text, expected).map(version_to_text);
        if let Some(problem) = vault.take_history_problem() {
            state.logger.log(Level::Warn, &format!("could not keep an older drawing: {problem}"));
        }
        version
    })
}

/// The folder icon file (see `scalenote_core::foldericons`), or nothing when none has been chosen.
#[tauri::command]
fn read_folder_icons(state: State<AppState>) -> Result<Option<NoteReply>, String> {
    with_vault(&state, "read folder icons", |vault| {
        Ok(vault.read_folder_icons()?.map(|c| NoteReply { text: c.text, version: version_to_text(c.version) }))
    })
}

/// `expected` is the version text from the last read or write, or `None` when there was no file.
#[tauri::command]
fn write_folder_icons(text: String, expected: Option<String>, state: State<AppState>) -> Result<String, String> {
    let expected = match expected {
        Some(text) => Some(version_from_text(&text)?),
        None => None,
    };
    with_vault(&state, "save folder icons", |vault| vault.write_folder_icons(&text, expected).map(version_to_text))
}

/// The study file (see `scalenote_core::study`): when each flashcard is next due.
#[tauri::command]
fn read_study(state: State<AppState>) -> Result<Option<NoteReply>, String> {
    with_vault(&state, "read study progress", |vault| {
        Ok(vault.read_study()?.map(|c| NoteReply { text: c.text, version: version_to_text(c.version) }))
    })
}

#[tauri::command]
fn write_study(text: String, expected: Option<String>, state: State<AppState>) -> Result<String, String> {
    let expected = match expected {
        Some(text) => Some(version_from_text(&text)?),
        None => None,
    };
    with_vault(&state, "save study progress", |vault| vault.write_study(&text, expected).map(version_to_text))
}

#[tauri::command]
fn create_note(parent: String, title: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "create note", |vault| vault.create_note(&parent, &title))
}

#[tauri::command]
fn create_folder(parent: String, name: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "create folder", |vault| vault.create_folder(&parent, &name))
}

#[tauri::command]
fn rename_entry(path: String, new_name: String, subpages: Option<bool>, state: State<AppState>) -> Result<String, String> {
    let subpages = subpages.unwrap_or(false);
    let moved = with_vault(&state, "rename", |vault| if subpages { vault.rename_with_subpages(&path, &new_name) } else { vault.rename(&path, &new_name) })?;
    follow_share(&state, &path, &moved);
    if subpages {
        follow_share(&state, without_md(&path), without_md(&moved));
    }
    Ok(moved)
}

/// The folder of a page's subpages has the page's name without its ending.
fn without_md(path: &str) -> &str {
    path.get(..path.len().saturating_sub(3)).unwrap_or(path)
}

/// A shared page or folder that was renamed or moved keeps being shared (0.6.4). Best effort:
/// if the list of shares cannot be changed, the problem is logged and the move stands.
fn follow_share(state: &State<AppState>, from: &str, to: &str) {
    if let Ok(service) = running(&state.sync) {
        if let Err(error) = service.share_moved(from, to) {
            state.logger.log(Level::Warn, &format!("a share did not follow a move: {}", error.code()));
        }
    }
}

/// Moves a note or folder into another folder. `new_parent` is "" for the top of the vault.
#[tauri::command]
fn move_entry(path: String, new_parent: String, subpages: Option<bool>, state: State<AppState>) -> Result<String, String> {
    let subpages = subpages.unwrap_or(false);
    let moved = with_vault(&state, "move", |vault| if subpages { vault.move_with_subpages(&path, &new_parent) } else { vault.move_entry(&path, &new_parent) })?;
    follow_share(&state, &path, &moved);
    if subpages {
        follow_share(&state, without_md(&path), without_md(&moved));
    }
    Ok(moved)
}

/// Copies a picture into the vault's `attachments` folder. `data` is the picture as base64
/// text; the file type is decided from its content, not from `name`. Returns the path to
/// write into the note.
#[tauri::command]
fn save_attachment(name: String, data: String, state: State<AppState>) -> Result<String, String> {
    // The length is checked before decoding, so a huge text is never turned into bytes.
    if data.len() > MAX_ATTACHMENT_BASE64 {
        return Err("too_large".to_string());
    }
    let bytes = base64::decode(&data).ok_or_else(|| "unsupported_type".to_string())?;
    with_vault(&state, "save attachment", |vault| vault.write_attachment(&name, &bytes))
}

/// Returns a picture from `attachments/` as a `data:` address, for showing in a note.
#[tauri::command]
fn read_attachment(path: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "read attachment", |vault| vault.read_attachment_data_url(&path))
}

/// Keeps the words of an imported PDF page beside its picture (see `Vault::write_page_text`).
#[tauri::command]
fn write_page_text(picture: String, text: String, state: State<AppState>) -> Result<(), String> {
    // Checked before anything else, so a huge text is refused at once.
    if text.len() > scalenote_core::attachments::MAX_PAGE_TEXT_BYTES {
        return Err("too_large".to_string());
    }
    with_vault(&state, "save page text", |vault| vault.write_page_text(&picture, &text))
}

/// The words kept beside a picture; the error "not_found" when it has none.
#[tauri::command]
fn read_page_text(picture: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "read page text", |vault| vault.read_page_text(&picture))
}

#[derive(Serialize)]
struct ExportReply {
    /// Where the copy was made, for the message that tells the person.
    path: String,
    notes: usize,
    changed: usize,
    files: usize,
    skipped: usize,
}

/// Makes a copy of the vault next to it, with the colours turned into what Obsidian shows
/// (see `scalenote_core::obsidian`). The vault itself is never changed. Not offered on
/// Android, where the vault lives in the app's private storage and nothing else could open a
/// copy made there. `async` runs it away from the main thread, so a big vault does not freeze
/// the window.
#[tauri::command(async)]
fn export_obsidian_copy(state: State<AppState>) -> Result<ExportReply, String> {
    if cfg!(target_os = "android") {
        return Err("unsupported".to_string());
    }
    with_vault(&state, "export copy", |vault| {
        let report = scalenote_core::obsidian::export_obsidian_copy(vault)?;
        Ok(ExportReply {
            path: scalenote_core::obsidian::friendly_path(&report.path),
            notes: report.notes,
            changed: report.changed,
            files: report.files,
            skipped: report.skipped,
        })
    })
}

#[derive(Serialize)]
struct BackupReply {
    name: String,
    when: String,
}

#[derive(Serialize)]
struct BackupMadeReply {
    name: String,
    when: String,
    files: usize,
    skipped: usize,
}

#[derive(Serialize)]
struct RestoreReply {
    added: usize,
    replaced: usize,
    unchanged: usize,
    skipped: usize,
}

/// Makes a plain copy of the vault in the backups folder beside it (see `scalenote_core::backup`).
/// Not offered on Android, where nothing else could open a copy made in the app's private storage.
#[tauri::command(async)]
fn backup_make(state: State<AppState>) -> Result<BackupMadeReply, String> {
    if cfg!(target_os = "android") {
        return Err("unsupported".to_string());
    }
    with_vault(&state, "backup", |vault| {
        let report = scalenote_core::backup::make(vault)?;
        Ok(BackupMadeReply { name: report.info.name, when: report.info.when, files: report.files, skipped: report.skipped })
    })
}

/// Android's backup is one .zip file (`scalenote_core::backupzip`). It is made and read in this
/// folder of the app's cache; BackupBridge.kt copies it to and from the place the person picks.
fn backup_zip_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if !cfg!(target_os = "android") {
        return Err("unsupported".to_string());
    }
    let dir = app.path().app_cache_dir().map_err(|_| "io".to_string())?.join("backup");
    std::fs::create_dir_all(&dir).map_err(|_| "io".to_string())?;
    Ok(dir)
}

#[tauri::command(async)]
fn backup_zip_make(app: tauri::AppHandle, state: State<AppState>) -> Result<BackupMadeReply, String> {
    let dir = backup_zip_dir(&app)?;
    let report = with_vault(&state, "backup file", |vault| scalenote_core::backupzip::make(vault, &dir.join("save.zip")))?;
    Ok(BackupMadeReply { name: String::new(), when: String::new(), files: report.files, skipped: report.skipped })
}

#[tauri::command(async)]
fn backup_zip_restore(app: tauri::AppHandle, state: State<AppState>) -> Result<RestoreReply, String> {
    let dir = backup_zip_dir(&app)?;
    let zip = dir.join("open.zip");
    let result = with_vault(&state, "backup file restore", |vault| scalenote_core::backupzip::restore(vault, &zip, &dir.join("unpacked")));
    let _ = std::fs::remove_file(&zip);
    let report = result?;
    Ok(RestoreReply { added: report.added, replaced: report.replaced, unchanged: report.unchanged, skipped: report.skipped })
}

/// The backups of this vault, newest first.
#[tauri::command(async)]
fn backup_list(state: State<AppState>) -> Result<Vec<BackupReply>, String> {
    if cfg!(target_os = "android") {
        return Err("unsupported".to_string());
    }
    with_vault(&state, "backup list", |vault| {
        Ok(scalenote_core::backup::list(vault)?.into_iter().map(|b| BackupReply { name: b.name, when: b.when }).collect())
    })
}

/// Puts a listed backup back. Nothing is deleted and replaced files are kept first.
#[tauri::command(async)]
fn backup_restore(state: State<AppState>, name: String) -> Result<RestoreReply, String> {
    if cfg!(target_os = "android") {
        return Err("unsupported".to_string());
    }
    with_vault(&state, "backup restore", |vault| {
        let report = scalenote_core::backup::restore(vault, &name)?;
        Ok(RestoreReply { added: report.added, replaced: report.replaced, unchanged: report.unchanged, skipped: report.skipped })
    })
}

#[derive(Serialize)]
struct PageExportReply {
    /// The new folder, for the message that tells the person.
    path: String,
    pictures: usize,
    missing: usize,
    /// Whether the page's drawing was written as a picture.
    drawing: bool,
}

/// Writes one page and its pictures into a new folder beside the notes folder (see
/// `scalenote_core::export`). The interface sends only the page; where the folder goes is fixed.
/// Not offered on Android, for the same reason as the Obsidian copy.
#[tauri::command(async)]
fn export_page(state: State<AppState>, path: String, drawing: Option<String>) -> Result<PageExportReply, String> {
    if cfg!(target_os = "android") {
        return Err("unsupported".to_string());
    }
    // The picture of the drawing comes as base64 text; its length is checked before decoding.
    // One that cannot be read is left out, the page is still exported.
    let picture = match drawing {
        Some(data) if data.len() <= MAX_ATTACHMENT_BASE64 => base64::decode(&data),
        _ => None,
    };
    with_vault(&state, "export page", |vault| {
        let report = vault.export_page(&path, picture.as_deref())?;
        Ok(PageExportReply {
            path: scalenote_core::obsidian::friendly_path(&report.path),
            pictures: report.pictures,
            missing: report.missing,
            drawing: report.drawing,
        })
    })
}

#[derive(Serialize)]
struct TrashEntry {
    id: String,
    name: String,
    /// The folder it was deleted from, "" for the top of the vault.
    from: String,
    is_folder: bool,
    /// Seconds since 1970.
    deleted_at: u64,
}

impl From<scalenote_core::TrashItem> for TrashEntry {
    fn from(item: scalenote_core::TrashItem) -> Self {
        TrashEntry {
            id: item.id,
            name: item.name,
            from: item.from,
            is_folder: item.is_folder,
            deleted_at: item.deleted_at,
        }
    }
}

/// "Delete" moves a page or folder into the vault's hidden trash folder; nothing is removed
/// until the person chooses "Delete forever" or "Empty trash".
#[tauri::command]
fn trash_entry(path: String, state: State<AppState>) -> Result<TrashEntry, String> {
    with_vault(&state, "move to trash", |vault| vault.move_to_trash(&path).map(TrashEntry::from))
}

#[tauri::command]
fn trash_list(state: State<AppState>) -> Result<Vec<TrashEntry>, String> {
    with_vault(&state, "list trash", |vault| {
        Ok(vault.trash_list()?.into_iter().map(TrashEntry::from).collect())
    })
}

/// Returns the path the item was put back at.
#[tauri::command]
fn trash_restore(id: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "restore from trash", |vault| vault.restore_from_trash(&id))
}

#[tauri::command]
fn trash_delete_forever(id: String, state: State<AppState>) -> Result<(), String> {
    with_vault(&state, "delete forever", |vault| vault.delete_forever(&id))
}

#[tauri::command]
fn trash_empty(state: State<AppState>) -> Result<usize, String> {
    with_vault(&state, "empty trash", |vault| vault.empty_trash())
}

#[derive(Serialize)]
struct SearchHitReply {
    path: String,
    title: String,
    /// Pieces of one line of the page; `true` marks the pieces that matched the query.
    snippet: Vec<(String, bool)>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchReply {
    hits: Vec<SearchHitReply>,
    truncated: bool,
    /// Pages that are not on this device whose title fits (0.6.5); their text is not here.
    not_here: Vec<SearchHitReply>,
    /// How many pages are not on this device at all, so the interface can say the text search
    /// covered only this device.
    not_here_count: usize,
}

fn hit_reply(h: scalenote_core::search::SearchHit) -> SearchHitReply {
    SearchHitReply { path: h.path, title: h.title, snippet: h.snippet }
}

/// Searches the pages. It runs away from the main thread and does not keep the vault locked
/// while it reads: the lock is held only to learn the folder, so saving a note is never
/// blocked by a slow search. The query is not written to the log.
#[tauri::command(async)]
fn search_vault(query: String, limit: usize, state: State<AppState>) -> Result<SearchReply, String> {
    let root = with_vault(&state, "search", |vault| Ok(vault.root().to_path_buf()))?;
    let vault = Vault::open(&root).map_err(|e| code(e, &state, "search"))?;
    let results = vault.search(&query, limit).map_err(|e| code(e, &state, "search"))?;
    // Not being able to read the list of pages elsewhere only means none are shown.
    let missing: Vec<String> = keep::not_here(&root).map(|set| set.into_iter().filter(|p| p.to_ascii_lowercase().ends_with(".md")).collect()).unwrap_or_default();
    let not_here = scalenote_core::search::match_titles(missing.iter(), &query, limit);
    Ok(SearchReply {
        truncated: results.truncated,
        hits: results.hits.into_iter().map(hit_reply).collect(),
        not_here: not_here.into_iter().map(hit_reply).collect(),
        not_here_count: missing.len(),
    })
}

/// What one paired device found among the pages that are not here.
#[derive(Serialize)]
struct ElsewhereReply {
    device: String,
    hits: Vec<SearchHitReply>,
    truncated: bool,
}

/// Asks the paired devices in reach to search the text of the pages that are not here (0.6.5).
/// The query is not written to the log.
#[tauri::command]
async fn search_elsewhere(query: String, state: State<'_, AppState>) -> Result<Vec<ElsewhereReply>, String> {
    lock::refuse_if_locked(&state)?;
    vault_root(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.search_elsewhere(&query))).await?;
    result
        .map(|answers| answers.into_iter().map(|(device, hits, truncated)| ElsewhereReply { device, hits: hits.into_iter().map(hit_reply).collect(), truncated }).collect())
        .map_err(|error| sync_failed(&state.logger, "search elsewhere", error))
}

/// How much room the notes folder takes here (Settings, Storage, 0.6.5).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageReply {
    /// Bytes per kind: text, ink, pictures, pdfs, other.
    total: [u64; 5],
    files: u64,
    rows: Vec<StorageRow>,
    /// Every folder with everything under it, to look inside a row.
    folders: Vec<StorageRow>,
    can_free_bytes: u64,
    can_free_files: u64,
    keeps_everything: bool,
    incomplete: bool,
}

#[derive(Serialize)]
struct StorageRow {
    /// folder, top, loose, trash, history or app.
    kind: &'static str,
    /// The folder's path; empty for the other rows.
    path: String,
    bytes: [u64; 5],
    files: u64,
}

#[tauri::command]
async fn storage_report(state: State<'_, AppState>) -> Result<StorageReply, String> {
    use scalenote_core::storage::Row;
    let root = vault_root(&state)?;
    let report = blocking(move || scalenote_core::storage::report(&root)).await?;
    let row = |row: &Row, usage: &scalenote_core::storage::Usage| {
        let (kind, path) = match row {
            Row::Folder(path) => ("folder", path.clone()),
            Row::TopPages => ("top", String::new()),
            Row::LooseAttachments => ("loose", String::new()),
            Row::Trash => ("trash", String::new()),
            Row::History => ("history", String::new()),
            Row::AppData => ("app", String::new()),
        };
        StorageRow { kind, path, bytes: usage.bytes, files: usage.files }
    };
    Ok(StorageReply {
        total: report.total.bytes,
        files: report.total.files,
        rows: report.rows.iter().map(|(r, u)| row(r, u)).collect(),
        folders: report.folders.iter().map(|(p, u)| row(&Row::Folder(p.clone()), u)).collect(),
        can_free_bytes: report.can_free_bytes,
        can_free_files: report.can_free_files,
        keeps_everything: report.keeps_everything,
        incomplete: report.incomplete,
    })
}

/// "Free up space": removes what this device does not keep, only where another of your devices
/// has the same version (sync/keep.rs, rule 2 of the 0.6 plan).
#[tauri::command]
async fn storage_free(state: State<'_, AppState>) -> Result<FreeReply, String> {
    lock::refuse_if_locked(&state)?;
    let root = vault_root(&state)?;
    let result = blocking(move || keep::free_up_space(&root)).await?;
    result
        .map(|r| FreeReply { removed: r.removed.len(), bytes: r.bytes, only_here: r.only_here.len() })
        .map_err(|error| sync_failed(&state.logger, "free up space", error))
}

#[derive(Serialize)]
struct BacklinkReply {
    path: String,
    title: String,
    count: usize,
    snippet: Vec<(String, bool)>,
}

#[derive(Serialize)]
struct BacklinksReply {
    items: Vec<BacklinkReply>,
    truncated: bool,
}

/// The pages that link to one page. Like search it runs away from the main thread and does
/// not keep the vault locked while it reads the pages.
#[tauri::command(async)]
fn backlinks(path: String, state: State<AppState>) -> Result<BacklinksReply, String> {
    let root = with_vault(&state, "backlinks", |vault| Ok(vault.root().to_path_buf()))?;
    let vault = Vault::open(&root).map_err(|e| code(e, &state, "backlinks"))?;
    let results = vault.backlinks(&path).map_err(|e| code(e, &state, "backlinks"))?;
    Ok(BacklinksReply {
        truncated: results.truncated,
        items: results
            .items
            .into_iter()
            .map(|b| BacklinkReply { path: b.path, title: b.title, count: b.count, snippet: b.snippet })
            .collect(),
    })
}

#[derive(Serialize)]
struct HistoryReply {
    id: String,
    time: u64,
    size: u64,
}

/// The older versions of a page, newest first (see history.rs in the core).
#[tauri::command]
fn history_list(path: String, state: State<AppState>) -> Result<Vec<HistoryReply>, String> {
    with_vault(&state, "history list", |vault| {
        Ok(vault.history_list(&path)?.into_iter().map(|e| HistoryReply { id: e.id, time: e.time, size: e.size }).collect())
    })
}

#[tauri::command]
fn history_read(path: String, id: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "history read", |vault| vault.history_read(&path, &id))
}

/// Copies the page as it is now into its history; called before an older version is put back.
#[tauri::command]
fn history_keep_now(path: String, state: State<AppState>) -> Result<(), String> {
    with_vault(&state, "history keep", |vault| vault.history_keep_now(&path))
}

#[tauri::command]
fn drawing_history_list(path: String, state: State<AppState>) -> Result<Vec<HistoryReply>, String> {
    with_vault(&state, "drawing history list", |vault| {
        Ok(vault.drawing_history_list(&path)?.into_iter().map(|e| HistoryReply { id: e.id, time: e.time, size: e.size }).collect())
    })
}

#[tauri::command]
fn drawing_history_read(path: String, id: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, "drawing history read", |vault| vault.drawing_history_read(&path, &id))
}

#[tauri::command]
fn drawing_history_keep_now(path: String, state: State<AppState>) -> Result<(), String> {
    with_vault(&state, "drawing history keep", |vault| vault.drawing_history_keep_now(&path))
}

/// Removes what is older than the person keeps (see `scalenote_core::cleanup`). `async` so the
/// window stays usable while the vault is read.
#[tauri::command(async)]
fn clean_up(keep_days: u32, since: u64, state: State<AppState>) -> Result<(), String> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    with_vault(&state, "clean up", |vault| {
        let report = vault.clean_up(keep_days, since, now)?;
        if report != Default::default() {
            state.logger.log(Level::Info, &format!("cleaned up: {} old versions, {} from the trash, {} unused files moved to the trash", report.versions, report.deleted, report.unused));
        }
        Ok(())
    })
}

/// Deletes the history of every page. Pages are not touched.
#[tauri::command]
fn history_clear(state: State<AppState>) -> Result<(), String> {
    with_vault(&state, "history clear", |vault| vault.history_clear())
}

#[derive(Serialize)]
struct PageInfoReply {
    path: String,
    tags: Vec<String>,
    favorite: bool,
    archived: bool,
}

#[derive(Serialize)]
struct PageIndexReply {
    pages: Vec<PageInfoReply>,
    truncated: bool,
}

/// The tags, favourite mark and archive mark of every page that has any. Like search it runs away from the
/// main thread and does not keep the vault locked while it reads the pages.
#[tauri::command(async)]
fn page_index(state: State<AppState>) -> Result<PageIndexReply, String> {
    let root = with_vault(&state, "page_index", |vault| Ok(vault.root().to_path_buf()))?;
    let vault = Vault::open(&root).map_err(|e| code(e, &state, "page_index"))?;
    let index = vault.page_index().map_err(|e| code(e, &state, "page_index"))?;
    Ok(PageIndexReply {
        truncated: index.truncated,
        pages: index.pages.into_iter().map(|p| PageInfoReply { path: p.path, tags: p.tags, favorite: p.favorite, archived: p.archived }).collect(),
    })
}

#[derive(Serialize)]
struct TagRenameReply {
    changed: usize,
    skipped: usize,
    truncated: bool,
}

/// Renames a tag in every page, or merges it into another tag (0.8.5). Like the page index it
/// runs away from the main thread and does not keep the vault locked while it works; every page
/// is written with the version it was read at, so a page changed meanwhile is skipped.
#[tauri::command(async)]
fn tag_rename(from: String, to: String, state: State<AppState>) -> Result<TagRenameReply, String> {
    let root = with_vault(&state, "tag_rename", |vault| Ok(vault.root().to_path_buf()))?;
    let vault = Vault::open(&root).map_err(|e| code(e, &state, "tag_rename"))?;
    let report = vault.rename_tag(&from, &to).map_err(|e| code(e, &state, "tag_rename"))?;
    if let Some(problem) = vault.take_history_problem() {
        state.logger.log(Level::Warn, &format!("could not keep an older version: {problem}"));
    }
    Ok(TagRenameReply { changed: report.changed, skipped: report.skipped, truncated: report.truncated })
}

/// The interface logs short fixed messages through here. The length limit is applied again
/// by the logger.
#[tauri::command]
fn log_line(level: String, message: String, state: State<AppState>) {
    state.logger.log(Level::from_name(&level), &format!("ui: {message}"));
}

/// The last part of the app's log, for About, "Copy the app's log". Closed while the app is
/// locked, like everything else about this device.
#[tauri::command]
fn log_tail(state: State<AppState>) -> Result<String, String> {
    lock::refuse_if_locked(&state)?;
    Ok(state.logger.tail(LOG_TAIL_BYTES))
}

/// About 300 lines: enough to see what happened recently, small enough to paste in a message.
const LOG_TAIL_BYTES: usize = 32 * 1024;

#[tauri::command]
fn get_settings(state: State<AppState>) -> String {
    std::fs::read_to_string(&state.settings_file).unwrap_or_default()
}

#[tauri::command]
fn set_settings(json: String, state: State<AppState>) -> Result<(), String> {
    if json.len() > MAX_SETTINGS_BYTES {
        return Err("too_large".to_string());
    }
    write_atomic(&state.settings_file, json.as_bytes()).map_err(|error| {
        state.logger.log(Level::Warn, &format!("save settings failed: {}", error.kind()));
        "io".to_string()
    })
}

#[derive(Serialize)]
struct SyncSettingsReply {
    name: String,
    enabled: bool,
}

/// This device's sync name and on/off switch. They are kept in the app's own folder, never in a
/// vault, so a copied vault does not carry them along.
#[tauri::command]
fn get_sync_settings(state: State<AppState>) -> Result<SyncSettingsReply, String> {
    let settings = state.sync.settings().map_err(|error| {
        state.logger.log(Level::Warn, &format!("read sync settings failed: {error}"));
        "io".to_string()
    })?;
    Ok(SyncSettingsReply { name: settings.name, enabled: settings.enabled })
}

#[tauri::command]
fn set_sync_settings(name: Option<String>, enabled: Option<bool>, state: State<AppState>) -> Result<SyncSettingsReply, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let saved = state.sync.update(name.as_deref(), enabled).map_err(|error| {
        state.logger.log(Level::Warn, &format!("save sync settings failed: {error}"));
        error.code().to_string()
    })?;
    Ok(SyncSettingsReply { name: saved.name, enabled: saved.enabled })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncPeerReply {
    id: String,
    name: String,
    fingerprint: String,
    added: String,
    last_sync: String,
    last_changed: usize,
    version: String,
    older_version: bool,
    has_history: bool,
    wifi_only: bool,
    /// The notes folder on this device it belongs to ("" when not tied yet).
    folder: String,
    /// It belongs to another folder than the open one, so it does not sync now.
    other_folder: bool,
    /// Its Tailscale address as it last said, or "" (sync/tailscale.rs in the core).
    tailscale: String,
    /// A 3DS (sync/reader.rs): it only reads the pages chosen for it, and syncs by itself.
    reader: bool,
}

#[derive(Serialize)]
struct SyncEventReply {
    when: String,
    kind: &'static str,
    name: String,
    changed: usize,
}

#[derive(Serialize)]
struct SyncingReply {
    name: String,
    done: usize,
    total: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncStatusReply {
    /// Why sync cannot be used on this device (a short code), or null when it can.
    problem: Option<&'static str>,
    enabled: bool,
    listening_port: Option<u16>,
    /// This device's address on the local network, for the other device to type.
    address: Option<String>,
    /// Every address a device nearby can use: the main one first, then a hotspot this device
    /// makes or a cable (sync/networks.rs). Empty when none is known.
    addresses: Vec<String>,
    /// This device's Tailscale address, for the other device to type when it is elsewhere
    /// (school and public networks keep devices apart). Null when Tailscale is off.
    tailscale: Option<String>,
    fingerprint: String,
    paused: bool,
    on_wifi: bool,
    syncing: Option<SyncingReply>,
    peers: Vec<SyncPeerReply>,
    pairing_seconds_left: Option<u64>,
    /// Whether the QR code for pairing a 3DS is open.
    reader_pairing: bool,
    events: Vec<SyncEventReply>,
}

fn event_reply(event: Event) -> SyncEventReply {
    let kind = match event.kind {
        EventKind::Paired => "paired",
        EventKind::Refused => "refused",
        EventKind::Removed => "removed",
        EventKind::Synced => "synced",
        EventKind::SyncFailed => "syncFailed",
    };
    SyncEventReply { when: event.when, kind, name: event.name, changed: event.changed }
}

fn peer_reply(peer: PeerView) -> SyncPeerReply {
    SyncPeerReply {
        id: peer.id,
        name: peer.name,
        fingerprint: peer.fingerprint,
        added: peer.added,
        last_sync: peer.last_sync,
        last_changed: peer.last_changed,
        version: peer.version,
        older_version: peer.older,
        has_history: peer.has_history,
        wifi_only: peer.wifi_only,
        folder: peer.folder.clone(),
        other_folder: peer.other_folder,
        tailscale: peer.tailscale,
        reader: peer.reader,
    }
}

fn status_reply(status: Status, problem: Option<&'static str>) -> SyncStatusReply {
    SyncStatusReply {
        problem,
        enabled: status.enabled,
        listening_port: status.listening_port,
        address: local_address_hint(),
        addresses: local_addresses(),
        tailscale: Some(status.tailscale).filter(|address| !address.is_empty()),
        fingerprint: status.fingerprint,
        paused: status.paused,
        on_wifi: status.on_wifi,
        syncing: status.syncing.map(|s: SyncingView| SyncingReply { name: s.name, done: s.done, total: s.total }),
        peers: status.peers.into_iter().map(peer_reply).collect(),
        pairing_seconds_left: status.pairing_seconds_left,
        reader_pairing: status.reader_pairing,
        events: status.events.into_iter().rev().map(event_reply).collect(),
    }
}

/// Runs work that may wait on the network or on a lock off the window's own thread.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|_| "io".to_string())
}

/// Turns a sync error into the short code the interface shows, and logs it. The text of a sync
/// error never contains a key, a code or a note's text.
fn sync_failed(logger: &Logger, what: &str, error: SyncError) -> String {
    logger.log(Level::Warn, &format!("{what} failed: {error}"));
    error.code().to_string()
}

/// What this device keeps of the open notes folder (sync/keep.rs, 0.6.3): its choices per folder
/// or page, and the pages and files that exist on other devices but are not here by choice (the
/// page list shows those with a cloud icon).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OfflineReply {
    choices: Vec<OfflineChoice>,
    not_here: Vec<String>,
}

#[derive(Serialize)]
struct OfflineChoice {
    path: String,
    kinds: String,
}

/// What switching a choice removed from this device to free space.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FreeReply {
    removed: usize,
    bytes: u64,
    only_here: usize,
}

#[tauri::command]
async fn offline_get(state: State<'_, AppState>) -> Result<OfflineReply, String> {
    let root = vault_root(&state)?;
    let result = blocking(move || {
        let not_here = keep::not_here(&root)?;
        let choices = keep::choices(&root).into_iter().map(|(path, kinds)| OfflineChoice { path, kinds }).collect();
        Ok::<_, SyncError>(OfflineReply { choices, not_here: not_here.into_iter().collect() })
    })
    .await?;
    result.map_err(|error| sync_failed(&state.logger, "offline list", error))
}

/// Sets what this device keeps of one folder or page (`kinds` as letters, see keep.rs), or with
/// no kinds goes back to following the folder above. Frees what is no longer kept and another
/// device has.
#[tauri::command]
async fn offline_set(path: String, kinds: Option<String>, state: State<'_, AppState>) -> Result<FreeReply, String> {
    let root = vault_root(&state)?;
    let result = blocking(move || keep::set_choice(&root, &path, kinds.as_deref())).await?;
    result
        .map(|r| FreeReply { removed: r.removed.len(), bytes: r.bytes, only_here: r.only_here.len() })
        .map_err(|error| sync_failed(&state.logger, "offline choice", error))
}

/// What changed choices would free and bring, before anything is done (Settings, Storage, 1.0.10).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct KeepPreviewReply {
    free_files: usize,
    free_bytes: u64,
    stays: usize,
    bring_files: usize,
    bring_bytes: u64,
}

/// One changed choice as the window sends it; without `kinds` it follows the folder above again.
#[derive(serde::Deserialize)]
struct KeepChange {
    path: String,
    kinds: Option<String>,
}

fn keep_changes(changes: Vec<KeepChange>) -> Vec<(String, Option<String>)> {
    changes.into_iter().map(|c| (c.path, c.kinds)).collect()
}

#[tauri::command]
async fn offline_preview(changes: Vec<KeepChange>, state: State<'_, AppState>) -> Result<KeepPreviewReply, String> {
    let root = vault_root(&state)?;
    let result = blocking(move || keep::preview(&root, &keep_changes(changes))).await?;
    result
        .map(|p| KeepPreviewReply { free_files: p.free_files, free_bytes: p.free_bytes, stays: p.stays, bring_files: p.bring_files, bring_bytes: p.bring_bytes })
        .map_err(|error| sync_failed(&state.logger, "offline preview", error))
}

#[tauri::command]
async fn offline_set_many(changes: Vec<KeepChange>, state: State<'_, AppState>) -> Result<FreeReply, String> {
    let root = vault_root(&state)?;
    let result = blocking(move || keep::set_choices(&root, &keep_changes(changes))).await?;
    result
        .map(|r| FreeReply { removed: r.removed.len(), bytes: r.bytes, only_here: r.only_here.len() })
        .map_err(|error| sync_failed(&state.logger, "offline choices", error))
}

/// One share as the interface shows it (sync/shares.rs).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ShareReply {
    id: String,
    item: String,
    folder: bool,
    path: String,
    /// offered, invited, active, declined, left or stopped.
    state: &'static str,
    /// This person shared it (and so may stop it).
    mine: bool,
    owner_name: String,
    /// Everyone else in it, by name.
    people: Vec<String>,
}

fn share_reply(share: &scalenote_core::sync::shares::Share, me: Option<[u8; 16]>) -> ShareReply {
    use scalenote_core::sync::shares::State as S;
    let state = match share.state {
        S::Offered => "offered",
        S::Invited => "invited",
        S::Active => "active",
        S::Declined => "declined",
        S::Left => "left",
        S::Stopped => "stopped",
    };
    ShareReply {
        id: scalenote_core::sync::hex::encode(&share.id),
        item: share.item.clone(),
        folder: share.folder,
        path: share.path.clone(),
        state,
        mine: Some(share.owner) == me,
        owner_name: share.people.get(&share.owner).map(|p| p.name.clone()).unwrap_or_default(),
        people: share.people.iter().filter(|(id, _)| Some(**id) != me).map(|(_, p)| p.name.clone()).collect(),
    }
}

fn share_id(id: &str) -> Result<[u8; 16], String> {
    scalenote_core::sync::hex::decode::<16>(id).ok_or_else(|| "invalid_path".to_string())
}

/// Every share of the open notes folder.
#[tauri::command]
fn shares_list(state: State<'_, AppState>) -> Result<Vec<ShareReply>, String> {
    vault_root(&state)?;
    let service = running(&state.sync).map_err(|error| sync_failed(&state.logger, "shares", error))?;
    let me = service.account().id;
    let shares = service.shares().map_err(|error| sync_failed(&state.logger, "shares", error))?;
    Ok(shares.list.values().map(|s| share_reply(s, me)).collect())
}

/// Shares a page or folder with a person heard nearby (`person`: their account id).
#[tauri::command]
async fn share_with(path: String, folder: bool, person: String, state: State<'_, AppState>) -> Result<String, String> {
    lock::refuse_if_locked(&state)?;
    vault_root(&state)?;
    let person = share_id(&person)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.share_with(&path, folder, &person))).await?;
    result.map(|id| scalenote_core::sync::hex::encode(&id)).map_err(|error| sync_failed(&state.logger, "share", error))
}

/// Accepts or declines an invitation. Returns whether the other person's device heard it now.
#[tauri::command]
async fn share_answer(id: String, accept: bool, state: State<'_, AppState>) -> Result<bool, String> {
    lock::refuse_if_locked(&state)?;
    let id = share_id(&id)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.answer_invitation(&id, accept))).await?;
    result.map_err(|error| sync_failed(&state.logger, "share answer", error))
}

/// Stops sharing (owner) or leaves a share. Every copy stays where it is.
#[tauri::command]
fn share_end(id: String, state: State<'_, AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    let id = share_id(&id)?;
    running(&state.sync).and_then(|service| service.end_share(&id)).map_err(|error| sync_failed(&state.logger, "share end", error))
}

/// The page open now (`None`: none), so the share it is in is synced every few seconds.
#[tauri::command]
fn share_page_open(path: Option<String>, state: State<'_, AppState>) {
    if let Ok(service) = running(&state.sync) {
        service.set_open_page(path.filter(|p| scalenote_core::sync::manifest::safe_path(p)));
    }
}

/// Your name for sharing (sync/account.rs, 0.6.4).
#[derive(Serialize)]
struct AccountReply {
    id: Option<String>,
    name: String,
    findable: bool,
}

fn account_reply(account: scalenote_core::sync::account::Account) -> AccountReply {
    AccountReply { id: account.id.map(|id| scalenote_core::sync::hex::encode(&id)), name: account.name, findable: account.findable }
}

#[tauri::command]
fn account_get(state: State<'_, AppState>) -> Result<AccountReply, String> {
    running(&state.sync).map(|service| account_reply(service.account())).map_err(|error| sync_failed(&state.logger, "account", error))
}

#[tauri::command]
fn account_set_name(name: String, state: State<'_, AppState>) -> Result<AccountReply, String> {
    lock::refuse_if_locked(&state)?;
    running(&state.sync).and_then(|service| service.set_account_name(&name)).map(account_reply).map_err(|error| sync_failed(&state.logger, "account name", error))
}

#[tauri::command]
fn account_set_findable(findable: bool, state: State<'_, AppState>) -> Result<AccountReply, String> {
    lock::refuse_if_locked(&state)?;
    running(&state.sync).and_then(|service| service.set_findable(findable)).map(account_reply).map_err(|error| sync_failed(&state.logger, "account findable", error))
}

/// A person nearby who can be shared with: their account id and name.
#[derive(Serialize)]
struct PersonReply {
    account: String,
    name: String,
}

#[tauri::command]
async fn people_nearby(state: State<'_, AppState>) -> Result<Vec<PersonReply>, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.people_nearby(std::time::Duration::from_millis(2500)))).await?;
    result
        .map(|people| people.into_iter().map(|p| PersonReply { account: scalenote_core::sync::hex::encode(&p.account), name: p.name }).collect())
        .map_err(|error| sync_failed(&state.logger, "people nearby", error))
}

/// Brings pages that are not on this device from a paired device that can be reached now.
#[tauri::command]
async fn offline_fetch(paths: Vec<String>, state: State<'_, AppState>) -> Result<Vec<String>, String> {
    vault_root(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.fetch_files(&paths))).await?;
    result.map_err(|error| sync_failed(&state.logger, "offline fetch", error))
}

/// Gives the running service, or the reason sync cannot be used on this device.
fn running(sync: &Manager) -> Result<&scalenote_core::sync::service::Service, SyncError> {
    sync.service().ok_or(SyncError::Refused("sync is not available"))
}

/// What the Sync tab shows: this device, its paired devices, a running pairing code's time and
/// the recent events.
#[tauri::command]
async fn sync_status(state: State<'_, AppState>) -> Result<SyncStatusReply, String> {
    let sync = state.sync.clone();
    blocking(move || match sync.service() {
        Some(service) => Ok(status_reply(service.status(), None)),
        None => Err(sync.problem().unwrap_or("service").to_string()),
    })
    .await?
}

/// Opens the pairing screen: returns the code to show. The device listens for a pairing until
/// the screen is closed, the code runs out or the attempts are used up.
#[tauri::command]
async fn sync_start_pairing(state: State<'_, AppState>) -> Result<String, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.start_pairing())).await?;
    result.map_err(|error| sync_failed(&state.logger, "start pairing", error))
}

#[tauri::command]
async fn sync_stop_pairing(state: State<'_, AppState>) -> Result<(), String> {
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.stop_pairing())).await?;
    result.map_err(|error| sync_failed(&state.logger, "stop pairing", error))
}

/// Opens the QR code for pairing a 3DS (sync/reader.rs): returns the text to draw as the code.
#[tauri::command]
async fn sync_start_reader_pairing(state: State<'_, AppState>) -> Result<String, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.start_reader_pairing())).await?;
    result.map_err(|error| sync_failed(&state.logger, "start 3ds pairing", error))
}

#[tauri::command]
async fn sync_stop_reader_pairing(state: State<'_, AppState>) -> Result<(), String> {
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.stop_reader_pairing())).await?;
    result.map_err(|error| sync_failed(&state.logger, "stop 3ds pairing", error))
}

/// The folders and pages chosen for a 3DS.
#[tauri::command]
async fn sync_reader_choices(id: String, state: State<'_, AppState>) -> Result<Vec<String>, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.reader_choices(&id))).await?;
    result.map_err(|error| sync_failed(&state.logger, "3ds choices", error))
}

/// Chooses a folder or page for a 3DS, or leaves it out; returns the choices after the change.
#[tauri::command]
async fn sync_choose_for_reader(id: String, path: String, chosen: bool, state: State<'_, AppState>) -> Result<Vec<String>, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.choose_for_reader(&id, &path, chosen))).await?;
    result.map_err(|error| sync_failed(&state.logger, "3ds choose", error))
}

/// Types the code shown on another device: connects to its address and pairs. Returns the
/// other device's name.
#[tauri::command]
async fn sync_join(address: String, code: String, state: State<'_, AppState>) -> Result<String, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.join(&address, &code))).await?;
    result.map(|peer| peer.name).map_err(|error| sync_failed(&state.logger, "pairing", error))
}

#[derive(Serialize)]
struct NearbyReply {
    name: String,
    address: String,
    paired: bool,
}

fn nearby_reply(found: Nearby) -> NearbyReply {
    NearbyReply { name: found.name, address: found.address, paired: found.paired }
}

/// Listens for a few seconds for devices that are showing a pairing code, so their address does
/// not have to be typed. A found device is only an address to try; the code still decides.
#[tauri::command]
async fn sync_find(state: State<'_, AppState>) -> Result<Vec<NearbyReply>, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.find_nearby(std::time::Duration::from_millis(2500)))).await?;
    result
        .map(|found| found.into_iter().map(nearby_reply).collect())
        .map_err(|error| sync_failed(&state.logger, "looking for devices", error))
}

#[derive(Serialize)]
struct ServerReply {
    id: String,
    name: String,
    address: String,
    paired: bool,
    fresh: bool,
}

/// Looks for home servers on the network, on the person's Tailscale devices and at `host` if
/// one was typed. An answer is only somewhere to ask; it gives no trust.
#[tauri::command]
async fn sync_find_servers(host: String, state: State<'_, AppState>) -> Result<Vec<ServerReply>, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.find_servers(&host, std::time::Duration::from_millis(2500)))).await?;
    result
        .map(|found| found.into_iter().map(|s| ServerReply { id: s.id, name: s.name, address: s.address, paired: s.paired, fresh: s.fresh }).collect())
        .map_err(|error| sync_failed(&state.logger, "looking for servers", error))
}

/// How a request to join a server stands: "paired" (with its name), "waiting" (with the number
/// to compare), "refused" or "needsCode".
#[derive(Serialize)]
struct JoinReply {
    state: &'static str,
    detail: String,
}

fn join_reply(join: JoinState) -> JoinReply {
    let (state, detail) = match join {
        JoinState::Paired(name) => ("paired", name),
        JoinState::Waiting(number) => ("waiting", number),
        JoinState::Refused => ("refused", String::new()),
        JoinState::NeedsCode => ("needsCode", String::new()),
    };
    JoinReply { state, detail }
}

#[tauri::command]
async fn sync_ask_join(address: String, id: String, state: State<'_, AppState>) -> Result<JoinReply, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.ask_to_join(&address, scalenote_core::sync::hex::decode(&id)))).await?;
    result.map(join_reply).map_err(|error| sync_failed(&state.logger, "asking to join a server", error))
}

#[tauri::command]
async fn sync_poll_join(state: State<'_, AppState>) -> Result<JoinReply, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.poll_join())).await?;
    result.map(join_reply).map_err(|error| sync_failed(&state.logger, "waiting for a server", error))
}

#[tauri::command]
async fn sync_cancel_join(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(service) = state.sync.service() {
        service.cancel_join();
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JoinRequestReply {
    server: String,
    server_name: String,
    id: String,
    name: String,
    number: String,
}

/// Devices waiting to join a server this device is paired with.
#[tauri::command]
async fn sync_join_requests(state: State<'_, AppState>) -> Result<Vec<JoinRequestReply>, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).map(|service| service.join_requests())).await?;
    result
        .map(|requests| requests.into_iter().map(|r| JoinRequestReply { server: r.server, server_name: r.server_name, id: r.id, name: r.name, number: r.number }).collect())
        .map_err(|error| sync_failed(&state.logger, "reading join requests", error))
}

#[tauri::command]
async fn sync_answer_join(server: String, id: String, allow: bool, state: State<'_, AppState>) -> Result<bool, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.answer_join(&server, &id, allow))).await?;
    result.map_err(|error| sync_failed(&state.logger, "answering a join request", error))
}

#[tauri::command]
async fn sync_remove_peer(id: String, state: State<'_, AppState>) -> Result<bool, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.remove_peer(&id))).await?;
    result.map_err(|error| sync_failed(&state.logger, "remove device", error))
}

const MAX_PREVIEW_ITEMS: usize = 200;

#[derive(Serialize)]
struct PreviewItem {
    path: String,
    action: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewReply {
    first: bool,
    send: usize,
    receive: usize,
    delete_here: usize,
    delete_there: usize,
    conflicts: usize,
    clashes: usize,
    skipped_here: usize,
    skipped_there: usize,
    too_big: Vec<String>,
    files_here: usize,
    files_there: usize,
    send_bytes: u64,
    receive_bytes: u64,
    items: Vec<PreviewItem>,
    items_truncated: bool,
}

fn preview_reply(preview: Preview) -> PreviewReply {
    let items_truncated = preview.plan.actions.len() > MAX_PREVIEW_ITEMS;
    let items = preview
        .plan
        .actions
        .iter()
        .take(MAX_PREVIEW_ITEMS)
        .map(|action| PreviewItem {
            path: action.path().to_string(),
            action: match action {
                Action::Push { .. } => "send",
                Action::Pull { .. } => "receive",
                Action::DeleteLocal { .. } => "deleteHere",
                Action::DeleteRemote { .. } => "deleteThere",
                Action::Conflict { .. } => "conflict",
            },
        })
        .collect();
    PreviewReply {
        first: preview.first,
        send: preview.summary.push,
        receive: preview.summary.pull,
        delete_here: preview.summary.delete_local,
        delete_there: preview.summary.delete_remote,
        conflicts: preview.summary.conflicts,
        clashes: preview.summary.clashes,
        skipped_here: preview.skipped_here,
        skipped_there: preview.skipped_there,
        too_big: preview.too_big,
        files_here: preview.files_here,
        files_there: preview.files_there,
        send_bytes: preview.send_bytes,
        receive_bytes: preview.receive_bytes,
        items,
        items_truncated,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReportReply {
    sent: usize,
    received: usize,
    deleted_here: usize,
    deleted_there: usize,
    conflicts: usize,
    /// Pages changed on both devices whose changes were joined (0.6.4).
    merged: usize,
    conflict_copies: Vec<String>,
    left_for_next: usize,
    too_big: Vec<String>,
    clashes: usize,
    /// Folders made or removed on either device (0.6.7).
    folders: usize,
}

fn report_reply(report: Report) -> ReportReply {
    ReportReply {
        sent: report.sent,
        received: report.received,
        deleted_here: report.deleted_here,
        deleted_there: report.deleted_there,
        conflicts: report.conflicts,
        merged: report.merged,
        conflict_copies: report.conflict_copies,
        left_for_next: report.left_for_next,
        too_big: report.too_big,
        clashes: report.clashes.len(),
        folders: report.folders,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncRunReply {
    /// The first sync with this device: nothing was changed; show `preview` and ask.
    needs_approval: bool,
    preview: Option<PreviewReply>,
    report: Option<ReportReply>,
}

/// What a sync with one paired device would change. Changes nothing on either device.
#[tauri::command]
async fn sync_compare(id: String, state: State<'_, AppState>) -> Result<PreviewReply, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.compare_peer(&id))).await?;
    result.map(preview_reply).map_err(|error| sync_failed(&state.logger, "compare", error))
}

/// Syncs with one paired device. The first sync with a device only reports what it would do
/// until `approved` is true.
#[tauri::command]
async fn sync_run(id: String, approved: bool, state: State<'_, AppState>) -> Result<SyncRunReply, String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.sync_peer(&id, approved, &mut |_| {}))).await?;
    match result {
        Ok(Outcome::NeedsApproval(preview)) => Ok(SyncRunReply { needs_approval: true, preview: Some(preview_reply(preview)), report: None }),
        Ok(Outcome::Done(report)) => Ok(SyncRunReply { needs_approval: false, preview: None, report: Some(report_reply(report)) }),
        Err(error) => Err(sync_failed(&state.logger, "sync", error)),
    }
}

#[tauri::command]
async fn sync_set_paused(paused: bool, state: State<'_, AppState>) -> Result<(), String> {
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.set_paused(paused))).await?;
    result.map_err(|error| sync_failed(&state.logger, "pause", error))
}

#[tauri::command]
async fn sync_rename_peer(id: String, name: String, state: State<'_, AppState>) -> Result<(), String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.rename_peer(&id, &name))).await?;
    result.map_err(|error| sync_failed(&state.logger, "rename device", error))
}

#[tauri::command]
async fn sync_set_wifi_only(id: String, only: bool, state: State<'_, AppState>) -> Result<(), String> {
    // Closed while the app lock is on (see lock.rs); automatic sync keeps running in Rust.
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.set_wifi_only(&id, only))).await?;
    result.map_err(|error| sync_failed(&state.logger, "wifi only", error))
}

/// Ties a paired device to the notes folder open now (see core sync/folders.rs).
#[tauri::command]
async fn sync_tie_to_open_folder(id: String, state: State<'_, AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let result = blocking(move || running(&sync).and_then(|service| service.tie_to_open_folder(&id))).await?;
    result.map_err(|error| sync_failed(&state.logger, "tie to folder", error))
}

/// The interface tells the service whether the system is on Wi-Fi (see `Service::set_on_wifi`).
#[tauri::command]
async fn sync_set_on_wifi(on_wifi: bool, state: State<'_, AppState>) -> Result<(), String> {
    let sync = state.sync.clone();
    let result = blocking(move || {
        running(&sync).map(|service| service.set_on_wifi(on_wifi))
    })
    .await?;
    result.map_err(|error| sync_failed(&state.logger, "network kind", error))
}

fn vault_root(state: &AppState) -> Result<PathBuf, String> {
    lock::refuse_if_locked(state)?;
    let guard = state.vault.lock().map_err(|_| "io".to_string())?;
    guard.as_ref().map(|vault| vault.root().to_path_buf()).ok_or_else(|| "no_vault".to_string())
}

/// One number that changes when something in the open folder changes (a page saved by another
/// program, a sync that wrote files). Hex text, because a 64-bit number does not fit in a
/// JavaScript number. It reads names and times only, so it is cheap to ask every few seconds.
#[tauri::command(async)]
fn vault_signature(state: State<AppState>) -> Result<String, String> {
    let root = vault_root(&state)?;
    Ok(format!("{:x}", watch::signature(&root)))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConflictReply {
    copy: String,
    original: String,
    device: String,
    date: String,
    is_page: bool,
}

/// The copies a sync made when two devices changed the same page.
#[tauri::command(async)]
fn conflicts_list(state: State<AppState>) -> Result<Vec<ConflictReply>, String> {
    let root = vault_root(&state)?;
    let items = conflicts::list(&root).map_err(|error| sync_failed(&state.logger, "list conflicts", error))?;
    Ok(items
        .into_iter()
        .map(|c| ConflictReply { copy: c.copy, original: c.original, device: c.device, date: c.date, is_page: c.is_page })
        .collect())
}

/// Keeps one version of a conflicted page: `keep` is "page" (the copy goes to the trash) or
/// "copy" (the copy's text becomes the page, the old text goes to the trash). Returns false
/// when something changed in the meantime and nothing was done.
#[tauri::command(async)]
fn conflict_settle(copy: String, keep: String, state: State<AppState>) -> Result<bool, String> {
    let keep = match keep.as_str() {
        "page" => Keep::Page,
        "copy" => Keep::Copy,
        _ => return Err("invalid_path".to_string()),
    };
    let root = vault_root(&state)?;
    conflicts::settle(&root, &copy, keep)
        .map(|done| done == Done::Applied)
        .map_err(|error| sync_failed(&state.logger, "settle conflict", error))
}

/// Starts the automatic syncing: a background thread that every little while asks the sync
/// service whether a paired device is due. The service itself decides, and does nothing (not
/// even listen on the network) when nothing is due, when sync is off or paused, or when no
/// folder is open.
///
/// It looks every 5 seconds, so an edit reaches the other device within about 10 to 15 seconds
/// (5 here, at most 3 to find the device, the sync itself, and the other device noticing the new
/// files, see vaultwatch.js). A look costs one walk over the file names and nothing on the
/// network, so it is cheap; it was every 20 seconds until 0.5.7, which felt like no sync at all.
fn start_auto_sync(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(5));
        let state = app.state::<AppState>();
        let Some(service) = state.sync.service() else { return };
        for result in service.auto_sync_tick(std::time::Duration::from_secs(3)) {
            match result.outcome {
                Ok(report) => state.logger.log(Level::Info, &format!("automatic sync done, {} files changed", report.changed())),
                Err(code) => state.logger.log(Level::Warn, &format!("automatic sync failed: {code}")),
            }
        }
    });
}

/// Starts the share syncing (0.6.4): every 2 seconds the service decides which shares are due
/// (see `Service::share_tick`: every 5 seconds for the share of the open page, soon after a
/// change here, otherwise every 30 seconds). It does nothing without a name or an active share.
fn start_share_sync(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        let state = app.state::<AppState>();
        let Some(service) = state.sync.service() else { return };
        for result in service.share_tick() {
            match result.outcome {
                Ok(report) => state.logger.log(Level::Info, &format!("share sync done, {} files changed", report.changed())),
                Err(code) => state.logger.log(Level::Warn, &format!("share sync failed: {code}")),
            }
        }
    });
}

fn build_state(app: &tauri::App) -> Result<AppState, Box<dyn std::error::Error>> {
    let data_dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&data_dir)?;
    let logger = Logger::new(&data_dir.join("logs"), LOG_MAX_BYTES, LOG_FILES_KEPT);
    // On Android a folder picker is not available, so the vault stays inside the app's
    // private storage. On desktop the default is a visible folder in Documents.
    let default_vault = if cfg!(target_os = "android") {
        data_dir.join("vault")
    } else {
        match app.path().document_dir() {
            Ok(dir) => dir.join("ScaleNote"),
            Err(_) => data_dir.join("vault"),
        }
    };
    let store = secure::make_store(&data_dir);
    let sync = Arc::new(Manager::start(&data_dir, store.as_ref()));
    if let Some(problem) = sync.problem() {
        logger.log(Level::Warn, &format!("sync is not available: {problem}"));
    }
    if let Some(service) = sync.service() {
        service.set_calendar_share(calendars::ShareList::new(data_dir.clone()));
    }
    logger.log(Level::Info, "app started");
    Ok(AppState {
        vault: Mutex::new(None),
        logger,
        settings_file: data_dir.join("settings.json"),
        default_vault,
        // A lock that is set closes the app at every start.
        locked: std::sync::atomic::AtomicBool::new(scalenote_core::applock::read(&data_dir.join(scalenote_core::applock::FILE_NAME)).ok().flatten().is_some()),
        data_dir,
        sync,
    })
}

// On Linux the web view (WebKitGTK) draws the window through a faster path that, on the
// owner's laptop, draws all text bolder as soon as a page is long enough to scroll. Turning
// that path off fixed it, and Tauri's own Linux notes describe this setting. The price is
// somewhat slower drawing. It must be set before the web view exists. A value the person has
// already set is left alone, even "0", so it can still be switched back from a terminal.
// The two functions are given the environment as arguments so a test can check them.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const WEBVIEW_DEFAULTS: [(&str, &str); 1] = [("WEBKIT_DISABLE_DMABUF_RENDERER", "1")];

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn apply_webview_defaults(is_set: impl Fn(&str) -> bool, mut set: impl FnMut(&str, &str)) {
    for (name, value) in WEBVIEW_DEFAULTS {
        if !is_set(name) {
            set(name, value);
        }
    }
}

/// The plugin that writes this program into the computer's login list. It is only used from
/// our own commands in `tray.rs`; the window's scripts get no permission to call it directly.
/// Android has no such list, so there the plugin is an empty one.
#[cfg(desktop)]
fn autostart_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None)
}
#[cfg(not(desktop))]
fn autostart_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("autostart-unused").build()
}

/// The window opens the way it was closed (0.8.9). Only its size, place and "maximised" are
/// kept: whether it is visible or full screen is left to the app's own start-up (tray, hide).
#[cfg(desktop)]
pub fn window_flags() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED
}
#[cfg(desktop)]
fn window_state_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_window_state::Builder::default().with_state_flags(window_flags()).build()
}
#[cfg(not(desktop))]
fn window_state_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("window-state-unused").build()
}

/// Fingerprint or face unlock for the app lock. Android only; used from lock.rs, never from
/// the window's scripts. On a computer an empty plugin stands in its place.
#[cfg(mobile)]
fn biometric_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_biometric::init()
}
#[cfg(not(mobile))]
fn biometric_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("biometric-unused").build()
}

/// Installing updates from inside the app (selfupdate.rs). Computers only: Android installs the
/// downloaded file with its own installer. Used from Rust only, never from the window's scripts.
#[cfg(desktop)]
fn updater_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry, tauri_plugin_updater::Config> {
    tauri_plugin_updater::Builder::new().build()
}
#[cfg(not(desktop))]
fn updater_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("updater-unused").build()
}

/// One program per computer (0.6.6). "Open with" and "Send to" start the program again with a
/// file; the second start hands its files to this one (capture.rs) and ends, so one notes folder
/// never has two programs writing it. Android starts no second copy, so there it is an empty one.
#[cfg(desktop)]
fn single_instance_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_single_instance::init(|app, args, cwd| {
        if let Some(waiting) = app.try_state::<capture::Waiting>() {
            capture::take_arguments(&waiting, &args, std::path::Path::new(&cwd));
        }
        tray::show_main(app);
    })
}
#[cfg(not(desktop))]
fn single_instance_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("single-instance-unused").build()
}

/// The optional shortcut that opens a new page from anywhere (capture.rs). Nothing is registered
/// until the person switches it on. Used from Rust only, never from the window's scripts.
#[cfg(desktop)]
fn shortcut_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri_plugin_global_shortcut::ShortcutState;
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                capture::on_shortcut(app);
            }
        })
        .build()
}
#[cfg(not(desktop))]
fn shortcut_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("global-shortcut-unused").build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    apply_webview_defaults(
        |name| std::env::var_os(name).is_some(),
        |name, value| std::env::set_var(name, value),
    );
    // Startup is the one place where giving up is allowed: without a window there is
    // nothing to show. We still report why, instead of panicking with unwrap/expect.
    let result = tauri::Builder::default()
        // First, as the plugin asks: a second start must hand over before anything else runs.
        .plugin(single_instance_plugin())
        .manage(capture::Waiting::default())
        .manage(reminders::Scheduler::default())
        .manage(ai::AiState::default())
        .plugin(shortcut_plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(autostart_plugin())
        .plugin(window_state_plugin())
        .plugin(biometric_plugin())
        .plugin(updater_plugin())
        .setup(|app| {
            let state = build_state(app)?;
            app.manage(state);
            // Files this start was given ("Open with", "Send to"). Not on Android.
            #[cfg(desktop)]
            if let Ok(cwd) = std::env::current_dir() {
                let args: Vec<String> = std::env::args().collect();
                capture::take_arguments(&app.state::<capture::Waiting>(), &args, &cwd);
            }
            // Bigger window buttons, so a finger can hit them (see titlebuttons.rs).
            #[cfg(target_os = "linux")]
            titlebuttons::enlarge();
            // Without this a pen on Linux only ever works as a mouse (see penbridge.rs).
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                if let Err(error) = penbridge::watch(&window) {
                    eprintln!("could not watch for a pen: {error}");
                }
            }
            appmenu::refresh();
            start_auto_sync(app.handle().clone());
            start_share_sync(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            calendars::calsub_list,
            calendars::calsub_add,
            calendars::calsub_refresh,
            calendars::calsub_edit,
            calendars::calsub_remove,
            calendars::calsub_read,
            calendars::calsub_sync,
            ai::ai_status,
            ai::ai_download,
            ai::ai_download_hf,
            ai::ai_search,
            ai::ai_sign_in,
            ai::ai_sign_out,
            ai::ai_repo,
            ai::ai_import,
            ai::ai_own_eyes,
            ai::ai_own_rename,
            ai::ai_remove,
            ai::ai_cancel,
            ai::ai_off,
            ai::ai_related,
            ai::ai_change_check,
            ai::ai_change_apply,
            ai::ai_ask,
            capture::capture_pending,
            capture::capture_offer_text,
            capture::capture_android_file,
            capture::capture_offer_bytes,
            capture::capture_new_page,
            capture::capture_add,
            capture::capture_dismiss,
            capture::shortcut_set,
            share_page_open,
            search_elsewhere,
            storage_report,
            storage_free,
            shares_list,
            share_with,
            share_answer,
            share_end,
            account_get,
            account_set_name,
            account_set_findable,
            people_nearby,
            offline_get,
            offline_set,
            offline_preview,
            offline_set_many,
            offline_fetch,
            open_vault,
            open_default_vault,
            default_vault_path,
            vault_tree,
            read_note,
            write_note,
            read_canvas,
            write_canvas,
            read_folder_icons,
            write_folder_icons,
            read_study,
            write_study,
            create_note,
            create_folder,
            rename_entry,
            move_entry,
            save_attachment,
            read_attachment,
            write_page_text,
            read_page_text,
            export_obsidian_copy,
            lock::lock_status,
            lock::lock_set,
            lock::lock_remove,
            lock::lock_unlock,
            lock::lock_now,
            lock::lock_set_biometric,
            lock::lock_biometric_unlock,
            reminders::reminders_set,
            reminders::reminders_permission,
            tray::set_zoom,
            selfupdate::install_kind,
            selfupdate::install_update,
            appmenu::appmenu_status,
            appmenu::appmenu_set,
            tray::tray_set,
            tray::hide_main_window,
            tray::autostart_get,
            tray::autostart_set,
            backup_make,
            backup_list,
            backup_restore,
            backup_zip_make,
            backup_zip_restore,
            linked::linked_preview,
            linked::linked_look,
            linked::linked_forget,
            export_page,
            get_sync_settings,
            set_sync_settings,
            sync_status,
            sync_start_pairing,
            sync_stop_pairing,
            sync_start_reader_pairing,
            sync_stop_reader_pairing,
            sync_reader_choices,
            sync_choose_for_reader,
            sync_join,
            sync_find, sync_find_servers, sync_ask_join, sync_poll_join, sync_cancel_join, sync_join_requests, sync_answer_join,
            sync_remove_peer,
            sync_compare,
            sync_run,
            sync_set_paused,
            sync_rename_peer,
            sync_set_wifi_only,
            sync_tie_to_open_folder,
            sync_set_on_wifi,
            vault_signature,
            conflicts_list,
            conflict_settle,
            trash_entry,
            trash_list,
            trash_restore,
            trash_delete_forever,
            trash_empty,
            search_vault,
            backlinks,
            page_index,
            tag_rename,
            history_list,
            history_read,
            history_keep_now,
            drawing_history_list,
            drawing_history_read,
            drawing_history_keep_now,
            clean_up,
            history_clear,
            log_line,
            log_tail,
            get_settings,
            set_settings
        ])
        .build(tauri::generate_context!())
        .map(|app| {
            app.run(|handle, event| {
                // The assistant's engine is a program of its own; it must not outlive the app.
                if let tauri::RunEvent::Exit = event {
                    ai::shutdown(&handle.state::<ai::AiState>());
                }
                // With the tray on, the window is taken away when it is closed (tray.rs); the
                // program then stays for sync instead of ending with its last window.
                if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                    if tray::keeps_running(handle, code) {
                        api.prevent_exit();
                    }
                }
            })
        });
    if let Err(error) = result {
        eprintln!("ScaleNote failed to start: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn the_web_view_setting_is_added_when_it_is_missing() {
        let set_calls = RefCell::new(Vec::new());
        apply_webview_defaults(
            |_| false,
            |name, value| set_calls.borrow_mut().push((name.to_string(), value.to_string())),
        );
        assert_eq!(
            set_calls.into_inner(),
            vec![("WEBKIT_DISABLE_DMABUF_RENDERER".to_string(), "1".to_string())]
        );
    }

    #[test]
    fn a_setting_the_person_made_is_left_alone_even_when_it_is_zero() {
        let called = RefCell::new(false);
        apply_webview_defaults(|_| true, |_, _| *called.borrow_mut() = true);
        assert!(!called.into_inner());
    }
}
