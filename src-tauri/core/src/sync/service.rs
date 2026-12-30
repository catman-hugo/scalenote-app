//! The part of a device that listens for other devices and keeps the list of paired ones.
//!
//! The rules, all in one place so they can be tested together:
//! - The device listens on the network ONLY while sync is switched on AND (a device is paired OR
//!   the "Pair a device" screen is open). Otherwise it is silent: no open port at all.
//! - A device that is not paired can do exactly one thing: pair, with the open code. Anything
//!   else it sends is refused and the connection is closed.
//! - A paired device (its key is in the trust list) can ask "are you there"; real sync requests
//!   come in 0.5.3.
//! - Nothing happens without a trace: every pairing, refusal and removal is added to a list of
//!   recent events that the Sync tab shows.
//! - Limits: 8 connections at a time, 10 seconds for every read and write, small messages only.
//! - Since 0.6.4 a device that is not paired may also send one invitation to a share, or the
//!   answer to one (service/sharing.rs, invite.rs); and a device whose person has a name listens
//!   for those even with nothing paired.

mod joining;
mod sharing;
pub use joining::{JoinRequest, JoinState, Server};
pub use sharing::ShareResult;

use super::channel::Channel;
use super::device::clean_name;
use super::discovery::{self, Announcer, Route};
use super::engine::{self, Outcome, Pair, Preview, Progress, Report};
use super::exchange::{self, is_sync_kind, KIND_NO};
use super::identity::{fingerprint, Identity, KEY_LEN};
use super::pairing::{self, clean_code, CodeBook, KIND_REFUSED, KIND_START};
use super::folders::FolderBook;
use super::account::Account;
use super::manifest::Manifest;
use super::networks;
use super::reader;
use super::tailscale::{self, AddressBook};
use super::trust::{Peer, TrustList};
use super::{hex, Result, SyncError};
use crate::logger::format_utc;
use std::collections::{HashMap, HashSet};
use std::io;
use std::net::{IpAddr, Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// The first port tried; if it is taken the next ones are tried (a handful).
pub const DEFAULT_PORT: u16 = 47821;
const PORT_TRIES: u16 = 10;
const MAX_CONNECTIONS: usize = 8;
const IO_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_EVENTS: usize = 50;
/// A sync of a big vault can keep the other side busy (making its list) for a while.
const SYNC_TIMEOUT: Duration = Duration::from_secs(120);
/// How long a share sync listens for the other people's devices on the network.
const SHARE_LOOK: Duration = Duration::from_millis(1500);
/// With nothing changed here, a paired device is still synced again after this long, so a change
/// made on the other device arrives within about half a minute even when that device cannot
/// start a sync itself (asked for in 0.6.1; it was five minutes). A sync that finds nothing costs
/// two file lists over the local network.
const RESYNC_AFTER: Duration = Duration::from_secs(30);
/// How long Sync now and Compare wait for a sync that is running (an automatic one, or one
/// another device started here). With three or more devices syncing every half minute, one is
/// running often; failing at once made the button say "busy" nearly every time (0.6.8).
const MANUAL_WAIT: Duration = Duration::from_secs(60);
/// How long a sync another device starts here waits for the one that is running. Short: the
/// other device is waiting on its side, and if both devices start a sync with each other at
/// the same moment each waits for the other, until this runs out and one says busy.
const SERVE_WAIT: Duration = Duration::from_secs(5);
const TRUST_FILE: &str = "sync-peers.txt";
/// Which notes folder each paired device belongs to (folders.rs). Never synced.
const FOLDERS_FILE: &str = "sync-folders.txt";
/// The Tailscale address each paired device last told this one (tailscale.rs). Never synced.
const TAILSCALE_FILE: &str = "sync-tailscale.txt";
/// This person's name and account id for sharing (account.rs).
const ACCOUNT_FILE: &str = "account.txt";
/// How long to wait for a device at its Tailscale address. Short, because the automatic round
/// tries it every few seconds while the device may simply be off.
const TAILSCALE_CONNECT: Duration = Duration::from_secs(3);

/// Questions a paired device can ask (more are added with the sync itself in 0.5.3).
const KIND_PING: u8 = 0x20;
const KIND_PONG: u8 = 0x21;
/// "Which version of the app are you?" A paired device asks it after a sync and answers with its own, so
/// the device list can show who runs an old version. An older app answers "no", which is read as unknown.
const KIND_HELLO: u8 = 0x22;
const KIND_HELLO_ACK: u8 = 0x23;
/// The version of this build, sent to paired devices. Core and app are always given the same number.
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EventKind {
    Paired,
    /// A device that is not paired tried to do something other than pair, or used a wrong code.
    Refused,
    Removed,
    /// A sync finished (either side started it); `changed` is how many files changed.
    Synced,
    /// A sync did not finish.
    SyncFailed,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Event {
    /// UTC time, `2026-11-14T12:00:00Z`.
    pub when: String,
    pub kind: EventKind,
    /// The paired or removed device's name (empty for a refusal).
    pub name: String,
    /// For `Synced`: how many files changed on either side. 0 for the other kinds.
    pub changed: usize,
}

struct State {
    trust: TrustList,
    codes: CodeBook,
    /// The QR code for pairing a reader (a 3DS), while it is shown (reader.rs).
    reader_offer: Option<reader::ReaderOffer>,
    pairing_open: bool,
    enabled: bool,
    name: String,
    events: Vec<Event>,
    /// The vault that sync works on (the folder the app has open), if any.
    vault: Option<PathBuf>,
    paused: bool,
    /// Devices this one may sync with only while the phone or computer is on Wi-Fi (or a wired
    /// network). Kept for this run; the interface sends it again at start.
    wifi_only: HashSet<[u8; KEY_LEN]>,
    /// Whether the connection is Wi-Fi or wired right now. Where the system cannot tell, this
    /// stays true, so nothing is ever blocked by a guess.
    on_wifi: bool,
    /// What this device knows about each paired device since the app started.
    live: HashMap<[u8; KEY_LEN], Live>,
    syncing: Option<SyncingView>,
    /// The notes folder each paired device belongs to (folders.rs).
    folders: FolderBook,
    /// Where each paired device can be reached over Tailscale (tailscale.rs).
    tailscale: AddressBook,
    account: Account,
    /// People heard nearby by `people_nearby`, by account, to send an invitation to.
    heard: HashMap<[u8; super::account::ID_LEN], discovery::Person>,
    /// Where each invitation came from (`ip:port`), to send the answer to.
    invited_from: HashMap<[u8; super::account::ID_LEN], String>,
    /// Where other people's devices were last reached for a share sync, by device key.
    share_addresses: HashMap<[u8; KEY_LEN], String>,
    /// When each share was last synced and how its files looked then (sharing.rs, `share_tick`).
    share_live: HashMap<[u8; super::account::ID_LEN], sharing::ShareLive>,
    /// The page open in the app now, so the share it is in is synced more often.
    open_page: Option<String>,
    /// Invitations and answers from devices that are not paired, per minute.
    limiter: super::invite::Limiter,
    /// Devices asking to join, on a home server (joining.rs).
    joining: joining::Joining,
}

#[derive(Default)]
struct Live {
    /// Where it was last reached or heard.
    address: Option<String>,
    last_sync: String,
    last_changed: usize,
    /// The app version the device told us, if it did.
    version: String,
    /// Whether it knows the list of shares (it said `shares=1` in its greeting, 0.6.4 and later).
    shares: bool,
    /// Whether it keeps the list of what both have when this device starts the sync (it said
    /// `base=1` in its greeting, 0.6.9 and later; engine.rs, `Pair::base`).
    base: bool,
    /// Whether it is a home server that lets this device answer others who want to join.
    takes_joiners: bool,
    /// The vault's change signature right after the last sync, and when that was.
    synced_signature: Option<u64>,
    synced_at: Option<Instant>,
}

/// A sync that is running right now, for the status line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SyncingView {
    pub name: String,
    pub done: usize,
    pub total: usize,
}

/// What one automatic round did with one device.
pub struct AutoResult {
    pub name: String,
    /// The report, or the short code of what went wrong.
    pub outcome: std::result::Result<Report, &'static str>,
}

struct Shared {
    /// Where to listen: normally every network interface and the default port; tests use the
    /// loopback address and a free port so they never open anything on the real network.
    bind_ip: &'static str,
    first_port: u16,
    /// Use exactly `first_port` and never the next ones. The home server needs this: each vault
    /// has its own port, and a vault must never quietly end up on its neighbour's.
    strict_port: bool,
    identity: Identity,
    trust_path: PathBuf,
    folders_path: PathBuf,
    tailscale_path: PathBuf,
    account_path: PathBuf,
    /// The folder of the trust list, where each reader's choices are kept too (reader.rs).
    dir: PathBuf,
    /// The port this device listens on now (0 while it does not), for the greeting.
    port: std::sync::atomic::AtomicU16,
    /// Where discovery notes go and are listened for (loopback only in tests).
    route: Mutex<Route>,
    state: Mutex<State>,
    connections: AtomicUsize,
    /// Held for the whole of a sync (either direction), so two syncs never write the same vault.
    session: Mutex<()>,
    /// Held while the list of shares is read, changed and saved, so two changes never undo each other.
    shares: Mutex<()>,
    /// Held while a server decides whether a device is its first one (joining.rs).
    first_device: Mutex<()>,
    /// The server this device asked to join and is waiting for.
    asked: Mutex<Option<joining::Asked>>,
    /// Gives the list of internet calendars to this person's other devices (calsync.rs). Set by
    /// the app; empty in a service that has none.
    calendars: Mutex<Option<Arc<dyn super::calsync::CalendarShare>>>,
}

struct Listener {
    stop: Arc<AtomicBool>,
    handle: JoinHandle<()>,
    port: u16,
}

pub struct Service {
    shared: Arc<Shared>,
    listener: Mutex<Option<Listener>>,
    /// Shouts "I am here" while a pairing code is showing, and only then.
    announcer: Mutex<Option<Announcer>>,
}

/// A device heard on the network.
#[derive(Clone, Debug)]
pub struct Nearby {
    pub name: String,
    /// `ip:port`, ready for `join`.
    pub address: String,
    /// Already in the trust list.
    pub paired: bool,
}

/// What the Sync tab shows.
#[derive(Clone, Debug)]
pub struct Status {
    pub enabled: bool,
    /// Whether the QR code for pairing a 3DS is open.
    pub reader_pairing: bool,
    pub listening_port: Option<u16>,
    pub fingerprint: String,
    pub paused: bool,
    pub on_wifi: bool,
    pub syncing: Option<SyncingView>,
    pub peers: Vec<PeerView>,
    /// Seconds the open code is still good for, or `None` when no code is open.
    pub pairing_seconds_left: Option<u64>,
    pub events: Vec<Event>,
    /// This device's Tailscale address, to type on another device ("" when Tailscale is off).
    /// The port is only added when it is not the usual one.
    pub tailscale: String,
}

#[derive(Clone, Debug)]
pub struct PeerView {
    /// The key as hex; it identifies the device in `remove_peer`.
    pub id: String,
    /// A device that only reads, such as the 3DS (reader.rs): it syncs by itself, and what it
    /// gets is chosen here.
    pub reader: bool,
    pub name: String,
    pub fingerprint: String,
    pub added: String,
    /// When this device last synced with it, in UTC. After a restart it is read from the saved list of
    /// the vault, so it is not lost ("" if never).
    pub last_sync: String,
    pub last_changed: usize,
    /// The app version the device reported at the last sync ("" if it never did, for example an older app).
    pub version: String,
    /// The device's version is known and is older than this device's.
    pub older: bool,
    /// There is a saved list for it in the open vault, so the next sync is not a first one.
    pub has_history: bool,
    /// Syncs with this device only on Wi-Fi.
    pub wifi_only: bool,
    /// Where it can be reached over Tailscale, as it last said ("" if never).
    pub tailscale: String,
    /// The notes folder on this device it belongs to ("" when not tied yet).
    pub folder: String,
    /// It belongs to a folder other than the one open now, so it does not sync until that one is open.
    pub other_folder: bool,
}

/// The real network route, unless the service is bound to loopback (tests), where nothing may
/// leave the computer: a route that sends nowhere.
fn initial_route(bind_ip: &str) -> Route {
    if bind_ip == "0.0.0.0" {
        Route::network()
    } else {
        Route { listen: SocketAddr::from(([127, 0, 0, 1], 0)), join_group: false, send_to: Vec::new(), interval: Duration::from_secs(1) }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // A panic in another thread must not lock the app out of its own settings.
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn now_utc() -> String {
    format_utc(SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()))
}

fn today() -> String {
    now_utc().chars().take(10).collect()
}

fn record(state: &mut State, kind: EventKind, name: &str) {
    record_changed(state, kind, name, 0);
}

fn record_changed(state: &mut State, kind: EventKind, name: &str, changed: usize) {
    // A check every half minute that finds nothing would fill the list with "nothing changed"
    // lines; the last such line for the same device only gets the new time.
    if let Some(last) = state.events.last_mut() {
        if kind == EventKind::Synced && changed == 0 && last.changed == 0 && last.kind == kind && last.name == name {
            last.when = now_utc();
            return;
        }
    }
    state.events.push(Event { when: now_utc(), kind, name: name.to_string(), changed });
    let extra = state.events.len().saturating_sub(MAX_EVENTS);
    state.events.drain(..extra);
}

/// Whether a device should be listening at all: sync on, and someone to talk to or a pairing
/// in progress.
/// The paired devices saved in a service's folder, without starting one (name and day).
pub fn read_paired(dir: &Path) -> Result<Vec<(String, String)>> {
    Ok(TrustList::load(&dir.join(TRUST_FILE))?.peers().iter().map(|p| (p.name.clone(), p.added.clone())).collect())
}

pub fn should_listen(enabled: bool, paired: usize, pairing_open: bool) -> bool {
    enabled && (paired > 0 || pairing_open)
}

impl Service {
    /// `dir` is the app's own folder (outside any vault); the trust list lives there.
    pub fn new(dir: &Path, identity: Identity, name: &str, enabled: bool) -> Result<Service> {
        Service::with_bind(dir, identity, name, enabled, "0.0.0.0", DEFAULT_PORT)
    }

    /// Like `new`, but on exactly this port (the home server gives each vault its own).
    pub fn on_port(dir: &Path, identity: Identity, name: &str, enabled: bool, port: u16) -> Result<Service> {
        Service::build(dir, identity, name, enabled, "0.0.0.0", port, true)
    }

    pub(crate) fn with_bind(dir: &Path, identity: Identity, name: &str, enabled: bool, bind_ip: &'static str, first_port: u16) -> Result<Service> {
        Service::build(dir, identity, name, enabled, bind_ip, first_port, false)
    }

    fn build(dir: &Path, identity: Identity, name: &str, enabled: bool, bind_ip: &'static str, first_port: u16, strict_port: bool) -> Result<Service> {
        let trust_path = dir.join(TRUST_FILE);
        let trust = TrustList::load(&trust_path)?;
        let folders_path = dir.join(FOLDERS_FILE);
        let folders = FolderBook::load(&folders_path);
        let tailscale_path = dir.join(TAILSCALE_FILE);
        let tailscale = AddressBook::load(&tailscale_path);
        let account_path = dir.join(ACCOUNT_FILE);
        let account = Account::load(&account_path);
        let state = State { trust, codes: CodeBook::default(), reader_offer: None, pairing_open: false, enabled, name: clean_name(name), events: Vec::new(), vault: None, paused: false, wifi_only: HashSet::new(), on_wifi: true, live: HashMap::new(), syncing: None, folders, tailscale, account, heard: HashMap::new(), invited_from: HashMap::new(), share_addresses: HashMap::new(), share_live: HashMap::new(), open_page: None, limiter: super::invite::Limiter::default(), joining: joining::Joining::default() };
        let service = Service { shared: Arc::new(Shared { bind_ip, first_port, strict_port, identity, trust_path, folders_path, tailscale_path, account_path, dir: dir.to_path_buf(), port: std::sync::atomic::AtomicU16::new(0), route: Mutex::new(initial_route(bind_ip)), state: Mutex::new(state), connections: AtomicUsize::new(0), session: Mutex::new(()), shares: Mutex::new(()), first_device: Mutex::new(()), asked: Mutex::new(None), calendars: Mutex::new(None) }), listener: Mutex::new(None), announcer: Mutex::new(None) };
        service.refresh()?;
        Ok(service)
    }

    /// Starts or stops listening to match the rules. Call after anything that changes them.
    pub fn refresh(&self) -> Result<()> {
        let want = may_listen(&self.shared);
        let mut listener = lock(&self.listener);
        // A listener that ended by itself is forgotten here so it can be started again.
        if listener.as_ref().is_some_and(|l| l.handle.is_finished()) {
            if let Some(ended) = listener.take() {
                let _ = ended.handle.join();
            }
        }
        match (want, listener.is_some()) {
            (true, false) => *listener = Some(self.spawn_listener()?),
            (false, true) => {
                if let Some(running) = listener.take() {
                    running.stop.store(true, Ordering::SeqCst);
                    let _ = running.handle.join();
                }
            }
            _ => {}
        }
        let port = listener.as_ref().map(|l| l.port);
        drop(listener);
        self.refresh_announcer(port);
        Ok(())
    }

    /// The announcement runs exactly while a pairing code is showing on a listening device.
    fn refresh_announcer(&self, port: Option<u16>) {
        let mut announcer = lock(&self.announcer);
        if announcer.as_ref().is_some_and(|a| a.is_finished()) {
            announcer.take();
        }
        let showing = announcing(&self.shared);
        match (showing.then_some(port).flatten(), announcer.is_some()) {
            (Some(port), false) => {
                let (route, key, name) = (lock(&self.shared.route).clone(), *self.shared.identity.public(), lock(&self.shared.state).name.clone());
                let shared = self.shared.clone();
                let keep = move || announcing(&shared);
                // With "findable" on, a second note says who this device belongs to (0.6.4).
                let people = self.shared.clone();
                let extra = move || {
                    let account = lock(&people.state).account.clone();
                    match (account.findable, account.id) {
                        (true, Some(id)) if account.is_set() => Some(discovery::encode_person(&id, &account.name, &key, port)),
                        _ => None,
                    }
                };
                // Not being able to announce is not fatal: the address can still be typed.
                *announcer = Announcer::start_with(route, key, name, port, keep, extra).ok();
            }
            (None, true) => {
                announcer.take();
            }
            _ => {}
        }
    }

    /// Listens for a few seconds for devices that are showing a pairing code. Only when sync is
    /// on. The device's own announcements are left out.
    pub fn find_nearby(&self, wait: Duration) -> Result<Vec<Nearby>> {
        if !lock(&self.shared.state).enabled {
            return Err(SyncError::Refused("sync is off"));
        }
        let route = lock(&self.shared.route).clone();
        let heard = discovery::find(&route, wait, self.shared.identity.public())?;
        let state = lock(&self.shared.state);
        Ok(heard.into_iter().map(|d| Nearby { paired: state.trust.contains(&d.key), name: d.name, address: d.address }).collect())
    }

    /// For tests: discovery on loopback only, with quick notes.
    #[cfg(test)]
    pub(crate) fn set_route(&self, route: Route) {
        *lock(&self.shared.route) = route;
    }

    fn spawn_listener(&self) -> Result<Listener> {
        let mut bound = None;
        // Port 0 means "any free port" (tests); otherwise the default port and the next few.
        let tries = if self.shared.first_port == 0 || self.shared.strict_port { 1 } else { PORT_TRIES };
        for offset in 0..tries {
            if let Ok(socket) = TcpListener::bind((self.shared.bind_ip, self.shared.first_port + offset)) {
                bound = Some(socket);
                break;
            }
        }
        let socket = bound.ok_or_else(|| SyncError::Io(io::Error::new(io::ErrorKind::AddrInUse, "no free port")))?;
        self.start_on(socket)
    }

    fn start_on(&self, socket: TcpListener) -> Result<Listener> {
        socket.set_nonblocking(true)?;
        let port = socket.local_addr()?.port();
        self.shared.port.store(port, Ordering::Relaxed);
        let stop = Arc::new(AtomicBool::new(false));
        let shared = self.shared.clone();
        let flag = stop.clone();
        let handle = thread::spawn(move || {
            // The loop also ends by itself when the rules no longer allow listening (for
            // example when the code has run out), which closes the port without anyone asking.
            while !flag.load(Ordering::SeqCst) && may_listen(&shared) {
                match socket.accept() {
                    Ok((stream, _)) => {
                        if shared.connections.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
                            let _ = stream.shutdown(Shutdown::Both);
                            continue;
                        }
                        shared.connections.fetch_add(1, Ordering::SeqCst);
                        let shared = shared.clone();
                        thread::spawn(move || {
                            let _ = handle_connection(&shared, stream);
                            shared.connections.fetch_sub(1, Ordering::SeqCst);
                        });
                    }
                    Err(error) if error.kind() == io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(40)),
                    Err(_) => thread::sleep(Duration::from_millis(200)),
                }
            }
        });
        Ok(Listener { stop, handle, port })
    }

    pub fn set_enabled(&self, enabled: bool) -> Result<()> {
        {
            let mut state = lock(&self.shared.state);
            state.enabled = enabled;
            if !enabled {
                state.pairing_open = false;
                state.codes.close();
            }
        }
        self.refresh()
    }

    /// For tests: a code that runs out quickly.
    /// Where a paired device can be reached, as discovery would find it (tests on loopback).
    #[cfg(test)]
    pub(crate) fn set_address_for_test(&self, id: &str, address: &str) {
        if let Some(key) = hex::decode::<KEY_LEN>(id) {
            lock(&self.shared.state).live.entry(key).or_default().address = Some(address.to_string());
        }
    }

    #[cfg(test)]
    pub(crate) fn set_code_lifetime(&self, lifetime: Duration) {
        lock(&self.shared.state).codes.set_lifetime(lifetime);
    }

    /// For tests: the private key as hex, to check that it never lands in a file.
    #[cfg(test)]
    pub(crate) fn private_key_hex(&self) -> String {
        hex::encode(self.shared.identity.private())
    }

    /// For tests: this device's identity, to speak the protocol by hand as a paired device.
    #[cfg(test)]
    pub(crate) fn identity_for_tests(&self) -> &Identity {
        &self.shared.identity
    }

    pub fn set_name(&self, name: &str) {
        lock(&self.shared.state).name = clean_name(name);
    }

    /// Opens the pairing screen: makes a code to show and starts listening if it was not.
    pub fn start_pairing(&self) -> Result<String> {
        let code = {
            let mut state = lock(&self.shared.state);
            if !state.enabled {
                return Err(SyncError::Refused("sync is off"));
            }
            state.pairing_open = true;
            state.codes.open(Instant::now())?
        };
        self.refresh()?;
        Ok(code)
    }

    /// Shows a QR code for pairing a reader such as the 3DS (reader.rs): returns the code's text.
    /// The address is this device's main one on the local network; the port is the one it
    /// listens on, so listening starts first.
    pub fn start_reader_pairing(&self) -> Result<String> {
        let mut secret = [0u8; KEY_LEN];
        getrandom::fill(&mut secret).map_err(|_| SyncError::Damaged("no random numbers available"))?;
        {
            let mut state = lock(&self.shared.state);
            if !state.enabled {
                return Err(SyncError::Refused("sync is off"));
            }
            state.reader_offer = Some(reader::ReaderOffer::new(secret, Instant::now()));
        }
        self.refresh()?;
        let port = self.shared.port.load(Ordering::Relaxed);
        // Tests listen on loopback only, so the code must lead there too.
        let address = if self.shared.bind_ip == "127.0.0.1" { Some(self.shared.bind_ip.to_string()) } else { local_address_hint() };
        let address = address.ok_or(SyncError::Refused("no network"))?;
        if port == 0 {
            return Err(SyncError::Refused("not listening"));
        }
        Ok(reader::qr_text(&address, port, self.shared.identity.public(), &secret))
    }

    /// Closes the QR code; its secret stops working at once.
    pub fn stop_reader_pairing(&self) -> Result<()> {
        lock(&self.shared.state).reader_offer = None;
        self.refresh()
    }

    /// Whether the QR code is still open (it closes after a pairing, a few tries or five minutes).
    pub fn reader_pairing_open(&self) -> bool {
        lock(&self.shared.state).reader_offer.as_ref().is_some_and(|o| o.is_open(Instant::now()))
    }

    /// The folders and pages chosen for a reader, as `(path, chosen)` pairs to show.
    pub fn reader_choices(&self, id: &str) -> Result<Vec<String>> {
        let public = self.reader_key(id)?;
        Ok(reader::load_choices(&self.shared.dir, &public).choices.into_keys().collect())
    }

    /// Chooses a folder or page for a reader, or leaves it out again.
    pub fn choose_for_reader(&self, id: &str, path: &str, chosen: bool) -> Result<Vec<String>> {
        let public = self.reader_key(id)?;
        Ok(reader::choose(&self.shared.dir, &public, path, chosen)?.choices.into_keys().collect())
    }

    fn reader_key(&self, id: &str) -> Result<[u8; KEY_LEN]> {
        let public = hex::decode::<KEY_LEN>(id).ok_or(SyncError::Refused("unknown device"))?;
        if !lock(&self.shared.state).trust.contains(&public) || !reader::is_reader(&self.shared.dir, &public) {
            return Err(SyncError::Refused("not a reader"));
        }
        Ok(public)
    }

    /// Closes the pairing screen; the code stops working at once.
    pub fn stop_pairing(&self) -> Result<()> {
        {
            let mut state = lock(&self.shared.state);
            state.pairing_open = false;
            state.codes.close();
        }
        self.refresh()
    }

    /// The other direction: this device types the code and goes to the other device's address
    /// (`host:port`; the port may be left out). Blocks until it is done or fails (at most about
    /// 30 seconds).
    pub fn join(&self, address: &str, typed_code: &str) -> Result<Peer> {
        let code = clean_code(typed_code).ok_or(SyncError::Refused("the code is not 8 digits"))?;
        let name = lock(&self.shared.state).name.clone();
        let stream = connect_to(address)?;
        let mut channel = Channel::connect(stream, &self.shared.identity)?;
        let peer = pairing::join(&mut channel, &code, &name, &today())?;
        self.trust(peer.clone())?;
        // Remember where it was reached, so the first sync does not have to look for it.
        if let Ok(target) = stream_address(address) {
            lock(&self.shared.state).live.entry(peer.public).or_default().address = Some(target);
        }
        Ok(peer)
    }

    fn trust(&self, peer: Peer) -> Result<()> {
        trust_peer(&self.shared, peer)?;
        self.refresh()
    }

    pub fn remove_peer(&self, id: &str) -> Result<bool> {
        let key = hex::decode::<KEY_LEN>(id).ok_or(SyncError::Refused("not a device id"))?;
        let removed = {
            let mut state = lock(&self.shared.state);
            let name = state.trust.peers().iter().find(|p| p.public == key).map(|p| p.name.clone());
            if state.trust.remove(&key) {
                state.trust.save(&self.shared.trust_path)?;
                state.live.remove(&key);
                if let Some(root) = &state.vault {
                    engine::forget_base(root, &key);
                }
                if state.folders.untie(&key) {
                    let _ = state.folders.save(&self.shared.folders_path);
                }
                if state.tailscale.forget(&key) {
                    let _ = state.tailscale.save(&self.shared.tailscale_path);
                }
                reader::remove_reader(&self.shared.dir, &key);
                record(&mut state, EventKind::Removed, name.as_deref().unwrap_or(""));
                true
            } else {
                false
            }
        };
        self.refresh()?;
        Ok(removed)
    }

    /// Ties a paired device to the folder open now, instead of the one it had. Its next sync
    /// here is a first one (it shows what it would change and waits for a yes), unless this
    /// folder already has a sync history with it.
    pub fn tie_to_open_folder(&self, id: &str) -> Result<()> {
        let key = hex::decode::<KEY_LEN>(id).ok_or(SyncError::Refused("not a device id"))?;
        let mut state = lock(&self.shared.state);
        if !state.trust.contains(&key) {
            return Err(SyncError::Refused("not a paired device"));
        }
        let root = state.vault.clone().ok_or(SyncError::Refused("no vault is open"))?;
        let mut updated = state.folders.clone();
        if !updated.tie(key, &root) {
            return Err(SyncError::Refused("paired with another folder"));
        }
        updated.save(&self.shared.folders_path)?;
        state.folders = updated;
        Ok(())
    }

    /// Lets this device answer when another of this person's devices asks for its internet calendars.
    pub fn set_calendar_share(&self, share: Arc<dyn super::calsync::CalendarShare>) {
        *lock(&self.shared.calendars) = Some(share);
    }

    /// Asks the paired devices that can be reached now for their internet calendars. Returns the
    /// answers as they came, unread (calsub.rs reads and checks them); a device that cannot be
    /// reached or is too old to answer is skipped. No vault is needed: calendars belong to the device.
    pub fn calendars_elsewhere(&self) -> Result<Vec<Vec<u8>>> {
        let peers: Vec<Peer> = {
            let state = lock(&self.shared.state);
            if !state.enabled || state.paused {
                return Err(SyncError::Refused("not available offline"));
            }
            state.trust.peers().to_vec()
        };
        let mut answers = Vec::new();
        for peer in peers {
            let Ok(mut channel) = self.reach(&peer) else { continue };
            let asked = (|| -> Result<Option<Vec<u8>>> {
                channel.stream().set_read_timeout(Some(Duration::from_secs(8)))?;
                channel.send(&super::calsync::encode_request())?;
                let answer = channel.recv()?;
                Ok(super::calsync::decode_list(&answer).map(<[u8]>::to_vec))
            })();
            if let Ok(Some(list)) = asked {
                answers.push(list);
            }
        }
        if answers.is_empty() {
            return Err(SyncError::Refused("not available offline"));
        }
        Ok(answers)
    }

    /// The vault that sync works on: the folder the app has open. `None` when there is none.
    pub fn set_vault(&self, root: Option<PathBuf>) {
        lock(&self.shared.state).vault = root;
    }

    /// Pauses or resumes sync. While paused this device neither starts a sync nor answers one,
    /// and stops announcing itself. Pairing still works. It is not saved: closing the app ends it.
    pub fn set_paused(&self, paused: bool) -> Result<()> {
        lock(&self.shared.state).paused = paused;
        self.refresh()
    }

    /// Changes the name shown for a paired device (only on this device; the other one keeps
    /// calling itself what it likes).
    /// Limits syncing with one paired device to Wi-Fi (or a wired network).
    pub fn set_wifi_only(&self, id: &str, only: bool) -> Result<()> {
        let key = hex::decode::<KEY_LEN>(id).ok_or(SyncError::Refused("not a device id"))?;
        let mut state = lock(&self.shared.state);
        if !state.trust.peers().iter().any(|p| p.public == key) {
            return Err(SyncError::Refused("not a paired device"));
        }
        if only {
            state.wifi_only.insert(key);
        } else {
            state.wifi_only.remove(&key);
        }
        Ok(())
    }

    /// Tells the service what kind of network the system is on. Only the interface can ask the
    /// system, so it reports here; devices set to Wi-Fi only are left alone while this is false.
    pub fn set_on_wifi(&self, on_wifi: bool) {
        lock(&self.shared.state).on_wifi = on_wifi;
    }

    pub fn rename_peer(&self, id: &str, name: &str) -> Result<()> {
        let key = hex::decode::<KEY_LEN>(id).ok_or(SyncError::Refused("not a device id"))?;
        let mut state = lock(&self.shared.state);
        let added = state.trust.peers().iter().find(|p| p.public == key).map(|p| p.added.clone()).ok_or(SyncError::Refused("not a paired device"))?;
        let mut updated = state.trust.clone();
        updated.add(name, key, &added)?;
        updated.save(&self.shared.trust_path)?;
        state.trust = updated;
        Ok(())
    }

    /// Everything a sync with one paired device needs, or the reason it cannot start.
    fn prepare(&self, id: &str) -> Result<(Peer, PathBuf, String)> {
        let key = hex::decode::<KEY_LEN>(id).ok_or(SyncError::Refused("not a device id"))?;
        let state = lock(&self.shared.state);
        if !state.enabled {
            return Err(SyncError::Refused("sync is off"));
        }
        if state.paused {
            return Err(SyncError::Refused("sync is paused"));
        }
        let peer = state.trust.peers().iter().find(|p| p.public == key).cloned().ok_or(SyncError::Refused("not a paired device"))?;
        if reader::is_reader(&self.shared.dir, &key) {
            // A 3DS does not listen: it starts each sync itself.
            return Err(SyncError::Refused("a reader syncs by itself"));
        }
        let root = state.vault.clone().ok_or(SyncError::Refused("no vault is open"))?;
        if !state.folders.allows(&peer.public, &root) {
            return Err(SyncError::Refused("paired with another folder"));
        }
        Ok((peer, root, state.name.clone()))
    }

    /// Opens the encrypted connection to a paired device: the address it was last seen at, and
    /// if that fails a short look at the network for its announcement. Checks that the device
    /// that answers really holds the key of the paired device.
    fn reach(&self, peer: &Peer) -> Result<Channel<TcpStream>> {
        let known = lock(&self.shared.state).live.get(&peer.public).and_then(|l| l.address.clone());
        if let Some(address) = known.filter(|a| !self.wifi_blocks(peer, a)) {
            if let Ok(channel) = self.open(&address, peer) {
                return Ok(channel);
            }
        }
        let route = lock(&self.shared.route).clone();
        let heard = discovery::find(&route, Duration::from_millis(3500), self.shared.identity.public())?;
        match heard.into_iter().find(|d| d.key == peer.public) {
            Some(found) if self.wifi_blocks(peer, &found.address) => Err(SyncError::Refused("only on Wi-Fi")),
            Some(found) => self.open(&found.address, peer),
            // Not on this network (school and public networks keep devices apart): try Tailscale.
            None => match self.tailscale_address(peer) {
                Some(address) if !self.wifi_blocks(peer, &address) => self.open(&address, peer),
                _ if self.wifi_blocks(peer, "") => Err(SyncError::Refused("only on Wi-Fi")),
                _ => Err(SyncError::Refused("device not found")),
            },
        }
    }

    /// "Wi-Fi only" is there to keep sync off mobile data. A device reached on a local network
    /// this device is on (home Wi-Fi, a hotspot, a cable; networks.rs) is never reached over
    /// mobile data, so it is allowed too, also on a phone that makes the hotspot itself and is
    /// therefore not "on Wi-Fi". Everything else waits for Wi-Fi.
    fn wifi_blocks(&self, peer: &Peer, address: &str) -> bool {
        let blocked = {
            let state = lock(&self.shared.state);
            state.wifi_only.contains(&peer.public) && !state.on_wifi
        };
        blocked && !networks::is_nearby(&networks::local_networks(), address)
    }

    /// The kept Tailscale address of a paired device, as `ip:port`, when this device is on
    /// Tailscale too (otherwise it cannot be reached there).
    fn tailscale_address(&self, peer: &Peer) -> Option<String> {
        tailscale::own_address()?;
        lock(&self.shared.state).tailscale.address_of(&peer.public).map(|address| address.to_string())
    }

    /// Keeps the Tailscale address a paired device sent in its greeting.
    fn keep_tailscale(shared: &Shared, key: [u8; KEY_LEN], address: Option<std::net::SocketAddrV4>) {
        let Some(address) = address else { return };
        let mut state = lock(&shared.state);
        if state.trust.contains(&key) && state.tailscale.set(key, address) {
            let _ = state.tailscale.save(&shared.tailscale_path);
        }
    }

    fn open(&self, address: &str, peer: &Peer) -> Result<Channel<TcpStream>> {
        let stream = connect_to(address)?;
        let channel = Channel::connect(stream, &self.shared.identity)?;
        if channel.remote() != &peer.public {
            return Err(SyncError::Refused("not the paired device"));
        }
        channel.stream().set_read_timeout(Some(SYNC_TIMEOUT))?;
        channel.stream().set_write_timeout(Some(SYNC_TIMEOUT))?;
        lock(&self.shared.state).live.entry(peer.public).or_default().address = stream_address(address).ok();
        Ok(channel)
    }

    fn take_session(&self) -> Result<MutexGuard<'_, ()>> {
        match self.shared.session.try_lock() {
            Ok(guard) => Ok(guard),
            Err(std::sync::TryLockError::Poisoned(poisoned)) => Ok(poisoned.into_inner()),
            Err(std::sync::TryLockError::WouldBlock) => Err(SyncError::Refused("sync is busy")),
        }
    }

    /// Brings `paths` (pages not on this device, keep.rs) from a paired device that can be reached
    /// now and syncs this notes folder. Waits a little when a sync is running. Returns the files
    /// that came; refused with "not available offline" when no device could give them.
    pub fn fetch_files(&self, paths: &[String]) -> Result<Vec<String>> {
        let (peers, root) = {
            let state = lock(&self.shared.state);
            if !state.enabled || state.paused {
                return Err(SyncError::Refused("not available offline"));
            }
            let root = state.vault.clone().ok_or(SyncError::Refused("no vault is open"))?;
            let peers: Vec<Peer> = state.trust.peers().iter().filter(|p| state.folders.allows(&p.public, &root)).cloned().collect();
            (peers, root)
        };
        let _session = self.wait_for_session(Duration::from_secs(15))?;
        for peer in peers {
            let Ok(mut channel) = self.reach(&peer) else { continue };
            if let Ok(got) = engine::fetch(&mut channel, &root, paths) {
                if !got.is_empty() {
                    return Ok(got);
                }
            }
        }
        Err(SyncError::Refused("not available offline"))
    }

    /// Asks the paired devices that can be reached now to search the text of their pages, and
    /// keeps the results for pages that are not on this device (remotesearch.rs). Returns, per
    /// device that answered, its name and results. Devices that cannot be reached, or are too old
    /// to search, are skipped.
    pub fn search_elsewhere(&self, query: &str) -> Result<Vec<(String, Vec<crate::search::SearchHit>, bool)>> {
        let (peers, root) = {
            let state = lock(&self.shared.state);
            if !state.enabled || state.paused {
                return Err(SyncError::Refused("not available offline"));
            }
            let root = state.vault.clone().ok_or(SyncError::Refused("no vault is open"))?;
            let peers: Vec<Peer> = state.trust.peers().iter().filter(|p| state.folders.allows(&p.public, &root)).cloned().collect();
            (peers, root)
        };
        let mut answers = Vec::new();
        for peer in peers {
            let Ok(mut channel) = self.reach(&peer) else { continue };
            let asked = (|| -> Result<Option<(Vec<crate::search::SearchHit>, bool)>> {
                channel.stream().set_read_timeout(Some(super::remotesearch::WAIT_TIME))?;
                channel.send(&super::remotesearch::encode_query(query))?;
                let answer = channel.recv()?;
                Ok(match answer.split_first() {
                    Some((&super::remotesearch::KIND_FOUND, body)) => super::remotesearch::decode_answer(body),
                    _ => None,
                })
            })();
            if let Ok(Some((hits, truncated))) = asked {
                let elsewhere: Vec<_> = hits.into_iter().filter(|h| !root.join(&h.path).exists()).collect();
                answers.push((peer.name.clone(), elsewhere, truncated));
            }
        }
        if answers.is_empty() {
            return Err(SyncError::Refused("not available offline"));
        }
        Ok(answers)
    }

    /// For tests: holds the sync session for `time` on another thread, as a running sync would.
    /// Returns once it is held.
    #[cfg(test)]
    pub(super) fn hold_session_for(&self, time: Duration) -> std::thread::JoinHandle<()> {
        let shared = Arc::clone(&self.shared);
        let (held, wait) = std::sync::mpsc::channel();
        let handle = std::thread::spawn(move || {
            let _guard = shared.session.lock();
            let _ = held.send(());
            std::thread::sleep(time);
        });
        let _ = wait.recv();
        handle
    }

    /// Like `take_session`, but waits up to `wait` for a running sync to finish.
    fn wait_for_session(&self, wait: Duration) -> Result<MutexGuard<'_, ()>> {
        let until = Instant::now() + wait;
        loop {
            match self.take_session() {
                Ok(guard) => return Ok(guard),
                Err(error) if Instant::now() >= until => return Err(error),
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
        }
    }

    /// This person's account for sharing (account.rs).
    pub fn account(&self) -> Account {
        lock(&self.shared.state).account.clone()
    }

    /// Sets this person's name (and makes the account id the first time). Paired devices that
    /// have no account yet take it at their next hello.
    pub fn set_account_name(&self, name: &str) -> Result<Account> {
        let account = {
            let mut state = lock(&self.shared.state);
            state.account.set_name(name)?;
            state.account.save(&self.shared.account_path)?;
            state.account.clone()
        };
        self.refresh()?;
        Ok(account)
    }

    /// Lets people nearby see this person's name (to share with them), or stops it.
    pub fn set_findable(&self, findable: bool) -> Result<Account> {
        let mut state = lock(&self.shared.state);
        if findable && !state.account.is_set() {
            return Err(SyncError::Refused("name is empty"));
        }
        state.account.findable = findable;
        state.account.save(&self.shared.account_path)?;
        let account = state.account.clone();
        drop(state);
        self.refresh()?;
        Ok(account)
    }

    /// The people whose devices let themselves be found on the networks this device is on,
    /// heard within a few seconds; not this person.
    pub fn people_nearby(&self, wait: Duration) -> Result<Vec<discovery::Person>> {
        let own = lock(&self.shared.state).account.id;
        let route = lock(&self.shared.route).clone();
        let people = discovery::find_people(&route, wait, own.as_ref())?;
        let mut state = lock(&self.shared.state);
        for person in &people {
            state.heard.insert(person.account, person.clone());
        }
        Ok(people)
    }

    /// What a sync with that device would change. Changes nothing on either side.
    pub fn compare_peer(&self, id: &str) -> Result<Preview> {
        let (peer, root, own_name) = self.prepare(id)?;
        let _session = self.wait_for_session(MANUAL_WAIT)?;
        let mut channel = self.reach(&peer)?;
        let shares = self.knows_shares(&peer.public);
        engine::compare(&mut channel, &Pair { root: &root, peer_key: &peer.public, own_name: &own_name, peer_name: &peer.name, today: &today(), shares, base: false, map: None })
    }

    /// Syncs with one paired device. The first sync with a device changes nothing until
    /// `approved` is true. `on_progress` is called as files are done.
    pub fn sync_peer(&self, id: &str, approved: bool, on_progress: &mut dyn FnMut(Progress)) -> Result<Outcome> {
        self.sync_peer_waiting(id, approved, MANUAL_WAIT, on_progress)
    }

    /// `sync_peer`, waiting at most `wait` for a sync that is running. The automatic round does
    /// not wait: it tries again a few seconds later anyway.
    fn sync_peer_waiting(&self, id: &str, approved: bool, wait: Duration, on_progress: &mut dyn FnMut(Progress)) -> Result<Outcome> {
        let (peer, root, own_name) = self.prepare(id)?;
        let _session = self.wait_for_session(wait)?;
        // Say hello first when the other device's greeting is not known yet (after this app
        // started), so the first sync already knows whether it keeps the list at the end.
        if !self.greeted(&peer.public) {
            self.exchange_version(&peer);
        }
        let result = self.sync_locked(&peer, &root, &own_name, approved, on_progress);
        let mut state = lock(&self.shared.state);
        state.syncing = None;
        match &result {
            Ok(Outcome::Done(report)) => {
                tie_if_untied(&self.shared, &mut state, peer.public, &root);
                record_changed(&mut state, EventKind::Synced, &peer.name, report.changed());
                let signature = super::watch::signature(&root);
                let live = state.live.entry(peer.public).or_default();
                live.last_sync = now_utc();
                live.last_changed = report.changed();
                live.synced_signature = Some(signature);
                live.synced_at = Some(Instant::now());
                drop(state);
                self.exchange_version(&peer);
                self.exchange_study(&peer, &root);
                return result;
            }
            Ok(Outcome::NeedsApproval(_)) => {}
            Err(_) => record(&mut state, EventKind::SyncFailed, &peer.name),
        }
        result
    }

    /// Brings the flashcard progress of both sides together after a sync (studysync.rs). Best
    /// effort: nothing is lost when it does not work, and the next sync tries again.
    fn exchange_study(&self, peer: &Peer, root: &Path) {
        use super::studysync;
        let Some(message) = studysync::encode(studysync::KIND_STUDY, &studysync::read(root)) else { return };
        let Ok(mut channel) = self.reach(peer) else { return };
        if channel.stream().set_read_timeout(Some(Duration::from_secs(8))).is_err() || channel.send(&message).is_err() {
            return;
        }
        if let Some(joined) = channel.recv().ok().as_deref().and_then(|answer| studysync::decode(studysync::KIND_STUDY_JOINED, answer)) {
            studysync::take(root, joined);
        }
    }

    /// Whether that device said it knows the list of shares (see `Live::shares`).
    fn knows_shares(&self, key: &[u8; KEY_LEN]) -> bool {
        lock(&self.shared.state).live.get(key).is_some_and(|l| l.shares)
    }

    /// Whether that device's greeting was heard since this app started (it sent its version).
    fn greeted(&self, key: &[u8; KEY_LEN]) -> bool {
        lock(&self.shared.state).live.get(key).is_some_and(|l| !l.version.is_empty())
    }

    /// Whether that device said it keeps the list at the end of a sync (see `Live::base`).
    fn keeps_base(&self, key: &[u8; KEY_LEN]) -> bool {
        lock(&self.shared.state).live.get(key).is_some_and(|l| l.base)
    }

    /// Asks a paired device for its app version over a short connection and tells it ours. Best effort:
    /// any failure (an older app, a device that went away) just leaves the version unknown.
    fn exchange_version(&self, peer: &Peer) {
        let known = lock(&self.shared.state).live.get(&peer.public).and_then(|l| l.address.clone());
        let Some(address) = known else { return };
        let Ok(mut channel) = self.open(&address, peer) else { return };
        let mut hello = vec![KIND_HELLO];
        hello.extend_from_slice(greeting(&self.shared).as_bytes());
        if channel.send(&hello).is_err() {
            return;
        }
        if let Ok(answer) = channel.recv() {
            if answer.first() == Some(&KIND_HELLO_ACK) {
                read_hello(&self.shared, peer.public, &answer[1..]);
            }
        }
    }

    fn sync_locked(&self, peer: &Peer, root: &Path, own_name: &str, approved: bool, on_progress: &mut dyn FnMut(Progress)) -> Result<Outcome> {
        let mut channel = self.reach(peer)?;
        let shared = self.shared.clone();
        let name = peer.name.clone();
        lock(&shared.state).syncing = Some(SyncingView { name: name.clone(), done: 0, total: 0 });
        let mut report = |progress: Progress| {
            lock(&shared.state).syncing = Some(SyncingView { name: name.clone(), done: progress.done, total: progress.total });
            on_progress(progress);
        };
        let shares = self.knows_shares(&peer.public);
        let base = self.keeps_base(&peer.public);
        engine::run(&mut channel, &Pair { root, peer_key: &peer.public, own_name, peer_name: &peer.name, today: &today(), shares, base, map: None }, approved, &mut report)
    }

    /// One round of automatic syncing, called every little while by the app. Does nothing (and
    /// opens no connection, sends nothing) unless a paired device with a sync history is due:
    /// something changed here since the last sync, or it has been a few minutes. A device that
    /// has never synced here is never started automatically: the first sync waits for a yes.
    /// It looks for the due devices on the network for at most `look`.
    pub fn auto_sync_tick(&self, look: Duration) -> Vec<AutoResult> {
        let due = self.due_peers();
        if due.is_empty() {
            return Vec::new();
        }
        let route = lock(&self.shared.route).clone();
        let heard = discovery::find(&route, look, self.shared.identity.public()).unwrap_or_default();
        let mut results = Vec::new();
        for peer in due {
            let address = match heard.iter().find(|d| d.key == peer.public) {
                Some(found) if self.wifi_blocks(&peer, &found.address) => continue,
                Some(found) => found.address.clone(),
                // Not on this network: try its Tailscale address, but only start a sync when the
                // device answers there, so a device that is simply off costs a few seconds and
                // no failed sync every round.
                None => match self.tailscale_address(&peer) {
                    Some(address) if !self.wifi_blocks(&peer, &address) && answers(&address) => address,
                    _ => continue,
                },
            };
            lock(&self.shared.state).live.entry(peer.public).or_default().address = Some(address);
            let outcome = match self.sync_peer_waiting(&hex::encode(&peer.public), false, Duration::ZERO, &mut |_| {}) {
                Ok(Outcome::Done(report)) => Ok(report),
                Ok(Outcome::NeedsApproval(_)) => continue,
                Err(error) => Err(error.code()),
            };
            results.push(AutoResult { name: peer.name.clone(), outcome });
        }
        results
    }

    fn due_peers(&self) -> Vec<Peer> {
        let state = lock(&self.shared.state);
        let Some(root) = state.vault.clone() else { return Vec::new() };
        if !state.enabled || state.paused || state.syncing.is_some() {
            return Vec::new();
        }
        let signature = super::watch::signature(&root);
        state
            .trust
            .peers()
            .iter()
            .filter(|p| engine::has_history(&root, &p.public))
            .filter(|p| !reader::is_reader(&self.shared.dir, &p.public))
            .filter(|p| state.folders.allows(&p.public, &root))
            .filter(|p| match state.live.get(&p.public) {
                Some(live) => live.synced_signature != Some(signature) || live.synced_at.map_or(true, |at| at.elapsed() >= RESYNC_AFTER),
                None => true,
            })
            .cloned()
            .collect()
    }

    pub fn status(&self) -> Status {
        let listening_port = lock(&self.listener).as_ref().filter(|l| !l.handle.is_finished()).map(|l| l.port);
        let state = lock(&self.shared.state);
        let now = Instant::now();
        let peers = state
            .trust
            .peers()
            .iter()
            .map(|p| {
                let live = state.live.get(&p.public);
                PeerView {
                    id: hex::encode(&p.public),
                    name: p.name.clone(),
                    fingerprint: fingerprint(&p.public),
                    added: p.added.clone(),
                    last_sync: live.map(|l| l.last_sync.clone()).filter(|t| !t.is_empty()).or_else(|| state.vault.as_ref().and_then(|root| engine::last_sync_time(root, &p.public))).unwrap_or_default(),
                    last_changed: live.map_or(0, |l| l.last_changed),
                    version: live.map(|l| l.version.clone()).unwrap_or_default(),
                    older: live.is_some_and(|l| is_older(&l.version, APP_VERSION)),
                    has_history: state.vault.as_ref().is_some_and(|root| engine::has_history(root, &p.public)),
                    wifi_only: state.wifi_only.contains(&p.public),
                    tailscale: state.tailscale.address_of(&p.public).map(|a| a.ip().to_string()).unwrap_or_default(),
                    folder: state.folders.folder_of(&p.public).and_then(|f| f.to_str()).unwrap_or("").to_string(),
                    other_folder: state.vault.as_ref().is_some_and(|root| !state.folders.allows(&p.public, root)),
                    reader: reader::is_reader(&self.shared.dir, &p.public),
                }
            })
            .collect();
        Status {
            enabled: state.enabled,
            listening_port,
            fingerprint: fingerprint(self.shared.identity.public()),
            paused: state.paused,
            on_wifi: state.on_wifi,
            syncing: state.syncing.clone(),
            peers,
            reader_pairing: state.reader_offer.as_ref().is_some_and(|o| o.is_open(now)),
            pairing_seconds_left: if state.pairing_open && state.codes.is_open(now) { state.codes.seconds_left(now) } else { None },
            events: state.events.clone(),
            tailscale: tailscale::own_address()
                .map(|ip| match listening_port {
                    Some(port) if port != DEFAULT_PORT => format!("{ip}:{port}"),
                    _ => ip.to_string(),
                })
                .unwrap_or_default(),
        }
    }

    /// Stops listening (the app is closing).
    pub fn shutdown(&self) {
        {
            let mut state = lock(&self.shared.state);
            state.enabled = false;
            state.codes.close();
        }
        let _ = self.refresh();
    }
}

/// Whether this device should be shouting "I am here": while a pairing code shows, and while
/// it has paired devices and sync is on and not paused (so a paired device finds it again after
/// the address changed). Never otherwise.
fn announcing(shared: &Shared) -> bool {
    let state = lock(&shared.state);
    let pairing = state.pairing_open && state.codes.is_open(Instant::now());
    // A person with a name announces this device (not the name) so the devices of people they
    // share with can find it; the name only goes out while findable (the people note).
    let sharing = state.account.is_set();
    state.enabled && (pairing || (!state.paused && (!state.trust.is_empty() || sharing)))
}

fn may_listen(shared: &Shared) -> bool {
    let state = lock(&shared.state);
    // A person with a name may be sent invitations and answers to them (0.6.4).
    let sharing = state.account.is_set();
    let reader_open = state.reader_offer.as_ref().is_some_and(|o| o.is_open(Instant::now()));
    // A home server always listens: a new device has to be able to ask to join.
    if state.enabled && state.joining.allowed {
        return true;
    }
    should_listen(state.enabled, state.trust.peers().len() + usize::from(sharing), reader_open || (state.pairing_open && state.codes.is_open(Instant::now())))
}

/// A reader that scanned the QR code finishes its pairing: it sends its name, and is trusted as a
/// reader with nothing chosen yet. The code closes at once, so it pairs one device only.
fn pair_reader(shared: &Shared, channel: &mut Channel<TcpStream>, first: &[u8], remote: [u8; KEY_LEN]) -> Result<()> {
    let name = lock(&shared.state).name.clone();
    if first.first() != Some(&reader::KIND_READER_PAIR) || first.len() > 1 + 200 {
        let _ = channel.send(&[KIND_REFUSED]);
        return Err(SyncError::Refused("not a reader pairing"));
    }
    reader::add_reader(&shared.dir, &remote)?;
    trust_peer(shared, Peer { name: reader::reader_name(&first[1..]), public: remote, added: today() })?;
    // Closed only after the trust: with no paired device and no code for a moment, the listener
    // would stop by itself, and the reader could not sync right after pairing.
    lock(&shared.state).reader_offer = None;
    let mut answer = vec![reader::KIND_READER_PAIRED];
    answer.extend_from_slice(name.as_bytes());
    channel.send(&answer)
}

fn trust_peer(shared: &Shared, peer: Peer) -> Result<()> {
    let mut state = lock(&shared.state);
    let mut updated = state.trust.clone();
    updated.add(&peer.name, peer.public, &peer.added)?;
    // Saved first: if the file cannot be written, nobody is trusted that is not on disk.
    updated.save(&shared.trust_path)?;
    state.trust = updated;
    if state.joining.allowed {
        joining::mark_claimed(shared);
    }
    // A new pairing belongs to the folder open now. With none open it is tied at its first sync.
    if let Some(root) = state.vault.clone() {
        if state.folders.tie(peer.public, &root) {
            let _ = state.folders.save(&shared.folders_path);
        }
    }
    record(&mut state, EventKind::Paired, &peer.name);
    Ok(())
}

/// A pairing made before folders were tied (0.5.6) belongs to the folder of its first finished
/// sync. Saving is best effort: if it fails the device stays untied, as before.
fn tie_if_untied(shared: &Shared, state: &mut State, key: [u8; KEY_LEN], root: &Path) {
    if state.folders.folder_of(&key).is_none() && state.folders.tie(key, root) {
        let _ = state.folders.save(&shared.folders_path);
    }
}

/// The answering side of a sync: only for a paired device, only when this device has a vault
/// open and has not paused sync, and only one sync at a time.
fn serve_sync(shared: &Shared, channel: &mut Channel<TcpStream>, first: Vec<u8>, remote: &[u8; KEY_LEN]) -> Result<()> {
    channel.stream().set_read_timeout(Some(SYNC_TIMEOUT))?;
    channel.stream().set_write_timeout(Some(SYNC_TIMEOUT))?;
    let (root, allowed, peer_name, other_folder, shares) = {
        let state = lock(&shared.state);
        let name = state.trust.peers().iter().find(|p| &p.public == remote).map(|p| p.name.clone()).unwrap_or_default();
        let other = state.vault.as_ref().is_some_and(|root| !state.folders.allows(remote, root));
        let shares = state.live.get(remote).is_some_and(|l| l.shares);
        (state.vault.clone(), !state.paused && state.enabled, name, other, shares)
    };
    if other_folder {
        // Tied to another folder here: say why, change nothing.
        let _ = exchange::send_blob(channel, KIND_NO, exchange::NO_OTHER_FOLDER, &[]);
        return Err(SyncError::Refused("paired with another folder"));
    }
    let guard = wait_for(&shared.session, SERVE_WAIT);
    let (Some(root), Some(_guard)) = (root, guard) else {
        // No vault open, or another sync is running: say so and let the other device try later.
        let _ = exchange::send_blob(channel, KIND_NO, &[], &[]);
        return Err(SyncError::Refused("sync is busy"));
    };
    let result = if reader::is_reader(&shared.dir, remote) {
        let choices = reader::load_choices(&shared.dir, remote);
        let files = reader::allowed_files(&root, &choices, &Manifest::unhashed(&root)?);
        exchange::serve(channel, first, &root, allowed, exchange::Scope::Reader(&files))
    } else {
        engine_serve(channel, first, &root, allowed, shares, remote)
    };
    let mut state = lock(&shared.state);
    match &result {
        Ok(changed) => {
            tie_if_untied(shared, &mut state, *remote, &root);
            record_changed(&mut state, EventKind::Synced, &peer_name, *changed);
            let signature = super::watch::signature(&root);
            let live = state.live.entry(*remote).or_default();
            live.last_sync = now_utc();
            live.last_changed = *changed;
            live.synced_signature = Some(signature);
            live.synced_at = Some(Instant::now());
        }
        Err(_) => record(&mut state, EventKind::SyncFailed, &peer_name),
    }
    result.map(|_| ())
}

/// The sync session, waiting at most `wait` for the sync that holds it; `None` when it stays busy.
fn wait_for(session: &Mutex<()>, wait: Duration) -> Option<MutexGuard<'_, ()>> {
    let until = Instant::now() + wait;
    loop {
        match session.try_lock() {
            Ok(guard) => return Some(guard),
            Err(std::sync::TryLockError::Poisoned(poisoned)) => return Some(poisoned.into_inner()),
            Err(std::sync::TryLockError::WouldBlock) if Instant::now() >= until => return None,
            Err(std::sync::TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(200)),
        }
    }
}

/// Answers a request for the internet calendars from one of this person's own devices, unless
/// sync is off or paused here or this app has none to give.
fn serve_calendars(shared: &Shared, channel: &mut Channel<TcpStream>) -> Result<()> {
    let active = {
        let state = lock(&shared.state);
        state.enabled && !state.paused
    };
    let share = lock(&shared.calendars).clone();
    let message = active.then_some(share).flatten().and_then(|share| share.export()).and_then(|bytes| super::calsync::encode_list(&bytes));
    match message {
        Some(message) => channel.send(&message),
        None => {
            let _ = channel.send(&[KIND_REFUSED]);
            Err(SyncError::Refused("calendars"))
        }
    }
}

/// Takes another of this person's devices' flashcard progress and answers with both joined.
/// Refused while sync is off or paused, and for a device that is tied to another notes folder.
fn serve_study(shared: &Shared, channel: &mut Channel<TcpStream>, first: &[u8], remote: &[u8; KEY_LEN]) -> Result<()> {
    use super::studysync;
    let root = {
        let state = lock(&shared.state);
        state.vault.clone().filter(|root| state.enabled && !state.paused && state.folders.allows(remote, root))
    };
    let joined = root.zip(studysync::decode(studysync::KIND_STUDY, first)).and_then(|(root, theirs)| studysync::take(&root, theirs));
    // Nothing on either side is an empty answer, not a refusal.
    match studysync::encode(studysync::KIND_STUDY_JOINED, joined.as_deref().unwrap_or("")) {
        Some(message) => channel.send(&message),
        None => channel.send(&[KIND_REFUSED]),
    }
}

/// Answers a search from one of this person's own devices: a search of this notes folder for
/// at most `ANSWER_TIME`, sent back as one checked message.
fn serve_search(shared: &Shared, channel: &mut Channel<TcpStream>, query: &[u8]) -> Result<()> {
    use super::remotesearch::{encode_answer, ANSWER_TIME, KIND_FOUND, MAX_HITS, MAX_QUERY_BYTES};
    let root = {
        let state = lock(&shared.state);
        state.vault.clone().filter(|_| state.enabled && !state.paused)
    };
    let (Some(root), Ok(query)) = (root, std::str::from_utf8(query)) else {
        let _ = channel.send(&[KIND_REFUSED]);
        return Err(SyncError::Refused("search"));
    };
    if query.len() > MAX_QUERY_BYTES {
        let _ = channel.send(&[KIND_REFUSED]);
        return Err(SyncError::Refused("search"));
    }
    let vault = crate::vault::Vault::open(&root).map_err(|_| SyncError::Refused("no vault is open"))?;
    let results = vault.search_until(query, MAX_HITS, Some(Instant::now() + ANSWER_TIME)).map_err(|_| SyncError::Refused("search"))?;
    let mut message = vec![KIND_FOUND];
    message.extend_from_slice(&encode_answer(&results.hits, results.truncated));
    channel.send(&message)
}

fn engine_serve(channel: &mut Channel<TcpStream>, first: Vec<u8>, root: &Path, allowed: bool, shares: bool, remote: &[u8; KEY_LEN]) -> Result<usize> {
    let keep = |said: &exchange::Listing| engine::keep_own_base(root, remote, shares, said);
    exchange::serve(channel, first, root, allowed, exchange::Scope::Whole { shares, keep: &keep })
}

/// The `ip:port` a typed address leads to (the default port when none was typed).
fn stream_address(address: &str) -> Result<String> {
    let with_port = if address.rsplit_once(':').is_some_and(|(_, port)| port.parse::<u16>().is_ok()) { address.to_string() } else { format!("{address}:{DEFAULT_PORT}") };
    Ok(with_port.to_socket_addrs()?.next().ok_or(SyncError::Refused("address not found"))?.to_string())
}

/// Whether `theirs` is an older version than `ours` ("0.5.4" against "0.5.5"). Unknown or odd text is not older.
pub fn is_older(theirs: &str, ours: &str) -> bool {
    let parse = |text: &str| -> Option<Vec<u32>> { text.split('.').map(|part| part.parse().ok()).collect() };
    match (parse(theirs), parse(ours)) {
        (Some(a), Some(b)) if !theirs.is_empty() => a < b,
        _ => false,
    }
}

/// What this device says in a greeting: its app version and, when Tailscale is on, where it can
/// be reached there (tailscale.rs). Older apps read only up to the space as the version.
fn greeting(shared: &Shared) -> String {
    let port = shared.port.load(Ordering::Relaxed);
    let account = lock(&shared.state).account.greeting_part();
    let joins = if lock(&shared.state).joining.allowed { " joins=1" } else { "" };
    format!("{APP_VERSION}{}{account} shares=1 base=1{joins}", tailscale::greeting_part((port != 0).then_some(port)))
}

/// Reads a greeting from a paired device: its version, and its Tailscale address if it sent one.
#[cfg(test)]
pub(crate) fn read_hello_for_test(service: &Service, key: [u8; KEY_LEN], raw: &[u8]) {
    read_hello(&service.shared, key, raw);
}

fn read_hello(shared: &Shared, key: [u8; KEY_LEN], raw: &[u8]) {
    let Ok(text) = std::str::from_utf8(raw) else { return };
    let (version, address) = tailscale::read_greeting(text);
    {
        let mut state = lock(&shared.state);
        let live = state.live.entry(key).or_default();
        if let Some(version) = clean_version(version.as_bytes()) {
            live.version = version;
        }
        live.shares = text.split_whitespace().any(|part| part == "shares=1");
        live.base = text.split_whitespace().any(|part| part == "base=1");
        live.takes_joiners = text.split_whitespace().any(|part| part == "joins=1");
    }
    Service::keep_tailscale(shared, key, address);
    // A device without an account takes the one of its paired device (account.rs).
    if let Some(theirs) = Account::read_greeting(text) {
        let mut state = lock(&shared.state);
        if state.account.adopt(&theirs) {
            let _ = state.account.save(&shared.account_path);
        }
    }
}

/// A version from another device is shown on screen, so only digits, dots and a short length are accepted.
fn clean_version(raw: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(raw).ok()?;
    (!text.is_empty() && text.len() <= 20 && text.bytes().all(|b| b.is_ascii_digit() || b == b'.')).then(|| text.to_string())
}

/// Whether something accepts connections at `address` within a few seconds. The connection is
/// closed at once; the other device sees a connection that never says anything and drops it.
fn answers(address: &str) -> bool {
    address.parse::<SocketAddr>().is_ok_and(|target| TcpStream::connect_timeout(&target, TAILSCALE_CONNECT).is_ok())
}

fn connect_to(address: &str) -> Result<TcpStream> {
    let with_port = if address.rsplit_once(':').is_some_and(|(_, port)| port.parse::<u16>().is_ok()) { address.to_string() } else { format!("{address}:{DEFAULT_PORT}") };
    let target: SocketAddr = with_port.to_socket_addrs()?.next().ok_or(SyncError::Refused("address not found"))?;
    let stream = TcpStream::connect_timeout(&target, IO_TIMEOUT)?;
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    // Send each message at once; waiting to batch small ones only slows a sync down.
    stream.set_nodelay(true)?;
    Ok(stream)
}

/// One incoming connection, start to end. Errors only end the connection.
fn handle_connection(shared: &Shared, stream: TcpStream) -> Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let from_ip = stream.peer_addr().ok().map(|a| a.ip());
    let secret = || lock(&shared.state).reader_offer.as_mut().and_then(|o| o.take_attempt(Instant::now()));
    let (mut channel, with_secret) = Channel::accept_with(stream, &shared.identity, secret)?;
    let first = channel.recv()?;
    let remote = *channel.remote();
    if with_secret {
        return pair_reader(shared, &mut channel, &first, remote);
    }
    let is_reader = reader::is_reader(&shared.dir, &remote);
    let (trusted, name) = {
        let state = lock(&shared.state);
        (state.trust.contains(&remote), state.name.clone())
    };
    match first.first().copied() {
        Some(KIND_START) => {
            let code = {
                let mut state = lock(&shared.state);
                if state.pairing_open { state.codes.take_attempt(Instant::now()) } else { None }
            };
            match pairing::host_from(&mut channel, first, code.as_deref(), &name, &today()) {
                Ok(peer) => {
                    {
                        let mut state = lock(&shared.state);
                        state.codes.close();
                        state.pairing_open = false;
                    }
                    trust_peer(shared, peer)
                }
                Err(error) => {
                    record(&mut lock(&shared.state), EventKind::Refused, "");
                    Err(error)
                }
            }
        }
        Some(joining::KIND_JOIN_ASK | joining::KIND_JOIN_POLL) => joining::serve_stranger(shared, &mut channel, &first, remote),
        Some(joining::KIND_JOIN_LIST | joining::KIND_JOIN_DECIDE) if trusted && !is_reader && lock(&shared.state).joining.allowed => joining::serve_paired(shared, &mut channel, &first),
        Some(KIND_HELLO) if trusted => {
            read_hello(shared, remote, &first[1..]);
            let mut answer = vec![KIND_HELLO_ACK];
            answer.extend_from_slice(greeting(shared).as_bytes());
            channel.send(&answer)
        }
        Some(KIND_PING) if trusted => {
            let mut answer = vec![KIND_PONG];
            answer.extend_from_slice(name.as_bytes());
            channel.send(&answer)
        }
        Some(kind) if trusted && is_sync_kind(kind) => serve_sync(shared, &mut channel, first, &remote),
        // A reader may say hello and sync (only reading, see serve_sync); nothing else.
        Some(_) if is_reader => {
            let _ = channel.send(&[KIND_REFUSED]);
            Err(SyncError::Refused("not allowed for a reader"))
        }
        // A search by one of this person's own devices (0.6.5); it needs no sync session.
        Some(super::remotesearch::KIND_SEARCH) if trusted => serve_search(shared, &mut channel, &first[1..]),
        // Internet calendars for one of this person's own devices (0.8.9); no sync session.
        Some(super::calsync::KIND_CALENDARS) if trusted => serve_calendars(shared, &mut channel),
        // Flashcard progress between this person's own devices (1.0.5); a reader was refused above.
        Some(super::studysync::KIND_STUDY) if trusted => serve_study(shared, &mut channel, &first, &remote),
        // Anyone may send an invitation or an answer; sharing.rs decides whether it is taken.
        Some(super::invite::KIND_INVITE) => sharing::take_invitation(shared, &mut channel, &first[1..], from_ip),
        Some(super::invite::KIND_INVITE_ANSWER) => sharing::take_answer(shared, &mut channel, &first[1..]),
        Some(super::invite::KIND_SHARE_OPEN) => sharing::serve_share(shared, &mut channel, &first[1..]),
        _ => {
            // Not paired, or not something a device may ask: say no and hang up.
            let _ = channel.send(&[KIND_REFUSED]);
            record(&mut lock(&shared.state), EventKind::Refused, "");
            Err(SyncError::Refused("not allowed"))
        }
    }
}

/// Asks a paired device "are you there" over a fresh connection; returns its name. This is how
/// the trust list is shown to work end to end (the sync requests of 0.5.3 use the same road).
pub fn ping(service: &Service, address: &str) -> Result<String> {
    let stream = connect_to(address)?;
    let mut channel = Channel::connect(stream, &service.shared.identity)?;
    channel.send(&[KIND_PING])?;
    let answer = channel.recv()?;
    if answer.first() == Some(&KIND_PONG) {
        Ok(String::from_utf8_lossy(&answer[1..]).into_owned())
    } else {
        Err(SyncError::Refused("not paired with that device"))
    }
}

/// This device's address on the local network, as far as the system can tell, for showing to
/// the person ("type this on the other device"). It asks the system which interface it would
/// use to reach another network; a UDP "connection" sends nothing, so no packet leaves. `None`
/// when there is no network.
pub fn local_address_hint() -> Option<String> {
    local_addresses().into_iter().next()
}

/// All addresses another device nearby can type to reach this one: first the one of the main
/// connection, then the one on each other local network (a hotspot this device makes, a cable).
/// Without a main connection (a phone making a hotspot with mobile data off), only the others.
pub fn local_addresses() -> Vec<String> {
    let mut found = Vec::new();
    let main = std::net::UdpSocket::bind("0.0.0.0:0").ok().and_then(|socket| {
        // 192.0.2.1 is a documentation address: it is never a real machine.
        socket.connect("192.0.2.1:9").ok()?;
        Some(socket.local_addr().ok()?.ip())
    });
    let nets = networks::local_networks();
    if let Some(ip) = main.filter(|ip| !ip.is_unspecified() && !ip.is_loopback()) {
        // Mobile data is the main connection on a phone making a hotspot: not reachable nearby.
        if nets.iter().any(|n| IpAddr::V4(n.ip) == ip) {
            found.push(ip.to_string());
        }
    }
    for net in nets {
        let ip = net.ip.to_string();
        if !found.contains(&ip) {
            found.push(ip);
        }
    }
    found
}
