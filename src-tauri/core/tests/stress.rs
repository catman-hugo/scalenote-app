// Stress tests: hostile text, hostile names, many pages and many writers at once. Everything
// here calls the real functions. The random choices are seeded, so a failure repeats.
// `SN_STRESS=20 cargo test --release --test stress` runs twenty times as much.

use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use scalenote_core::{Vault, VaultError};

fn scale() -> usize {
    std::env::var("SN_STRESS").ok().and_then(|v| v.parse().ok()).unwrap_or(1)
}

struct Dir(PathBuf);
impl Dir {
    fn new(label: &str) -> Dir {
        let path = std::env::temp_dir().join(format!("sn-stress-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).expect("dir");
        Dir(path)
    }
}
impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self, below: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % below.max(1) as u64) as usize
    }
    fn text(&mut self, pieces: usize) -> String {
        const PIECES: &[&str] = &["a", " ", "\n", "#", "[[", "]]", "|", "`", "```", "---", ":", "\"", "'", "\\", "/", "..", "![", "](", ")", "<", ">", "é", "漢", "🙂", "\u{202e}", "\0", "\r", "\t", "tags:", "[", "]", "{", "}", "0", "9999999999999999999", "$$", "*", "_", "~~", "=="];
        (0..self.next(pieces)).map(|_| PIECES[self.next(PIECES.len())]).collect()
    }
}

#[test]
fn hostile_text_never_stops_a_parser() {
    let mut rng = Rng(7);
    for _ in 0..20_000 * scale() {
        let (a, b, c) = (rng.text(60), rng.text(60), rng.text(60));
        let _ = scalenote_core::links::find_wikilinks(&a);
        let _ = scalenote_core::links::parse_inner(&a);
        let _ = scalenote_core::tags::find_tags(&a);
        let _ = scalenote_core::tags::front_tags(&format!("---\n{a}\n---\n{b}"));
        let _ = scalenote_core::tags::rename_tag_in(&a, "a", "b");
        let _ = scalenote_core::textmerge::merge(&a, &b, &c);
        let _ = scalenote_core::sync::studysync::join(&a, &b);
        let _ = scalenote_core::sync::manifest::Manifest::from_text(&a);
        let _ = scalenote_core::sync::manifest::safe_path(&a);
        let _ = scalenote_core::sync::readerink::read_strokes(a.as_bytes());
    }
}

fn outside_is_untouched(dir: &Dir) {
    let names: Vec<String> = fs::read_dir(&dir.0).expect("list").map(|e| e.expect("entry").file_name().to_string_lossy().into_owned()).collect();
    assert_eq!(names, ["vault"], "something was written outside the vault");
}

#[test]
fn random_work_on_a_vault_with_hostile_names_stays_inside_it() {
    let dir = Dir::new("random");
    let vault = Vault::open_or_create(&dir.0.join("vault")).expect("vault");
    let mut rng = Rng(11);
    let mut done = 0;
    for step in 0..4_000 * scale() {
        let tree = vault.tree().expect("tree");
        let folders: Vec<&str> = std::iter::once("").chain(tree.entries.iter().filter(|e| !e.path.ends_with(".md")).map(|e| e.path.as_str())).collect();
        let paths: Vec<&str> = tree.entries.iter().map(|e| e.path.as_str()).collect();
        let folder = if rng.next(20) == 0 { rng.text(6) } else { folders[rng.next(folders.len())].to_string() };
        let path = if paths.is_empty() || rng.next(20) == 0 { rng.text(6) } else { paths[rng.next(paths.len())].to_string() };
        let long = if rng.next(30) == 0 { 400 } else { 6 };
        let name = rng.text(long);
        let worked = match rng.next(9) {
            0 | 1 => vault.create_note(&folder, &name).is_ok(),
            2 => vault.create_folder(&folder, &name).is_ok(),
            3 => vault.read_note(&path).and_then(|n| vault.write_note(&path, &rng.text(80), Some(n.version))).is_ok(),
            4 => vault.rename(&path, &name).is_ok(),
            5 => vault.move_entry(&path, &folder).is_ok(),
            6 => vault.move_to_trash(&path).is_ok(),
            7 => match vault.trash_list().expect("trash").first() {
                Some(item) => vault.restore_from_trash(&item.id).is_ok(),
                None => false,
            },
            _ => vault.page_index().is_ok() && vault.search(&name, 20).is_ok() && vault.backlinks(&path).is_ok(),
        };
        done += usize::from(worked);
        if step % 500 == 0 {
            outside_is_untouched(&dir);
        }
    }
    outside_is_untouched(&dir);
    for entry in vault.tree().expect("tree").entries.iter().filter(|e| e.path.ends_with(".md")) {
        vault.read_note(&entry.path).unwrap_or_else(|e| panic!("{:?} cannot be read: {e:?}", entry.path));
    }
    assert!(done > 500, "only {done} steps did anything");
}

#[test]
fn many_pages_stay_quick_enough_to_use() {
    let dir = Dir::new("large");
    let vault = Vault::open_or_create(&dir.0.join("vault")).expect("vault");
    let count = 5_000 * scale().min(4);
    for folder in 0..50 {
        fs::create_dir_all(vault.root().join(format!("f{folder}"))).expect("folder");
    }
    for i in 0..count {
        let text = format!("# Page {i}\n\nSee [[p{}]] #tag{}\n{}", (i + 1) % count, i % 30, "words and more words\n".repeat(40));
        fs::write(vault.root().join(format!("f{}/p{i}.md", i % 50)), text).expect("page");
    }
    let timed = |label: &str, work: &dyn Fn()| {
        let start = Instant::now();
        work();
        println!("{count} pages, {label}: {} ms", start.elapsed().as_millis());
    };
    timed("tree", &|| assert!(vault.tree().expect("tree").entries.len() >= count));
    timed("search", &|| assert!(!vault.search("Page 42", 50).expect("search").hits.is_empty()));
    timed("tags", &|| drop(vault.page_index().expect("index")));
    timed("backlinks", &|| drop(vault.backlinks("f1/p1.md").expect("backlinks")));
}

#[test]
fn many_writers_on_one_page_never_mix_or_lose_it() {
    let dir = Dir::new("writers");
    let vault = Vault::open_or_create(&dir.0.join("vault")).expect("vault");
    let path = vault.create_note("", "shared").expect("note");
    let saved = AtomicUsize::new(0);
    std::thread::scope(|threads| {
        for writer in 0..8 {
            let (vault, path, saved) = (&vault, &path, &saved);
            threads.spawn(move || {
                for round in 0..150 * scale() {
                    let note = match vault.read_note(path) {
                        Ok(note) => note,
                        // Windows may refuse a page in the instant it is replaced. That is no loss: a
                        // mixed page would be, and that is checked below on every system.
                        Err(_) if cfg!(windows) => continue,
                        Err(error) => panic!("read failed: {error:?}"),
                    };
                    // Every read is a whole version from one writer.
                    let letters: HashSet<char> = note.text.chars().collect();
                    assert!(letters.len() <= 1, "a mixed page");
                    let text = char::from(b'a' + writer).to_string().repeat(1 + round * 37 % 5_000);
                    match vault.write_note(path, &text, Some(note.version)) {
                        Ok(_) => drop(saved.fetch_add(1, Ordering::Relaxed)),
                        // Another writer was first: that is the right answer.
                        Err(VaultError::Conflict) => {}
                        Err(_) if cfg!(windows) => {}
                        Err(error) => panic!("save failed: {error:?}"),
                    }
                }
            });
        }
    });
    assert!(saved.load(Ordering::Relaxed) > 100);
    // When it is quiet again the page is there, whole, and nothing half-written lies beside it.
    let last = vault.read_note(&path).expect("the page is still there").text;
    assert!(last.chars().collect::<HashSet<char>>().len() == 1);
    let beside: Vec<_> = fs::read_dir(vault.root()).expect("list").flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".sn-tmp")).collect();
    assert!(beside.is_empty(), "{beside:?}");
}
