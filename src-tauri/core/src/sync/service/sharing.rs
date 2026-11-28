//! Sharing with other people, the network side (0.6.4, slice 4): sending an invitation to a
//! person heard nearby, taking one from a device that is not paired, and the answer both ways.
//! What is checked on each untrusted message is listed in invite.rs.

use super::super::account::ID_LEN;
use super::super::channel::Channel;
use super::super::identity::KEY_LEN;
use super::super::engine::{Outcome, Pair};
use super::super::invite::{Answer, Invitation, KIND_INVITE, KIND_INVITE_ANSWER, KIND_INVITE_OK, KIND_SHARE_ENDED, KIND_SHARE_OPEN, MAX_WAITING};
use super::super::space::ShareMap;
use super::super::shares::{Share, Shares, State, MAX_KEYS};
use super::super::{Result, SyncError};
use super::{connect_to, lock, record, record_changed, wait_for, EventKind, Service, Shared, IO_TIMEOUT, KIND_REFUSED, SERVE_WAIT};
use std::net::{IpAddr, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::time::Instant;

/// The notes folder open now, where the list of shares is.
fn vault(shared: &Shared) -> Result<PathBuf> {
    lock(&shared.state).vault.clone().ok_or(SyncError::Refused("no notes folder"))
}

/// This person's devices as far as this device knows: itself and its paired devices.
fn own_keys(shared: &Shared) -> Vec<[u8; KEY_LEN]> {
    let state = lock(&shared.state);
    let mut keys = vec![*shared.identity.public()];
    keys.extend(state.trust.peers().iter().map(|p| p.public).filter(|k| k != shared.identity.public()));
    keys.truncate(MAX_KEYS);
    keys
}

/// Opens an encrypted connection to `address` and checks the device there is one of `keys`.
fn open_to(shared: &Shared, address: &str, keys: &[[u8; KEY_LEN]]) -> Result<Channel<TcpStream>> {
    let stream = connect_to(address)?;
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let channel = Channel::connect(stream, &shared.identity)?;
    if !keys.contains(channel.remote()) {
        return Err(SyncError::Refused("not the device that was heard"));
    }
    Ok(channel)
}

/// Sends one message and waits for the OK.
fn ask(channel: &mut Channel<TcpStream>, kind: u8, body: &[u8]) -> Result<()> {
    let mut message = vec![kind];
    message.extend_from_slice(body);
    channel.send(&message)?;
    match channel.recv()?.first().copied() {
        Some(KIND_INVITE_OK) => Ok(()),
        _ => Err(SyncError::Refused("not taken")),
    }
}

/// Says no to an untrusted message, notes it in the recent events, and gives the reason.
fn refuse(shared: &Shared, channel: &mut Channel<TcpStream>, reason: &'static str) -> Result<()> {
    let _ = channel.send(&[KIND_REFUSED]);
    record(&mut lock(&shared.state), EventKind::Refused, "");
    Err(SyncError::Refused(reason))
}

/// Reads, changes and saves the list of shares under the shares lock.
fn change_shares<T>(shared: &Shared, change: impl FnOnce(&mut Shares, &std::path::Path) -> Result<T>) -> Result<T> {
    let root = vault(shared)?;
    let _guard = lock(&shared.shares);
    let mut shares = Shares::load(&root)?;
    let result = change(&mut shares, &root)?;
    shares.save(&root)?;
    Ok(result)
}

impl Service {
    /// The list of shares of the notes folder open now.
    pub fn shares(&self) -> Result<Shares> {
        let root = vault(&self.shared)?;
        let _guard = lock(&self.shared.shares);
        Shares::load(&root)
    }

    /// Shares a page (`….md`) or folder with a person heard by `people_nearby`: the share is
    /// written as offered, then the invitation is sent to that person's device. If it cannot be
    /// delivered, the person is taken out again and the reason is returned.
    pub fn share_with(&self, path: &str, folder: bool, person: &[u8; ID_LEN]) -> Result<[u8; ID_LEN]> {
        let shared = &self.shared;
        let (account, heard) = {
            let state = lock(&shared.state);
            (state.account.clone(), state.heard.get(person).cloned())
        };
        let heard = heard.ok_or(SyncError::Refused("person not nearby"))?;
        let keys = own_keys(shared);
        let id = change_shares(shared, |shares, _| shares.offer(&account, &keys, path, folder, heard.account, &heard.name))?;
        let item = path.rsplit('/').next().unwrap_or(path).to_string();
        let owner = account.id.ok_or(SyncError::Refused("name is empty"))?;
        let port = shared.port.load(Ordering::Relaxed);
        let invitation = Invitation { id, item, folder, owner, owner_name: account.name.clone(), keys, to: heard.account, port };
        let sent = open_to(shared, &heard.address, &[heard.key]).and_then(|mut channel| ask(&mut channel, KIND_INVITE, &invitation.encode()));
        if let Err(error) = sent {
            change_shares(shared, |shares, _| {
                shares.withdraw(&id, &heard.account);
                Ok(())
            })?;
            return Err(error);
        }
        Ok(id)
    }

    /// This person's answer to an invitation. Saved here first; then the owner's device is told.
    /// Returns whether it could be told now (if not, `tell_owners` tries again later).
    pub fn answer_invitation(&self, id: &[u8; ID_LEN], accept: bool) -> Result<bool> {
        let account = lock(&self.shared.state).account.clone();
        let keys = own_keys(&self.shared);
        change_shares(&self.shared, |shares, _| shares.answer(id, accept, &account, &keys).map(|_| ()))?;
        Ok(self.tell_owner(id))
    }

    /// Sends the answers the owners' devices have not heard yet. Returns how many arrived.
    pub fn tell_owners(&self) -> usize {
        let waiting: Vec<[u8; ID_LEN]> = match self.shares() {
            Ok(shares) => shares.list.values().filter(|s| !s.told).map(|s| s.id).collect(),
            Err(_) => return 0,
        };
        waiting.iter().filter(|id| self.tell_owner(id)).count()
    }

    /// Tells the owner's device the answer saved for share `id`, and notes that it was told.
    fn tell_owner(&self, id: &[u8; ID_LEN]) -> bool {
        let shared = &self.shared;
        let Ok(shares) = self.shares() else { return false };
        let Some(share) = shares.list.get(id) else { return false };
        let account = lock(&shared.state).account.clone();
        let (Some(me), Some(address)) = (account.id, lock(&shared.state).invited_from.get(id).cloned()) else { return false };
        let owner_keys = share.people.get(&share.owner).map(|p| p.keys.clone()).unwrap_or_default();
        let answer = Answer { id: *id, account: me, name: account.name, accept: share.state == State::Active, keys: own_keys(shared) };
        let told = open_to(shared, &address, &owner_keys).and_then(|mut channel| ask(&mut channel, KIND_INVITE_ANSWER, &answer.encode())).is_ok();
        if told {
            let _ = change_shares(shared, |shares, _| {
                shares.mark_told(id);
                Ok(())
            });
        }
        told
    }

    /// A page or folder was renamed or moved here: a share of it (or of a folder it is in) follows.
    pub fn share_moved(&self, from: &str, to: &str) -> Result<()> {
        if self.shares()?.list.values().all(|s| s.path != from && !s.path.starts_with(&format!("{from}/"))) {
            return Ok(());
        }
        change_shares(&self.shared, |shares, _| {
            shares.moved(from, to);
            Ok(())
        })
    }

    /// Stops sharing (owner) or leaves a share (member). Every copy stays where it is.
    pub fn end_share(&self, id: &[u8; ID_LEN]) -> Result<()> {
        let account = lock(&self.shared.state).account.clone();
        change_shares(&self.shared, |shares, _| shares.end(id, &account))
    }
}

/// How often the share of the open page is synced.
pub const SHARE_HOT_EVERY: std::time::Duration = std::time::Duration::from_secs(5);
/// The shortest time between two syncs of a share for a change made here.
pub const SHARE_SETTLE: std::time::Duration = std::time::Duration::from_secs(2);
/// How often any other share is synced.
pub const SHARE_EVERY: std::time::Duration = std::time::Duration::from_secs(30);

/// When a share was last synced, and the signature of its files then.
pub struct ShareLive {
    at: Instant,
    signature: u64,
}

/// A cheap number that changes when a file of the share changes here (names, sizes, times).
fn share_signature(root: &std::path::Path, share: &Share) -> u64 {
    if share.folder {
        return super::super::watch::signature(&root.join(&share.path));
    }
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let stem = share.path.strip_suffix(".md").unwrap_or(&share.path);
    for file in [share.path.clone(), format!("{stem}.canvas.json")] {
        if let Ok(meta) = std::fs::metadata(root.join(&file)) {
            (file, meta.len(), meta.modified().ok()).hash(&mut hasher);
        }
    }
    hasher.finish()
}

/// Whether one more message from a device that is not paired may be taken now.
fn within_limits(shared: &Shared) -> bool {
    lock(&shared.state).limiter.take(Instant::now())
}

/// An invitation from another person's device (see invite.rs for every check).
pub(super) fn take_invitation(shared: &Shared, channel: &mut Channel<TcpStream>, body: &[u8], from_ip: Option<IpAddr>) -> Result<()> {
    if !within_limits(shared) {
        return refuse(shared, channel, "too many invitations");
    }
    let Some(invitation) = Invitation::decode(body) else { return refuse(shared, channel, "invitation") };
    let account = lock(&shared.state).account.clone();
    let (Some(me), Some(ip)) = (account.id.filter(|_| account.is_set()), from_ip) else { return refuse(shared, channel, "no name") };
    if invitation.to != me || invitation.owner == me {
        return refuse(shared, channel, "not for this person");
    }
    let sender = *channel.remote();
    let taken = change_shares(shared, |shares, root| {
        let knows_them = shares.list.values().any(|s| s.owner == invitation.owner && s.state == State::Active);
        if !account.findable && !knows_them {
            return Err(SyncError::Refused("not findable"));
        }
        if !shares.list.contains_key(&invitation.id) && shares.waiting() >= MAX_WAITING {
            return Err(SyncError::Refused("too many invitations"));
        }
        let share: Share = invitation.to_share(&sender, (me, &account.name));
        shares.receive(share, &|path| root.join(path).exists())
    });
    if let Err(SyncError::Refused(reason)) = taken {
        return refuse(shared, channel, reason);
    }
    taken?;
    lock(&shared.state).invited_from.insert(invitation.id, std::net::SocketAddr::new(ip, invitation.port).to_string());
    channel.send(&[KIND_INVITE_OK])
}

/// A person's answer to an invitation this person sent.
pub(super) fn take_answer(shared: &Shared, channel: &mut Channel<TcpStream>, body: &[u8]) -> Result<()> {
    if !within_limits(shared) {
        return refuse(shared, channel, "too many answers");
    }
    let Some(answer) = Answer::decode(body) else { return refuse(shared, channel, "answer") };
    let me = lock(&shared.state).account.id;
    let sender = *channel.remote();
    let taken = change_shares(shared, |shares, _| {
        let share = shares.list.get(&answer.id).ok_or(SyncError::Refused("no such share"))?;
        if Some(share.owner) != me || answer.account == share.owner || !share.people.contains_key(&answer.account) {
            return Err(SyncError::Refused("not invited"));
        }
        if answer.accept {
            let mut keys = answer.keys.clone();
            if !keys.contains(&sender) {
                keys.truncate(MAX_KEYS - 1);
                keys.push(sender);
            }
            shares.accepted(&answer.id, answer.account, &keys)
        } else {
            shares.withdraw(&answer.id, &answer.account);
            Ok(())
        }
    });
    if let Err(SyncError::Refused(reason)) = taken {
        return refuse(shared, channel, reason);
    }
    taken?;
    channel.send(&[KIND_INVITE_OK])
}

/// What one share sync did with one person's device.
pub struct ShareResult {
    pub person: String,
    pub outcome: std::result::Result<super::super::engine::Report, &'static str>,
}

impl Service {
    /// Syncs share `id` with one reachable device of each other person in it. People whose
    /// devices cannot be reached now are left for later (their result says so).
    pub fn sync_share(&self, id: &[u8; ID_LEN]) -> Result<Vec<ShareResult>> {
        let shared = &self.shared;
        let share = self.shares()?.list.get(id).cloned().ok_or(SyncError::Refused("no such share"))?;
        if share.state != State::Active {
            return Err(SyncError::Refused("share not active"));
        }
        let account = lock(&shared.state).account.clone();
        let me = account.id.ok_or(SyncError::Refused("name is empty"))?;
        let root = vault(shared)?;
        let others: Vec<(String, Vec<[u8; KEY_LEN]>)> = share.people.iter().filter(|(who, _)| **who != me).map(|(_, p)| (p.name.clone(), p.keys.clone())).collect();
        // Where the devices were reached before is tried first; only people none of whose devices
        // answered there cost a look on the network.
        let known = self.share_device_addresses(&share, false);
        let mut results = Vec::new();
        let mut missing = Vec::new();
        for (person, keys) in others {
            let outcome = self.sync_share_person(&share, &root, &account.name, &person, &keys, &known);
            match outcome {
                Err("not reachable") => missing.push((person, keys)),
                outcome => results.push(ShareResult { person, outcome }),
            }
        }
        if !missing.is_empty() {
            let heard = self.share_device_addresses(&share, true);
            for (person, keys) in missing {
                let outcome = self.sync_share_person(&share, &root, &account.name, &person, &keys, &heard);
                results.push(ShareResult { person, outcome });
            }
        }
        Ok(results)
    }

    /// Syncs the share with the first device of `person` that answers at an address in `addresses`.
    fn sync_share_person(&self, share: &Share, root: &std::path::Path, own_name: &str, person: &str, keys: &[[u8; KEY_LEN]], addresses: &std::collections::HashMap<[u8; KEY_LEN], String>) -> std::result::Result<super::super::engine::Report, &'static str> {
        let mut outcome = Err("not reachable");
        for key in keys {
            let Some(address) = addresses.get(key) else { continue };
            match self.sync_share_with(share, root, own_name, person, key, address) {
                Ok(report) => return Ok(report),
                Err(SyncError::Io(_)) | Err(SyncError::Channel(_)) => {}
                Err(error) => outcome = Err(error.code()),
            }
        }
        outcome
    }

    /// Where the devices of this share's people can be reached: those heard on the network now,
    /// and those reached or heard before.
    fn share_device_addresses(&self, share: &Share, look: bool) -> std::collections::HashMap<[u8; KEY_LEN], String> {
        let shared = &self.shared;
        let mut found: std::collections::HashMap<[u8; KEY_LEN], String> = std::collections::HashMap::new();
        {
            let state = lock(&shared.state);
            found.extend(state.share_addresses.iter().map(|(k, a)| (*k, a.clone())));
            for person in state.heard.values() {
                found.insert(person.key, person.address.clone());
            }
            if let Some(address) = state.invited_from.get(&share.id) {
                if let Some(owner) = share.people.get(&share.owner) {
                    for key in &owner.keys {
                        found.entry(*key).or_insert_with(|| address.clone());
                    }
                }
            }
        }
        if look {
            let route = lock(&shared.route).clone();
            if let Ok(heard) = super::discovery::find(&route, super::SHARE_LOOK, shared.identity.public()) {
                for device in heard {
                    found.insert(device.key, device.address);
                }
            }
        }
        found
    }

    /// One share sync with one device of another person.
    fn sync_share_with(&self, share: &Share, root: &std::path::Path, own_name: &str, person: &str, key: &[u8; KEY_LEN], address: &str) -> Result<super::super::engine::Report> {
        let shared = &self.shared;
        // A sync that just ended may still be closing (the other side's answer has come, but this
        // side's part has not let go yet): wait a little for it, as a sync with an own device does.
        let _session = self.wait_for_session(SERVE_WAIT)?;
        let mut channel = open_to(shared, address, &[*key])?;
        channel.stream().set_read_timeout(Some(super::SYNC_TIMEOUT))?;
        channel.stream().set_write_timeout(Some(super::SYNC_TIMEOUT))?;
        let mut open = vec![KIND_SHARE_OPEN];
        open.extend_from_slice(&share.id);
        channel.send(&open)?;
        match channel.recv()?.first().copied() {
            Some(KIND_INVITE_OK) => {}
            Some(KIND_SHARE_ENDED) => {
                self.note_ended(share, key);
                return Err(SyncError::Refused("share refused"));
            }
            _ => return Err(SyncError::Refused("share refused")),
        }
        lock(&shared.state).share_addresses.insert(*key, address.to_string());
        let scan = super::super::manifest::Manifest::scan(root)?.manifest;
        let map = ShareMap::new(share, root, &scan);
        let today = super::today();
        let pair = Pair { root, peer_key: key, own_name, peer_name: person, today: &today, shares: false, base: false, map: Some(&map) };
        let outcome = super::super::engine::run(&mut channel, &pair, true, &mut |_| {});
        let mut state = lock(&shared.state);
        match outcome {
            Ok(Outcome::Done(report)) => {
                record_changed(&mut state, EventKind::Synced, person, report.changed());
                Ok(report)
            }
            Ok(Outcome::NeedsApproval(_)) => Err(SyncError::Refused("share refused")),
            Err(error) => {
                record(&mut state, EventKind::SyncFailed, person);
                Err(error)
            }
        }
    }

    /// Notes which page is open in the app (`None`: none), so its share is synced more often.
    pub fn set_open_page(&self, path: Option<String>) {
        lock(&self.shared.state).open_page = path;
    }

    /// One round of share syncing, called every couple of seconds by the app. A share is synced:
    /// - while a page in it is open: every `SHARE_HOT_EVERY`, so two people see each other's
    ///   edits within seconds;
    /// - when its files here changed and the last sync was at least `SHARE_SETTLE` ago (the app
    ///   saves a page on a pause in typing, so this follows the pauses);
    /// - otherwise every `SHARE_EVERY`, like the devices' own sync.
    /// Answers that the owners' devices have not heard yet are sent again first.
    pub fn share_tick(&self) -> Vec<ShareResult> {
        let (root, open) = {
            let state = lock(&self.shared.state);
            if !state.enabled || state.paused || !state.account.is_set() {
                return Vec::new();
            }
            let Some(root) = state.vault.clone() else { return Vec::new() };
            (root, state.open_page.clone())
        };
        let Ok(shares) = self.shares() else { return Vec::new() };
        if shares.list.values().any(|s| !s.told) {
            self.tell_owners();
        }
        let mut results = Vec::new();
        for share in shares.list.values().filter(|s| s.state == State::Active) {
            let signature = share_signature(&root, share);
            let hot = open.as_deref().is_some_and(|page| share.covers(page) || share.path == page);
            let due = match lock(&self.shared.state).share_live.get(&share.id) {
                None => true,
                Some(live) => {
                    let since = live.at.elapsed();
                    (live.signature != signature && since >= SHARE_SETTLE) || (hot && since >= SHARE_HOT_EVERY) || since >= SHARE_EVERY
                }
            };
            if !due {
                continue;
            }
            if let Ok(done) = self.sync_share(&share.id) {
                results.extend(done);
            }
            // Noted also after a failed round, so a person who is away is not looked for nonstop.
            let after = share_signature(&root, share);
            lock(&self.shared.state).share_live.insert(share.id, ShareLive { at: Instant::now(), signature: after });
        }
        results
    }

    /// The device `key` said the share has ended on its side: note it here (see `Shares::ended_there`).
    fn note_ended(&self, share: &Share, key: &[u8; KEY_LEN]) {
        let Some(me) = lock(&self.shared.state).account.id else { return };
        let Some(who) = share.people.iter().find(|(_, p)| p.keys.contains(key)).map(|(id, _)| *id) else { return };
        let _ = change_shares(&self.shared, |shares, _| {
            shares.ended_there(&share.id, &who, &me);
            Ok(())
        });
    }

    /// Syncs every active share now.
    pub fn sync_shares(&self) -> Vec<ShareResult> {
        let ids: Vec<[u8; ID_LEN]> = match self.shares() {
            Ok(shares) => shares.list.values().filter(|s| s.state == State::Active).map(|s| s.id).collect(),
            Err(_) => return Vec::new(),
        };
        ids.iter().filter_map(|id| self.sync_share(id).ok()).flatten().collect()
    }
}

/// The answering side of a share sync: only for a device of a person in that active share, and
/// then only that share's files.
pub(super) fn serve_share(shared: &Shared, channel: &mut Channel<TcpStream>, body: &[u8]) -> Result<()> {
    let Ok(id) = <[u8; ID_LEN]>::try_from(body) else { return refuse(shared, channel, "share") };
    let remote = *channel.remote();
    let (root, allowed) = {
        let state = lock(&shared.state);
        (state.vault.clone(), state.enabled && !state.paused)
    };
    let Some(root) = root else { return refuse(shared, channel, "no notes folder") };
    let share = {
        let _guard = lock(&shared.shares);
        Shares::load(&root).ok().and_then(|s| s.list.get(&id).cloned())
    };
    // A share that ended here is said to be ended to someone who was in it, so they stop too.
    let ended = share.as_ref().is_some_and(|s| matches!(s.state, State::Stopped | State::Left) && s.people.values().any(|p| p.keys.contains(&remote)));
    if ended {
        let _ = channel.send(&[KIND_SHARE_ENDED]);
        return Err(SyncError::Refused("share ended"));
    }
    let Some(share) = share.filter(|s| s.allows(&remote)) else { return refuse(shared, channel, "not in the share") };
    if !allowed {
        return refuse(shared, channel, "sync is paused");
    }
    // Waits for a running sync like the answer to an own device does (serve in service.rs):
    // refusing at once made a share sync fail when it came right after another sync.
    let Some(guard) = wait_for(&shared.session, SERVE_WAIT) else {
        let _ = channel.send(&[super::KIND_NO]);
        return Err(SyncError::Refused("sync is busy"));
    };
    channel.stream().set_read_timeout(Some(super::SYNC_TIMEOUT))?;
    channel.stream().set_write_timeout(Some(super::SYNC_TIMEOUT))?;
    channel.send(&[KIND_INVITE_OK])?;
    let scan = super::super::manifest::Manifest::scan(&root)?.manifest;
    let map = ShareMap::new(&share, &root, &scan);
    let first = channel.recv()?;
    let person = share.people.iter().find(|(_, p)| p.keys.contains(&remote)).map(|(_, p)| p.name.clone()).unwrap_or_default();
    let (own_name, today) = (lock(&shared.state).account.name.clone(), super::today());
    let pair = Pair { root: &root, peer_key: &remote, own_name: &own_name, peer_name: &person, today: &today, shares: false, base: false, map: Some(&map) };
    let keep = |said: &super::super::manifest::Manifest| super::super::engine::keep_share_base(&pair, said);
    let result = super::super::exchange::serve(channel, first, &root, true, super::super::exchange::Scope::Share(&map, &keep));
    drop(guard);
    let signature = share_signature(&root, &share);
    let mut state = lock(&shared.state);
    state.share_live.insert(share.id, ShareLive { at: Instant::now(), signature });
    match &result {
        Ok(changed) => record_changed(&mut state, EventKind::Synced, &person, *changed),
        Err(_) => record(&mut state, EventKind::SyncFailed, &person),
    }
    result.map(|_| ())
}
