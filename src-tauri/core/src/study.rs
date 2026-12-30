//! How well each flashcard is known (0.9.0), kept in one small hidden file in the vault.
//!
//! `.scalenote/study.json` holds only the schedule of the cards (when each is next due and how
//! often it was missed), never the cards themselves: those are written in the notes, so the notes
//! stay plain markdown that Obsidian opens. Losing this file loses only the progress, never a card.
//! Like the folder look file it is read and written as text with an exact-version check and an
//! atomic write; the interface checks what is inside, since the file may come from anywhere. After
//! a sync, your own devices join their files card by card (see sync/studysync.rs).

use crate::vault::{NoteContent, NoteVersion, Result, Vault};

/// Room for tens of thousands of cards, small enough that a damaged or hostile file is harmless.
pub const MAX_STUDY_BYTES: u64 = 2 * 1024 * 1024;
const FILE_NAME: &str = "study.json";

impl Vault {
    /// The study file, or `None` before any card was studied.
    pub fn read_study(&self) -> Result<Option<NoteContent>> {
        self.read_settings_file(FILE_NAME, MAX_STUDY_BYTES)
    }

    /// Saves the study file. `expected` is the version last read, or `None` when there was no file.
    pub fn write_study(&self, text: &str, expected: Option<NoteVersion>) -> Result<NoteVersion> {
        self.write_settings_file(FILE_NAME, MAX_STUDY_BYTES, text, expected)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::VaultError;
    use std::fs;

    fn vault(name: &str) -> (std::path::PathBuf, Vault) {
        let dir = std::env::temp_dir().join(format!("sn-study-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("dir");
        let vault = Vault::open(&dir).expect("open");
        (dir, vault)
    }

    #[test]
    fn nothing_is_there_before_the_first_card_is_studied() {
        let (dir, vault) = vault("none");
        assert!(vault.read_study().expect("read").is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn written_read_and_replaced_with_the_version_check() {
        let (dir, vault) = vault("basic");
        let v1 = vault.write_study("{\"cards\":{}}", None).expect("first");
        assert!(dir.join(".scalenote").join("study.json").is_file());
        assert_eq!(vault.read_study().expect("read").expect("some").text, "{\"cards\":{}}");
        let v2 = vault.write_study("{\"cards\":{\"a\":1}}", Some(v1)).expect("second");
        assert_eq!(vault.write_study("{}", Some(v1)), Err(VaultError::Conflict));
        assert_eq!(vault.write_study("{}", None), Err(VaultError::Conflict));
        assert!(vault.write_study("{}", Some(v2)).is_ok());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn too_large_text_is_refused() {
        let (dir, vault) = vault("large");
        let big = "x".repeat(MAX_STUDY_BYTES as usize + 1);
        assert_eq!(vault.write_study(&big, None), Err(VaultError::TooLarge));
        let _ = fs::remove_dir_all(dir);
    }
}
