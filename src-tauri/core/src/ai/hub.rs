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
    /// The publisher asks people to sign in and accept terms first.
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

/// The end of the file names the engine reads: a phone's engine has its own format.
fn ending(phone: bool) -> &'static str {
    if phone {
        ".litertlm"
    } else {
        ".gguf"
    }
}

/// Phone files made for one maker's chip, for web pages or for other systems: they do not run here.
fn for_elsewhere(name: &str) -> bool {
    ["web", "intel", "tensor", "qualcomm", "coreai", "mac", "npu", "mediatek", "mtk"].iter().any(|word| name.split(['-', '_', '.']).any(|part| part.starts_with(word)))
}

/// The address of a search. Only models in the format the engine reads.
pub fn search_url(words: &str, phone: bool) -> String {
    let words: String = words.trim().chars().take(100).collect();
    let encoded: String = words
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_') { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    let format = if phone { "litert-lm" } else { "gguf" };
    format!("{SITE}api/models?search={encoded}&filter={format}&sort=downloads&direction=-1&limit=30")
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
    let lower = path.to_ascii_lowercase();
    let ok = path.split('/').all(step) && (lower.ends_with(".gguf") || lower.ends_with(".litertlm")) && hex(sha256, 64) && size > 0 && size <= MAX_FILE_BYTES;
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
pub fn parse_repo(repo: &str, info: &Value, tree: &Value, phone: bool) -> Option<Repo> {
    let revision = info.get("sha")?.as_str()?;
    if !valid_repo(repo) || !hex(revision, 40) {
        return None;
    }
    let mut files = Vec::new();
    let mut eyes = Vec::new();
    let mut split_left_out = false;
    for file in tree.as_array()?.iter().filter_map(remote_file) {
        let name = file.path.rsplit('/').next().unwrap_or_default().to_ascii_lowercase();
        if !name.ends_with(ending(phone)) || (phone && for_elsewhere(&name)) {
            continue;
        }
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

// ---------- signing in ----------
//
// Signing in is a "user access token" the person makes on Hugging Face's website. ScaleNote
// never asks for the password. The token is kept by the app (never in the notes folder), is
// never put into anything a model reads, and is only ever sent to Hugging Face itself.

/// True for something shaped like a token, so nothing else can end up in a request header.
pub fn valid_token(token: &str) -> bool {
    matches!(token.strip_prefix("hf_"), Some(rest) if (10..=200).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// The sign-in header for `url`: only for Hugging Face's own address. Its downloads are sent on
/// to other servers, which must not get it (see the redirect setting where requests are made).
pub fn auth_header(url: &str, token: Option<&str>) -> Option<String> {
    token.filter(|t| valid_token(t) && url.starts_with(SITE)).map(|t| format!("Bearer {t}"))
}

/// The account name in Hugging Face's answer about a token. A token that can change the account
/// is refused: reading is all that downloading needs.
pub fn parse_account(reply: &Value) -> Result<String, &'static str> {
    let name = reply.get("name").and_then(Value::as_str).filter(|n| step(n)).ok_or("ai_hub")?;
    match reply.pointer("/auth/accessToken/role").and_then(Value::as_str) {
        Some("read" | "fineGrained") => Ok(name.to_string()),
        _ => Err("ai_hf_write"),
    }
}

/// Asks Hugging Face whose token this is.
pub fn account(token: &str) -> Result<String, &'static str> {
    if !valid_token(token) {
        return Err("ai_hf_token");
    }
    let url = format!("{SITE}api/whoami-v2");
    match request_json(&url, true, Some(token)) {
        Ok(reply) => parse_account(&reply),
        Err(401) => Err("ai_hf_token"),
        Err(_) => Err("ai_hub"),
    }
}

/// Fetches a small JSON answer, or the status the server refused with (0 for no usable answer).
fn request_json(url: &str, https_only: bool, token: Option<&str>) -> Result<Value, u16> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(https_only)
        .max_redirects(5)
        .redirect_auth_headers(ureq::config::RedirectAuthHeaders::Never)
        .timeout_global(Some(Duration::from_secs(30)))
        .user_agent("ScaleNote")
        .build()
        .into();
    let mut request = agent.get(url);
    if let Some(value) = auth_header(url, token) {
        request = request.header("Authorization", value);
    }
    let response = request.call().map_err(|error| match error {
        ureq::Error::StatusCode(status) => status,
        _ => 0,
    })?;
    let mut text = Vec::new();
    response.into_body().into_reader().take(MAX_REPLY_BYTES + 1).read_to_end(&mut text).map_err(|_| 0u16)?;
    if text.len() as u64 > MAX_REPLY_BYTES {
        return Err(0);
    }
    serde_json::from_slice(&text).map_err(|_| 0)
}

pub fn get_json(url: &str, https_only: bool, token: Option<&str>) -> Option<Value> {
    request_json(url, https_only, token).ok()
}

pub fn search(words: &str, token: Option<&str>, phone: bool) -> Option<Vec<Found>> {
    get_json(&search_url(words, phone), true, token).map(|reply| parse_search(&reply))
}

pub fn open(repo: &str, token: Option<&str>, phone: bool) -> Option<Repo> {
    if !valid_repo(repo) {
        return None;
    }
    let info = get_json(&format!("{SITE}api/models/{repo}"), true, token)?;
    let revision = info.get("sha")?.as_str()?.to_string();
    if !hex(&revision, 40) {
        return None;
    }
    let tree = get_json(&format!("{SITE}api/models/{repo}/tree/{revision}?recursive=true"), true, token)?;
    parse_repo(repo, &info, &tree, phone)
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

/// A rough idea of the memory, in GB as phones are sold, a chosen phone file asks for: the file,
/// the engine's working space and what Android keeps for itself.
fn phone_ram(file: &FileSpec) -> u64 {
    if file.name.ends_with(".litertlm") {
        (file.size + 2_700_000_000).div_ceil(1_000_000_000)
    } else {
        0
    }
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
    let local = local_file(file)?;
    Some(Chosen {
        model: Model {
            id: format!("hf-{}", &file.sha256[..16]),
            label: name.trim_end_matches(".gguf").trim_end_matches(".litertlm").to_string(),
            licence: repo.licence.clone(),
            languages: "both".to_string(),
            think: false,
            good_for: String::new(),
            phone_ram: phone_ram(&local),
            phone_gpu: false,
            phone_sees: false,
            file: local,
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
                    good_for: String::new(),
                    phone_ram: phone_ram(&file),
                    phone_gpu: false,
                    phone_sees: false,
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
        parse_repo("alice/Tiny-GGUF", &info, &tree, false).expect("repository")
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
    fn a_phone_is_offered_only_files_its_engine_runs() {
        let info = json!({"sha": "a".repeat(40), "tags": []});
        let tree = json!([lfs("Tiny_int4.litertlm", 500, "b"), lfs("Tiny-web.litertlm", 500, "c"), lfs("Tiny_Google_Tensor_G5.litertlm", 500, "d"), lfs("Tiny_mac_gpu.litertlm", 500, "e"), lfs("Tiny-Q4.gguf", 500, "f")]);
        let found = parse_repo("alice/Tiny", &info, &tree, true).expect("repository");
        assert_eq!(found.files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["Tiny_int4.litertlm"]);
        let chosen = choose(&found, "Tiny_int4.litertlm", false).expect("chosen");
        assert_eq!((chosen.model.label.as_str(), chosen.model.phone_ram), ("Tiny_int4", 3));
        assert!(search_url("x", true).contains("filter=litert-lm"));
    }

    #[test]
    fn names_that_could_leave_their_place_are_refused() {
        for bad in ["alice", "alice/..", "../bob", "alice/b/c", "alice/x?y=1", "alice/x#y", ""] {
            assert!(!valid_repo(bad), "{bad}");
        }
        assert!(valid_repo("alice/Tiny-3.5_GGUF"));
        assert!(search_url("qwen 3 & more", false).contains("search=qwen%203%20%26%20more&"));
    }

    #[test]
    fn a_token_only_ever_goes_to_hugging_face() {
        let token = "hf_abcdefghijKLMNOP123456";
        assert_eq!(auth_header(&format!("{SITE}api/whoami-v2"), Some(token)), Some(format!("Bearer {token}")));
        for url in ["https://github.com/a/b", "https://huggingface.co.example.local/x", "http://huggingface.co/x", "https://cdn.example.local/https://huggingface.co/"] {
            assert_eq!(auth_header(url, Some(token)), None, "{url}");
        }
        for bad in ["", "hf_", "password123456", "hf_abc def ghij", "hf_abcdefghij\r\nX-Other: 1"] {
            assert_eq!(auth_header(SITE, Some(bad)), None, "{bad:?}");
        }
    }

    #[test]
    fn only_a_reading_token_is_accepted() {
        let reply = |role: &str| json!({"name": "alice", "auth": {"accessToken": {"role": role}}});
        assert_eq!(parse_account(&reply("read")), Ok("alice".to_string()));
        assert_eq!(parse_account(&reply("fineGrained")), Ok("alice".to_string()));
        assert_eq!(parse_account(&reply("write")), Err("ai_hf_write"));
        assert_eq!(parse_account(&json!({"name": "alice"})), Err("ai_hf_write"));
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
