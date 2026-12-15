//! Handing the internet calendars to this person's other devices (0.8.9).
//!
//! A subscription's address is a secret (whoever has it can read the whole calendar), so it is
//! never put in the notes folder, where share partners and backups would reach it. It travels
//! only here: a paired device of this person asks (`KIND_CALENDARS`) and the other answers with
//! its list (`KIND_CALENDARS_LIST`) over the same encrypted connection as everything else. Each
//! device then keeps the address in its own secure storage (calsub.rs). A reader, or a person in
//! a share, is refused like any other request they may not make, and an app before 0.8.9
//! refuses it too, which reads as "that device cannot share calendars yet".
//!
//! This file only moves bytes; what they mean and the checks on them are in calsub.rs.

use crate::calsub::MAX_SHARED;

pub const KIND_CALENDARS: u8 = 0x72;
pub const KIND_CALENDARS_LIST: u8 = 0x73;

/// What the app gives the service so it can answer: the list with the addresses as bytes, or
/// `None` when there is nothing to give. The app, not the service, knows where addresses are kept.
pub trait CalendarShare: Send + Sync {
    fn export(&self) -> Option<Vec<u8>>;
}

pub fn encode_request() -> Vec<u8> {
    vec![KIND_CALENDARS]
}

pub fn encode_list(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() > MAX_SHARED {
        return None;
    }
    let mut message = vec![KIND_CALENDARS_LIST];
    message.extend_from_slice(bytes);
    Some(message)
}

/// The list inside an answer, or `None` when it is not an answer or too large.
pub fn decode_list(answer: &[u8]) -> Option<&[u8]> {
    match answer.split_first() {
        Some((&KIND_CALENDARS_LIST, body)) if body.len() <= MAX_SHARED => Some(body),
        _ => None,
    }
}
