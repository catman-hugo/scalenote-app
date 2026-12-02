//! Readers: devices that only read the notes, such as the 3DS app (0.8.0).
//!
//! A reader pairs by scanning a QR code instead of typing a code. The QR code holds this device's
//! address, its public key and a one-time secret of 32 random bytes. The reader connects with
//! Noise `XXpsk3`, which mixes that secret into the handshake, so only a device that saw the code
//! can finish it, and the reader checks the public key it scanned, so it cannot be fooled into
//! pairing with another device. The secret is long and random, so unlike the 8-digit code it
//! needs no SPAKE2 (pairing.rs) to be safe against guessing. It is open for a few minutes and a
//! few tries only, and it is never written down.
//!
//! What a reader gets is chosen on this device, per folder or page, like "Keep on this device"
//! (keep.rs), and kept in `readers/<public key>.txt` next to the trust list. A reader with no
//! choices gets nothing but the folder colours. It may only list and fetch those files: anything
//! that would change the notes here is refused (exchange.rs, `Scope::Reader`).

use super::hex;
use super::identity::KEY_LEN;
use super::keep::{Kind, KeepRules, Kinds};
use super::manifest::Manifest;
use super::{Result, SyncError};
use crate::atomic::write_atomic;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// The first word of the QR code's text, with the format's version.
pub const QR_PREFIX: &str = "SN3DS1";
/// Scanning with the 3DS camera can take a while, so the code stays open a little longer.
pub const OFFER_LIFETIME: Duration = Duration::from_secs(300);
pub const MAX_ATTEMPTS: u8 = 5;
/// The first message on a pairing connection, then the reader's name.
pub const KIND_READER_PAIR: u8 = 0x05;
/// The answer, then this device's name.
pub const KIND_READER_PAIRED: u8 = 0x06;
/// A reader never gets a file bigger than this (the 3DS has 64 MB for apps on older models).
pub const MAX_READER_FILE: u64 = 16 * 1024 * 1024;
const READER_DIR: &str = "readers";
const MAX_CHOICES_BYTES: u64 = 1024 * 1024;
/// What a reader keeps of a chosen page or folder: its text, drawings and pictures. PDFs and other
/// files are left out: a 3DS cannot open them, and PDF slides are already pictures.
pub const READER_KINDS: [Kind; 3] = [Kind::Text, Kind::Drawing, Kind::Picture];

/// The open QR code: its secret, when it was shown, and how many tries are left.
pub struct ReaderOffer {
    secret: [u8; KEY_LEN],
    opened: Instant,
    attempts_left: u8,
}

impl ReaderOffer {
    pub fn new(secret: [u8; KEY_LEN], now: Instant) -> ReaderOffer {
        ReaderOffer { secret, opened: now, attempts_left: MAX_ATTEMPTS }
    }

    pub fn is_open(&self, now: Instant) -> bool {
        self.attempts_left > 0 && now.duration_since(self.opened) < OFFER_LIFETIME
    }

    /// The secret for one more try, while the offer is open.
    pub fn take_attempt(&mut self, now: Instant) -> Option<[u8; KEY_LEN]> {
        if !self.is_open(now) {
            return None;
        }
        self.attempts_left -= 1;
        Some(self.secret)
    }
}

/// The text in the QR code: `SN3DS1 <ip:port> <public key> <secret>`, keys in hexadecimal.
pub fn qr_text(address: &str, port: u16, public: &[u8; KEY_LEN], secret: &[u8; KEY_LEN]) -> String {
    format!("{QR_PREFIX} {address}:{port} {} {}", hex::encode(public), hex::encode(secret))
}

/// A reader's name as it sent it: printable, at most 40 characters; otherwise a plain one.
pub fn reader_name(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let name = super::device::clean_name(&text);
    if name.is_empty() { "3DS".to_string() } else { name }
}

fn choices_path(dir: &Path, public: &[u8; KEY_LEN]) -> PathBuf {
    dir.join(READER_DIR).join(format!("{}.txt", hex::encode(public)))
}

/// Whether this paired device is a reader.
pub fn is_reader(dir: &Path, public: &[u8; KEY_LEN]) -> bool {
    fs::symlink_metadata(choices_path(dir, public)).is_ok_and(|meta| meta.is_file())
}

/// Marks a newly paired device as a reader, with no pages chosen yet.
pub fn add_reader(dir: &Path, public: &[u8; KEY_LEN]) -> Result<()> {
    save_choices(dir, public, &KeepRules::default())
}

/// Forgets a reader's choices (when it is unpaired).
pub fn remove_reader(dir: &Path, public: &[u8; KEY_LEN]) {
    let _ = fs::remove_file(choices_path(dir, public));
}

/// The pages and folders chosen for a reader. A damaged file reads as "nothing chosen": for a
/// reader, sending less is the safe side.
pub fn load_choices(dir: &Path, public: &[u8; KEY_LEN]) -> KeepRules {
    let path = choices_path(dir, public);
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_file() && meta.len() <= MAX_CHOICES_BYTES => {}
        _ => return KeepRules::default(),
    }
    fs::read_to_string(&path).ok().and_then(|text| KeepRules::from_choices_text(&text).ok()).unwrap_or_default()
}

pub fn save_choices(dir: &Path, public: &[u8; KEY_LEN], rules: &KeepRules) -> Result<()> {
    let path = choices_path(dir, public);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    write_atomic(&path, rules.choices_text().as_bytes())?;
    Ok(())
}

/// Chooses (or with `false` leaves out) a page or folder for a reader.
pub fn choose(dir: &Path, public: &[u8; KEY_LEN], path: &str, chosen: bool) -> Result<KeepRules> {
    if !is_reader(dir, public) {
        return Err(SyncError::Refused("not a reader"));
    }
    let mut rules = load_choices(dir, public);
    rules.set(path, chosen.then(|| Kinds::of(&READER_KINDS)))?;
    save_choices(dir, public, &rules)?;
    Ok(rules)
}

/// The files a reader may list and fetch: those its choices keep, the pictures its chosen pages
/// link to, and the folder colours; never anything bigger than `MAX_READER_FILE`.
pub fn allowed_files(root: &Path, rules: &KeepRules, local: &Manifest) -> BTreeSet<String> {
    let mut rules = rules.clone();
    let chose_nothing = rules.choices.is_empty();
    // On a phone, what is not chosen is kept (keep.rs). A reader is the other way round: what is
    // not chosen stays here. A choice for the whole folder ("") still counts.
    if !rules.choices.contains_key("") && rules.set("", Some(Kinds::NONE)).is_err() {
        return BTreeSet::new();
    }
    rules.linked = if chose_nothing { BTreeSet::new() } else { rules.linked_attachments(root, local) };
    local
        .files
        .iter()
        .filter(|(path, state)| {
            state.size <= MAX_READER_FILE
                && path.as_str() != super::shares::SHARES_FILE
                && (path.as_str() == super::keep::SETTINGS_FILE || (!chose_nothing && rules.keeps(path)))
        })
        .map(|(path, _)| path.clone())
        .collect()
}
