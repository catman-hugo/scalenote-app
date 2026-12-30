//! A folder outside ScaleNote that holds the same notes (1.0.9, Android, a test version).
//!
//! On Android the notes are in the app's private storage, where no other app can reach them. The
//! person can pick one folder on Android's own screen, and `run` keeps that folder and the notes
//! the same, in both directions. The private storage stays the place ScaleNote works in, so
//! saving is as safe as before and nothing stops when the folder cannot be reached.
//!
//! What to do comes from the same rules as sync between devices (plan.rs). Different here:
//! - The outside folder is slow to read, so a file is only read again when its size or its time
//!   changed since the last look.
//! - It has no trash and no "write, then rename". So a file there is only replaced or removed
//!   when it is still what the last look saw, and a write that was cut off is recognised at the
//!   next look (`Pending`) instead of being taken for a change someone made.
//! - A folder that is suddenly empty, or has lost most of its files, never empties the notes:
//!   `run` stops and the person is asked.
//! - Hidden files (names with a dot in front) stay on their own side. The page history, the trash
//!   and what a sync remembers belong to one device and would do harm on another.
//!
//! What was seen last time is kept in the app's own folder, never in the notes.

use super::files::{self, Done, Expect, MAX_TRANSFER_BYTES};
use super::manifest::{hash_bytes, safe_path, FileState, Manifest, MAX_FILES};
use super::plan::{make_plan, Action, PlanInput, Side};
use super::{Result, SyncError};
use crate::atomic::{write_atomic, TEMP_SUFFIX};
use crate::vault::Vault;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The name in "Note (conflict folder 2026-12-30).md".
const COPY_LABEL: &str = "folder";
/// A file changed this shortly before the last look may have changed again within the same tick
/// of its clock (some storage counts in steps of two seconds), so it is read again.
const FRESH_MS: i64 = 3000;
/// Up to this many missing files are always believed.
const FEW: usize = 10;
/// After this many files that could not be written the folder is taken to be gone.
const MAX_FAILURES: usize = 5;
const MAX_STATE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct OutsideFile {
    pub path: String,
    pub size: u64,
    /// When it was changed, in milliseconds since 1970; 0 when the folder does not say.
    pub modified: i64,
}

/// The folder outside ScaleNote. On Android this is Kotlin code (`FolderBridge.kt`); in the tests
/// an ordinary folder.
pub trait Outside {
    /// Every file. A list that may not be complete must be an error, because a file that is not
    /// in the list counts as deleted.
    fn list(&self) -> io::Result<Vec<OutsideFile>>;
    fn read(&self, path: &str) -> io::Result<Vec<u8>>;
    /// Makes the file, or replaces it when `replace`. Gives the time the file has afterwards.
    fn write(&self, path: &str, bytes: &[u8], replace: bool) -> io::Result<i64>;
    fn remove(&self, path: &str) -> io::Result<()>;
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Known {
    hash: String,
    size: u64,
    inside: i64,
    outside: i64,
}

/// What the notes and the folder both had when they were last the same.
#[derive(Default, Serialize, Deserialize)]
struct Seen {
    /// Which folder this is about. Another folder starts with nothing known.
    folder: String,
    /// When the last look began.
    at: i64,
    files: BTreeMap<String, Known>,
}

/// The write that is going on outside, kept until it is done.
#[derive(Serialize, Deserialize)]
struct Pending {
    path: String,
    hash: String,
}

/// What to do when most of the folder's files are gone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Missing {
    /// Stop and let the person choose.
    Ask,
    /// Put the files back in the folder.
    PutBack,
    /// They were deleted on purpose: move the notes to the trash too.
    RemoveHere,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub to_folder: usize,
    pub from_folder: usize,
    pub removed_here: usize,
    pub removed_there: usize,
    pub copies: usize,
    /// Changed while this ran; the next look takes them.
    pub later: usize,
    /// Files left out: too big, a name another system cannot hold, or not readable.
    pub skipped: usize,
}

#[derive(Debug)]
pub enum Outcome {
    Done(Report),
    /// Most files are gone from the folder (how many). Nothing was changed.
    Missing(usize),
}

/// What linking a folder would mean, for the question beforehand. Counts pages, not all files.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub pages_there: usize,
    pub pages_here: usize,
    pub same_name: usize,
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn modified_ms(path: &Path) -> i64 {
    let time = fs::metadata(path).and_then(|m| m.modified()).ok();
    time.and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64)
}

fn is_page(path: &str) -> bool {
    path.to_lowercase().ends_with(".md")
}

fn is_hidden(path: &str) -> bool {
    path.split('/').any(|part| part.starts_with('.'))
}

fn pending_file(state_file: &Path) -> PathBuf {
    state_file.with_extension("pending")
}

/// A file that is missing or damaged means "nothing known": the next look then only adds.
fn load<T: Default + for<'a> Deserialize<'a>>(path: &Path) -> T {
    match fs::metadata(path) {
        Ok(meta) if meta.len() <= MAX_STATE_BYTES => fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default(),
        _ => T::default(),
    }
}

fn save<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    let text = serde_json::to_vec(value).map_err(|_| SyncError::Refused("what was seen could not be written"))?;
    Ok(write_atomic(path, &text)?)
}

/// Forgets a folder. The files in it and the notes stay as they are.
pub fn forget(state_file: &Path) {
    let _ = fs::remove_file(state_file);
    let _ = fs::remove_file(pending_file(state_file));
}

/// One side as the plan wants it: what can be compared, and what is left out.
#[derive(Default)]
struct Half {
    files: Manifest,
    skipped: BTreeSet<String>,
    times: BTreeMap<String, i64>,
}

/// Whether what was known about a file still holds, so that it does not have to be read.
fn unchanged(known: Option<&Known>, size: u64, time: i64, then: impl Fn(&Known) -> i64, looked: i64) -> Option<String> {
    known.filter(|k| time > 0 && k.size == size && then(k) == time && time + FRESH_MS < looked).map(|k| k.hash.clone())
}

fn inside_half(root: &Path, seen: &Seen) -> Result<Half> {
    let mut half = Half::default();
    for (path, file) in Manifest::unhashed(root)?.files {
        if is_hidden(&path) {
            continue;
        }
        let time = modified_ms(&root.join(&path));
        let hash = match unchanged(seen.files.get(&path), file.size, time, |k| k.inside, seen.at) {
            Some(hash) => Some(hash),
            None => files::current_hash(root, &path).ok().flatten(),
        };
        match hash {
            Some(hash) => {
                half.times.insert(path.clone(), time);
                half.files.files.insert(path, FileState { hash, size: file.size, modified: file.modified });
            }
            None => {
                half.skipped.insert(path);
            }
        }
    }
    Ok(half)
}

fn outside_half(outside: &dyn Outside, seen: &Seen) -> Result<Half> {
    let mut half = Half::default();
    let list = outside.list()?;
    if list.len() > MAX_FILES {
        return Err(SyncError::TooManyFiles);
    }
    // Some places allow two files with the same name. Which one is meant cannot be known.
    let mut names: BTreeMap<String, usize> = BTreeMap::new();
    for file in &list {
        *names.entry(file.path.to_lowercase()).or_default() += 1;
    }
    for file in list {
        let path = file.path;
        if is_hidden(&path) || path.ends_with(TEMP_SUFFIX) {
            continue;
        }
        let twice = names.get(&path.to_lowercase()).is_some_and(|n| *n > 1);
        if twice || !safe_path(&path) || file.size > MAX_TRANSFER_BYTES {
            half.skipped.insert(path);
            continue;
        }
        let found = match unchanged(seen.files.get(&path), file.size, file.modified, |k| k.outside, seen.at) {
            Some(hash) => Some((hash, file.size)),
            None => outside.read(&path).ok().filter(|b| b.len() as u64 <= MAX_TRANSFER_BYTES).map(|b| (hash_bytes(&b), b.len() as u64)),
        };
        match found {
            Some((hash, size)) => {
                half.times.insert(path.clone(), file.modified);
                half.files.files.insert(path, FileState { hash, size, modified: (file.modified / 1000).max(0) as u64 });
            }
            None => {
                half.skipped.insert(path);
            }
        }
    }
    Ok(half)
}

/// Counts what is on both sides, without reading or changing a file.
pub fn preview(root: &Path, outside: &dyn Outside) -> Result<Preview> {
    let here: BTreeSet<String> = Manifest::names(root)?.into_iter().filter(|p| is_page(p) && !is_hidden(p)).collect();
    let there: BTreeSet<String> = outside.list()?.into_iter().map(|f| f.path).filter(|p| is_page(p) && !is_hidden(p) && safe_path(p)).collect();
    Ok(Preview { pages_there: there.len(), pages_here: here.len(), same_name: here.intersection(&there).count() })
}

struct Run<'a> {
    root: &'a Path,
    outside: &'a dyn Outside,
    state_file: &'a Path,
    here: Half,
    there: Half,
    seen: Seen,
    report: Report,
    failures: usize,
}

impl Run<'_> {
    fn hash_here(&self, path: &str) -> Option<String> {
        self.here.files.files.get(path).map(|f| f.hash.clone())
    }

    fn hash_there(&self, path: &str) -> Option<String> {
        self.there.files.files.get(path).map(|f| f.hash.clone())
    }

    /// The bytes outside, if they are still what the look at the start found.
    fn read_there(&self, path: &str) -> Option<Vec<u8>> {
        let expected = self.hash_there(path)?;
        self.outside.read(path).ok().filter(|bytes| hash_bytes(bytes) == expected)
    }

    fn know(&mut self, path: &str, bytes: &[u8], outside: i64) {
        let inside = modified_ms(&self.root.join(path));
        self.seen.files.insert(path.to_string(), Known { hash: hash_bytes(bytes), size: bytes.len() as u64, inside, outside });
    }

    /// Writes outside and reads it back, because a page that is only half there would come back
    /// as a change. Gives the file's new time, or `None` when it did not work.
    fn write_there(&mut self, path: &str, bytes: &[u8]) -> Result<Option<i64>> {
        let replace = self.hash_there(path).is_some();
        if replace && self.read_there(path).is_none() {
            self.report.later += 1;
            return Ok(None);
        }
        let hash = hash_bytes(bytes);
        let note = pending_file(self.state_file);
        save(&note, &Pending { path: path.to_string(), hash: hash.clone() })?;
        let written = self.outside.write(path, bytes, replace).and_then(|time| Ok((time, hash_bytes(&self.outside.read(path)?) == hash)));
        match written {
            Ok((time, true)) => {
                let _ = fs::remove_file(&note);
                self.failures = 0;
                Ok(Some(time))
            }
            // The note stays, so the next look knows that a half written file is ours.
            _ => {
                self.report.skipped += 1;
                self.failures += 1;
                Ok(None)
            }
        }
    }

    /// Writes here, unless the page was changed since the look. The text that is replaced goes to
    /// the page's history first, as it does when a page is saved.
    fn write_here(&mut self, path: &str, bytes: &[u8]) -> Result<bool> {
        let before = self.hash_here(path);
        if before.is_some() && is_page(path) {
            if let Ok(vault) = Vault::open(self.root) {
                let _ = vault.history_keep_now(path);
            }
        }
        let time = self.there.files.files.get(path).map(|f| f.modified);
        match files::put(self.root, path, before.as_deref().map_or(Expect::Absent, Expect::Hash), bytes, time) {
            Ok(Done::Applied) => Ok(true),
            Ok(Done::Changed) => {
                self.report.later += 1;
                Ok(false)
            }
            Err(SyncError::Refused(_)) => {
                self.report.skipped += 1;
                Ok(false)
            }
            Err(error) => Err(error),
        }
    }

    fn push(&mut self, path: &str) -> Result<()> {
        let Some(hash) = self.hash_here(path) else { return Ok(()) };
        let Some(bytes) = files::read_expected(self.root, path, &hash)? else {
            self.report.later += 1;
            return Ok(());
        };
        if let Some(time) = self.write_there(path, &bytes)? {
            self.know(path, &bytes, time);
            self.report.to_folder += 1;
        }
        Ok(())
    }

    fn pull(&mut self, path: &str) -> Result<()> {
        let Some(bytes) = self.read_there(path) else {
            self.report.later += 1;
            return Ok(());
        };
        if self.write_here(path, &bytes)? {
            self.know(path, &bytes, self.there.times.get(path).copied().unwrap_or(0));
            self.report.from_folder += 1;
        }
        Ok(())
    }

    fn remove_here(&mut self, path: &str) -> Result<()> {
        let Some(hash) = self.hash_here(path) else { return Ok(()) };
        match files::remove(self.root, path, &hash)? {
            Done::Applied => {
                self.seen.files.remove(path);
                self.report.removed_here += 1;
            }
            Done::Changed => self.report.later += 1,
        }
        Ok(())
    }

    /// Only a file that still holds what the notes had. The page itself is in ScaleNote's trash.
    fn remove_there(&mut self, path: &str) -> Result<()> {
        if self.read_there(path).is_none() || self.outside.remove(path).is_err() {
            self.report.later += 1;
            return Ok(());
        }
        self.seen.files.remove(path);
        self.report.removed_there += 1;
        Ok(())
    }

    /// Both sides changed. One page when that is certain to lose nothing, otherwise the newer one
    /// keeps the name and the older one is kept beside it, on both sides. The copy is written
    /// first: if this stops halfway, both texts still exist.
    fn settle(&mut self, path: &str, copy: &str, winner: Side, first_time: bool) -> Result<()> {
        let mine = match self.hash_here(path) {
            Some(hash) => files::read_expected(self.root, path, &hash)?,
            None => None,
        };
        let (Some(mine), Some(theirs)) = (mine, self.read_there(path)) else {
            self.report.later += 1;
            return Ok(());
        };
        if first_time && is_page(path) {
            if let (Ok(a), Ok(b)) = (std::str::from_utf8(&mine), std::str::from_utf8(&theirs)) {
                if let Some(joined) = super::samepage::join(a, b) {
                    let joined = joined.into_bytes();
                    if joined != mine && !self.write_here(path, &joined)? {
                        return Ok(());
                    }
                    let time = if joined == theirs { self.there.times.get(path).copied() } else { self.write_there(path, &joined)? };
                    if let Some(time) = time {
                        self.know(path, &joined, time);
                    }
                    self.report.from_folder += 1;
                    return Ok(());
                }
            }
        }
        let (kept, older) = if winner == Side::Local { (&mine, &theirs) } else { (&theirs, &mine) };
        if !self.write_here(copy, older)? {
            return Ok(());
        }
        if let Some(time) = self.write_there(copy, older)? {
            self.know(copy, older, time);
        }
        self.report.copies += 1;
        if winner == Side::Remote {
            if self.write_here(path, kept)? {
                self.know(path, kept, self.there.times.get(path).copied().unwrap_or(0));
            }
        } else if let Some(time) = self.write_there(path, kept)? {
            self.know(path, kept, time);
        }
        Ok(())
    }
}

/// A write outside that was cut off (the app was closed, the storage was full) leaves the
/// beginning of a page. That is not a change someone made: it is treated as the old version, so
/// the whole page is written again.
fn mend(root: &Path, outside: &dyn Outside, state_file: &Path, there: &Half, base: &mut Manifest) {
    let Some(pending) = load::<Option<Pending>>(&pending_file(state_file)) else { return };
    let Some(now) = there.files.files.get(&pending.path) else { return };
    if now.hash == pending.hash {
        return;
    }
    let Ok(Some(whole)) = files::read_expected(root, &pending.path, &pending.hash) else { return };
    let Ok(part) = outside.read(&pending.path) else { return };
    if hash_bytes(&part) == now.hash && whole.starts_with(&part) {
        base.files.insert(pending.path, now.clone());
    }
}

/// Makes the folder and the notes the same. `folder` names the folder (any text that is
/// different for another folder), `today` is the date for the name of a copy.
pub fn run(root: &Path, outside: &dyn Outside, state_file: &Path, folder: &str, today: &str, missing: Missing) -> Result<Outcome> {
    let started = now_ms();
    let mut seen: Seen = load(state_file);
    if seen.folder != folder {
        forget(state_file);
        seen = Seen { folder: folder.to_string(), ..Seen::default() };
    }
    let there = outside_half(outside, &seen)?;
    let here = inside_half(root, &seen)?;

    let mut base = Manifest::default();
    for (path, known) in &seen.files {
        base.files.insert(path.clone(), FileState { hash: known.hash.clone(), size: known.size, modified: 0 });
    }
    mend(root, outside, state_file, &there, &mut base);

    // The notes are empty although there were many: that is a problem with the storage, not
    // someone cleaning up, so nothing is removed outside and the notes come back from there.
    if here.files.files.is_empty() && base.files.len() > FEW {
        base.files.clear();
    }
    // A file that only got another name or folder there is not gone: its text is still in the list.
    let new_there: BTreeSet<&str> = there.files.files.iter().filter(|(p, _)| !base.files.contains_key(*p)).map(|(_, f)| f.hash.as_str()).collect();
    let is_gone = |path: &String, was: &FileState| {
        here.files.files.contains_key(path) && !there.files.files.contains_key(path) && !there.skipped.contains(path) && !new_there.contains(was.hash.as_str())
    };
    let gone: Vec<String> = base.files.iter().filter(|(path, was)| is_gone(path, was)).map(|(path, _)| path.clone()).collect();
    let empty = there.files.files.is_empty() && there.skipped.is_empty();
    if !gone.is_empty() && (empty || (gone.len() > FEW && gone.len() * 2 > base.files.len())) {
        match missing {
            Missing::Ask => return Ok(Outcome::Missing(gone.len())),
            Missing::PutBack => gone.iter().for_each(|path| {
                base.files.remove(path);
            }),
            Missing::RemoveHere => {}
        }
    }

    let plan = make_plan(&PlanInput { base: &base, local: &here.files, remote: &there.files, local_skipped: &here.skipped, remote_skipped: &there.skipped, device: COPY_LABEL, date: today });
    let skipped = here.skipped.union(&there.skipped).count() + plan.clashes.len();
    let mut run = Run { root, outside, state_file, here, there, seen, report: Report { skipped, ..Report::default() }, failures: 0 };
    run.note_what_is_the_same();

    // Removing comes last, so a page that was renamed is there under its new name first.
    let (removals, copies): (Vec<_>, Vec<_>) = plan.actions.into_iter().partition(|a| matches!(a, Action::DeleteLocal { .. } | Action::DeleteRemote { .. }));
    let mut result = Ok(());
    for action in copies.into_iter().chain(removals) {
        result = match action {
            Action::Push { path } => run.push(&path),
            Action::Pull { path } => run.pull(&path),
            Action::DeleteLocal { path } => run.remove_here(&path),
            Action::DeleteRemote { path } => run.remove_there(&path),
            Action::Conflict { path, copy, winner } => {
                let first_time = !base.files.contains_key(&path);
                run.settle(&path, &copy, winner, first_time)
            }
        };
        if result.is_err() || run.failures >= MAX_FAILURES {
            break;
        }
    }
    // Also after a problem: what was done is done, and must be known next time.
    run.seen.at = started;
    save(state_file, &run.seen)?;
    result?;
    if run.failures >= MAX_FAILURES {
        return Err(SyncError::Io(io::Error::other("the folder cannot be written to")));
    }
    Ok(Outcome::Done(run.report))
}

impl Run<'_> {
    fn note_what_is_the_same(&mut self) {
        let mut same = BTreeMap::new();
        for (path, mine) in &self.here.files.files {
            if self.there.files.files.get(path).is_some_and(|theirs| theirs.same_content(mine)) {
                let time = |half: &Half| half.times.get(path).copied().unwrap_or(0);
                same.insert(path.clone(), Known { hash: mine.hash.clone(), size: mine.size, inside: time(&self.here), outside: time(&self.there) });
            }
        }
        // A file that is gone on both sides is forgotten, so a new one with that name is new.
        let (here, there) = (&self.here, &self.there);
        self.seen.files.retain(|path, _| [here, there].iter().any(|half| half.files.files.contains_key(path) || half.skipped.contains(path)));
        self.seen.files.extend(same);
    }
}
