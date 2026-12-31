//! Subscribed calendars (0.8.5): a calendar from the internet (Google Calendar's secret address
//! in iCal format, or any `.ics` address) that the app reads and shows, never changes.
//!
//! What is kept, and where. All of it stays on this device, outside the notes folder, so a
//! subscription is never written into a vault. Since 0.8.9 a person's own paired devices hand
//! each other the list over their encrypted connection (the end of this file and
//! sync/calsync.rs); each device keeps the address in its own secure storage:
//!   - the list (`list.json`): an id, a name and a colour for each, and when it was last read;
//!   - the last copy of each calendar (`<id>.ics`), so the events are there offline;
//!   - the address itself, in a `UrlStore`. Google's address is a secret (whoever has it can read
//!     the whole calendar), so it is kept like the sync key: in the system's secure storage where
//!     there is one, else in a private file. It is never logged and never sent to the screen
//!     again once saved.
//!
//! The answer from the internet is untrusted. It is limited in size and time, only https is
//! used (also after a redirect), and it must look like a calendar before it is kept. Reading
//! the events out of it is done on the screen side (web/icsrules.js).

use crate::atomic::write_atomic;
use crate::sync::identity::{FileSecretStore, SecretStore};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The most one calendar file may be. A year of a busy Google calendar is well under 2 MB.
pub const MAX_BYTES: u64 = 8 * 1024 * 1024;
const MAX_ADDRESS: usize = 2000;
const MAX_CALENDARS: usize = 20;
const MAX_NAME: usize = 60;
const TIMEOUT: Duration = Duration::from_secs(25);
const LIST_FILE: &str = "list.json";
const GONE_FILE: &str = "gone.json";
/// How many removals are remembered, and for how long (a device that was away longer than this
/// may bring a removed calendar back, which is the safe way round).
const MAX_GONE: usize = 100;
const GONE_DAYS: u64 = 180;
/// The most a shared list may be: well under the 60,000 bytes one message on the encrypted
/// connection can hold (20 calendars of at most 2,000 characters each, and the removals).
pub const MAX_SHARED: usize = 56_000;

#[derive(Debug, PartialEq, Eq)]
pub enum CalError {
    /// The address is not an https (or webcal) address.
    Address,
    /// The server could not be reached, or the connection broke.
    Network,
    /// The server answered with an error, for example 404 when the secret address was reset.
    Status(u16),
    TooLarge,
    /// What came back is not a calendar.
    NotCalendar,
    /// The list or a copy could not be read or written on this device.
    Storage,
    /// Too many subscriptions.
    Limit,
    /// No subscription with that id.
    Unknown,
}

impl CalError {
    /// A short code for the screen, which has the sentence for each in its language file.
    pub fn code(&self) -> &'static str {
        match self {
            CalError::Address => "calendar-address",
            CalError::Network => "calendar-network",
            CalError::Status(404) | CalError::Status(403) | CalError::Status(410) => "calendar-gone",
            CalError::Status(_) => "calendar-status",
            CalError::TooLarge => "calendar-large",
            CalError::NotCalendar => "calendar-format",
            CalError::Storage => "calendar-storage",
            CalError::Limit => "calendar-limit",
            CalError::Unknown => "calendar-unknown",
        }
    }
}

impl From<io::Error> for CalError {
    fn from(_: io::Error) -> CalError {
        CalError::Storage
    }
}

// ---------- the address ----------

/// The address as it is used: spaces at the ends removed, `webcal://` (what calendar programs
/// call a subscription) turned into `https://`. Only https is accepted, no user name or
/// password in it, no spaces or control characters.
pub fn clean_address(typed: &str) -> Result<String, CalError> {
    let typed = typed.trim();
    let lower = typed.to_ascii_lowercase();
    let rest = if lower.starts_with("webcal://") || lower.starts_with("webcals://") {
        &typed[typed.find("://").unwrap_or(0) + 3..]
    } else if lower.starts_with("https://") {
        &typed[8..]
    } else {
        return Err(CalError::Address);
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let bad = host.is_empty() || host.contains('@') || typed.len() > MAX_ADDRESS || typed.chars().any(|c| c.is_control() || c.is_whitespace());
    if bad {
        return Err(CalError::Address);
    }
    Ok(format!("https://{rest}"))
}

/// Reads the calendar at `url` (already cleaned). `allow_http` is for tests with a local server;
/// the app always passes false.
pub fn fetch(url: &str, allow_http: bool) -> Result<String, CalError> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(!allow_http)
        .max_redirects(4)
        .timeout_global(Some(TIMEOUT))
        // A status like 404 is told apart from a broken connection below.
        .http_status_as_error(false)
        .user_agent("ScaleNote")
        .build()
        .into();
    let mut response = agent.get(url).call().map_err(|_| CalError::Network)?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(CalError::Status(status));
    }
    // One byte more than allowed is read, so a file that is too large is noticed and not cut.
    let mut bytes = Vec::new();
    response.body_mut().as_reader().take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|_| CalError::Network)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(CalError::TooLarge);
    }
    check_calendar(&String::from_utf8_lossy(&bytes))
}

/// A calendar file starts with BEGIN:VCALENDAR (after an optional byte order mark and blank space).
pub fn check_calendar(text: &str) -> Result<String, CalError> {
    let body = text.trim_start_matches('\u{feff}').trim_start();
    if body.get(..15).is_some_and(|start| start.eq_ignore_ascii_case("BEGIN:VCALENDAR")) {
        Ok(body.to_string())
    } else {
        Err(CalError::NotCalendar)
    }
}

// ---------- where the address is kept ----------

/// Keeps the secret address of each subscription, by id.
pub trait UrlStore: Send + Sync {
    fn load(&self, id: &str) -> io::Result<Option<String>>;
    fn save(&self, id: &str, url: &str) -> io::Result<()>;
    fn delete(&self, id: &str) -> io::Result<()>;
}

/// A private file for each address (readable by this user only), for systems with no secure
/// storage built in. The file name is made from the id, which is checked to be hex.
pub struct FileUrlStore {
    dir: PathBuf,
}

impl FileUrlStore {
    pub fn new(dir: PathBuf) -> FileUrlStore {
        FileUrlStore { dir }
    }

    fn file(&self, id: &str) -> io::Result<FileSecretStore> {
        if !valid_id(id) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not an id"));
        }
        Ok(FileSecretStore::new(self.dir.join(format!("{id}.url"))))
    }
}

impl UrlStore for FileUrlStore {
    fn load(&self, id: &str) -> io::Result<Option<String>> {
        Ok(self.file(id)?.load()?.map(|bytes| String::from_utf8_lossy(&bytes).into_owned()))
    }

    fn save(&self, id: &str, url: &str) -> io::Result<()> {
        self.file(id)?.save(url.as_bytes())
    }

    fn delete(&self, id: &str) -> io::Result<()> {
        match fs::remove_file(self.dir.join(format!("{id}.url"))) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
}

fn valid_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

// ---------- the list ----------

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Subscription {
    pub id: String,
    pub name: String,
    pub colour: String,
    /// When the calendar was last read successfully, in seconds since 1970; 0 for never.
    pub fetched: u64,
    /// The code of the last problem, or empty when the last try worked.
    pub error: String,
    /// When it was added or its name or colour last changed, in seconds since 1970. It decides
    /// between two devices that changed it. 0 for one made before 0.8.9.
    pub changed: u64,
}

impl Subscription {
    pub fn to_json(&self) -> Value {
        json!({ "id": self.id, "name": self.name, "colour": self.colour, "fetched": self.fetched, "error": self.error, "changed": self.changed })
    }

    fn from_json(value: &Value) -> Option<Subscription> {
        let id = value.get("id")?.as_str()?;
        if !valid_id(id) {
            return None;
        }
        Some(Subscription {
            id: id.to_string(),
            name: clean_name(value.get("name")?.as_str()?),
            colour: clean_colour(value.get("colour").and_then(Value::as_str).unwrap_or("")),
            fetched: value.get("fetched").and_then(Value::as_u64).unwrap_or(0),
            error: value.get("error").and_then(Value::as_str).unwrap_or("").chars().take(30).collect(),
            changed: value.get("changed").and_then(Value::as_u64).unwrap_or(0),
        })
    }
}

fn clean_name(name: &str) -> String {
    let one_line: String = name.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    one_line.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_NAME).collect()
}

// The colour names are the app's own (blue, green ...); anything else is kept out.
fn clean_colour(colour: &str) -> String {
    if colour.len() <= 20 && colour.bytes().all(|b| b.is_ascii_lowercase()) {
        colour.to_string()
    } else {
        String::new()
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn new_id() -> Result<String, CalError> {
    let mut bytes = [0u8; 8];
    getrandom::fill(&mut bytes).map_err(|_| CalError::Storage)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub struct Subscriptions {
    dir: PathBuf,
    urls: Box<dyn UrlStore>,
}

impl Subscriptions {
    pub fn new(dir: &Path, urls: Box<dyn UrlStore>) -> Subscriptions {
        Subscriptions { dir: dir.to_path_buf(), urls }
    }

    /// The subscriptions; a missing or damaged list is an empty one.
    pub fn list(&self) -> Vec<Subscription> {
        let Ok(bytes) = fs::read(self.dir.join(LIST_FILE)) else { return Vec::new() };
        if bytes.len() > 64 * 1024 {
            return Vec::new();
        }
        let Ok(Value::Array(items)) = serde_json::from_slice::<Value>(&bytes) else { return Vec::new() };
        items.iter().filter_map(Subscription::from_json).take(MAX_CALENDARS).collect()
    }

    fn save_list(&self, list: &[Subscription]) -> Result<(), CalError> {
        fs::create_dir_all(&self.dir)?;
        let value = Value::Array(list.iter().map(Subscription::to_json).collect());
        write_atomic(&self.dir.join(LIST_FILE), value.to_string().as_bytes())?;
        Ok(())
    }

    /// Reads the calendar at the typed address once, and when that works keeps it. `read` is the
    /// function that gets the text (`fetch` in the app).
    pub fn add(&self, name: &str, colour: &str, typed: &str, read: &dyn Fn(&str) -> Result<String, CalError>) -> Result<Subscription, CalError> {
        let mut list = self.list();
        if list.len() >= MAX_CALENDARS {
            return Err(CalError::Limit);
        }
        let url = clean_address(typed)?;
        let text = read(&url)?;
        let id = new_id()?;
        let sub = Subscription { id: id.clone(), name: clean_name(name), colour: clean_colour(colour), fetched: now(), error: String::new(), changed: now() };
        // The address goes in first: a list entry with no address could never be refreshed.
        self.urls.save(&id, &url)?;
        let kept = fs::create_dir_all(&self.dir).map_err(CalError::from).and_then(|_| write_atomic(&self.dir.join(format!("{id}.ics")), text.as_bytes()).map_err(CalError::from));
        list.push(sub.clone());
        if let Err(error) = kept.and_then(|_| self.save_list(&list)) {
            let _ = self.urls.delete(&id);
            let _ = fs::remove_file(self.dir.join(format!("{id}.ics")));
            return Err(error);
        }
        Ok(sub)
    }

    /// Reads the calendar again. A failed try keeps the copy from before and notes the problem.
    pub fn refresh(&self, id: &str, read: &dyn Fn(&str) -> Result<String, CalError>) -> Result<Subscription, CalError> {
        let mut list = self.list();
        let at = list.iter().position(|s| s.id == id).ok_or(CalError::Unknown)?;
        let outcome = match self.urls.load(id)? {
            Some(url) => read(&url),
            None => Err(CalError::Unknown),
        };
        match outcome {
            Ok(text) => {
                write_atomic(&self.dir.join(format!("{id}.ics")), text.as_bytes())?;
                list[at].fetched = now();
                list[at].error = String::new();
            }
            Err(error) => list[at].error = error.code().to_string(),
        }
        self.save_list(&list)?;
        let sub = list[at].clone();
        if sub.error.is_empty() {
            Ok(sub)
        } else {
            Err(code_error(&sub.error))
        }
    }

    pub fn edit(&self, id: &str, name: &str, colour: &str) -> Result<(), CalError> {
        let mut list = self.list();
        let sub = list.iter_mut().find(|s| s.id == id).ok_or(CalError::Unknown)?;
        sub.name = clean_name(name);
        sub.colour = clean_colour(colour);
        sub.changed = now();
        self.save_list(&list)
    }

    pub fn remove(&self, id: &str) -> Result<(), CalError> {
        let mut list = self.list();
        let before = list.len();
        list.retain(|s| s.id != id);
        if list.len() == before {
            return Err(CalError::Unknown);
        }
        self.save_list(&list)?;
        let _ = self.urls.delete(id);
        let _ = fs::remove_file(self.dir.join(format!("{id}.ics")));
        // Remembered, so the other devices take it away too and never hand it back.
        let mut gone = self.load_gone();
        gone.insert(id.to_string(), now());
        let _ = self.save_gone(&gone);
        Ok(())
    }

    /// The site a calendar comes from ("calendar.example.org"), so the settings can group them. The
    /// rest of the address is the secret part and never leaves this file. Empty when it is not known.
    pub fn site(&self, id: &str) -> String {
        let Ok(Some(url)) = self.urls.load(id) else { return String::new() };
        let rest = url.split_once("://").map_or(url.as_str(), |(_, rest)| rest);
        let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
        // A name and password before the "@" are secret as well.
        host.rsplit('@').next().unwrap_or_default().split(':').next().unwrap_or_default().to_ascii_lowercase()
    }

    /// The last copy of the calendar, or None when there is none.
    pub fn cached(&self, id: &str) -> Option<String> {
        if !valid_id(id) {
            return None;
        }
        let path = self.dir.join(format!("{id}.ics"));
        if fs::metadata(&path).ok()?.len() > MAX_BYTES {
            return None;
        }
        fs::read(path).ok().map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
    }
}

// The error a stored code stands for (only to hand the same answer back to the caller).
fn code_error(code: &str) -> CalError {
    match code {
        "calendar-network" => CalError::Network,
        "calendar-gone" => CalError::Status(404),
        "calendar-status" => CalError::Status(500),
        "calendar-large" => CalError::TooLarge,
        "calendar-format" => CalError::NotCalendar,
        "calendar-unknown" => CalError::Unknown,
        _ => CalError::Storage,
    }
}

// ---------- handing the list to the person's other devices (0.8.9) ----------
//
// The list travels only over the encrypted connection between a person's own paired devices
// (sync/calsync.rs), never through the notes folder, so the secret addresses are not in
// anything a share partner or a backup of the vault could read. Whatever arrives is untrusted:
// ids must be hex, addresses go through `clean_address` again, names and colours are cleaned,
// and sizes are limited, exactly as for something typed in.

/// What one device tells another: its calendars with their addresses, and what it removed.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Shared {
    pub calendars: Vec<(Subscription, String)>,
    pub gone: BTreeMap<String, u64>,
}

/// What a merge did, so the screen knows whether to look again.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Merged {
    pub added: usize,
    pub removed: usize,
    pub renamed: usize,
}

impl Merged {
    pub fn any(&self) -> bool {
        self.added + self.removed + self.renamed > 0
    }
}

impl Subscriptions {
    fn load_gone(&self) -> BTreeMap<String, u64> {
        let Ok(bytes) = fs::read(self.dir.join(GONE_FILE)) else { return BTreeMap::new() };
        if bytes.len() > 32 * 1024 {
            return BTreeMap::new();
        }
        let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&bytes) else { return BTreeMap::new() };
        map.iter().filter(|(id, _)| valid_id(id)).filter_map(|(id, at)| Some((id.clone(), at.as_u64()?))).take(MAX_GONE).collect()
    }

    /// Keeps the newest removals only, and drops old ones.
    fn save_gone(&self, gone: &BTreeMap<String, u64>) -> Result<(), CalError> {
        let oldest = now().saturating_sub(GONE_DAYS * 86_400);
        let mut kept: Vec<(&String, &u64)> = gone.iter().filter(|(_, at)| **at >= oldest).collect();
        kept.sort_by(|a, b| b.1.cmp(a.1));
        kept.truncate(MAX_GONE);
        let object: serde_json::Map<String, Value> = kept.into_iter().map(|(id, at)| (id.clone(), json!(at))).collect();
        fs::create_dir_all(&self.dir)?;
        write_atomic(&self.dir.join(GONE_FILE), Value::Object(object).to_string().as_bytes())?;
        Ok(())
    }

    /// The list with its addresses, as bytes for the encrypted connection. A calendar whose
    /// address cannot be read is left out. `None` when it would not fit in one message.
    pub fn export(&self) -> Option<Vec<u8>> {
        let calendars: Vec<Value> = self
            .list()
            .iter()
            .filter_map(|sub| {
                let url = self.urls.load(&sub.id).ok().flatten()?;
                Some(json!({ "id": sub.id, "name": sub.name, "colour": sub.colour, "changed": sub.changed, "address": url }))
            })
            .collect();
        let gone: serde_json::Map<String, Value> = self.load_gone().into_iter().map(|(id, at)| (id, json!(at))).collect();
        let bytes = json!({ "calendars": calendars, "gone": gone }).to_string().into_bytes();
        (bytes.len() <= MAX_SHARED).then_some(bytes)
    }

    /// Takes what another of this person's devices sent. A calendar that is new here is added
    /// (its copy is read at the next refresh), a newer name or colour wins, and a removal newer
    /// than the calendar takes it away. An older removal does not remove a calendar added again.
    pub fn merge(&self, shared: &Shared) -> Result<Merged, CalError> {
        let mut merged = Merged::default();
        let mut list = self.list();
        let mut gone = self.load_gone();
        for (id, at) in &shared.gone {
            if gone.get(id).is_none_or(|mine| mine < at) {
                gone.insert(id.clone(), *at);
            }
        }
        // A removal takes a calendar away only when it is not older than the last change to it.
        let (kept, dropped): (Vec<Subscription>, Vec<Subscription>) = list.into_iter().partition(|sub| gone.get(&sub.id).is_none_or(|at| *at < sub.changed));
        list = kept;
        merged.removed = dropped.len();
        for sub in &dropped {
            let _ = self.urls.delete(&sub.id);
            let _ = fs::remove_file(self.dir.join(format!("{}.ics", sub.id)));
        }
        for (theirs, address) in &shared.calendars {
            if gone.get(&theirs.id).is_some_and(|at| *at >= theirs.changed) {
                continue;
            }
            match list.iter_mut().find(|s| s.id == theirs.id) {
                Some(mine) => {
                    if theirs.changed > mine.changed && (mine.name != theirs.name || mine.colour != theirs.colour) {
                        mine.name = theirs.name.clone();
                        mine.colour = theirs.colour.clone();
                        mine.changed = theirs.changed;
                        merged.renamed += 1;
                    }
                }
                None => {
                    if list.len() >= MAX_CALENDARS {
                        continue;
                    }
                    let Ok(url) = clean_address(address) else { continue };
                    self.urls.save(&theirs.id, &url)?;
                    // fetched 0: no copy yet, so the next refresh reads it first.
                    list.push(Subscription { fetched: 0, error: String::new(), ..theirs.clone() });
                    merged.added += 1;
                }
            }
        }
        if merged.any() || gone != self.load_gone() {
            self.save_gone(&gone)?;
        }
        if merged.any() {
            self.save_list(&list)?;
        }
        Ok(merged)
    }
}

/// Reads what `export` made. Anything wrong with it makes the whole answer refused.
pub fn decode_shared(bytes: &[u8]) -> Option<Shared> {
    if bytes.len() > MAX_SHARED {
        return None;
    }
    let value: Value = serde_json::from_slice(bytes).ok()?;
    let mut shared = Shared::default();
    for item in value.get("calendars")?.as_array()?.iter().take(MAX_CALENDARS) {
        let sub = Subscription::from_json(item)?;
        let address = clean_address(item.get("address")?.as_str()?).ok()?;
        shared.calendars.push((Subscription { error: String::new(), fetched: 0, ..sub }, address));
    }
    for (id, at) in value.get("gone")?.as_object()?.iter().take(MAX_GONE) {
        if valid_id(id) {
            shared.gone.insert(id.clone(), at.as_u64()?);
        }
    }
    Some(shared)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;
    use std::sync::Mutex;

    const ICS: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";

    // A temporary folder that is removed afterwards.
    struct Temp(PathBuf);
    impl Temp {
        fn new(name: &str) -> Temp {
            let dir = std::env::temp_dir().join(format!("sn-calsub-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Temp(dir)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn store(dir: &Temp) -> Subscriptions {
        Subscriptions::new(&dir.0.join("calendars"), Box::new(FileUrlStore::new(dir.0.join("keys"))))
    }

    #[test]
    fn addresses_are_cleaned_and_checked() {
        assert_eq!(clean_address("  webcal://example.local/a/b.ics ").unwrap(), "https://example.local/a/b.ics");
        assert_eq!(clean_address("HTTPS://example.local/x?y=1").unwrap(), "https://example.local/x?y=1");
        for bad in ["http://example.local/a.ics", "ftp://example.local/a", "https://", "https://bob:pw@example.local/a", "https://example.local/a b", "example.local/a.ics", "", "https://example.local/\u{7}"] {
            assert_eq!(clean_address(bad), Err(CalError::Address), "{bad:?}");
        }
        assert_eq!(clean_address(&format!("https://example.local/{}", "a".repeat(2100))), Err(CalError::Address));
    }

    #[test]
    fn only_calendars_are_accepted() {
        assert!(check_calendar("\u{feff}\r\n begin:vcalendar\r\n").is_ok());
        assert_eq!(check_calendar("<html>login</html>"), Err(CalError::NotCalendar));
        assert_eq!(check_calendar(""), Err(CalError::NotCalendar));
    }

    // A server on this computer that answers every request with `answer`, once.
    fn serve(answer: Vec<u8>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buffer = [0u8; 2048];
                let _ = stream.read(&mut buffer);
                let _ = stream.write_all(&answer);
            }
        });
        format!("http://127.0.0.1:{port}/cal.ics")
    }

    fn reply(status: &str, body: &str) -> Vec<u8> {
        format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).into_bytes()
    }

    #[test]
    fn http_is_refused_in_the_app() {
        let url = serve(reply("200 OK", ICS));
        assert_eq!(fetch(&url, false), Err(CalError::Network));
    }

    #[test]
    fn a_calendar_is_read_and_a_missing_one_is_told_apart() {
        assert_eq!(fetch(&serve(reply("200 OK", ICS)), true).unwrap(), ICS);
        assert_eq!(fetch(&serve(reply("404 Not Found", "no")), true), Err(CalError::Status(404)));
        assert_eq!(fetch(&serve(reply("200 OK", "<html></html>")), true), Err(CalError::NotCalendar));
        assert_eq!(fetch("http://127.0.0.1:1/none.ics", true), Err(CalError::Network));
    }

    #[test]
    fn a_file_over_the_limit_is_refused() {
        let big = format!("BEGIN:VCALENDAR\r\n{}", "X".repeat(MAX_BYTES as usize));
        assert_eq!(fetch(&serve(reply("200 OK", &big)), true), Err(CalError::TooLarge));
    }

    #[test]
    fn adding_keeps_the_address_apart_and_removing_takes_it_away() {
        let dir = Temp::new("add");
        let subs = store(&dir);
        let seen = Mutex::new(String::new());
        let read = |url: &str| {
            *seen.lock().unwrap() = url.to_string();
            Ok(ICS.to_string())
        };
        let sub = subs.add("  Study\n plan ", "blue", "webcal://example.local/secret-token/basic.ics", &read).unwrap();
        assert_eq!(*seen.lock().unwrap(), "https://example.local/secret-token/basic.ics");
        assert_eq!(sub.name, "Study plan");
        assert_eq!(subs.list(), vec![sub.clone()]);
        assert_eq!(subs.cached(&sub.id).as_deref(), Some(ICS));
        // The list file never holds the address.
        let list = fs::read_to_string(dir.0.join("calendars").join(LIST_FILE)).unwrap();
        assert!(!list.contains("secret-token") && !list.contains("example.local"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.0.join("keys").join(format!("{}.url", sub.id))).unwrap().permissions().mode();
            assert_eq!(mode & 0o077, 0, "the address file is private");
        }
        subs.remove(&sub.id).unwrap();
        assert!(subs.list().is_empty() && subs.cached(&sub.id).is_none());
        assert!(!dir.0.join("keys").join(format!("{}.url", sub.id)).exists());
        assert_eq!(subs.remove(&sub.id), Err(CalError::Unknown));
    }

    #[test]
    fn only_the_site_of_an_address_is_given_out() {
        let dir = Temp::new("site");
        let subs = store(&dir);
        for (address, site) in [("https://Calendar.example.org/secret-token/basic.ics?key=1", "calendar.example.org"), ("webcal://example.local:8443/a.ics", "example.local")] {
            let sub = subs.add("Study", "blue", address, &read_ok).expect("added");
            assert_eq!(subs.site(&sub.id), site);
        }
        assert_eq!(subs.site("0000000000000000"), "");
    }

    #[test]
    fn a_failed_add_leaves_nothing_behind() {
        let dir = Temp::new("failed");
        let subs = store(&dir);
        assert_eq!(subs.add("x", "", "http://example.local/a.ics", &|_| Ok(ICS.to_string())), Err(CalError::Address));
        assert_eq!(subs.add("x", "", "https://example.local/a.ics", &|_| Err(CalError::Status(404))), Err(CalError::Status(404)));
        assert!(subs.list().is_empty());
        assert!(!dir.0.join("keys").exists() || fs::read_dir(dir.0.join("keys")).unwrap().next().is_none());
    }

    #[test]
    fn a_failed_refresh_keeps_the_old_copy_and_notes_the_problem() {
        let dir = Temp::new("refresh");
        let subs = store(&dir);
        let sub = subs.add("Study", "", "https://example.local/a.ics", &|_| Ok(ICS.to_string())).unwrap();
        let newer = "BEGIN:VCALENDAR\r\nX-NEW:1\r\nEND:VCALENDAR\r\n";
        subs.refresh(&sub.id, &|_| Ok(newer.to_string())).unwrap();
        assert_eq!(subs.cached(&sub.id).as_deref(), Some(newer));
        assert_eq!(subs.refresh(&sub.id, &|_| Err(CalError::Status(404))), Err(CalError::Status(404)));
        assert_eq!(subs.cached(&sub.id).as_deref(), Some(newer));
        assert_eq!(subs.list()[0].error, "calendar-gone");
        subs.refresh(&sub.id, &|_| Ok(ICS.to_string())).unwrap();
        assert_eq!(subs.list()[0].error, "");
    }

    #[test]
    fn a_damaged_list_is_an_empty_one_and_ids_cannot_leave_the_folder() {
        let dir = Temp::new("damaged");
        let subs = store(&dir);
        fs::create_dir_all(dir.0.join("calendars")).unwrap();
        fs::write(dir.0.join("calendars").join(LIST_FILE), "{{{ not json").unwrap();
        assert!(subs.list().is_empty());
        assert!(subs.cached("../../etc/passwd").is_none());
        assert!(FileUrlStore::new(dir.0.join("keys")).load("../x").is_err());
    }

    #[test]
    fn the_number_of_subscriptions_is_limited() {
        let dir = Temp::new("limit");
        let subs = store(&dir);
        for n in 0..MAX_CALENDARS {
            subs.add(&format!("c{n}"), "", "https://example.local/a.ics", &|_| Ok(ICS.to_string())).unwrap();
        }
        assert_eq!(subs.add("one more", "", "https://example.local/a.ics", &|_| Ok(ICS.to_string())), Err(CalError::Limit));
    }

    fn read_ok(_: &str) -> Result<String, CalError> {
        Ok(ICS.to_string())
    }

    #[test]
    fn a_calendar_reaches_the_other_device_with_its_address_and_is_read_there_next() {
        let (a, b) = (Temp::new("sync-a"), Temp::new("sync-b"));
        let (one, two) = (store(&a), store(&b));
        let sub = one.add("Study", "blue", "https://example.local/secret-token/basic.ics", &read_ok).unwrap();
        let shared = decode_shared(&one.export().unwrap()).unwrap();
        let merged = two.merge(&shared).unwrap();
        assert_eq!((merged.added, merged.removed, merged.renamed), (1, 0, 0));
        let list = two.list();
        assert_eq!(list.len(), 1);
        assert_eq!((list[0].id.as_str(), list[0].name.as_str(), list[0].fetched), (sub.id.as_str(), "Study", 0));
        // The address is in the second device's own store and not in its list file.
        assert_eq!(two.urls.load(&sub.id).unwrap().as_deref(), Some("https://example.local/secret-token/basic.ics"));
        assert!(!fs::read_to_string(b.0.join("calendars").join(LIST_FILE)).unwrap().contains("secret-token"));
        // The same list again changes nothing.
        assert!(!two.merge(&shared).unwrap().any());
    }

    #[test]
    fn a_removal_travels_and_an_old_removal_does_not_remove_a_calendar_added_again() {
        let (a, b) = (Temp::new("gone-a"), Temp::new("gone-b"));
        let (one, two) = (store(&a), store(&b));
        let sub = one.add("Study", "", "https://example.local/a.ics", &read_ok).unwrap();
        two.merge(&decode_shared(&one.export().unwrap()).unwrap()).unwrap();
        two.remove(&sub.id).unwrap();
        let back = one.merge(&decode_shared(&two.export().unwrap()).unwrap()).unwrap();
        assert_eq!(back.removed, 1);
        assert!(one.list().is_empty() && one.urls.load(&sub.id).unwrap().is_none() && one.cached(&sub.id).is_none());
        // A removed calendar is not handed back by a device that still lists it.
        let stale = Shared { calendars: vec![(Subscription { changed: 1, fetched: 0, ..sub.clone() }, "https://example.local/a.ics".into())], gone: BTreeMap::new() };
        assert!(!two.merge(&stale).unwrap().any());
        assert!(two.list().is_empty());
        // One added again later (a newer change than the removal) stays.
        let again = Shared { calendars: vec![(Subscription { changed: now() + 100, fetched: 0, ..sub }, "https://example.local/a.ics".into())], gone: BTreeMap::new() };
        assert_eq!(two.merge(&again).unwrap().added, 1);
    }

    #[test]
    fn the_newer_name_wins() {
        let (a, b) = (Temp::new("name-a"), Temp::new("name-b"));
        let (one, two) = (store(&a), store(&b));
        let sub = one.add("Study", "", "https://example.local/a.ics", &read_ok).unwrap();
        two.merge(&decode_shared(&one.export().unwrap()).unwrap()).unwrap();
        let mut newer = decode_shared(&one.export().unwrap()).unwrap();
        newer.calendars[0].0.name = "Lectures".into();
        newer.calendars[0].0.changed += 10;
        assert_eq!(two.merge(&newer).unwrap().renamed, 1);
        assert_eq!(two.list()[0].name, "Lectures");
        let mut older = decode_shared(&one.export().unwrap()).unwrap();
        older.calendars[0].0.name = "Old".into();
        assert!(!two.merge(&older).unwrap().any(), "an older name does not win");
        assert_eq!(sub.id, two.list()[0].id);
    }

    #[test]
    fn what_arrives_from_another_device_is_checked() {
        let good = r#"{"calendars":[{"id":"0123456789abcdef","name":"A","colour":"blue","changed":5,"address":"https://example.local/a.ics"}],"gone":{}}"#;
        assert!(decode_shared(good.as_bytes()).is_some());
        for bad in [
            r#"{"calendars":[{"id":"../../etc","name":"A","address":"https://example.local/a.ics"}],"gone":{}}"#,
            r#"{"calendars":[{"id":"0123456789abcdef","name":"A","address":"http://example.local/a.ics"}],"gone":{}}"#,
            r#"{"calendars":[{"id":"0123456789abcdef","name":"A","address":"https://user:pw@example.local/a.ics"}],"gone":{}}"#,
            r#"{"calendars":"x","gone":{}}"#,
            "not json",
        ] {
            assert!(decode_shared(bad.as_bytes()).is_none(), "{bad}");
        }
        assert!(decode_shared(&vec![b' '; MAX_SHARED + 1]).is_none());
        // More than the limit is cut to the limit, never beyond it.
        let many: Vec<String> = (0..30).map(|n| format!(r#"{{"id":"{n:016x}","name":"c","address":"https://example.local/a.ics"}}"#)).collect();
        let text = format!(r#"{{"calendars":[{}],"gone":{{}}}}"#, many.join(","));
        let dir = Temp::new("many");
        let merged = store(&dir).merge(&decode_shared(text.as_bytes()).unwrap()).unwrap();
        assert_eq!(merged.added, MAX_CALENDARS);
    }

    #[test]
    fn removals_are_remembered_only_up_to_a_limit() {
        let dir = Temp::new("gonecap");
        let subs = store(&dir);
        let gone: BTreeMap<String, u64> = (0..300u64).map(|n| (format!("{n:016x}"), now() - n)).collect();
        subs.save_gone(&gone).unwrap();
        assert_eq!(subs.load_gone().len(), MAX_GONE);
        let old: BTreeMap<String, u64> = [("00000000000000aa".to_string(), 1)].into();
        subs.save_gone(&old).unwrap();
        assert!(subs.load_gone().is_empty(), "very old removals are dropped");
    }
}
