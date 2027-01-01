//! How the assistant reads other pages, and how an accepted change is written.

use crate::{Vault, VaultError};

/// The longest text one change may put into a page.
pub const MAX_CHANGE_BYTES: usize = 20_000;
/// Of a longer page the part around the first found word is handed on. Which pieces of it a model gets is
/// chosen in web/ai/pieces.js, where it is known how much room there is.
const TEXT_CHARS: usize = 60_000;
/// More pages than this with a word in them say that the word is an ordinary one.
const LOOK_AT: usize = 50;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Related {
    pub path: String,
    pub title: String,
    pub excerpt: String,
}

/// The words of a question worth searching for: longer ones, which carry the subject.
fn key_words(question: &str) -> Vec<String> {
    let mut words: Vec<String> = question
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 4)
        .map(str::to_lowercase)
        .collect();
    words.sort_by_key(|w| std::cmp::Reverse(w.chars().count()));
    words.dedup();
    words.truncate(6);
    // The end of a long word changes with its use ("mitochondrion", "mitochondria"), so it is left off.
    for word in &mut words {
        let letters = word.chars().count();
        if letters >= 8 {
            *word = word.chars().take(letters - 2).collect();
        }
    }
    words.dedup();
    words
}

/// A piece of `text` around the first of `words` in it.
fn excerpt(text: &str, words: &[String]) -> String {
    if text.len() <= TEXT_CHARS {
        return text.to_string();
    }
    let lower = text.to_lowercase();
    let at = words.iter().filter_map(|w| lower.find(w.as_str())).min().unwrap_or(0);
    // Counted in letters, so a cut never falls inside one.
    let before = lower[..at].chars().count();
    text.chars().skip(before.saturating_sub(TEXT_CHARS / 4)).take(TEXT_CHARS).collect()
}

/// Up to `limit` other pages that share words with the question, best first.
pub fn related(vault: &Vault, question: &str, open_page: &str, limit: usize) -> Vec<Related> {
    let words = key_words(question);
    let mut scores: Vec<(String, String, f64)> = Vec::new();
    for word in &words {
        let Ok(found) = vault.search(word, LOOK_AT) else { continue };
        // A word that stands on few pages says more about the subject than one that stands on many.
        let worth = 1.0 / found.hits.len().max(1) as f64;
        for hit in found.hits {
            if hit.path == open_page {
                continue;
            }
            match scores.iter_mut().find(|s| s.0 == hit.path) {
                Some(score) => score.2 += worth,
                None => scores.push((hit.path, hit.title, worth)),
            }
        }
    }
    scores.sort_by(|a, b| b.2.total_cmp(&a.2).then_with(|| a.0.cmp(&b.0)));
    scores
        .into_iter()
        .filter_map(|(path, title, _)| {
            let text = vault.read_note(&path).ok()?.text;
            Some(Related { excerpt: excerpt(&text, &words), path, title })
        })
        .take(limit)
        .collect()
}

/// What a change would do, for the person to look at before it is made.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Change {
    /// The words that are on the page now and would be replaced (empty when adding).
    pub old: String,
    /// The page after the change.
    #[serde(skip)]
    pub after: String,
}

/// The one place `find` is on the page. Small models often change a capital letter when they
/// copy, so when the exact words are not there, one match ignoring capitals is accepted. The
/// person is shown the words that are really on the page.
fn locate(current: &str, find: &str) -> Result<(usize, usize), &'static str> {
    if find.is_empty() {
        return Err("ai_edit_not_found");
    }
    let only = |page: &str, part: &str| -> Result<(usize, usize), &'static str> {
        let mut found = page.match_indices(part);
        match (found.next(), found.next()) {
            (Some((at, _)), None) => Ok((at, at + part.len())),
            (Some(_), Some(_)) => Err("ai_edit_ambiguous"),
            (None, _) => Err("ai_edit_not_found"),
        }
    };
    // Lower-casing only the plain letters keeps every position the same.
    match only(current, find) {
        Err("ai_edit_not_found") => only(&current.to_ascii_lowercase(), &find.to_ascii_lowercase()),
        other => other,
    }
}

/// The page as it would be after a change. A part to replace must be there exactly once, so a
/// change can never land somewhere the person did not see.
pub fn changed(current: &str, action: &str, find: &str, text: &str) -> Result<Change, &'static str> {
    if text.len() > MAX_CHANGE_BYTES {
        return Err("ai_too_long");
    }
    match action {
        "replace" => {
            let (from, to) = locate(current, find)?;
            Ok(Change { old: current[from..to].to_string(), after: format!("{}{text}{}", &current[..from], &current[to..]) })
        }
        "append" => {
            if text.trim().is_empty() {
                return Err("ai_edit_not_found");
            }
            let gap = if current.is_empty() || current.ends_with("\n\n") {
                ""
            } else if current.ends_with('\n') {
                "\n"
            } else {
                "\n\n"
            };
            Ok(Change { old: String::new(), after: format!("{current}{gap}{}\n", text.trim_end()) })
        }
        _ => Err("ai_bad_request"),
    }
}

/// Looks at a change without making it.
pub fn check(vault: &Vault, path: &str, action: &str, find: &str, text: &str) -> Result<Change, String> {
    let note = vault.read_note(path).map_err(|e| e.code().to_string())?;
    Ok(changed(&note.text, action, find, text)?)
}

/// Writes a change the person accepted. The page as it was is kept in its history first, and
/// the write is refused when the page changed since `expected` was read.
pub fn apply(vault: &Vault, path: &str, action: &str, find: &str, text: &str) -> Result<(), String> {
    let failed = |error: VaultError| error.code().to_string();
    let note = vault.read_note(path).map_err(failed)?;
    let after = changed(&note.text, action, find, text)?.after;
    vault.history_keep_now(path).map_err(failed)?;
    vault.write_note(path, &after, Some(note.version)).map_err(failed)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_lands_only_where_it_is_clear() {
        let after = |c: &str, a: &str, f: &str, t: &str| changed(c, a, f, t).map(|c| c.after);
        assert_eq!(after("a b c", "replace", "b", "x"), Ok("a x c".into()));
        assert_eq!(changed("Él: The cell.", "replace", "the cell", "x").map(|c| c.old), Ok("The cell".into()));
        assert_eq!(after("A a", "replace", "a", "x"), Ok("A x".into()));
        assert_eq!(changed("a b b", "replace", "b", "x"), Err("ai_edit_ambiguous"));
        assert_eq!(changed("a", "replace", "z", "x"), Err("ai_edit_not_found"));
        assert_eq!(changed("a", "replace", "", "x"), Err("ai_edit_not_found"));
        assert_eq!(changed("a", "delete_all", "", ""), Err("ai_bad_request"));
        assert_eq!(after("a\n", "append", "", "b"), Ok("a\n\nb\n".into()));
        assert_eq!(after("", "append", "", "b"), Ok("b\n".into()));
    }

    #[test]
    fn other_pages_are_found_and_an_accepted_change_keeps_the_old_page() {
        let folder = std::env::temp_dir().join(format!("sn-ai-notes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).expect("folder");
        std::fs::write(folder.join("Cells.md"), "Mitochondria make energy.\n").expect("write");
        std::fs::write(folder.join("Cooking.md"), "Soup.\n").expect("write");
        let vault = Vault::open(&folder).expect("vault");
        let found = related(&vault, "What do mitochondria do?", "Other.md", 3);
        assert_eq!(found.iter().map(|r| r.path.as_str()).collect::<Vec<_>>(), ["Cells.md"]);
        assert!(related(&vault, "What do mitochondria do?", "Cells.md", 3).is_empty());
        // Another form of the word, and a rare word before an ordinary one.
        assert_eq!(related(&vault, "What is a mitochondrion?", "", 3).len(), 1);
        for n in 0..6 {
            std::fs::write(folder.join(format!("A{n}.md")), "What energy costs.\n").expect("write");
        }
        let first = related(&vault, "energy of mitochondria", "", 3);
        assert_eq!(first.first().map(|r| r.path.as_str()), Some("Cells.md"));
        let long = format!("{}needle{}", "é".repeat(70_000), "x".repeat(70_000));
        let part = excerpt(&long, &["needle".to_string()]);
        assert!(part.contains("needle") && part.chars().count() == TEXT_CHARS);
        apply(&vault, "Cells.md", "replace", "energy", "ATP").expect("applied");
        assert_eq!(std::fs::read_to_string(folder.join("Cells.md")).expect("read"), "Mitochondria make ATP.\n");
        assert_eq!(vault.history_list("Cells.md").expect("history").len(), 1);
        assert!(apply(&vault, "../outside.md", "append", "", "x").is_err());
    }
}
