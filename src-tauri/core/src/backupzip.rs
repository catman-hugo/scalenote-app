//! A backup of the whole vault as one .zip file (1.0.6), for Android.
//!
//! There the notes are in the app's private storage: removing the app removes them, and a copy
//! made beside them (backup.rs) would go too. So the copy is one file, which the person saves
//! wherever they like through Android's own "save as" screen (BackupBridge.kt).
//!
//! In the file: every page, drawing and attachment under its own path, so any zip program can
//! open it, and the two hidden files a person would miss (folder colours, flashcard progress).
//! A comment in the zip says it is ours. Reading one back trusts nothing in it: the names are
//! checked, the sizes are limited, and it is unpacked next to the vault first. Only when all of
//! it is there does the ordinary restore put it in, which deletes nothing.

use crate::atomic::write_atomic;
use crate::backup::{restore_from, RestoreReport};
use crate::sync::studysync;
use crate::vault::{Result, Vault, VaultError, MAX_TREE_DEPTH, MAX_TREE_ENTRIES};
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MARK: &str = "ScaleNote backup 1";
const SETTINGS: [&str; 2] = [".scalenote/folder-icons.json", ".scalenote/study.json"];
/// Bigger files are left out and counted, like in the folder backup.
const MAX_FILE_BYTES: u64 = 256 * 1024 * 1024;
/// Everything together, unpacked. A small zip can hold a file of endless zeros.
const MAX_TOTAL_BYTES: u64 = 16 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ZipReport {
    pub files: usize,
    pub skipped: usize,
}

fn zip_failed(error: zip::result::ZipError) -> VaultError {
    match error {
        zip::result::ZipError::Io(error) => error.into(),
        other => VaultError::Io(format!("zip: {other}")),
    }
}

/// Writes the backup to `target`, through a temporary file, so a half-made one is never offered.
pub fn make(vault: &Vault, target: &Path) -> Result<ZipReport> {
    let part = target.with_extension("part");
    let made = write_zip(vault, &part).and_then(|report| {
        fs::rename(&part, target)?;
        Ok(report)
    });
    if made.is_err() {
        let _ = fs::remove_file(&part);
    }
    made
}

fn write_zip(vault: &Vault, part: &Path) -> Result<ZipReport> {
    let mut zip = ZipWriter::new(BufWriter::new(File::create(part)?));
    let mut report = ZipReport::default();
    let mut waiting = vec![(vault.root().to_path_buf(), String::new(), 0usize)];
    let mut entries = 0;
    while let Some((dir, prefix, depth)) = waiting.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
                report.skipped += 1;
                continue;
            };
            let kind = entry.file_type()?;
            if name.starts_with('.') || kind.is_symlink() {
                continue;
            }
            entries += 1;
            if entries > MAX_TREE_ENTRIES || depth >= MAX_TREE_DEPTH {
                report.skipped += 1;
                continue;
            }
            let path = format!("{prefix}{name}");
            if kind.is_dir() {
                waiting.push((entry.path(), format!("{path}/"), depth + 1));
            } else if kind.is_file() {
                if entry.metadata()?.len() > MAX_FILE_BYTES {
                    report.skipped += 1;
                    continue;
                }
                add(&mut zip, &path, &entry.path())?;
                report.files += 1;
            }
        }
    }
    for path in SETTINGS {
        let file = vault.root().join(path);
        if fs::symlink_metadata(&file).is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_FILE_BYTES) {
            add(&mut zip, path, &file)?;
        }
    }
    zip.set_comment(MARK).map_err(zip_failed)?;
    let mut file = zip.finish().map_err(zip_failed)?;
    file.flush()?;
    file.get_ref().sync_all()?;
    Ok(report)
}

fn add(zip: &mut ZipWriter<BufWriter<File>>, name: &str, source: &Path) -> Result<()> {
    // Pictures and PDFs are packed already; packing them again only takes time and battery.
    let packed = name.rsplit('.').next().is_some_and(|end| ["png", "jpg", "jpeg", "webp", "gif", "pdf"].contains(&end.to_ascii_lowercase().as_str()));
    let method = if packed { CompressionMethod::Stored } else { CompressionMethod::Deflated };
    zip.start_file(name, SimpleFileOptions::default().compression_method(method)).map_err(zip_failed)?;
    io::copy(&mut File::open(source)?, zip)?;
    Ok(())
}

/// Puts a backup back. `work` is an empty place for unpacking; it is removed again.
pub fn restore(vault: &Vault, source: &Path, work: &Path) -> Result<RestoreReport> {
    let _ = fs::remove_dir_all(work);
    let result = unpack(source, work).and_then(|()| {
        let report = restore_from(vault, work)?;
        restore_settings(vault, work)?;
        Ok(report)
    });
    let _ = fs::remove_dir_all(work);
    result
}

fn unpack(source: &Path, work: &Path) -> Result<()> {
    // Anything that is not a whole backup of ours is the same to the person: the wrong file.
    let wrong = |_| VaultError::UnsupportedType;
    let mut zip = ZipArchive::new(BufReader::new(File::open(source)?)).map_err(wrong)?;
    if zip.comment() != MARK.as_bytes() || zip.len() > MAX_TREE_ENTRIES + SETTINGS.len() {
        return Err(VaultError::UnsupportedType);
    }
    fs::create_dir_all(work)?;
    let mut total = 0;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(wrong)?;
        if entry.is_dir() {
            continue;
        }
        let relative = entry.name().ok().and_then(|name| safe_name(&name)).ok_or(VaultError::UnsupportedType)?;
        let target = work.join(relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        // The size a zip states can be a lie, so what really comes out is counted.
        let mut file = File::create_new(&target)?;
        let written = io::copy(&mut (&mut entry).take(MAX_FILE_BYTES + 1), &mut file)?;
        total += written;
        if written > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES {
            return Err(VaultError::TooLarge);
        }
    }
    Ok(())
}

/// Only plain names going down, and nothing hidden but the two settings files.
fn safe_name(name: &str) -> Option<PathBuf> {
    if SETTINGS.contains(&name) {
        return Some(PathBuf::from(name));
    }
    if name.is_empty() || name.contains(['\\', '\0']) || name.split('/').count() > MAX_TREE_DEPTH + 1 {
        return None;
    }
    let path = Path::new(name);
    let plain = path.components().all(|part| matches!(part, Component::Normal(_)));
    (plain && name.split('/').all(|part| !part.is_empty() && !part.starts_with('.'))).then(|| path.to_path_buf())
}

/// The folder colours come back only where there are none; flashcard progress is joined, the
/// newest answer of each card, like after a sync.
fn restore_settings(vault: &Vault, work: &Path) -> Result<()> {
    let [icons, study] = SETTINGS;
    let target = vault.root().join(icons);
    if let (Ok(bytes), false) = (fs::read(work.join(icons)), target.exists()) {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        write_atomic(&target, &bytes)?;
    }
    if let Ok(theirs) = fs::read_to_string(work.join(study)) {
        let _ = studysync::take(vault.root(), &theirs);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dir(PathBuf);
    impl Dir {
        fn new(label: &str) -> Dir {
            let path = std::env::temp_dir().join(format!("sn-zip-{label}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("dir");
            Dir(path)
        }
        fn vault(&self, name: &str) -> Vault {
            Vault::open_or_create(&self.0.join(name)).expect("vault")
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn put(vault: &Vault, path: &str, bytes: &[u8]) {
        let target = vault.root().join(path);
        fs::create_dir_all(target.parent().expect("parent")).expect("dir");
        fs::write(target, bytes).expect("write");
    }

    #[test]
    fn everything_comes_back_on_a_device_that_starts_empty() {
        let dir = Dir::new("round");
        let old = dir.vault("old");
        let study = r#"{"format":1,"cards":{"a":{"due":"2026-01-02","at":1}}}"#;
        let files: [(&str, &[u8]); 5] = [("Bio.md", b"life"), ("Bio/Cells é漢.md", b"cells"), ("Bio.canvas.json", b"{}"), ("attachments/p.png", &[0, 255, 7]), (".scalenote/study.json", study.as_bytes())];
        for (path, bytes) in files {
            put(&old, path, bytes);
        }
        put(&old, ".scalenote/history/x", b"old text");
        let zip = dir.0.join("b.zip");
        assert_eq!(make(&old, &zip).expect("make"), ZipReport { files: 4, skipped: 0 });
        let new = dir.vault("new");
        let report = restore(&new, &zip, &dir.0.join("work")).expect("restore");
        assert_eq!((report.added, report.replaced), (4, 0));
        for (path, bytes) in &files[..4] {
            assert_eq!(&fs::read(new.root().join(path)).expect(path), bytes);
        }
        assert!(fs::read_to_string(new.root().join(".scalenote/study.json")).expect("study").contains("2026-01-02"));
        assert!(!new.root().join(".scalenote/history").exists() && !dir.0.join("work").exists());
    }

    #[test]
    fn a_newer_page_is_kept_aside_and_nothing_is_deleted() {
        let dir = Dir::new("newer");
        let vault = dir.vault("v");
        put(&vault, "a.md", b"old");
        let zip = dir.0.join("b.zip");
        make(&vault, &zip).expect("make");
        put(&vault, "a.md", b"new");
        put(&vault, "later.md", b"later");
        let report = restore(&vault, &zip, &dir.0.join("work")).expect("restore");
        assert_eq!(report.replaced, 1);
        assert_eq!(fs::read(vault.root().join("later.md")).expect("later"), b"later");
        let kept = fs::read_dir(vault.root().join(crate::backup::BEFORE_RESTORE_DIR)).expect("kept").next().expect("one").expect("entry").path();
        assert_eq!(fs::read(kept.join("a.md")).expect("kept"), b"new");
    }

    fn zip_with(path: &Path, names: &[&str], comment: &str) {
        let mut zip = ZipWriter::new(File::create(path).expect("file"));
        for name in names {
            zip.start_file(*name, SimpleFileOptions::default()).expect("start");
            zip.write_all(b"x").expect("write");
        }
        zip.set_comment(comment).expect("comment");
        zip.finish().expect("finish");
    }

    #[test]
    fn a_hostile_or_foreign_or_broken_zip_changes_nothing() {
        let dir = Dir::new("hostile");
        let vault = dir.vault("v");
        put(&vault, "a.md", b"mine");
        let zip = dir.0.join("b.zip");
        let work = dir.0.join("work");
        for name in ["../out.md", "/etc/x.md", "a/../../out.md", ".git/config", "a/.hidden/x", "..\\out.md", "a//b.md"] {
            zip_with(&zip, &["a.md", name], MARK);
            assert!(restore(&vault, &zip, &work).is_err(), "{name}");
        }
        zip_with(&zip, &["a.md"], "someone else's zip");
        assert_eq!(restore(&vault, &zip, &work), Err(VaultError::UnsupportedType));
        make(&vault, &zip).expect("make");
        let whole = fs::read(&zip).expect("zip");
        for cut in [0, 1, whole.len() / 2, whole.len() - 1] {
            fs::write(&zip, &whole[..cut]).expect("cut");
            assert!(restore(&vault, &zip, &work).is_err(), "cut at {cut}");
        }
        assert_eq!(fs::read(vault.root().join("a.md")).expect("a"), b"mine");
        assert!(!dir.0.join("out.md").exists() && !work.exists());
        assert!(!vault.root().join(crate::backup::BEFORE_RESTORE_DIR).exists());
    }
}
