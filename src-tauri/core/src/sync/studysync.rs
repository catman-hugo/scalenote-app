//! Keeping flashcard progress the same on this person's devices (1.0.5).
//!
//! The study file (`study.rs`) is hidden, so the ordinary sync leaves it alone, and copying it
//! as a whole would throw away what was reviewed on one side. Instead the device that syncs sends
//! its file (`KIND_STUDY`), the other joins the two card by card, keeps the result and sends it
//! back (`KIND_STUDY_JOINED`), and the first joins that with what it has by then. Each card keeps
//! the newest answer. Only this person's own paired devices: share partners and readers are
//! refused. An app before 1.0.5 refuses too, and the progress then stays where it is.

use crate::study::MAX_STUDY_BYTES;
use crate::vault::{Vault, VaultError};
use serde_json::{Map, Value};
use std::path::Path;

pub const KIND_STUDY: u8 = 0x74;
pub const KIND_STUDY_JOINED: u8 = 0x75;
const MAX_CARDS: usize = 50_000;

/// The cards of a study file. The text is untrusted: anything that is not a card is dropped.
fn cards(text: &str) -> Map<String, Value> {
    if text.len() as u64 > MAX_STUDY_BYTES {
        return Map::new();
    }
    let Ok(Value::Object(mut whole)) = serde_json::from_str::<Value>(text) else { return Map::new() };
    let Some(Value::Object(cards)) = whole.remove("cards") else { return Map::new() };
    cards
        .into_iter()
        .filter(|(id, card)| (1..=12).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_lowercase()) && card.get("due").is_some_and(Value::is_string))
        .take(MAX_CARDS)
        .collect()
}

/// What makes one state of a card newer than another: when it was answered, and for states from
/// before 1.0.5, which have no time, how often and how far ahead.
fn age(card: &Value) -> (u64, u64, String) {
    let number = |key: &str| card.get(key).and_then(Value::as_u64).unwrap_or(0);
    (number("at"), number("reps") + number("lapses"), card.get("due").and_then(Value::as_str).unwrap_or("").to_string())
}

/// Both files' cards, the newer state of each. `None` when neither has a card or it would be too big.
pub fn join(mine: &str, theirs: &str) -> Option<String> {
    let mut joined = cards(mine);
    for (id, card) in cards(theirs) {
        if joined.get(&id).is_none_or(|have| age(&card) > age(have)) {
            joined.insert(id, card);
        }
    }
    if joined.is_empty() {
        return None;
    }
    let text = serde_json::json!({ "format": 1, "cards": joined }).to_string();
    (text.len() as u64 <= MAX_STUDY_BYTES).then_some(text)
}

/// The study file of the notes in `root`, or an empty text.
pub fn read(root: &Path) -> String {
    Vault::open(root).ok().and_then(|vault| vault.read_study().ok().flatten()).map(|file| file.text).unwrap_or_default()
}

/// Joins `theirs` into this device's file and returns what it holds now. A save by the study
/// screen at the same moment is noticed by the version check, and the joining is done again.
pub fn take(root: &Path, theirs: &str) -> Option<String> {
    let vault = Vault::open(root).ok()?;
    for _ in 0..3 {
        let file = vault.read_study().ok()?;
        let joined = join(file.as_ref().map_or("", |f| f.text.as_str()), theirs)?;
        if file.as_ref().is_some_and(|f| f.text == joined) {
            return Some(joined);
        }
        match vault.write_study(&joined, file.map(|f| f.version)) {
            Ok(_) => return Some(joined),
            Err(VaultError::Conflict) => continue,
            Err(_) => return None,
        }
    }
    None
}

pub fn encode(kind: u8, text: &str) -> Option<Vec<u8>> {
    if text.len() as u64 > MAX_STUDY_BYTES {
        return None;
    }
    let mut message = vec![kind];
    message.extend_from_slice(text.as_bytes());
    Some(message)
}

pub fn decode(kind: u8, message: &[u8]) -> Option<&str> {
    match message.split_first() {
        Some((&first, body)) if first == kind && body.len() as u64 <= MAX_STUDY_BYTES => std::str::from_utf8(body).ok(),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = r#"{"format":1,"cards":{"a":{"due":"2026-01-02","at":100,"reps":1},"b":{"due":"2026-01-03","reps":2}}}"#;
    const NEW: &str = r#"{"format":1,"cards":{"a":{"due":"2026-01-09","at":200,"reps":2},"c":{"due":"2026-01-04","at":50}}}"#;

    #[test]
    fn each_card_keeps_its_newest_answer_whichever_side_it_is_on() {
        for joined in [join(OLD, NEW), join(NEW, OLD)] {
            let cards = cards(&joined.expect("joined"));
            assert_eq!(cards.len(), 3);
            assert_eq!(cards["a"]["at"], 200);
        }
    }

    #[test]
    fn anything_that_is_not_a_card_is_dropped_and_too_big_is_refused() {
        assert!(join("", "not json").is_none());
        assert!(join("", r#"{"cards":{"../x":{"due":"2026-01-01"},"A":{"due":"x"},"d":5}}"#).is_none());
        assert!(cards(&"x".repeat(MAX_STUDY_BYTES as usize + 1)).is_empty());
    }
}
