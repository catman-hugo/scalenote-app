//! ScaleNote vault logic.
//!
//! This crate has no window, web view or network code in it. That is deliberate: the
//! part of the app that touches the user's notes must be testable on any machine, and
//! every rule about not losing a note is checked here by tests that call the real
//! functions.

pub mod ai;
pub mod atomic;
pub mod attachments;
pub mod canvas;
pub mod cleanup;
pub mod foldericons;
pub mod study;
pub mod applock;
pub mod backup;
pub mod backupzip;
pub mod calsub;
pub mod capture;
pub mod base64;
pub mod logger;
pub mod names;
pub mod export;
pub mod history;
pub mod links;
pub mod obsidian;
pub mod search;
pub mod storage;
pub mod inbox;
pub mod server;
pub mod sync;
pub mod textmerge;
pub mod tags;
pub mod trash;
pub mod vault;

pub use links::Backlink;
pub use search::SearchHit;
pub use history::HistoryEntry;
pub use cleanup::CleanReport;
pub use tags::{PageIndex, PageInfo};
pub use trash::TrashItem;
pub use vault::{Entry, EntryKind, NoteContent, NoteVersion, Tree, Vault, VaultError};
pub use export::PageExport;
