//! The commands for subscribed calendars (0.8.5). The work is in scalenote_core::calsub; this
//! file only hands the screen's requests to it, off the window's own thread because reading a
//! calendar waits on the internet. The secret address is never sent back to the screen and
//! never written to the log: only a short code says what went wrong.

use crate::{lock, secure, AppState};
use scalenote_core::calsub::{self, CalError, Subscription, Subscriptions};
use scalenote_core::logger::Level;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

/// Lets this device's sync service answer when another of this person's devices asks for the
/// internet calendars (0.8.9). The list and addresses leave only over that encrypted connection.
pub struct ShareList {
    data_dir: PathBuf,
}

impl ShareList {
    pub fn new(data_dir: PathBuf) -> Arc<ShareList> {
        Arc::new(ShareList { data_dir })
    }
}

impl scalenote_core::sync::calsync::CalendarShare for ShareList {
    fn export(&self) -> Option<Vec<u8>> {
        open(&self.data_dir).export()
    }
}

#[derive(Serialize)]
pub struct SubReply {
    id: String,
    name: String,
    colour: String,
    /// Seconds since 1970 of the last good reading; 0 for never.
    fetched: u64,
    /// Empty when the last try worked, else a short code.
    error: String,
    /// The site it comes from; the rest of the address stays secret. Only filled in the list.
    site: String,
}

fn reply(sub: Subscription) -> SubReply {
    SubReply { id: sub.id, name: sub.name, colour: sub.colour, fetched: sub.fetched, error: sub.error, site: String::new() }
}

fn open(data_dir: &std::path::Path) -> Subscriptions {
    Subscriptions::new(&data_dir.join("calendars"), secure::make_url_store(data_dir))
}

fn failed(state: &AppState, what: &str, error: CalError) -> String {
    state.logger.log(Level::Warn, &format!("calendar {what} failed: {}", error.code()));
    error.code().to_string()
}

// Reading a calendar is a request to a server outside ScaleNote, so it only happens for a
// calendar the person added, when they add it, ask for a refresh, or have the calendar open.
fn read(url: &str) -> Result<String, CalError> {
    calsub::fetch(url, false)
}

#[tauri::command]
pub fn calsub_list(state: State<'_, AppState>) -> Result<Vec<SubReply>, String> {
    lock::refuse_if_locked(&state)?;
    let subs = open(&state.data_dir);
    Ok(subs.list().into_iter().map(|sub| SubReply { site: subs.site(&sub.id), ..reply(sub) }).collect())
}

#[tauri::command]
pub async fn calsub_add(name: String, colour: String, url: String, state: State<'_, AppState>) -> Result<SubReply, String> {
    lock::refuse_if_locked(&state)?;
    let dir: PathBuf = state.data_dir.clone();
    let result = tauri::async_runtime::spawn_blocking(move || open(&dir).add(&name, &colour, &url, &read)).await.map_err(|_| "io".to_string())?;
    result.map(reply).map_err(|error| failed(&state, "add", error))
}

#[tauri::command]
pub async fn calsub_refresh(id: String, state: State<'_, AppState>) -> Result<SubReply, String> {
    lock::refuse_if_locked(&state)?;
    let dir: PathBuf = state.data_dir.clone();
    let result = tauri::async_runtime::spawn_blocking(move || open(&dir).refresh(&id, &read)).await.map_err(|_| "io".to_string())?;
    result.map(reply).map_err(|error| failed(&state, "refresh", error))
}

#[tauri::command]
pub fn calsub_edit(id: String, name: String, colour: String, state: State<'_, AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    open(&state.data_dir).edit(&id, &name, &colour).map_err(|error| failed(&state, "edit", error))
}

#[tauri::command]
pub fn calsub_remove(id: String, state: State<'_, AppState>) -> Result<(), String> {
    lock::refuse_if_locked(&state)?;
    open(&state.data_dir).remove(&id).map_err(|error| failed(&state, "remove", error))
}

/// The last copy of a calendar (the text of the .ics file), or null when there is none yet.
#[tauri::command]
pub fn calsub_read(id: String, state: State<'_, AppState>) -> Result<Option<String>, String> {
    lock::refuse_if_locked(&state)?;
    Ok(open(&state.data_dir).cached(&id))
}

/// Asks this person's other devices for their internet calendars and takes what is new. Gives
/// back true when the list changed here, so the screen looks again. No device answering is not
/// an error: the other devices may be off, or on another network.
#[tauri::command]
pub async fn calsub_sync(state: State<'_, AppState>) -> Result<bool, String> {
    lock::refuse_if_locked(&state)?;
    let sync = state.sync.clone();
    let dir: PathBuf = state.data_dir.clone();
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<bool, CalError> {
        let Some(service) = sync.service() else { return Ok(false) };
        let Ok(answers) = service.calendars_elsewhere() else { return Ok(false) };
        let subs = open(&dir);
        let mut changed = false;
        for bytes in answers {
            // An answer that does not pass the checks is dropped whole.
            if let Some(shared) = calsub::decode_shared(&bytes) {
                changed |= subs.merge(&shared)?.any();
            }
        }
        Ok(changed)
    })
    .await
    .map_err(|_| "io".to_string())?;
    result.map_err(|error| failed(&state, "sync", error))
}
