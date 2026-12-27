//! Models the person picks from Hugging Face, beside the ones in the built-in list.
//!
//! Everything Hugging Face answers is treated as untrusted. Names are checked before they go into
//! an address or a file name, answers have a size limit, and a file is only kept when it matches
//! the size and SHA-256 that Hugging Face listed for it. That proves the download is the listed
//! file, not that the file is a good one: nobody at ScaleNote has looked at it.

use std::io::{Read, Write};
use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

use super::{Catalog, FileSpec, Model};

pub const SITE: &str = "https://huggingface.co/";
const MAX_REPLY_BYTES: u64 = 4_000_000;
const MAX_FILE_BYTES: u64 = 200_000_000_000;
const MAX_FILES: usize = 100;
const INSTALLED_FILE: &str = "hub-models.json";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Found {
    pub repo: String,
    pub downloads: u64,
    pub licence: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteFile {
    /// The path inside the repository.
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone)]
pub struct Repo {
    pub repo: String,
    pub revision: String,
    pub licence: String,
    /// The publisher asks for an account first, which ScaleNote does not do.
    pub gated: bool,
    /// Smallest first.
    pub files: Vec<RemoteFile>,
    /// The part that sees pictures, when the repository has one.
    pub vision: Option<RemoteFile>,
    /// Some files are cut in several parts and are left out.
    pub split_left_out: bool,
}

/// A name that is safe as one step of an address or as part of a file name.
fn step(part: &str) -> bool {
    !part.is_empty() && part.len() <= 100 && !part.starts_with('.') && part.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

pub fn valid_repo(repo: &str) -> bool {
    matches!(repo.split_once('/'), Some((owner, name)) if step(owner) && step(name))
}

fn hex(text: &str, length: usize) -> bool {
    text.len() == length && text.bytes().all(|b| b.is_ascii_hexdigit())
}

fn licence(tags: Option<&Value>) -> String {
    tags.and_then(Value::as_array)
        .and_then(|tags| tags.iter().filter_map(Value::as_str).find_map(|t| t.strip_prefix("license:")))
        .filter(|l| l.len() <= 40)
        .unwrap_or_default()
        .to_string()
}

/// The address of a search. Only models in the format the engine reads.
pub fn search_url(words: &str) -> String {
    let words: String = words.trim().chars().take(100).collect();
    let encoded: String = words
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_') { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    format!("{SITE}api/models?search={encoded}&filter=gguf&sort=downloads&direction=-1&limit=30")
}

pub fn parse_search(reply: &Value) -> Vec<Found> {
    reply
        .as_array()
        .map(|list| {
            list.iter()
                .filter_map(|m| {
                    let repo = m.get("id")?.as_str()?;
                    valid_repo(repo).then(|| Found {
                        repo: repo.to_string(),
                        downloads: m.get("downloads").and_then(Value::as_u64).unwrap_or(0),
                        licence: licence(m.get("tags")),
                    })
                })
                .take(30)
                .collect()
        })
        .unwrap_or_default()
}

fn remote_file(entry: &Value) -> Option<RemoteFile> {
    let path = entry.get("path")?.as_str()?;
    let lfs = entry.get("lfs")?;
    let sha256 = lfs.get("oid")?.as_str()?;
    let size = lfs.get("size")?.as_u64()?;
    let ok = path.split('/').all(step) && path.to_ascii_lowercase().ends_with(".gguf") && hex(sha256, 64) && size > 0 && size <= MAX_FILE_BYTES;
    ok.then(|| RemoteFile { path: path.to_string(), size, sha256: sha256.to_ascii_lowercase() })
}

/// `-00001-of-00003.gguf`: one of several parts.
fn split(path: &str) -> bool {
    let stem = path.to_ascii_lowercase();
    let stem = stem.trim_end_matches(".gguf");
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    matches!(stem.rsplit_once("-of-"), Some((start, count)) if digits(count) && start.rsplit('-').next().is_some_and(digits))
}

/// Reads a repository from its description and its file list.
pub fn parse_repo(repo: &str, info: &Value, tree: &Value) -> Option<Repo> {
    let revision = info.get("sha")?.as_str()?;
    if !valid_repo(repo) || !hex(revision, 40) {
        return None;
    }
    let mut files = Vec::new();
    let mut eyes = Vec::new();
    let mut split_left_out = false;
    for file in tree.as_array()?.iter().filter_map(remote_file) {
        let name = file.path.rsplit('/').next().unwrap_or_default().to_ascii_lowercase();
        if split(&name) {
            split_left_out = true;
        } else if name.contains("mmproj") {
            eyes.push(file);
        } else if !name.contains("imatrix") {
            files.push(file);
        }
    }
    files.sort_by_key(|f| f.size);
    files.truncate(MAX_FILES);
    // The 16-bit one is the usual choice: as good as the larger ones and half their size.
    eyes.sort_by_key(|f| (!f.path.to_ascii_lowercase().contains("f16") || f.path.to_ascii_lowercase().contains("bf16"), f.size));
    Some(Repo {
        repo: repo.to_string(),
        revision: revision.to_string(),
        licence: licence(info.get("tags")),
        // "false", "auto" or "manual".
        gated: !matches!(info.get("gated"), None | Some(Value::Bool(false)) | Some(Value::Null)),
        files,
        vision: eyes.into_iter().next(),
        split_left_out,
    })
}

/// Fetches a small JSON answer. `https_only` is off only in tests.
pub fn get_json(url: &str, https_only: bool) -> Option<Value> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(https_only)
        .max_redirects(5)
        .timeout_global(Some(Duration::from_secs(30)))
        .user_agent("ScaleNote")
        .build()
        .into();
    let response = agent.get(url).call().ok()?;
    let mut text = Vec::new();
    response.into_body().into_reader().take(MAX_REPLY_BYTES + 1).read_to_end(&mut text).ok()?;
    if text.len() as u64 > MAX_REPLY_BYTES {
        return None;
    }
    serde_json::from_slice(&text).ok()
}

pub fn search(words: &str) -> Option<Vec<Found>> {
    get_json(&search_url(words), true).map(|reply| parse_search(&reply))
}

pub fn open(repo: &str) -> Option<Repo> {
    if !valid_repo(repo) {
        return None;
    }
    let info = get_json(&format!("{SITE}api/models/{repo}"), true)?;
    let revision = info.get("sha")?.as_str()?.to_string();
    if !hex(&revision, 40) {
        return None;
    }
    let tree = get_json(&format!("{SITE}api/models/{repo}/tree/{revision}?recursive=true"), true)?;
    parse_repo(repo, &info, &tree)
}

/// Where a repository's files are downloaded from, at the exact version that was listed.
pub fn download_base(repo: &str, revision: &str) -> String {
    format!("{SITE}{repo}/resolve/{revision}/")
}

/// A model chosen from Hugging Face, as it is kept on this computer.
#[derive(Debug, Clone)]
pub struct Chosen {
    pub model: Model,
    pub repo: String,
    pub revision: String,
}

fn local_file(file: &RemoteFile) -> Option<FileSpec> {
    let name = file.path.rsplit('/').next()?;
    // The start of the fingerprint keeps two files with the same name apart.
    let local = format!("hf-{}--{name}", &file.sha256[..12]);
    (step(name) && local.len() < 128).then(|| FileSpec { asset: file.path.clone(), name: local, size: file.size, sha256: file.sha256.clone() })
}

/// Turns one file of a repository into a model. None when its name is too long to keep.
pub fn choose(repo: &Repo, path: &str, vision: bool) -> Option<Chosen> {
    let file = repo.files.iter().find(|f| f.path == path)?;
    let name = path.rsplit('/').next()?;
    Some(Chosen {
        model: Model {
            id: format!("hf-{}", &file.sha256[..16]),
            label: name.trim_end_matches(".gguf").to_string(),
            licence: repo.licence.clone(),
            languages: "both".to_string(),
            think: false,
            file: local_file(file)?,
            vision: match (&repo.vision, vision) {
                (Some(eyes), true) => Some(local_file(eyes)?),
                _ => None,
            },
        },
        repo: repo.repo.clone(),
        revision: repo.revision.clone(),
    })
}

fn saved_file(file: &FileSpec) -> Value {
    json!({"path": file.asset, "size": file.size, "sha256": file.sha256})
}

fn read_file(value: &Value) -> Option<FileSpec> {
    let file = remote_file(&json!({"path": value.get("path")?, "lfs": {"oid": value.get("sha256")?, "size": value.get("size")?}}))?;
    local_file(&file)
}

/// The models chosen before. A damaged entry is left out.
pub fn installed(models_folder: &Path) -> Vec<Chosen> {
    let Ok(text) = std::fs::read(models_folder.join(INSTALLED_FILE)) else { return Vec::new() };
    let Ok(Value::Array(list)) = serde_json::from_slice(&text) else { return Vec::new() };
    list.iter()
        .filter_map(|entry| {
            let text = |key: &str| entry.get(key).and_then(Value::as_str);
            let (id, repo, revision) = (text("id")?, text("repo")?, text("revision")?);
            let file = read_file(entry.get("file")?)?;
            if !valid_repo(repo) || !hex(revision, 40) || id != format!("hf-{}", &file.sha256[..16]) {
                return None;
            }
            Some(Chosen {
                model: Model {
                    id: id.to_string(),
                    label: text("label")?.chars().take(120).collect(),
                    licence: text("licence")?.chars().take(40).collect(),
                    languages: "both".to_string(),
                    think: false,
                    vision: entry.get("vision").and_then(read_file),
                    file,
                },
                repo: repo.to_string(),
                revision: revision.to_string(),
            })
        })
        .collect()
}

fn save(models_folder: &Path, list: &[Chosen]) -> std::io::Result<()> {
    let value: Vec<Value> = list
        .iter()
        .map(|c| {
            json!({"id": c.model.id, "label": c.model.label, "licence": c.model.licence, "repo": c.repo, "revision": c.revision,
                "file": saved_file(&c.model.file), "vision": c.model.vision.as_ref().map(saved_file)})
        })
        .collect();
    std::fs::create_dir_all(models_folder)?;
    let temporary = models_folder.join(format!("{INSTALLED_FILE}.new"));
    let mut out = std::fs::File::create(&temporary)?;
    out.write_all(Value::Array(value).to_string().as_bytes())?;
    out.sync_all()?;
    std::fs::rename(temporary, models_folder.join(INSTALLED_FILE))
}

/// Remembers a model before it is downloaded, so a half download can be continued or removed.
pub fn remember(models_folder: &Path, chosen: &Chosen) -> std::io::Result<()> {
    let mut list = installed(models_folder);
    let mut chosen = chosen.clone();
    if let Some(before) = list.iter().position(|c| c.model.id == chosen.model.id) {
        // Asking again without the picture part does not lose the one already there.
        let old = list.remove(before);
        chosen.model.vision = chosen.model.vision.or(old.model.vision);
    }
    list.push(chosen);
    save(models_folder, &list)
}

pub fn forget(models_folder: &Path, id: &str) -> std::io::Result<()> {
    let mut list = installed(models_folder);
    list.retain(|c| c.model.id != id);
    save(models_folder, &list)
}

/// The built-in list with the chosen models after it.
pub fn with_installed(mut catalog: Catalog, models_folder: &Path) -> Catalog {
    catalog.models.extend(installed(models_folder).into_iter().map(|c| c.model));
    catalog
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lfs(path: &str, size: u64, letter: &str) -> Value {
        json!({"type": "file", "path": path, "size": size, "lfs": {"oid": letter.repeat(64), "size": size}})
    }

    fn repo() -> Repo {
        let info = json!({"sha": "a".repeat(40), "gated": false, "tags": ["gguf", "license:apache-2.0"]});
        let tree = json!([
            lfs("Tiny-Q8_0.gguf", 900, "b"),
            lfs("Tiny-Q4_K_M.gguf", 500, "c"),
            lfs("mmproj-F32.gguf", 80, "d"),
            lfs("mmproj-BF16.gguf", 40, "e"),
            lfs("mmproj-F16.gguf", 40, "f"),
            lfs("big/Tiny-F16-00001-of-00002.gguf", 900, "1"),
            lfs("imatrix_unsloth.gguf", 5, "2"),
            lfs("../escape.gguf", 5, "3"),
            {"type": "file", "path": "README.md", "size": 10},
        ]);
        parse_repo("alice/Tiny-GGUF", &info, &tree).expect("repository")
    }

    #[test]
    fn a_repository_is_read() {
        let repo = repo();
        assert_eq!(repo.files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["Tiny-Q4_K_M.gguf", "Tiny-Q8_0.gguf"]);
        assert_eq!(repo.vision.as_ref().map(|f| f.path.as_str()), Some("mmproj-F16.gguf"));
        assert!(repo.split_left_out && !repo.gated);
        assert_eq!(repo.licence, "apache-2.0");
    }

    #[test]
    fn names_that_could_leave_their_place_are_refused() {
        for bad in ["alice", "alice/..", "../bob", "alice/b/c", "alice/x?y=1", "alice/x#y", ""] {
            assert!(!valid_repo(bad), "{bad}");
        }
        assert!(valid_repo("alice/Tiny-3.5_GGUF"));
        assert!(search_url("qwen 3 & more").contains("search=qwen%203%20%26%20more&"));
    }

    #[test]
    fn a_chosen_model_is_kept_and_forgotten() {
        let folder = std::env::temp_dir().join(format!("sn-hub-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        let chosen = choose(&repo(), "Tiny-Q4_K_M.gguf", true).expect("chosen");
        assert_eq!(chosen.model.file.name, format!("hf-{}--Tiny-Q4_K_M.gguf", "c".repeat(12)));
        remember(&folder, &chosen).expect("saved");
        remember(&folder, &choose(&repo(), "Tiny-Q4_K_M.gguf", false).expect("again")).expect("saved");
        let back = installed(&folder);
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].model.file, chosen.model.file);
        assert_eq!(back[0].model.vision, chosen.model.vision);
        forget(&folder, &chosen.model.id).expect("forgotten");
        assert!(installed(&folder).is_empty());
    }
}
