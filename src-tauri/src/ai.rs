//! The assistant's commands. The rules are in `scalenote_core::ai`; this file keeps the running
//! engine and passes progress to the window. Nothing here runs unless the assistant is used.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use scalenote_core::ai::{self as core, chat, download, hardware, hub, notes, own, runtime};
use scalenote_core::logger::Level;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use zeroize::Zeroize;

use super::{blocking, lock, with_vault, AppState};

/// A model that has not been asked anything for this long is taken out of memory.
const IDLE: Duration = Duration::from_secs(3 * 60);

struct Running {
    model: String,
    vision: bool,
    server: runtime::Server,
    used: Instant,
}

#[derive(Default)]
struct Inner {
    running: Mutex<Option<Running>>,
    /// One download, import or answer at a time.
    busy: AtomicBool,
    stop: AtomicBool,
    watching: AtomicBool,
    graphics: Mutex<Option<(u64, String)>>,
}

#[derive(Default, Clone)]
pub struct AiState(Arc<Inner>);

/// Holds "busy" until it is dropped, so an error on the way cannot leave the assistant stuck.
struct Turn(Arc<Inner>);

impl Drop for Turn {
    fn drop(&mut self) {
        self.0.busy.store(false, Ordering::SeqCst);
    }
}

fn take_turn(ai: &AiState) -> Result<Turn, String> {
    if ai.0.busy.swap(true, Ordering::SeqCst) {
        return Err("ai_busy".to_string());
    }
    ai.0.stop.store(false, Ordering::SeqCst);
    Ok(Turn(ai.0.clone()))
}

/// Takes the model out of memory and ends the engine.
pub fn shutdown(ai: &AiState) {
    ai.0.stop.store(true, Ordering::SeqCst);
    if let Ok(mut running) = ai.0.running.lock() {
        *running = None;
    }
}

fn folder(state: &AppState) -> PathBuf {
    // In the app's own folder, never in the notes folder.
    state.data_dir.join("ai")
}

fn engine_folder(root: &std::path::Path, engine: &core::FileSpec) -> PathBuf {
    // One folder per engine version, so an update never mixes files.
    root.join(format!("engine-{}", &engine.sha256[..12]))
}

fn graphics(ai: &Inner, engine: &std::path::Path) -> (u64, String) {
    let mut known = match ai.graphics.lock() {
        Ok(known) => known,
        Err(_) => return (0, String::new()),
    };
    if known.is_none() && runtime::server_path(engine).is_file() {
        *known = Some(runtime::graphics(engine));
    }
    known.clone().unwrap_or_default()
}

#[derive(Serialize)]
pub struct ModelReply {
    id: String,
    label: String,
    licence: String,
    languages: String,
    think: bool,
    good_for: String,
    size: u64,
    vision_size: u64,
    downloaded: bool,
    vision_downloaded: bool,
    needed: u64,
    verdict: &'static str,
    needed_vision: u64,
    verdict_vision: &'static str,
    /// The Hugging Face repository of a model the person picked; empty for the built-in list.
    repo: String,
    /// Phones only: where the downloaded file is, for the engine, and whether to try the
    /// graphics chip.
    path: String,
    gpu_file: bool,
    /// A phone model that takes pictures without a second file.
    sees: bool,
    /// A file of the person's own (own.rs).
    own: bool,
}

#[derive(Serialize)]
pub struct StatusReply {
    phone: bool,
    supported: bool,
    engine_ready: bool,
    total_ram: u64,
    available_ram: u64,
    cores: u32,
    vram: u64,
    gpu: String,
    free_disk: u64,
    /// How many tokens a model is started with here.
    context: u32,
    /// The Hugging Face account that is signed in, or empty.
    account: String,
    models: Vec<ModelReply>,
}

#[tauri::command]
pub async fn ai_status(app: AppHandle, state: State<'_, AppState>, ai: State<'_, AiState>) -> Result<StatusReply, String> {
    lock::refuse_if_locked(&state)?;
    let root = folder(&state);
    let ai = ai.0.clone();
    let data_dir = state.data_dir.clone();
    blocking(move || {
        let models_folder = root.join("models");
        let list = own::with_own(hub::with_installed(core::catalog(), &models_folder), &models_folder);
        let chosen = hub::installed(&models_folder);
        let engine = list.engine.as_ref().map(|e| engine_folder(&root, e));
        let _ = std::fs::create_dir_all(&root);
        let mut computer = hardware::probe(&root);
        // The engine's own list is the truth once it is there.
        let phone = cfg!(target_os = "android");
        if !phone {
            (computer.vram, computer.gpu) = match &engine {
                Some(engine) if runtime::server_path(engine).is_file() => graphics(&ai, engine),
                _ => hardware::system_graphics(),
            };
        }
        let models = list
            .models
            .iter()
            .map(|m| {
                let needed = core::memory_needed(m, false);
                let needed_vision = core::memory_needed(m, true);
                let judge = |needed| if phone { core::phone_verdict(m, computer.total_ram) } else { core::verdict(needed, &computer) };
                let downloaded = download::present(&models_folder, &m.file);
                ModelReply {
                    path: if phone && downloaded { models_folder.join(&m.file.name).to_string_lossy().into_owned() } else { String::new() },
                    gpu_file: m.phone_gpu,
                    sees: m.phone_sees,
                    id: m.id.clone(),
                    label: m.label.clone(),
                    licence: m.licence.clone(),
                    languages: m.languages.clone(),
                    think: m.think,
                    good_for: m.good_for.clone(),
                    size: m.file.size,
                    vision_size: m.vision.as_ref().map(|f| f.size).unwrap_or(0),
                    downloaded,
                    vision_downloaded: m.vision.as_ref().map(|f| download::present(&models_folder, f)).unwrap_or(false),
                    needed,
                    verdict: judge(needed).code(),
                    needed_vision,
                    verdict_vision: judge(needed_vision).code(),
                    own: own::is_own(&models_folder, &m.id),
                    repo: chosen.iter().find(|c| c.model.id == m.id).map(|c| c.repo.clone()).unwrap_or_default(),
                }
            })
            .collect();
        StatusReply {
            phone,
            supported: core::supported(),
            // A phone's engine is part of the app.
            engine_ready: phone || engine.map(|e| runtime::server_path(&e).is_file()).unwrap_or(false),
            total_ram: computer.total_ram,
            available_ram: computer.available_ram,
            cores: computer.cores,
            vram: computer.vram,
            gpu: computer.gpu,
            free_disk: computer.free_disk,
            context: hardware::context_for(computer.total_ram),
            account: sign_in(&app, &data_dir).map(|s| s.0).unwrap_or_default(),
            models,
        }
    })
    .await
}

#[derive(Serialize, Clone)]
struct Progress {
    done: u64,
    total: u64,
}

/// Downloads a model (and the engine first, when it is not there yet). The progress counts all
/// of it together and is sent as the event "ai-progress".
#[tauri::command]
pub async fn ai_download(model: String, vision: bool, app: AppHandle, state: State<'_, AppState>, ai: State<'_, AiState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    let turn = take_turn(&ai)?;
    let root = folder(&state);
    let data_dir = state.data_dir.clone();
    let result = blocking(move || {
        let models = root.join("models");
        let list = core::catalog();
        // A model from Hugging Face is continued from the same place it started.
        if let Some(chosen) = hub::installed(&models).into_iter().find(|c| c.model.id == model) {
            let base = hub::download_base(&chosen.repo, &chosen.revision);
            let saved = sign_in(&app, &data_dir);
            return install(&app, &turn, &root, &files_of(&chosen.model, vision), &base, 0, saved.as_ref().map(|s| s.1.as_str()));
        }
        // The person's own file is here already; only the engine can be missing.
        if own::is_own(&models, &model) {
            return install(&app, &turn, &root, &[], "", 0, None);
        }
        let entry = list.model(&model).ok_or_else(|| "ai_bad_request".to_string())?;
        let base = format!("{}{}/", core::DOWNLOAD_BASE, list.release);
        install(&app, &turn, &root, &files_of(entry, vision), &base, list.part_size, None)
    })
    .await?;
    if let Err(error) = &result {
        state.logger.log(Level::Warn, &format!("assistant download failed: {error}"));
    }
    result
}

fn files_of(entry: &core::Model, vision: bool) -> Vec<core::FileSpec> {
    std::iter::once(entry.file.clone()).chain(entry.vision.clone().filter(|_| vision)).collect()
}

/// Fetches the engine when it is missing, then `files` from `base`.
fn install(app: &AppHandle, turn: &Turn, root: &std::path::Path, files: &[core::FileSpec], base: &str, part_size: u64, token: Option<&str>) -> Result<(), String> {
    let list = core::catalog();
    if !core::supported() {
        return Err("ai_unsupported".to_string());
    }
    let models = root.join("models");
    // Only computers download an engine.
    let engine = list.engine.clone().map(|e| (engine_folder(root, &e), e));
    let engine = engine.filter(|(target, _)| !runtime::server_path(target).is_file());
    let total: u64 = files.iter().map(|f| f.size).sum::<u64>() + engine.as_ref().map(|(_, e)| e.size).unwrap_or(0);
    let missing: u64 = files.iter().filter(|f| !download::present(&models, f)).map(|f| f.size).sum();
    std::fs::create_dir_all(root).map_err(|_| "ai_disk".to_string())?;
    let free = hardware::probe(root).free_disk;
    if free > 0 && free < missing.saturating_add(200_000_000) {
        return Err("ai_no_space".to_string());
    }
    let mut shown = 0u64;
    let mut before = 0u64;
    let mut report = |before: u64, done: u64| {
        let now = before + done;
        // About two hundred messages for a whole download is enough for a smooth bar.
        if now >= total || now.saturating_sub(shown) >= total / 200 {
            shown = now;
            let _ = app.emit("ai-progress", Progress { done: now, total });
        }
    };
    let code = |f: download::Failure| f.code().to_string();
    let stop = &turn.0.stop;
    if let Some((target, engine)) = &engine {
        let archives = root.join("downloads");
        // The project's own copy first; llama.cpp's release when that is not there. Both
        // must have the same fingerprint.
        let own = format!("{}{}/", core::DOWNLOAD_BASE, list.release);
        let upstream = "https://github.com/ggml-org/llama.cpp/releases/download/b11669/";
        let mut got = download::fetch(&own, &archives, engine, list.part_size, true, stop, &mut |n| report(0, n), None);
        if matches!(got, Err(download::Failure::Missing | download::Failure::Network)) {
            got = download::fetch(upstream, &archives, engine, 0, true, stop, &mut |n| report(0, n), None);
        }
        got.map_err(code)?;
        runtime::unpack(&archives.join(&engine.name), target).map_err(|_| "ai_engine".to_string())?;
        let _ = std::fs::remove_dir_all(&archives);
        before = engine.size;
    }
    for file in files {
        download::fetch(base, &models, file, part_size, true, stop, &mut |n| report(before, n), token).map_err(code)?;
        before += file.size;
    }
    Ok(())
}

// ---------- Hugging Face ----------

/// The saved sign-in as (account name, token). The token stays on this side: the window only
/// ever hears the name.
fn sign_in(app: &AppHandle, data_dir: &std::path::Path) -> Option<(String, String)> {
    let saved = crate::secure::make_hub_store(app, data_dir).load().ok()??;
    let text = String::from_utf8(saved).ok()?;
    let (name, token) = text.split_once('\n')?;
    hub::valid_token(token).then(|| (name.to_string(), token.to_string()))
}

/// Checks a token with Hugging Face and keeps it. Returns the account's name.
#[tauri::command]
pub async fn ai_sign_in(mut token: String, app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    lock::refuse_if_locked(&state)?;
    let data_dir = state.data_dir.clone();
    blocking(move || {
        let result = hub::account(token.trim()).map_err(str::to_string).and_then(|name| {
            let mut saved = format!("{name}\n{}", token.trim());
            let kept = crate::secure::make_hub_store(&app, &data_dir).save(saved.as_bytes());
            saved.zeroize();
            kept.map(|()| name).map_err(|_| "ai_disk".to_string())
        });
        token.zeroize();
        result
    })
    .await?
}

#[tauri::command]
pub fn ai_sign_out(state: State<AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    crate::secure::delete_hub_secret(&state.data_dir).map_err(|_| "ai_disk".to_string())
}

/// Searches Hugging Face. Only the words typed in the search box are sent.
#[tauri::command]
pub async fn ai_search(words: String, app: AppHandle, state: State<'_, AppState>) -> Result<Vec<hub::Found>, String> {
    lock::refuse_if_locked(&state)?;
    let data_dir = state.data_dir.clone();
    blocking(move || {
        let saved = sign_in(&app, &data_dir);
        hub::search(&words, saved.as_ref().map(|s| s.1.as_str()), cfg!(target_os = "android")).ok_or_else(|| "ai_hub".to_string())
    })
    .await?
}

#[derive(Serialize)]
pub struct RepoFile {
    path: String,
    size: u64,
    needed: u64,
    verdict: &'static str,
    needed_vision: u64,
    verdict_vision: &'static str,
}

#[derive(Serialize)]
pub struct RepoReply {
    repo: String,
    licence: String,
    gated: bool,
    vision_size: u64,
    split_left_out: bool,
    files: Vec<RepoFile>,
}

/// The files of one repository, each with how it would do on this computer.
#[tauri::command]
pub async fn ai_repo(repo: String, app: AppHandle, state: State<'_, AppState>, ai: State<'_, AiState>) -> Result<RepoReply, String> {
    lock::refuse_if_locked(&state)?;
    let root = folder(&state);
    let ai = ai.0.clone();
    let data_dir = state.data_dir.clone();
    blocking(move || {
        let saved = sign_in(&app, &data_dir);
        let phone = cfg!(target_os = "android");
        let found = hub::open(&repo, saved.as_ref().map(|s| s.1.as_str()), phone).ok_or_else(|| "ai_hub".to_string())?;
        let mut computer = hardware::probe(&root);
        let engine = core::catalog().engine.map(|e| engine_folder(&root, &e));
        (computer.vram, computer.gpu) = match &engine {
            Some(engine) if runtime::server_path(engine).is_file() => graphics(&ai, engine),
            _ => hardware::system_graphics(),
        };
        let vision_size = found.vision.as_ref().map(|f| f.size).unwrap_or(0);
        let files = found
            .files
            .iter()
            .filter_map(|f| {
                let chosen = hub::choose(&found, &f.path, true)?;
                let needed = core::memory_needed(&chosen.model, false);
                let needed_vision = core::memory_needed(&chosen.model, true);
                let judge = |needed| if phone { core::phone_verdict(&chosen.model, computer.total_ram) } else { core::verdict(needed, &computer) };
                Some(RepoFile {
                    path: f.path.clone(),
                    size: f.size,
                    needed,
                    verdict: judge(needed).code(),
                    needed_vision,
                    verdict_vision: judge(needed_vision).code(),
                })
            })
            .collect();
        Ok(RepoReply { repo: found.repo, licence: found.licence, gated: found.gated, vision_size, split_left_out: found.split_left_out, files })
    })
    .await?
}

/// Downloads a file picked from a search. Its size and fingerprint are asked for again here;
/// nothing the window says about the file is relied on beyond its name. Returns the model's id.
#[tauri::command]
pub async fn ai_download_hf(repo: String, path: String, vision: bool, app: AppHandle, state: State<'_, AppState>, ai: State<'_, AiState>) -> Result<String, String> {
    lock::refuse_if_locked(&state)?;
    let turn = take_turn(&ai)?;
    let root = folder(&state);
    let data_dir = state.data_dir.clone();
    let result = blocking(move || {
        let saved = sign_in(&app, &data_dir);
        let token = saved.as_ref().map(|s| s.1.as_str());
        let found = hub::open(&repo, token, cfg!(target_os = "android")).ok_or_else(|| "ai_hub".to_string())?;
        if found.gated && token.is_none() {
            return Err("ai_gated".to_string());
        }
        let chosen = hub::choose(&found, &path, vision).ok_or_else(|| "ai_bad_request".to_string())?;
        hub::remember(&root.join("models"), &chosen).map_err(|_| "ai_disk".to_string())?;
        let base = hub::download_base(&chosen.repo, &chosen.revision);
        install(&app, &turn, &root, &files_of(&chosen.model, vision), &base, 0, token)?;
        Ok(chosen.model.id)
    })
    .await?;
    if let Err(error) = &result {
        state.logger.log(Level::Warn, &format!("assistant download failed: {error}"));
    }
    result
}

/// Takes a file the person already has: the engine archive or a file of the built-in list (checked by
/// its fingerprint), or any other `.gguf` model (own.rs), which is used where it is unless `keep_copy`.
/// Returns the id of a model of one's own.
#[tauri::command]
pub async fn ai_import(path: String, keep_copy: bool, state: State<'_, AppState>, ai: State<'_, AiState>) -> Result<Option<String>, String> {
    lock::refuse_if_locked(&state)?;
    let turn = take_turn(&ai)?;
    let root = folder(&state);
    blocking(move || {
        let list = core::catalog();
        let source = PathBuf::from(path);
        let stop = &turn.0.stop;
        if let Some(engine) = &list.engine {
            if let Ok(found) = download::import(&source, &root.join("downloads"), &[engine], stop) {
                runtime::unpack(&root.join("downloads").join(&found.name), &engine_folder(&root, engine)).map_err(|_| "ai_engine".to_string())?;
                let _ = std::fs::remove_dir_all(root.join("downloads"));
                return Ok(None);
            }
        }
        let files: Vec<&core::FileSpec> = list.models.iter().flat_map(|m| std::iter::once(&m.file).chain(m.vision.iter())).collect();
        match download::import(&source, &root.join("models"), &files, stop) {
            Err(download::Failure::Wrong) if !cfg!(target_os = "android") => own::add(&root.join("models"), &source, keep_copy, stop).map(Some),
            other => other.map(|_| None),
        }
        .map_err(|f| f.code().to_string())
    })
    .await?
}

/// Gives a model of one's own the file for seeing pictures.
#[tauri::command]
pub async fn ai_own_eyes(model: String, path: String, state: State<'_, AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    let models = folder(&state).join("models");
    blocking(move || own::add_eyes(&models, &model, &PathBuf::from(path)).map_err(|f| f.code().to_string())).await?
}

#[tauri::command]
pub fn ai_own_rename(model: String, name: String, state: State<AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    own::rename(&folder(&state).join("models"), &model, &name).map_err(|f| f.code().to_string())
}

#[tauri::command]
pub async fn ai_remove(model: String, state: State<'_, AppState>, ai: State<'_, AiState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    let turn = take_turn(&ai)?;
    let root = folder(&state);
    blocking(move || {
        let models = root.join("models");
        let list = own::with_own(hub::with_installed(core::catalog(), &models), &models);
        let entry = list.model(&model).ok_or_else(|| "ai_bad_request".to_string())?;
        if let Ok(mut running) = turn.0.running.lock() {
            if running.as_ref().is_some_and(|r| r.model == model) {
                *running = None;
            }
        }
        // Never the general way for one's own: its files may lie anywhere on this computer.
        if own::is_own(&models, &model) {
            return own::forget(&models, &model).map_err(|f| f.code().to_string());
        }
        for file in std::iter::once(&entry.file).chain(entry.vision.iter()) {
            download::remove(&models, file);
        }
        hub::forget(&models, &model).map_err(|_| "ai_disk".to_string())
    })
    .await?
}

/// Stops the answer or download that is busy.
#[tauri::command]
pub fn ai_cancel(ai: State<AiState>) {
    ai.0.stop.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn ai_off(ai: State<AiState>) {
    shutdown(&ai);
}

#[derive(Serialize)]
pub struct RelatedReply {
    path: String,
    title: String,
    excerpt: String,
}

/// Parts of other pages that share words with the question.
#[tauri::command]
pub async fn ai_related(question: String, open: String, state: State<'_, AppState>) -> Result<Vec<RelatedReply>, String> {
    let root = super::vault_root(&state)?;
    blocking(move || {
        let vault = scalenote_core::Vault::open(&root).map_err(|e| e.code().to_string())?;
        Ok(notes::related(&vault, &question, &open, 3).into_iter().map(|r| RelatedReply { path: r.path, title: r.title, excerpt: r.excerpt }).collect())
    })
    .await?
}

#[tauri::command]
pub fn ai_change_check(path: String, action: String, find: String, text: String, state: State<AppState>) -> Result<notes::Change, String> {
    // The inner result carries the assistant's own codes.
    with_vault(&state, "check change", |vault| Ok(notes::check(vault, &path, &action, &find, &text)))?
}

/// Writes a change after the person pressed Accept.
#[tauri::command]
pub fn ai_change_apply(path: String, action: String, find: String, text: String, state: State<AppState>) -> Result<(), String> {
    with_vault(&state, "apply change", |vault| Ok(notes::apply(vault, &path, &action, &find, &text)))?
}

#[derive(Serialize, Clone)]
struct Piece {
    thinking: bool,
    text: String,
}

#[derive(Serialize)]
pub struct AnswerReply {
    text: String,
    speed: f64,
    cut_off: bool,
}

/// Unloads an idle model. One thread, started the first time a model is loaded.
fn watch_idle(inner: &Arc<Inner>) {
    if inner.watching.swap(true, Ordering::SeqCst) {
        return;
    }
    let inner = inner.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(30));
        if inner.busy.load(Ordering::SeqCst) {
            continue;
        }
        if let Ok(mut running) = inner.running.lock() {
            if running.as_ref().is_some_and(|r| r.used.elapsed() > IDLE) {
                *running = None;
            }
        }
    });
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ai_ask(
    model: String,
    vision: bool,
    think: bool,
    propose: bool,
    messages: Vec<chat::Message>,
    app: AppHandle,
    state: State<'_, AppState>,
    ai: State<'_, AiState>,
) -> Result<AnswerReply, String> {
    lock::refuse_if_locked(&state)?;
    let turn = take_turn(&ai)?;
    let root = folder(&state);
    let result = blocking(move || {
        let models = root.join("models");
        let list = own::with_own(hub::with_installed(core::catalog(), &models), &models);
        let engine = list.engine.clone().ok_or_else(|| "ai_unsupported".to_string())?;
        let entry = list.model(&model).ok_or_else(|| "ai_bad_request".to_string())?;
        let eyes = if vision { entry.vision.as_ref().filter(|f| download::present(&models, f)) } else { None };
        let engine_at = engine_folder(&root, &engine);
        if !download::present(&models, &entry.file) || !runtime::server_path(&engine_at).is_file() {
            return Err("ai_not_downloaded".to_string());
        }
        let request = chat::request(&messages, eyes.is_some(), think && entry.think, propose).map_err(str::to_string)?;
        let stop = &turn.0.stop;
        let address = {
            let mut running = turn.0.running.lock().map_err(|_| "ai_engine".to_string())?;
            let fits = running.as_mut().is_some_and(|r| r.model == model && r.vision == eyes.is_some() && r.server.alive());
            if !fits {
                // The old one is ended first, so two models are never in memory together.
                *running = None;
                let context = hardware::context_for(hardware::probe(&root).total_ram);
                let model_file = models.join(&entry.file.name);
                let vision_file = eyes.map(|f| models.join(&f.name));
                let start = runtime::Start {
                    engine_folder: &engine_at,
                    model: &model_file,
                    vision: vision_file.as_deref(),
                    context,
                    private_folder: &root,
                };
                let server = runtime::Server::start(&start, stop).map_err(str::to_string)?;
                *running = Some(Running { model: model.clone(), vision: eyes.is_some(), server, used: Instant::now() });
            }
            running.as_ref().map(|r| r.server.address()).ok_or_else(|| "ai_engine".to_string())?
        };
        watch_idle(&turn.0);
        // The lock is not held while the answer comes, so switching off still works.
        let answer = runtime::ask(&address, &request, stop, &mut |thinking, text| {
            let _ = app.emit("ai-piece", Piece { thinking, text: text.to_string() });
        })
        .map_err(str::to_string)?;
        if let Ok(mut running) = turn.0.running.lock() {
            if let Some(running) = running.as_mut() {
                running.used = Instant::now();
            }
        }
        Ok(AnswerReply { text: answer.text, speed: answer.speed, cut_off: answer.cut_off })
    })
    .await?;
    // The code only: never the question, the answer or a page.
    if let Err(error) = &result {
        state.logger.log(Level::Warn, &format!("assistant answer failed: {error}"));
    }
    result
}
