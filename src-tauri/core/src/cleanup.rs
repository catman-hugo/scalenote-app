//! Keeping old things only as long as the person wants (the "Keep old things for" setting).
//!
//! Three things pile up in a vault: older versions of pages and drawings (history.rs), deleted
//! items (trash.rs), and pictures and PDFs that no page shows any more. This removes the first
//! two once they are older than the setting, and moves the third into the trash, where they
//! can be restored until they in turn get too old.
//!
//! A picture counts as used while anything that can come back still names it: a page, a
//! drawing, an older version, or a page in the trash. Anything unclear (a text file too large
//! to read, files this device does not have) means no picture is moved at all.

use crate::attachments::{limit_for, ATTACHMENT_DIR, PAGE_TEXT_SUFFIX};
use crate::history::HISTORY_DIR;
use crate::trash::TRASH_DIR;
use crate::vault::{Result, Vault};
use std::collections::BTreeSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
/// A picture added less than this long ago is left alone: the page that shows it may not have
/// been saved yet, or may still be on its way from another device.
const NEW_FILE_GRACE_MS: u64 = DAY_MS;
const MAX_TEXT_BYTES: u64 = crate::canvas::MAX_CANVAS_BYTES;
const MAX_WALKED: usize = 200_000;
/// Only the kinds ScaleNote itself puts there. Anything else in the folder is the person's own.
const KINDS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "pdf"];
/// Files that can name an attachment: pages, drawings, Obsidian canvases and web pages.
const TEXT_KINDS: [&str; 6] = ["md", "markdown", "json", "canvas", "html", "htm"];

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct CleanReport {
    /// Older versions removed.
    pub versions: usize,
    /// Items removed from the trash for good.
    pub deleted: usize,
    /// Unused pictures and PDFs moved into the trash.
    pub unused: usize,
}

/// `%20` and friends turned back into the bytes they stand for.
fn percent_decoded(bytes: &[u8]) -> Vec<u8> {
    let digit = |b: u8| (b as char).to_digit(16);
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' && at + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (digit(bytes[at + 1]), digit(bytes[at + 2])) {
                out.push((high * 16 + low) as u8);
                at += 3;
                continue;
            }
        }
        out.push(bytes[at]);
        at += 1;
    }
    out
}

/// Every file under `dir`, without following links. Returns false when there are too many to
/// be sure all were seen.
fn walk(dir: &Path, skip_hidden: bool, skip: &Path, out: &mut Vec<PathBuf>) -> std::io::Result<bool> {
    let read = match fs::read_dir(dir) {
        Ok(read) => read,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(true),
        Err(error) => return Err(error),
    };
    for entry in read {
        let entry = entry?;
        let kind = entry.file_type()?;
        let path = entry.path();
        if (skip_hidden && entry.file_name().to_string_lossy().starts_with('.')) || path == skip {
            continue;
        }
        if out.len() >= MAX_WALKED {
            return Ok(false);
        }
        if kind.is_dir() {
            if !walk(&path, skip_hidden, skip, out)? {
                return Ok(false);
            }
        } else if kind.is_file() {
            out.push(path);
        }
    }
    Ok(true)
}

impl Vault {
    /// Removes what is older than `keep_days` days. 0 means keep everything. Nothing is counted
    /// as older than `since_ms` (when the setting first applied), so turning it on, or the
    /// update that brought it, never removes years of old things in one go.
    pub fn clean_up(&self, keep_days: u32, since_ms: u64, now_ms: u64) -> Result<CleanReport> {
        let mut report = CleanReport::default();
        if keep_days == 0 {
            return Ok(report);
        }
        let keep = u64::from(keep_days).saturating_mul(DAY_MS);
        let expired = |time_ms: u64| now_ms.saturating_sub(time_ms.max(since_ms)) > keep;
        report.versions = self.history_expire(&expired);
        for item in self.trash_list()? {
            if expired(item.deleted_at.saturating_mul(1000)) && self.delete_forever(&item.id).is_ok() {
                report.deleted += 1;
            }
        }
        report.unused = self.trash_unused_attachments(now_ms)?;
        Ok(report)
    }

    fn trash_unused_attachments(&self, now_ms: u64) -> Result<usize> {
        // With files kept only on another device, a page that is not here may use a picture.
        if !crate::sync::keep::load_removed(self.root()).is_empty() {
            return Ok(0);
        }
        let folder = self.root().join(ATTACHMENT_DIR);
        if !fs::symlink_metadata(&folder).is_ok_and(|m| m.is_dir()) {
            return Ok(0);
        }
        let mut unused = BTreeSet::new();
        for entry in fs::read_dir(&folder)? {
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else { continue };
            let kind = Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            let meta = entry.metadata()?;
            if !meta.is_file() || name.starts_with('.') || !KINDS.contains(&kind.as_str()) {
                continue;
            }
            let changed = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(now_ms, |d| d.as_millis() as u64);
            if now_ms.saturating_sub(changed) > NEW_FILE_GRACE_MS {
                unused.insert(name);
            }
        }
        if unused.is_empty() {
            return Ok(0);
        }

        let mut files = Vec::new();
        let mut complete = walk(self.root(), true, &folder, &mut files)?;
        let visible = files.len();
        for hidden in [TRASH_DIR, HISTORY_DIR] {
            complete &= walk(&self.root().join(hidden), false, &folder, &mut files)?;
        }
        if !complete {
            return Ok(0);
        }
        for (index, path) in files.iter().enumerate() {
            let kind = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            // Outside the hidden folders only text kinds are read. Inside them files have other
            // names (`item`, `canvas`), so everything that is not itself a picture is read.
            if index < visible && !TEXT_KINDS.contains(&kind.as_str()) {
                continue;
            }
            let mut head = Vec::new();
            fs::File::open(path)?.take(16).read_to_end(&mut head)?;
            if limit_for(&head).is_some() {
                continue;
            }
            if fs::metadata(path)?.len() > MAX_TEXT_BYTES {
                return Ok(0);
            }
            let bytes = fs::read(path)?;
            let text = String::from_utf8_lossy(&bytes);
            let decoded = text.contains('%').then(|| String::from_utf8_lossy(&percent_decoded(&bytes)).into_owned());
            // The name alone is looked for, not the whole link: Obsidian also writes `![[a.png]]`.
            unused.retain(|name| !text.contains(name.as_str()) && !decoded.as_ref().is_some_and(|d| d.contains(name.as_str())));
            if unused.is_empty() {
                return Ok(0);
            }
        }

        let mut moved = 0;
        for name in unused {
            let relative = format!("{ATTACHMENT_DIR}/{name}");
            if self.move_file_to_trash(&relative).is_ok() {
                moved += 1;
                // The words kept beside a picture go with it.
                let words = format!("{relative}{PAGE_TEXT_SUFFIX}");
                if self.root().join(&words).is_file() {
                    let _ = self.move_file_to_trash(&words);
                }
            }
        }
        Ok(moved)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n0000";

    fn vault(name: &str) -> (PathBuf, Vault) {
        let dir = std::env::temp_dir().join(format!("sn-clean-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(ATTACHMENT_DIR)).expect("folders");
        let vault = Vault::open(&dir).expect("open");
        (dir, vault)
    }

    // Two days from now, so files written by the test are no longer "new".
    fn later() -> u64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("clock").as_millis() as u64 + 2 * DAY_MS
    }

    fn put(dir: &Path, relative: &str, bytes: &[u8]) {
        let path = dir.join(relative);
        fs::create_dir_all(path.parent().expect("parent")).expect("folder");
        fs::write(path, bytes).expect("write");
    }

    #[test]
    fn only_pictures_nothing_names_are_moved_to_the_trash() {
        let (dir, vault) = vault("unused");
        for name in ["page.png", "drawing.png", "history.png", "trashed.png", "wiki one.png", "gone.png", "gone2.pdf", "notes.docx"] {
            put(&dir, &format!("attachments/{name}"), PNG);
        }
        put(&dir, "attachments/gone.png.text.json", b"{}");
        put(&dir, "A.md", b"![](attachments/page.png) ![[wiki%20one.png]]");
        put(&dir, "sub/B.canvas.json", br#"{"src":"attachments/drawing.png"}"#);
        put(&dir, ".history/i-x/1.md", b"![](attachments/history.png)");
        put(&dir, ".trash/1-0/item", b"![](attachments/trashed.png)");
        // "Since" is now, so nothing here is old enough to be removed first.
        let report = vault.clean_up(30, later(), later()).expect("clean");
        assert_eq!(report.unused, 2);
        for kept in ["page.png", "drawing.png", "history.png", "trashed.png", "wiki one.png", "notes.docx"] {
            assert!(dir.join("attachments").join(kept).exists(), "{kept}");
        }
        assert!(!dir.join("attachments/gone.png").exists() && !dir.join("attachments/gone2.pdf").exists());
        assert!(!dir.join("attachments/gone.png.text.json").exists());
        let trashed = vault.trash_list().expect("trash");
        let gone = trashed.iter().find(|i| i.name == "gone.png").expect("in the trash");
        vault.restore_from_trash(&gone.id).expect("restore");
        assert!(dir.join("attachments/gone.png").exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_picture_added_today_is_left_alone_and_forever_removes_nothing() {
        let (dir, vault) = vault("new");
        put(&dir, "attachments/fresh.png", PNG);
        let now = later() - 2 * DAY_MS;
        assert_eq!(vault.clean_up(7, 0, now).expect("today"), CleanReport::default());
        assert_eq!(vault.clean_up(0, 0, later()).expect("forever"), CleanReport::default());
        assert!(dir.join("attachments/fresh.png").exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn old_versions_and_trash_go_after_the_time_set_counted_from_when_it_first_applied() {
        let (dir, vault) = vault("old");
        put(&dir, "A.md", b"now\n");
        put(&dir, ".history/i-x/1000.md", b"old\n");
        put(&dir, ".history/i-x/1000.drawing", b"{}");
        put(&dir, ".trash/1000-0/item", b"x");
        put(&dir, ".trash/1000-0/name", b"B.md");
        put(&dir, ".trash/1000-0/deleted", b"1");
        let now = 100 * DAY_MS;
        let fresh = vault.clean_up(30, now - DAY_MS, now).expect("just set");
        assert_eq!((fresh.versions, fresh.deleted), (0, 0), "nothing goes in the first 30 days");
        let report = vault.clean_up(30, 0, now).expect("long set");
        assert_eq!((report.versions, report.deleted), (2, 1));
        assert!(!dir.join(".history/i-x").exists());
        assert!(vault.trash_list().expect("list").is_empty());
        assert_eq!(fs::read(dir.join("A.md")).expect("page"), b"now\n");
        let _ = fs::remove_dir_all(dir);
    }
}
