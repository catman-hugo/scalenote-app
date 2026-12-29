//! Pairing with a home server without a code (1.0.4). A server has no screen to show one on.
//!
//! The rule, chosen by the owner:
//! - A new server (no device ever paired, no notes in the folder) accepts the first device that
//!   asks. If someone else gets there first, the owner's own device is told the server already
//!   has one, so it does not go unnoticed.
//! - After that, a new device waits until a paired device says yes.
//!
//! Before saying yes, the person compares a six-digit number shown on both devices. It is made
//! from both devices' keys and a random number from each side. The new device commits to its
//! number (sends only its hash) before it learns the server's, so someone sitting in between
//! gets one guess in a million and cannot search for keys that give a matching number.
//!
//! Only a server offers this (`allow_joining`); phones and computers keep pairing by code.

use super::*;
use crate::sync::serverfind::{self, Offered};
use sha2::{Digest, Sha256};

pub(super) const KIND_JOIN_ASK: u8 = 0x90;
pub(super) const KIND_JOIN_NONCE: u8 = 0x91;
pub(super) const KIND_JOIN_REVEAL: u8 = 0x92;
pub(super) const KIND_JOIN_WAIT: u8 = 0x93;
pub(super) const KIND_JOIN_WELCOME: u8 = 0x94;
/// The server cannot take devices this way; its terminal code is needed.
pub(super) const KIND_JOIN_NEEDS_CODE: u8 = 0x95;
pub(super) const KIND_JOIN_POLL: u8 = 0x96;
pub(super) const KIND_JOIN_REFUSED: u8 = 0x97;
/// From a paired device: who is waiting?
pub(super) const KIND_JOIN_LIST: u8 = 0x98;
/// From a paired device: yes or no to one of them.
pub(super) const KIND_JOIN_DECIDE: u8 = 0x99;

/// Written once any device has been paired; the server is never "new" again, even with an empty list.
const CLAIMED_FILE: &str = "sync-claimed";
const MAX_WAITING: usize = 3;
const WAITING_FOR: Duration = Duration::from_secs(5 * 60);
const NONCE: usize = 32;

/// A device that asked and waits for a yes.
pub(super) struct Waiting {
    key: [u8; KEY_LEN],
    name: String,
    number: String,
    since: Instant,
    refused: bool,
}

/// The server's side of joining.
#[derive(Default)]
pub(super) struct Joining {
    pub(super) allowed: bool,
    first_device: bool,
    waiting: Vec<Waiting>,
}

/// What the new device knows after asking.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum JoinState {
    /// Paired; carries the server's name.
    Paired(String),
    /// A paired device has to say yes; carries the number to compare.
    Waiting(String),
    Refused,
    NeedsCode,
}

/// A join the new device is waiting on.
pub(super) struct Asked {
    address: String,
    server: [u8; KEY_LEN],
    number: String,
}

/// A home server that answered, as the app shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Server {
    /// Its key as hex; given back to `ask_to_join` so only that machine is accepted.
    pub id: String,
    pub name: String,
    pub address: String,
    pub paired: bool,
    /// No device is paired with it yet.
    pub fresh: bool,
}

/// A device waiting to join a server, as a paired device sees it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JoinRequest {
    /// The server it asked, as that server's id in the device list.
    pub server: String,
    pub server_name: String,
    pub id: String,
    pub name: String,
    pub number: String,
}

fn commitment(nonce: &[u8]) -> [u8; 32] {
    Sha256::digest(nonce).into()
}

fn number(joiner: &[u8; KEY_LEN], server: &[u8; KEY_LEN], joiner_nonce: &[u8], server_nonce: &[u8]) -> String {
    let mut hash = Sha256::new();
    hash.update(b"scalenote-join-1");
    for part in [&joiner[..], &server[..], joiner_nonce, server_nonce] {
        hash.update(part);
    }
    let bytes = hash.finalize();
    let mut first = [0u8; 8];
    first.copy_from_slice(&bytes[..8]);
    format!("{:06}", u64::from_be_bytes(first) % 1_000_000)
}

fn random() -> Result<[u8; NONCE]> {
    let mut bytes = [0u8; NONCE];
    getrandom::fill(&mut bytes).map_err(|_| SyncError::Damaged("no random numbers available"))?;
    Ok(bytes)
}

/// Whether the folder holds anything a stranger must not get by being first. Hidden files
/// (the app's own) do not count; a folder that cannot be read counts as full.
fn has_notes(root: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(root) else { return true };
    entries.into_iter().any(|entry| !entry.is_ok_and(|e| e.file_name().to_string_lossy().starts_with('.')))
}

fn claimed(shared: &Shared) -> bool {
    shared.dir.join(CLAIMED_FILE).exists()
}

/// Whether the next device to ask would be let in.
fn is_new(shared: &Shared, state: &State) -> bool {
    state.joining.allowed && state.joining.first_device && state.trust.is_empty() && !claimed(shared) && state.vault.as_deref().is_some_and(|root| !has_notes(root))
}

/// Remembers that a server has had a device. Called for every pairing, whichever way it went.
pub(super) fn mark_claimed(shared: &Shared) {
    if !claimed(shared) {
        let _ = crate::atomic::write_atomic(&shared.dir.join(CLAIMED_FILE), b"1\n");
    }
}

fn reply(channel: &mut Channel<TcpStream>, kind: u8, body: &[u8]) -> Result<()> {
    let mut message = vec![kind];
    message.extend_from_slice(body);
    channel.send(&message)
}

/// A device that is not paired asks to join, or asks again how that went.
pub(super) fn serve_stranger(shared: &Shared, channel: &mut Channel<TcpStream>, first: &[u8], remote: [u8; KEY_LEN]) -> Result<()> {
    let name = lock(&shared.state).name.clone();
    if !lock(&shared.state).joining.allowed {
        return reply(channel, KIND_JOIN_NEEDS_CODE, &[]);
    }
    if first.first() == Some(&KIND_JOIN_POLL) {
        let answer = {
            let mut state = lock(&shared.state);
            state.joining.waiting.retain(|w| w.since.elapsed() < WAITING_FOR);
            match state.joining.waiting.iter().find(|w| w.key == remote) {
                _ if state.trust.contains(&remote) => KIND_JOIN_WELCOME,
                Some(w) if w.refused => KIND_JOIN_REFUSED,
                Some(_) => KIND_JOIN_WAIT,
                None => KIND_JOIN_REFUSED,
            }
        };
        return reply(channel, answer, name.as_bytes());
    }
    if first.len() < 1 + 32 || first.len() > 1 + 32 + 200 {
        return Err(SyncError::Refused("unexpected message"));
    }
    let their_name = clean_name(&String::from_utf8_lossy(&first[33..]));
    if lock(&shared.state).trust.contains(&remote) {
        return reply(channel, KIND_JOIN_WELCOME, name.as_bytes());
    }
    // Checked and trusted under one look, so two devices asking at once cannot both be first.
    let first_in = {
        let _one = lock(&shared.first_device);
        let new = is_new(shared, &lock(&shared.state));
        if new {
            trust_peer(shared, Peer { name: their_name.clone(), public: remote, added: today() })?;
        }
        new
    };
    if first_in {
        return reply(channel, KIND_JOIN_WELCOME, name.as_bytes());
    }
    {
        let state = lock(&shared.state);
        // With nobody paired there is nobody to say yes.
        if state.trust.is_empty() {
            drop(state);
            return reply(channel, KIND_JOIN_NEEDS_CODE, &[]);
        }
    }
    let server_nonce = random()?;
    reply(channel, KIND_JOIN_NONCE, &server_nonce)?;
    let reveal = channel.recv()?;
    if reveal.len() != 1 + NONCE || reveal[0] != KIND_JOIN_REVEAL || commitment(&reveal[1..])[..] != first[1..33] {
        return Err(SyncError::Refused("the number does not match"));
    }
    let own = *channel.local();
    let number = number(&remote, &own, &reveal[1..], &server_nonce);
    let full = {
        let mut state = lock(&shared.state);
        let waiting = &mut state.joining.waiting;
        waiting.retain(|w| w.since.elapsed() < WAITING_FOR && w.key != remote);
        let full = waiting.iter().filter(|w| !w.refused).count() >= MAX_WAITING;
        if !full {
            // Refused ones are only kept to tell the device; they make room first.
            if waiting.len() >= MAX_WAITING {
                waiting.retain(|w| !w.refused);
            }
            waiting.push(Waiting { key: remote, name: their_name, number, since: Instant::now(), refused: false });
        }
        full
    };
    if full {
        reply(channel, KIND_JOIN_REFUSED, &[])
    } else {
        reply(channel, KIND_JOIN_WAIT, &[])
    }
}

/// A paired device asks who is waiting, or answers one of them.
pub(super) fn serve_paired(shared: &Shared, channel: &mut Channel<TcpStream>, first: &[u8]) -> Result<()> {
    if first.first() == Some(&KIND_JOIN_LIST) {
        let mut text = String::new();
        {
            let mut state = lock(&shared.state);
            state.joining.waiting.retain(|w| w.since.elapsed() < WAITING_FOR);
            for w in state.joining.waiting.iter().filter(|w| !w.refused) {
                text.push_str(&format!("{} {} {}\n", hex::encode(&w.key), w.number, w.name));
            }
        }
        return reply(channel, KIND_JOIN_LIST, text.as_bytes());
    }
    let allow = first.get(1) == Some(&1);
    let key = first.get(2..).and_then(|bytes| std::str::from_utf8(bytes).ok()).and_then(hex::decode::<KEY_LEN>).ok_or(SyncError::Refused("not a device id"))?;
    let name = {
        let mut state = lock(&shared.state);
        state.joining.waiting.retain(|w| w.since.elapsed() < WAITING_FOR);
        let found = state.joining.waiting.iter_mut().find(|w| w.key == key && !w.refused);
        found.map(|w| {
            w.refused = !allow;
            w.name.clone()
        })
    };
    let done = name.is_some();
    if let (Some(name), true) = (name, allow) {
        trust_peer(shared, Peer { name, public: key, added: today() })?;
        lock(&shared.state).joining.waiting.retain(|w| w.key != key);
    }
    reply(channel, KIND_JOIN_DECIDE, &[u8::from(done)])
}

impl Service {
    /// Turns joining on: this service is a home server. `first_device` is whether a new server
    /// takes the first device that asks.
    pub fn allow_joining(&self, first_device: bool) -> Result<()> {
        {
            let mut state = lock(&self.shared.state);
            state.joining.allowed = true;
            state.joining.first_device = first_device;
            // A server paired before this version has had devices too.
            if !state.trust.is_empty() {
                mark_claimed(&self.shared);
            }
        }
        self.refresh()
    }

    /// Whether the next device to ask would be let in without a yes from anyone.
    pub fn is_new_server(&self) -> bool {
        is_new(&self.shared, &lock(&self.shared.state))
    }

    /// What this server says about itself to someone looking for it (serverfind.rs), or `None`
    /// while it is not listening.
    pub fn offer_source(&self) -> impl Fn() -> Option<Offered> + Send + 'static {
        let shared = self.shared.clone();
        move || {
            let port = shared.port.load(Ordering::Relaxed);
            let state = lock(&shared.state);
            (port != 0).then(|| Offered { key: *shared.identity.public(), name: state.name.clone(), port, fresh: is_new(&shared, &state) })
        }
    }

    /// Looks for home servers: on the local network, on this person's Tailscale devices and, if
    /// given, at `host` (a Tailscale name or an address the person typed).
    pub fn find_servers(&self, host: &str, wait: Duration) -> Result<Vec<Server>> {
        let mut targets = Vec::new();
        // A service bound to loopback (tests) sends nothing to the real network.
        if self.shared.bind_ip == "0.0.0.0" {
            targets = serverfind::broadcast_targets();
            targets.extend(serverfind::tailscale_peers().into_iter().map(|ip| SocketAddr::new(ip, serverfind::PORT)));
        }
        let host = host.trim();
        if !host.is_empty() {
            let resolved = (host, serverfind::PORT).to_socket_addrs()?.find(SocketAddr::is_ipv4);
            targets.push(resolved.ok_or(SyncError::Refused("address not found"))?);
        }
        self.find_servers_at(&targets, wait)
    }

    #[cfg(test)]
    pub(crate) fn public_key_for_test(&self) -> [u8; KEY_LEN] {
        *self.shared.identity.public()
    }

    pub(crate) fn find_servers_at(&self, targets: &[SocketAddr], wait: Duration) -> Result<Vec<Server>> {
        let found = serverfind::find(targets, wait)?;
        let state = lock(&self.shared.state);
        Ok(found.into_iter().map(|f| Server { paired: state.trust.contains(&f.key), id: hex::encode(&f.key), name: f.name, address: f.address, fresh: f.fresh }).collect())
    }

    /// This device asks the server at `address` to let it in. `expected` is the key the server
    /// gave when it was found, so a different machine at that address is not accepted.
    pub fn ask_to_join(&self, address: &str, expected: Option<[u8; KEY_LEN]>) -> Result<JoinState> {
        let name = {
            let state = lock(&self.shared.state);
            if !state.enabled {
                return Err(SyncError::Refused("sync is off"));
            }
            state.name.clone()
        };
        let mut channel = Channel::connect(connect_to(address)?, &self.shared.identity)?;
        let server = *channel.remote();
        if expected.is_some_and(|key| key != server) {
            return Err(SyncError::Refused("a different device answered"));
        }
        let nonce = random()?;
        let mut body = commitment(&nonce).to_vec();
        body.extend_from_slice(name.as_bytes());
        reply(&mut channel, KIND_JOIN_ASK, &body)?;
        let answer = channel.recv()?;
        match answer.first().copied() {
            Some(KIND_JOIN_WELCOME) => self.welcomed(address, server, &answer[1..]),
            Some(KIND_JOIN_NEEDS_CODE) | Some(KIND_REFUSED) => Ok(JoinState::NeedsCode),
            Some(KIND_JOIN_NONCE) if answer.len() == 1 + NONCE => {
                let number = number(channel.local(), &server, &nonce, &answer[1..]);
                reply(&mut channel, KIND_JOIN_REVEAL, &nonce)?;
                match channel.recv()?.first().copied() {
                    Some(KIND_JOIN_WAIT) => {
                        *lock(&self.shared.asked) = Some(Asked { address: address.to_string(), server, number: number.clone() });
                        Ok(JoinState::Waiting(number))
                    }
                    _ => Ok(JoinState::Refused),
                }
            }
            _ => Err(SyncError::Refused("unexpected message")),
        }
    }

    /// How the request made with `ask_to_join` is going.
    pub fn poll_join(&self) -> Result<JoinState> {
        let Some((address, server, number)) = lock(&self.shared.asked).as_ref().map(|a| (a.address.clone(), a.server, a.number.clone())) else {
            return Ok(JoinState::Refused);
        };
        let mut channel = Channel::connect(connect_to(&address)?, &self.shared.identity)?;
        if *channel.remote() != server {
            return Err(SyncError::Refused("a different device answered"));
        }
        reply(&mut channel, KIND_JOIN_POLL, &[])?;
        let answer = channel.recv()?;
        match answer.first().copied() {
            Some(KIND_JOIN_WELCOME) => self.welcomed(&address, server, &answer[1..]),
            Some(KIND_JOIN_WAIT) => Ok(JoinState::Waiting(number)),
            _ => {
                self.cancel_join();
                Ok(JoinState::Refused)
            }
        }
    }

    pub fn cancel_join(&self) {
        *lock(&self.shared.asked) = None;
    }

    fn welcomed(&self, address: &str, server: [u8; KEY_LEN], name: &[u8]) -> Result<JoinState> {
        let name = clean_name(&String::from_utf8_lossy(name));
        self.trust(Peer { name: name.clone(), public: server, added: today() })?;
        if let Ok(target) = stream_address(address) {
            lock(&self.shared.state).live.entry(server).or_default().address = Some(target);
        }
        self.cancel_join();
        Ok(JoinState::Paired(name))
    }

    /// Asks every paired server who is waiting to join it. A device that does not answer, or is
    /// not a server, is skipped.
    pub fn join_requests(&self) -> Vec<JoinRequest> {
        let peers: Vec<Peer> = {
            let state = lock(&self.shared.state);
            if !state.enabled {
                return Vec::new();
            }
            state.trust.peers().to_vec()
        };
        let mut requests = Vec::new();
        for peer in peers {
            // Only a device that said it takes joiners is asked: an older one would note a
            // refused request in its list of events every time.
            if !self.greeted(&peer.public) {
                self.exchange_version(&peer);
            }
            if !lock(&self.shared.state).live.get(&peer.public).is_some_and(|l| l.takes_joiners) {
                continue;
            }
            let Ok(mut channel) = self.reach(&peer) else { continue };
            if reply(&mut channel, KIND_JOIN_LIST, &[]).is_err() {
                continue;
            }
            let Ok(answer) = channel.recv() else { continue };
            if answer.first() != Some(&KIND_JOIN_LIST) {
                continue;
            }
            let text = String::from_utf8_lossy(&answer[1..]);
            for line in text.lines().take(MAX_WAITING) {
                let mut parts = line.splitn(3, ' ');
                let (Some(id), Some(number), Some(name)) = (parts.next(), parts.next(), parts.next()) else { continue };
                if hex::decode::<KEY_LEN>(id).is_none() || number.len() != 6 || !number.bytes().all(|b| b.is_ascii_digit()) {
                    continue;
                }
                requests.push(JoinRequest { server: hex::encode(&peer.public), server_name: peer.name.clone(), id: id.to_string(), name: clean_name(name), number: number.to_string() });
            }
        }
        requests
    }

    /// Says yes or no to a device waiting to join the server `server` (its id in the device
    /// list). `false` when the request had run out.
    pub fn answer_join(&self, server: &str, id: &str, allow: bool) -> Result<bool> {
        let key = hex::decode::<KEY_LEN>(server).ok_or(SyncError::Refused("not a device id"))?;
        let peer = lock(&self.shared.state).trust.peers().iter().find(|p| p.public == key).cloned().ok_or(SyncError::Refused("not a paired device"))?;
        let mut channel = self.reach(&peer)?;
        let mut body = vec![u8::from(allow)];
        body.extend_from_slice(id.as_bytes());
        reply(&mut channel, KIND_JOIN_DECIDE, &body)?;
        let answer = channel.recv()?;
        Ok(answer.first() == Some(&KIND_JOIN_DECIDE) && answer.get(1) == Some(&1))
    }
}
