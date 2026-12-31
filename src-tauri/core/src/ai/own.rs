//! Model files the person already has: any `.gguf` file, beside the built-in list and the ones from
//! Hugging Face (1.0.10, computers only).
//!
//! A file is used where it is, or copied into ScaleNote's models folder. Nobody at ScaleNote has
//! looked at such a file, so only its first bytes are read here, with limits, to say whether it is a
//! model at all. The list is untrusted too: a damaged entry is left out. **A file outside the models
//! folder is never deleted or changed**, also not when the model is taken out of the list.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{json, Value};

use super::download::Failure;
use super::{Catalog, FileSpec, Model};

const LIST_FILE: &str = "own-models.json";
const MAX_MODELS: usize = 50;
const MAX_LABEL: usize = 120;
/// How the copies in the models folder start, so removing can tell them from anything else.
const COPIED: &str = "own--";

/// What the first bytes of a file say it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sort {
    /// A language model.
    Model,
    /// The extra part that lets a model see pictures (`mmproj`).
    Eyes,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Entry {
    id: String,
    label: String,
    /// A full path, or a plain name inside the models folder for a copy.
    file: String,
    size: u64,
    eyes: Option<(String, u64)>,
}

fn failure(_: std::io::Error) -> Failure {
    Failure::Disk
}

/// Reads the start of a `.gguf` file: the letters GGUF, a version the engine knows, and the first
/// property, which for the files made by llama.cpp's own tools names the kind of model.
pub fn look(path: &Path) -> Result<Sort, Failure> {
    let meta = std::fs::metadata(path).map_err(failure)?;
    let mut head = Vec::new();
    if meta.is_file() {
        std::fs::File::open(path).map_err(failure)?.take(1024).read_to_end(&mut head).map_err(failure)?;
    }
    let version = head.get(4..8).and_then(|b| b.try_into().ok()).map(u32::from_le_bytes);
    if !head.starts_with(b"GGUF") || !matches!(version, Some(2 | 3)) {
        return Err(Failure::Wrong);
    }
    let text = |at: usize| -> Option<(&[u8], usize)> {
        let length = u64::from_le_bytes(head.get(at..at + 8)?.try_into().ok()?);
        let end = (at + 8).checked_add(usize::try_from(length).ok()?)?;
        Some((head.get(at + 8..end)?, end))
    };
    // After the version come two counts of 8 bytes; a text property has type 8.
    let kind = text(24).and_then(|(key, end)| {
        let number = u32::from_le_bytes(head.get(end..end + 4)?.try_into().ok()?);
        (key == b"general.architecture" && number == 8).then(|| text(end + 4)).flatten().map(|(value, _)| value.to_vec())
    });
    let named = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    Ok(if kind.as_deref() == Some(b"clip") || (kind.is_none() && named.contains("mmproj")) { Sort::Eyes } else { Sort::Model })
}

/// One part of a model that was cut in several files, such as `Tiny-00001-of-00003.gguf`.
fn is_part(name: &str) -> bool {
    let stem = name.strip_suffix(".gguf").unwrap_or(name);
    let mut ends = stem.rsplitn(4, '-');
    let digits = |t: Option<&str>| t.is_some_and(|t| t.len() == 5 && t.bytes().all(|b| b.is_ascii_digit()));
    digits(ends.next()) && ends.next() == Some("of") && digits(ends.next())
}

fn text_of(path: &Path) -> Result<String, Failure> {
    path.to_str().map(str::to_string).ok_or(Failure::Wrong)
}

fn is_copy(file: &str) -> bool {
    file.starts_with(COPIED) && !file.contains(['/', '\\']) && file.len() < 200
}

fn list(models_folder: &Path) -> Vec<Entry> {
    let Ok(bytes) = std::fs::read(models_folder.join(LIST_FILE)) else { return Vec::new() };
    let Ok(Value::Array(saved)) = serde_json::from_slice(&bytes) else { return Vec::new() };
    let file_ok = |file: &str| is_copy(file) || (Path::new(file).is_absolute() && file.len() < 4096);
    saved
        .iter()
        .take(MAX_MODELS)
        .filter_map(|v| {
            let text = |key: &str| v.get(key).and_then(Value::as_str).map(str::to_string);
            let entry = Entry {
                id: text("id").filter(|id| id.starts_with("own-") && id.len() < 40 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))?,
                label: text("label").map(|l| l.chars().take(MAX_LABEL).collect())?,
                file: text("file").filter(|f| file_ok(f))?,
                size: v.get("size")?.as_u64()?,
                eyes: text("eyes").filter(|f| file_ok(f)).zip(v.get("eyesSize").and_then(Value::as_u64)),
            };
            Some(entry)
        })
        .collect()
}

fn save(models_folder: &Path, entries: &[Entry]) -> Result<(), Failure> {
    let value: Vec<Value> = entries
        .iter()
        .map(|e| json!({"id": e.id, "label": e.label, "file": e.file, "size": e.size, "eyes": e.eyes.as_ref().map(|x| &x.0), "eyesSize": e.eyes.as_ref().map(|x| x.1)}))
        .collect();
    std::fs::create_dir_all(models_folder).map_err(failure)?;
    crate::atomic::write_atomic(&models_folder.join(LIST_FILE), Value::Array(value).to_string().as_bytes()).map_err(failure)
}

/// Copies `source` into the models folder under a name of its own. A stopped or failed copy leaves nothing.
fn copy(source: &Path, models_folder: &Path, id: &str, stop: &AtomicBool) -> Result<String, Failure> {
    let plain: String = source.file_name().map(|n| n.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '-' }).take(100).collect()).unwrap_or_default();
    let name = format!("{COPIED}{id}--{plain}");
    let part = models_folder.join(format!("{name}.partial"));
    std::fs::create_dir_all(models_folder).map_err(failure)?;
    let work = || -> Result<(), Failure> {
        let mut from = std::fs::File::open(source).map_err(failure)?;
        let mut to = std::fs::File::create(&part).map_err(failure)?;
        let mut buffer = vec![0u8; 1 << 20];
        loop {
            if stop.load(Ordering::Relaxed) {
                return Err(Failure::Stopped);
            }
            let read = from.read(&mut buffer).map_err(failure)?;
            if read == 0 {
                break;
            }
            to.write_all(&buffer[..read]).map_err(failure)?;
        }
        to.sync_all().map_err(failure)?;
        std::fs::rename(&part, models_folder.join(&name)).map_err(failure)
    };
    let done = work();
    if done.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    done.map(|()| name)
}

/// Adds a model file and returns its id. With `keep_copy` it is copied, otherwise it is used where it
/// is. Adding the same file again gives the one that is there.
pub fn add(models_folder: &Path, source: &Path, keep_copy: bool, stop: &AtomicBool) -> Result<String, Failure> {
    let name = source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if is_part(&name) || look(source)? != Sort::Model {
        return Err(Failure::Wrong);
    }
    let source = plain_path(&std::fs::canonicalize(source).map_err(failure)?);
    let path = text_of(&source)?;
    let mut entries = list(models_folder);
    if let Some(there) = entries.iter().find(|e| e.file == path) {
        return Ok(there.id.clone());
    }
    if entries.len() >= MAX_MODELS {
        return Err(Failure::Disk);
    }
    let mut random = [0u8; 8];
    getrandom::fill(&mut random).map_err(|_| Failure::Disk)?;
    let id = format!("own-{}", random.iter().map(|b| format!("{b:02x}")).collect::<String>());
    let size = std::fs::metadata(&source).map_err(failure)?.len();
    let file = if keep_copy { copy(&source, models_folder, &id, stop)? } else { path };
    let label = name.trim_end_matches(".gguf").chars().take(MAX_LABEL).collect();
    entries.push(Entry { id: id.clone(), label, file, size, eyes: None });
    save(models_folder, &entries)?;
    Ok(id)
}

/// Windows gives a full path back as `\\?\C:\...`, which not every program reads.
fn plain_path(path: &Path) -> PathBuf {
    match path.to_str().and_then(|p| p.strip_prefix(r"\\?\")) {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

/// Gives a model the file that lets it see pictures. It is used where it is.
pub fn add_eyes(models_folder: &Path, id: &str, source: &Path) -> Result<(), Failure> {
    if look(source)? != Sort::Eyes {
        return Err(Failure::Wrong);
    }
    let source = plain_path(&std::fs::canonicalize(source).map_err(failure)?);
    let size = std::fs::metadata(&source).map_err(failure)?.len();
    let path = text_of(&source)?;
    let mut entries = list(models_folder);
    entries.iter_mut().find(|e| e.id == id).ok_or(Failure::Wrong)?.eyes = Some((path, size));
    save(models_folder, &entries)
}

pub fn rename(models_folder: &Path, id: &str, label: &str) -> Result<(), Failure> {
    let label: String = label.trim().chars().filter(|c| !c.is_control()).take(MAX_LABEL).collect();
    let mut entries = list(models_folder);
    let entry = entries.iter_mut().find(|e| e.id == id && !label.is_empty()).ok_or(Failure::Wrong)?;
    entry.label = label;
    save(models_folder, &entries)
}

/// Whether `id` is one of these models.
pub fn is_own(models_folder: &Path, id: &str) -> bool {
    list(models_folder).iter().any(|e| e.id == id)
}

/// Takes a model out of the list. Only a copy ScaleNote made itself is deleted.
pub fn forget(models_folder: &Path, id: &str) -> Result<(), Failure> {
    let mut entries = list(models_folder);
    if let Some(at) = entries.iter().position(|e| e.id == id) {
        let entry = entries.remove(at);
        save(models_folder, &entries)?;
        if is_copy(&entry.file) {
            let _ = std::fs::remove_file(models_folder.join(&entry.file));
        }
    }
    Ok(())
}

/// The list with these models after it. A full path as the file name makes `models_folder.join(name)`
/// give the file where it is.
pub fn with_own(mut catalog: Catalog, models_folder: &Path) -> Catalog {
    let spec = |file: &str, size: u64| FileSpec { asset: String::new(), name: file.to_string(), size, sha256: String::new() };
    catalog.models.extend(list(models_folder).into_iter().map(|e| Model {
        id: e.id,
        label: e.label,
        licence: String::new(),
        languages: "both".to_string(),
        think: false,
        good_for: String::new(),
        file: spec(&e.file, e.size),
        vision: e.eyes.as_ref().map(|(file, size)| spec(file, *size)),
        phone_ram: 0,
        phone_gpu: false,
        phone_sees: false,
    }));
    catalog
}

#[cfg(test)]
mod tests {
    use super::super::download::present;
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("sn-own-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).expect("temp folder");
        std::fs::canonicalize(folder).expect("full path")
    }

    fn gguf(architecture: &str) -> Vec<u8> {
        let mut out = b"GGUF".to_vec();
        out.extend(3u32.to_le_bytes());
        out.extend([0u8; 16]);
        for (text, kind) in [("general.architecture", Some(8u32)), (architecture, None)] {
            out.extend((text.len() as u64).to_le_bytes());
            out.extend(text.as_bytes());
            if let Some(kind) = kind {
                out.extend(kind.to_le_bytes());
            }
        }
        out.extend([7u8; 50]);
        out
    }

    fn empty() -> Catalog {
        Catalog { release: String::new(), part_size: 0, models: Vec::new(), engine: None }
    }

    #[test]
    fn a_file_is_used_where_it_is_and_never_deleted_while_a_copy_goes_with_the_model() {
        let (mine, models) = (temp("mine"), temp("models"));
        let source = mine.join("Tiny Model-Q4_K_M.gguf");
        std::fs::write(&source, gguf("llama")).expect("write");
        let go = AtomicBool::new(false);
        let id = add(&models, &source, false, &go).expect("added");
        assert_eq!(add(&models, &source, false, &go), Ok(id.clone()), "the same file is not listed twice");
        let model = with_own(empty(), &models).model(&id).expect("listed").clone();
        assert_eq!((model.label.as_str(), model.file.size), ("Tiny Model-Q4_K_M", std::fs::metadata(&source).expect("size").len()));
        // The temporary folder has Windows' `\\?\` in front, which is taken off when a file is added.
        assert_eq!(models.join(&model.file.name), plain_path(&source));
        assert!(present(&models, &model.file) && is_own(&models, &id));
        rename(&models, &id, "  My model\n ").expect("renamed");
        assert_eq!(with_own(empty(), &models).models[0].label, "My model");
        forget(&models, &id).expect("forgotten");
        assert!(source.exists(), "the person's own file stays");
        assert!(!is_own(&models, &id));

        let copied = add(&models, &source, true, &go).expect("copied");
        let file = models.join(&with_own(empty(), &models).models[0].file.name);
        assert!(file != source && file.exists());
        forget(&models, &copied).expect("forgotten");
        assert!(!file.exists() && source.exists());
        // Stopped halfway: nothing is left behind.
        assert_eq!(add(&models, &source, true, &AtomicBool::new(true)), Err(Failure::Stopped));
        assert_eq!(std::fs::read_dir(&models).expect("list").count(), 1, "only the list itself");
    }

    #[test]
    fn only_a_whole_model_is_taken_and_the_picture_part_only_as_that() {
        let (mine, models) = (temp("sorts"), temp("sorts-models"));
        let go = AtomicBool::new(false);
        let file = |name: &str, bytes: &[u8]| {
            std::fs::write(mine.join(name), bytes).expect("write");
            mine.join(name)
        };
        let model = file("Tiny.gguf", &gguf("qwen3"));
        let eyes = file("eyes.gguf", &gguf("clip"));
        for wrong in [file("words.gguf", b"just words"), file("short.gguf", b"GGUF"), file("Tiny-00001-of-00002.gguf", &gguf("qwen3")), eyes.clone(), mine.clone()] {
            assert_eq!(add(&models, &wrong, false, &go), Err(Failure::Wrong), "{wrong:?}");
        }
        assert_eq!(add(&models, &mine.join("gone.gguf"), false, &go), Err(Failure::Disk));
        // A length that runs past the end is not followed.
        let mut long = gguf("qwen3");
        long[24..32].copy_from_slice(&u64::MAX.to_le_bytes());
        assert_eq!(look(&file("long.gguf", &long)), Ok(Sort::Model));
        let id = add(&models, &model, false, &go).expect("added");
        assert_eq!(add_eyes(&models, &id, &model), Err(Failure::Wrong));
        add_eyes(&models, &id, &eyes).expect("eyes");
        assert!(with_own(empty(), &models).models[0].vision.as_ref().is_some_and(|v| present(&models, v)));
    }

    #[test]
    fn a_damaged_list_is_read_without_its_wrong_entries() {
        let models = temp("damaged");
        for name in ["../notes.md", "notes.md", "own--x/../../y"] {
            std::fs::write(models.join(LIST_FILE), json!([{"id": "own-1", "label": "a", "file": name, "size": 1}]).to_string()).expect("write");
            assert!(list(&models).is_empty(), "{name}");
        }
        std::fs::write(models.join(LIST_FILE), "{").expect("write");
        assert!(list(&models).is_empty());
    }
}
