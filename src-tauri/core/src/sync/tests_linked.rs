//! The folder outside ScaleNote (linked.rs). The folder here is an ordinary one that can be told
//! to misbehave the way a real one does: be gone, cut a write off, show nothing, hold a name twice.

use super::linked::{forget, preview, run, Missing, Outcome, Outside, OutsideFile, Report};
use super::manifest::Manifest;
use std::cell::{Cell, RefCell};
use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

struct Folder {
    root: PathBuf,
    gone: Cell<bool>,
    /// The next write stops after this many bytes, as when the app is closed halfway.
    cut: Cell<Option<usize>>,
    refuse_writes: Cell<bool>,
    extra: RefCell<Vec<OutsideFile>>,
    reads: Cell<usize>,
}

fn broken<T>() -> io::Result<T> {
    Err(io::Error::other("not reachable"))
}

impl Folder {
    fn time(&self, path: &str) -> i64 {
        fs::metadata(self.root.join(path)).unwrap().modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_millis() as i64
    }
}

impl Outside for Folder {
    fn list(&self) -> io::Result<Vec<OutsideFile>> {
        if self.gone.get() {
            return broken();
        }
        let mut found = self.extra.borrow().clone();
        let mut stack = vec![String::new()];
        while let Some(folder) = stack.pop() {
            for entry in fs::read_dir(self.root.join(&folder))? {
                let entry = entry?;
                let path = format!("{folder}{}", entry.file_name().to_str().unwrap());
                if entry.path().is_dir() {
                    stack.push(format!("{path}/"));
                } else {
                    found.push(OutsideFile { size: entry.metadata()?.len(), modified: self.time(&path), path });
                }
            }
        }
        Ok(found)
    }

    fn read(&self, path: &str) -> io::Result<Vec<u8>> {
        self.reads.set(self.reads.get() + 1);
        fs::read(self.root.join(path))
    }

    fn write(&self, path: &str, bytes: &[u8], replace: bool) -> io::Result<i64> {
        if self.refuse_writes.get() {
            return broken();
        }
        let target = self.root.join(path);
        assert_eq!(target.exists(), replace, "{path}");
        fs::create_dir_all(target.parent().unwrap())?;
        if let Some(length) = self.cut.take() {
            fs::write(&target, &bytes[..length.min(bytes.len())])?;
            return broken();
        }
        fs::write(&target, bytes)?;
        Ok(self.time(path))
    }

    fn remove(&self, path: &str) -> io::Result<()> {
        fs::remove_file(self.root.join(path))
    }
}

struct World {
    base: PathBuf,
    notes: PathBuf,
    state: PathBuf,
    folder: Folder,
}

impl World {
    fn new() -> World {
        static COUNT: AtomicU64 = AtomicU64::new(0);
        let base = std::env::temp_dir().join(format!("sn-linked-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
        let (notes, outside) = (base.join("notes"), base.join("outside"));
        fs::create_dir_all(&notes).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let folder = Folder { root: outside, gone: Cell::new(false), cut: Cell::new(None), refuse_writes: Cell::new(false), extra: RefCell::new(Vec::new()), reads: Cell::new(0) };
        World { state: base.join("linked.json"), notes, folder, base }
    }

    fn look_with(&self, missing: Missing) -> super::Result<Outcome> {
        run(&self.notes, &self.folder, &self.state, "one", "2026-12-30", missing)
    }

    fn look(&self) -> Report {
        match self.look_with(Missing::Ask).unwrap() {
            Outcome::Done(report) => report,
            Outcome::Missing(count) => panic!("asked about {count} files"),
        }
    }

    fn write(&self, side: &Path, path: &str, text: &str) {
        let target = side.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, text).unwrap();
    }

    fn here(&self, path: &str, text: &str) {
        self.write(&self.notes, path, text);
    }

    fn there(&self, path: &str, text: &str) {
        self.write(&self.folder.root, path, text);
    }

    fn read_here(&self, path: &str) -> Option<String> {
        fs::read_to_string(self.notes.join(path)).ok()
    }

    fn read_there(&self, path: &str) -> Option<String> {
        fs::read_to_string(self.folder.root.join(path)).ok()
    }

    fn assert_same(&self) {
        let list = |root: &Path| Manifest::scan(root).unwrap().manifest.files.into_iter().map(|(p, f)| (p, f.hash)).collect::<Vec<_>>();
        assert_eq!(list(&self.notes), list(&self.folder.root));
    }

    fn trash_holds(&self, text: &str) -> bool {
        all_texts(&self.notes.join(".trash")).contains(text)
    }
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

fn all_texts(folder: &Path) -> BTreeSet<String> {
    let mut texts = BTreeSet::new();
    let mut stack = vec![folder.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.path().is_dir() {
                stack.push(entry.path());
            } else {
                texts.extend(fs::read_to_string(entry.path()));
            }
        }
    }
    texts
}

#[test]
fn the_first_look_copies_both_ways_and_deletes_nothing() {
    let w = World::new();
    w.here("Mine.md", "mine\n");
    w.here("Biology/Cells.md", "cells\n");
    w.there("Theirs.md", "theirs\n");
    let before = preview(&w.notes, &w.folder).unwrap();
    assert_eq!((before.pages_here, before.pages_there, before.same_name), (2, 1, 0));
    assert_eq!(w.look(), Report { to_folder: 2, from_folder: 1, ..Report::default() });
    w.assert_same();
    assert_eq!(w.look(), Report::default());
}

#[test]
fn changes_and_removals_go_to_the_other_side() {
    let w = World::new();
    for name in ["A.md", "B.md", "C.md", "D.md"] {
        w.here(name, name);
    }
    w.look();
    w.here("A.md", "changed here");
    w.there("B.md", "changed there");
    fs::remove_file(w.notes.join("C.md")).unwrap();
    fs::remove_file(w.folder.root.join("D.md")).unwrap();
    assert_eq!(w.look(), Report { to_folder: 1, from_folder: 1, removed_here: 1, removed_there: 1, ..Report::default() });
    w.assert_same();
    assert_eq!(w.read_there("A.md").unwrap(), "changed here");
    assert_eq!(w.read_here("B.md").unwrap(), "changed there");
    assert!(w.trash_holds("D.md"));
    // The text that was replaced here is in the page's history.
    assert!(all_texts(&w.notes.join(".history")).contains("B.md"));
}

#[test]
fn a_page_changed_on_both_sides_is_kept_twice() {
    let w = World::new();
    w.here("Page.md", "old");
    w.look();
    w.here("Page.md", "from ScaleNote");
    w.there("Page.md", "from the other app");
    assert_eq!(w.look().copies, 1);
    w.assert_same();
    let copy = w.read_here("Page (conflict folder 2026-12-30).md").unwrap();
    let texts = BTreeSet::from([copy, w.read_here("Page.md").unwrap()]);
    assert_eq!(texts, BTreeSet::from(["from ScaleNote".to_string(), "from the other app".to_string()]));
    assert_eq!(w.look(), Report::default());
}

#[test]
fn a_page_edited_on_one_side_and_deleted_on_the_other_stays() {
    let w = World::new();
    w.here("A.md", "a");
    w.here("B.md", "b");
    w.look();
    fs::remove_file(w.notes.join("A.md")).unwrap();
    w.there("A.md", "edited there");
    w.here("B.md", "edited here");
    fs::remove_file(w.folder.root.join("B.md")).unwrap();
    w.look();
    w.assert_same();
    assert_eq!(w.read_here("A.md").unwrap(), "edited there");
    assert_eq!(w.read_there("B.md").unwrap(), "edited here");
}

#[test]
fn a_folder_that_is_suddenly_empty_or_gone_never_empties_the_notes() {
    let w = World::new();
    w.here("A.md", "a");
    w.here("B.md", "b");
    w.look();
    w.folder.gone.set(true);
    assert!(w.look_with(Missing::RemoveHere).is_err());
    w.folder.gone.set(false);
    for name in ["A.md", "B.md"] {
        fs::remove_file(w.folder.root.join(name)).unwrap();
    }
    assert!(matches!(w.look_with(Missing::Ask).unwrap(), Outcome::Missing(2)));
    assert_eq!(w.read_here("A.md").unwrap(), "a");
    // Asking changes nothing, so it can be asked again.
    assert!(matches!(w.look_with(Missing::Ask).unwrap(), Outcome::Missing(2)));
    assert!(matches!(w.look_with(Missing::PutBack).unwrap(), Outcome::Done(Report { to_folder: 2, .. })));
    w.assert_same();
    fs::remove_file(w.folder.root.join("A.md")).unwrap();
    fs::remove_file(w.folder.root.join("B.md")).unwrap();
    assert!(matches!(w.look_with(Missing::RemoveHere).unwrap(), Outcome::Done(Report { removed_here: 2, .. })));
    assert!(w.trash_holds("a") && w.trash_holds("b"));
}

#[test]
fn losing_most_files_asks_but_moving_them_does_not() {
    let w = World::new();
    for n in 0..30 {
        w.here(&format!("Course/{n}.md"), &format!("page {n}"));
    }
    w.look();
    fs::rename(w.folder.root.join("Course"), w.folder.root.join("Renamed")).unwrap();
    let report = w.look();
    assert_eq!((report.from_folder, report.removed_here), (30, 30));
    w.assert_same();
    for n in 0..20 {
        fs::remove_file(w.folder.root.join(format!("Renamed/{n}.md"))).unwrap();
    }
    assert!(matches!(w.look_with(Missing::Ask).unwrap(), Outcome::Missing(20)));
}

#[test]
fn notes_that_are_suddenly_empty_come_back_from_the_folder() {
    let w = World::new();
    for n in 0..12 {
        w.here(&format!("{n}.md"), &format!("page {n}"));
    }
    w.look();
    for n in 0..12 {
        fs::remove_file(w.notes.join(format!("{n}.md"))).unwrap();
    }
    assert_eq!(w.look().from_folder, 12);
    w.assert_same();
}

#[test]
fn a_write_that_was_cut_off_is_finished_and_gives_no_copy() {
    for (first, cut) in [(true, 0), (true, 4), (false, 0), (false, 4)] {
        let w = World::new();
        if !first {
            w.here("Page.md", "old");
            w.look();
        }
        w.here("Page.md", "a page with some text");
        w.folder.cut.set(Some(cut));
        assert_eq!(w.look().skipped, 1);
        assert_eq!(w.read_there("Page.md").unwrap().len(), cut);
        let report = w.look();
        assert_eq!((report.to_folder, report.copies), (1, 0), "{first} {cut}");
        assert_eq!(w.read_there("Page.md").unwrap(), "a page with some text");
        assert_eq!(w.read_here("Page.md").unwrap(), "a page with some text");
        assert_eq!(w.look(), Report::default());
    }
}

#[test]
fn a_folder_that_cannot_be_written_to_is_an_error() {
    let w = World::new();
    for n in 0..20 {
        w.here(&format!("{n}.md"), "text");
    }
    w.folder.refuse_writes.set(true);
    assert!(w.look_with(Missing::Ask).is_err());
    w.folder.refuse_writes.set(false);
    assert_eq!(w.look().to_folder, 20);
}

#[test]
fn hidden_files_stay_on_their_own_side() {
    let w = World::new();
    w.here(".scalenote/folder-icons.json", "{}");
    w.here(".history/x/1.md", "older");
    w.there(".obsidian/app.json", "{}");
    w.there(".stversions/Old.md", "old");
    w.here("Page.md", "text");
    assert_eq!(w.look(), Report { to_folder: 1, ..Report::default() });
    assert!(w.read_there(".scalenote/folder-icons.json").is_none() && w.read_there(".history/x/1.md").is_none());
    assert!(w.read_here(".obsidian/app.json").is_none());
}

#[test]
fn names_that_are_not_safe_are_left_out() {
    let w = World::new();
    w.here("Known.md", "known");
    w.look();
    let file = |path: &str| OutsideFile { path: path.to_string(), size: 4, modified: 1 };
    // Twice the same name, ways out of the folder (`..` counts as hidden), and a name Windows
    // cannot hold.
    *w.folder.extra.borrow_mut() = vec![file("Known.md"), file("../Out.md"), file("/etc/Out.md"), file("a:b.md"), file("Folder/../../Out.md")];
    assert_eq!(w.look(), Report { skipped: 3, ..Report::default() });
    assert_eq!(w.read_here("Known.md").unwrap(), "known");
    assert!(!w.base.join("Out.md").exists());
}

#[test]
fn another_folder_starts_from_nothing_known() {
    let w = World::new();
    w.here("A.md", "a");
    w.look();
    fs::remove_file(w.folder.root.join("A.md")).unwrap();
    let outcome = run(&w.notes, &w.folder, &w.state, "two", "2026-12-30", Missing::RemoveHere).unwrap();
    assert!(matches!(outcome, Outcome::Done(Report { to_folder: 1, removed_here: 0, .. })));
    // The same after stopping and starting again, or when the file with what was seen is damaged.
    fs::remove_file(w.folder.root.join("A.md")).unwrap();
    forget(&w.state);
    assert_eq!(w.look().to_folder, 1);
    fs::remove_file(w.folder.root.join("A.md")).unwrap();
    fs::write(&w.state, "{ not json").unwrap();
    assert_eq!(w.look().to_folder, 1);
}

#[test]
fn the_same_page_made_twice_is_one_page_at_the_first_look() {
    let w = World::new();
    w.here("Daily/2026-12-30.md", "---\nid: 11111111111111111111111111111111\n---\n\n# Today\n\n- milk\n");
    w.there("Daily/2026-12-30.md", "# Today\n\n- bread\n");
    let report = w.look();
    assert_eq!(report.copies, 0);
    w.assert_same();
    let text = w.read_here("Daily/2026-12-30.md").unwrap();
    assert!(text.contains("- milk") && text.contains("- bread"), "{text}");
}

#[test]
fn files_that_did_not_change_are_not_read_again() {
    let w = World::new();
    for n in 0..5 {
        w.here(&format!("{n}.md"), "text");
    }
    w.look();
    let old = SystemTime::now() - Duration::from_secs(3600);
    for side in [&w.notes, &w.folder.root] {
        for n in 0..5 {
            fs::File::options().write(true).open(side.join(format!("{n}.md"))).unwrap().set_modified(old).unwrap();
        }
    }
    w.look();
    w.folder.reads.set(0);
    w.look();
    assert_eq!(w.folder.reads.get(), 0);
    // The same size and one second later: read, and seen as changed.
    w.there("3.md", "TEXT");
    assert_eq!(w.look().from_folder, 1);
}

/// Many looks with changes on both sides in between, cut writes and a folder that is away. No
/// text that was written may disappear, unless its page was changed or deleted by the "person".
#[test]
fn nothing_is_lost_in_a_long_random_run() {
    for seed in 1..=40u64 {
        let w = World::new();
        let mut state = seed;
        let mut roll = move |n: u64| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state % n
        };
        let mut written = BTreeSet::new();
        for step in 0..60 {
            for _ in 0..roll(4) {
                let side = if roll(2) == 0 { w.notes.clone() } else { w.folder.root.clone() };
                let path = format!("{}{}.md", ["", "Folder/", "Other/"][roll(3) as usize], roll(6));
                if roll(5) == 0 {
                    if let Ok(text) = fs::read_to_string(side.join(&path)) {
                        written.remove(&text);
                        fs::remove_file(side.join(&path)).unwrap();
                    }
                } else {
                    if let Ok(text) = fs::read_to_string(side.join(&path)) {
                        written.remove(&text);
                    }
                    let text = format!("seed {seed} step {step} number {}", roll(1_000_000_000));
                    w.write(&side, &path, &text);
                    written.insert(text);
                }
            }
            w.folder.gone.set(roll(8) == 0);
            w.folder.cut.set((roll(6) == 0).then_some(roll(10) as usize));
            let choice = [Missing::Ask, Missing::PutBack, Missing::RemoveHere][roll(3) as usize];
            let _ = w.look_with(choice);
        }
        w.folder.gone.set(false);
        w.folder.cut.set(None);
        for _ in 0..3 {
            w.look_with(Missing::PutBack).unwrap();
        }
        w.assert_same();
        assert_eq!(w.look(), Report::default(), "seed {seed}");
        let kept = all_texts(&w.notes);
        for text in &written {
            assert!(kept.contains(text), "seed {seed} lost: {text}");
        }
    }
}
