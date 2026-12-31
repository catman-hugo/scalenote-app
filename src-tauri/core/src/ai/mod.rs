//! The optional AI assistant: which models there are, and which of them this computer can run.
//!
//! Nothing in here runs until the person switches the assistant on. The model list is
//! `models/catalog.json`, built into the program, so a model file can only ever be accepted when
//! its size and SHA-256 are exactly the publisher's. Nothing a server says can change that list.
//! Models the person picks from Hugging Face themselves are a second list (hub.rs).

pub mod chat;
pub mod hub;
pub mod download;
pub mod hardware;
pub mod notes;
pub mod own;
pub mod runtime;

use serde_json::Value;

const CATALOG: &str = include_str!("../../../../models/catalog.json");

/// Where the project keeps its own copies of the models and the engine (see
/// .github/workflows/models.yml). The built-in list is
/// fetched from nowhere else.
pub const DOWNLOAD_BASE: &str = "https://github.com/catman-hugo/scalenote-app/releases/download/";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileSpec {
    /// The name in the project's release.
    pub asset: String,
    /// The name on this computer.
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone)]
pub struct Model {
    pub id: String,
    pub label: String,
    pub licence: String,
    /// "both" (Dutch and English) or "nl".
    pub languages: String,
    pub think: bool,
    /// What a model is made for when that is narrower than general use ("code"), else empty.
    pub good_for: String,
    pub file: FileSpec,
    pub vision: Option<FileSpec>,
    /// Phone models only: the memory, in GB as phones are sold, the model asks for. 0 for
    /// computer models.
    pub phone_ram: u64,
    /// Phone models only: whether the file also runs on the phone's graphics chip.
    pub phone_gpu: bool,
    /// Phone models only: the one file also takes pictures (computers use a second file, `vision`).
    pub phone_sees: bool,
}

#[derive(Debug, Clone)]
pub struct Catalog {
    pub release: String,
    pub part_size: u64,
    pub models: Vec<Model>,
    /// The engine for this kind of computer, or none where the assistant is not offered.
    pub engine: Option<FileSpec>,
}

impl Catalog {
    pub fn model(&self, id: &str) -> Option<&Model> {
        self.models.iter().find(|m| m.id == id)
    }
}

/// A file name that stays inside the folder it is put in.
fn plain_name(name: &str) -> bool {
    !name.is_empty() && name.len() < 128 && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

fn file_spec(value: &Value, prefix: &str) -> Option<FileSpec> {
    let name = value.get("name")?.as_str()?;
    let sha256 = value.get("sha256")?.as_str()?;
    if !plain_name(name) || sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(FileSpec {
        asset: format!("{prefix}{name}"),
        name: format!("{prefix}{name}"),
        size: value.get("size")?.as_u64()?,
        sha256: sha256.to_ascii_lowercase(),
    })
}

/// The built-in model list. An entry that does not read correctly is left out; a test makes
/// sure none does.
pub fn catalog() -> Catalog {
    catalog_for(cfg!(target_os = "android"))
}

/// Phones and computers have their own lists (their engines read different files), and neither
/// ever sees the other's.
fn catalog_for(phone: bool) -> Catalog {
    let data: Value = serde_json::from_str(CATALOG).unwrap_or(Value::Null);
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
    let models = data
        .get(if phone { "phoneModels" } else { "models" })
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|m| {
                    let id = text(m, "id");
                    // Two models can use the same file name for their vision part.
                    let prefix = format!("{id}--");
                    Some(Model {
                        file: file_spec(m.get("file")?, &prefix)?,
                        vision: m.get("vision").and_then(|v| file_spec(v, &prefix)),
                        label: text(m, "label"),
                        licence: text(m, "licence"),
                        languages: text(m, "languages"),
                        good_for: text(m, "goodFor"),
                        think: m.get("think").and_then(Value::as_bool).unwrap_or(false),
                        phone_ram: m.get("ram").and_then(Value::as_u64).unwrap_or(0),
                        phone_gpu: m.get("gpu").and_then(Value::as_bool).unwrap_or(false),
                        phone_sees: m.get("sees").and_then(Value::as_bool).unwrap_or(false),
                        id,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let system = if cfg!(target_os = "windows") { "windows" } else { "linux" };
    let computer = cfg!(all(target_arch = "x86_64", any(target_os = "windows", target_os = "linux")));
    Catalog {
        release: text(&data, "release"),
        part_size: data.get("partSize").and_then(Value::as_u64).unwrap_or(0),
        models,
        // A phone's engine is part of the app; only computers download one.
        engine: data.get("engine").filter(|_| computer && !phone).and_then(|e| e.get(system)).and_then(|e| file_spec(e, "")),
    }
}

/// Whether the assistant is offered on this kind of device. The phone engine is only built
/// into the 64-bit ARM app.
pub fn supported() -> bool {
    if cfg!(target_os = "android") {
        cfg!(target_arch = "aarch64")
    } else {
        catalog().engine.is_some()
    }
}

/// How a phone model will do, judged by the phone's memory alone. Android reports a few hundred
/// MB less than a phone is sold as (the system keeps some), so there is room for that.
pub fn phone_verdict(model: &Model, total_ram: u64) -> Verdict {
    let asked = model.phone_ram * GB;
    if total_ram >= asked.saturating_sub(GB * 3 / 4) {
        Verdict::Good
    } else if total_ram >= asked.saturating_sub(GB * 11 / 4) {
        Verdict::Tight
    } else {
        Verdict::CannotRun
    }
}

/// How a model will do on this computer. These are estimates from memory sizes; the speed
/// measured after a first answer is shown next to them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Good,
    Slow,
    VerySlow,
    /// Phones: it may load, but Android can close it for using too much memory.
    Tight,
    CannotRun,
}

impl Verdict {
    pub fn code(self) -> &'static str {
        match self {
            Verdict::Good => "good",
            Verdict::Slow => "slow",
            Verdict::VerySlow => "very_slow",
            Verdict::Tight => "tight",
            Verdict::CannotRun => "cannot",
        }
    }
}

const GB: u64 = 1_000_000_000;
/// The engine itself, the conversation it holds and the working space of the calculation.
const WORKING_MEMORY: u64 = 700_000_000;
/// What the operating system and ScaleNote are left with.
const RESERVED: u64 = 2 * GB;

/// The memory a model needs while it answers.
pub fn memory_needed(model: &Model, vision: bool) -> u64 {
    let eyes = if vision { model.vision.as_ref().map(|f| f.size).unwrap_or(0) } else { 0 };
    model.file.size + eyes + WORKING_MEMORY
}

pub fn verdict(needed: u64, computer: &hardware::Hardware) -> Verdict {
    let vram = computer.vram;
    // A computer whose memory could not be read is not told that anything fits well.
    if computer.total_ram == 0 {
        return Verdict::Slow;
    }
    if needed > computer.total_ram.saturating_add(vram) {
        return Verdict::CannotRun;
    }
    let free = computer.available_ram.min(computer.total_ram.saturating_sub(RESERVED));
    if vram >= needed {
        return Verdict::Good;
    }
    if needed > free.saturating_add(vram) {
        return Verdict::VerySlow;
    }
    // Without a graphics card the speed is set mostly by the processor: the more cores, the
    // larger the model that still answers at a comfortable pace.
    let comfortable = match computer.cores {
        0..=3 => 2 * GB,
        4..=7 => 5 * GB,
        8..=11 => 6 * GB,
        _ => 15 * GB / 2,
    };
    if needed > comfortable {
        Verdict::Slow
    } else {
        Verdict::Good
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use hardware::Hardware;

    fn computer(total: u64, free: u64, vram: u64) -> Hardware {
        Hardware { total_ram: total * GB, available_ram: free * GB, cores: 8, vram: vram * GB, gpu: String::new(), free_disk: 100 * GB }
    }

    #[test]
    fn every_entry_of_the_built_in_list_is_read() {
        let raw: Value = serde_json::from_str(CATALOG).expect("the catalogue is JSON");
        let listed = raw["models"].as_array().expect("models").len();
        let read = catalog();
        assert_eq!(read.models.len(), listed);
        assert!(read.part_size > 0 && read.part_size < 2 * 1024 * 1024 * 1024);
        for (model, entry) in read.models.iter().zip(raw["models"].as_array().expect("models")) {
            assert_eq!(model.vision.is_some(), !entry["vision"].is_null(), "{}", model.id);
        }
        let mut names: Vec<&str> = read.models.iter().flat_map(|m| std::iter::once(&m.file).chain(m.vision.iter())).map(|f| f.asset.as_str()).collect();
        let count = names.len();
        names.sort();
        names.dedup();
        assert_eq!(names.len(), count, "two files share a name in the release");
    }

    #[test]
    fn phones_and_computers_have_separate_lists() {
        let (phone, computer) = (catalog_for(true), catalog_for(false));
        let raw: Value = serde_json::from_str(CATALOG).expect("the catalogue is JSON");
        assert_eq!(phone.models.len(), raw["phoneModels"].as_array().expect("phoneModels").len());
        assert!(phone.engine.is_none());
        assert!(phone.models.iter().all(|m| m.file.name.ends_with(".litertlm") && m.phone_ram > 0 && m.vision.is_none()));
        assert!(computer.models.iter().all(|m| m.file.name.ends_with(".gguf") && m.phone_ram == 0));
    }

    #[test]
    fn phone_verdicts_follow_what_the_phone_reports() {
        let needs = |ram| Model { phone_ram: ram, ..catalog_for(true).models[0].clone() };
        // A phone sold with 8 GB reports about 7.5 GB; one with 6 GB about 5.6 GB.
        assert_eq!(phone_verdict(&needs(8), 7_500_000_000), Verdict::Good);
        assert_eq!(phone_verdict(&needs(8), 5_600_000_000), Verdict::Tight);
        assert_eq!(phone_verdict(&needs(6), 5_600_000_000), Verdict::Good);
        assert_eq!(phone_verdict(&needs(8), 3_700_000_000), Verdict::CannotRun);
        assert_eq!(phone_verdict(&needs(4), 0), Verdict::CannotRun);
    }

    #[test]
    fn a_name_cannot_leave_the_folder() {
        for bad in ["../x", "a/b", "a\\b", ".hidden", ""] {
            assert!(!plain_name(bad), "{bad}");
        }
    }

    #[test]
    fn verdicts_follow_the_memory() {
        assert_eq!(verdict(3 * GB, &computer(8, 5, 0)), Verdict::Good);
        // An 8B or 9B model with its vision part runs well on many cores, not on few.
        let many = Hardware { cores: 16, ..computer(17, 10, 0) };
        assert_eq!(verdict(7_300_000_000, &many), Verdict::Good);
        assert_eq!(verdict(8 * GB, &many), Verdict::Slow);
        assert_eq!(verdict(7 * GB, &computer(16, 12, 0)), Verdict::Slow);
        assert_eq!(verdict(6 * GB, &computer(16, 12, 8)), Verdict::Good);
        assert_eq!(verdict(5 * GB, &computer(8, 3, 0)), Verdict::VerySlow);
        assert_eq!(verdict(7 * GB, &computer(4, 2, 0)), Verdict::CannotRun);
        assert_eq!(verdict(GB, &computer(0, 0, 0)), Verdict::Slow);
    }
}
