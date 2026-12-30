//! Two devices made a page with the same name before they had synced (1.0.8).
//!
//! Today's daily note is the usual case: made on the phone and on the computer from the same
//! template, it gave a conflict copy at the next sync even when nobody had typed anything,
//! because every page gets its own hidden `id`. There is no text that both devices once had, so
//! the word by word joining in textmerge.rs cannot be used. Here it is decided from the two texts
//! alone, and only when no line of either can be lost:
//! - the same text apart from the id and the kind of line endings: one page;
//! - one text is the other with lines added or filled in: the fuller one;
//! - the same beginning, and then lines of their own: one page with the lines of both.
//!
//! Anything else gives `None`, and sync keeps both versions as before.

use crate::textmerge::MAX_MERGE_BYTES;

/// More lines than this are not compared (the table below grows with the square of it).
const MAX_LINES: usize = 3000;

struct Page {
    /// The properties at the top without the page id, `---` lines included; empty when there are none.
    front: String,
    id: Option<String>,
    body: Vec<String>,
}

/// An id ScaleNote made itself. An `id:` someone wrote by hand means something to them, so two
/// different ones are two different pages.
fn is_own_id(value: &str) -> bool {
    let hex = value.chars().filter(|c| *c != '-').collect::<String>();
    hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

fn read_page(text: &str) -> Page {
    let mut lines: Vec<String> = text.split('\n').map(str::to_string).collect();
    let end = if lines.first().is_some_and(|l| l.trim_end() == "---") { lines.iter().skip(1).position(|l| l.trim_end() == "---").map(|i| i + 1) } else { None };
    let Some(end) = end else { return Page { front: String::new(), id: None, body: lines } };
    let body = lines.split_off(end + 1);
    let mut id = None;
    lines.retain(|line| match line.strip_prefix("id:").map(str::trim) {
        Some(value) if id.is_none() && is_own_id(value) => {
            id = Some(value.to_string());
            false
        }
        _ => true,
    });
    // Properties that held nothing but the id are the same as no properties at all.
    let front = if lines.len() == 2 { String::new() } else { lines.join("\n") };
    // The blank line between the properties and the text belongs to neither.
    let skip = usize::from(body.first().is_some_and(|l| l.trim().is_empty()));
    Page { front, id, body: body.into_iter().skip(skip).collect() }
}

fn write_page(front: &str, id: Option<&str>, body: &[String]) -> String {
    let mut out = String::new();
    match (front.is_empty(), id) {
        (true, None) => {}
        (true, Some(id)) => out.push_str(&format!("---\nid: {id}\n---\n\n")),
        (false, id) => {
            let inner = front.strip_suffix("---").unwrap_or(front);
            out.push_str(inner);
            if let Some(id) = id {
                out.push_str(&format!("id: {id}\n"));
            }
            out.push_str("---\n\n");
        }
    }
    out.push_str(&body.join("\n"));
    out
}

/// The lines both have in common, in order, as pairs of positions (the longest such list).
fn common(a: &[String], b: &[String]) -> Vec<(usize, usize)> {
    let width = b.len() + 1;
    let mut best = vec![0u16; (a.len() + 1) * width];
    for i in (0..a.len()).rev() {
        for j in (0..b.len()).rev() {
            best[i * width + j] = if a[i] == b[j] { best[(i + 1) * width + j + 1] + 1 } else { best[(i + 1) * width + j].max(best[i * width + j + 1]) };
        }
    }
    let (mut i, mut j, mut pairs) = (0, 0, Vec::new());
    while i < a.len() && j < b.len() {
        if a[i] == b[j] {
            pairs.push((i, j));
            i += 1;
            j += 1;
        } else if best[(i + 1) * width + j] >= best[i * width + j + 1] {
            i += 1;
        } else {
            j += 1;
        }
    }
    pairs
}

/// Whether `full` can be what became of `short` by filling in: the same line, or a line that
/// was left open (`Plan:`, `- [ ]`, `- `) and now goes on.
fn filled_in(short: &str, full: &str) -> bool {
    let open = short.trim_end();
    open == full.trim_end() || (full.starts_with(open) && (open.trim().is_empty() || open.ends_with(':') || open.ends_with("[ ]") || matches!(open.trim_start(), "-" | "*" | "+")))
}

/// Whether every line of `short` is still in `full`, in the same order.
fn holds_all(full: &[String], short: &[String]) -> bool {
    let mut rest = full.iter();
    short.iter().filter(|line| !line.trim().is_empty()).all(|line| rest.any(|other| filled_in(line, other)))
}

const fn is_even(n: usize) -> bool {
    n % 2 == 0
}

/// Lines that open or close something that spans lines (code, a formula).
fn fences(lines: &[String]) -> usize {
    lines.iter().filter(|l| l.trim_start().starts_with("```") || l.trim_start().starts_with("~~~") || l.trim() == "$$").count()
}

fn is_item(line: &str) -> bool {
    let line = line.trim_start();
    line.starts_with("- ") || line.starts_with("* ") || line.starts_with("+ ")
}

/// The lines of both, one after the other, where each has lines of its own.
fn both_parts(out: &mut Vec<String>, first: &[String], second: &[String]) -> bool {
    if first.iter().all(|l| l.trim().is_empty()) || second.iter().all(|l| l.trim().is_empty()) {
        out.extend(if holds_all(first, second) { first } else { second }.iter().cloned());
        return true;
    }
    // Never in the middle of code or a formula, nor in a table or a box, whose lines belong together.
    let whole = |part: &[String]| is_even(fences(part)) && !part.iter().any(|l| l.trim_start().starts_with(['|', '>', '<']));
    if !is_even(fences(out)) || !whole(first) || !whole(second) {
        return false;
    }
    out.extend(first.iter().cloned());
    let (last, next) = (first.last().map_or("", String::as_str), second.first().map_or("", String::as_str));
    if !last.trim().is_empty() && !next.trim().is_empty() && !(is_item(last) && is_item(next)) {
        out.push(String::new());
    }
    out.extend(second.iter().cloned());
    true
}

fn lines_of_both(a: &[String], b: &[String]) -> Option<Vec<String>> {
    let pairs = common(a, b);
    // The same beginning is what says that these are one page and not two with the same name.
    let begins_alike = pairs.iter().enumerate().take_while(|(n, (i, j))| n == i && n == j).any(|(_, (i, _))| !a[*i].trim().is_empty());
    if !begins_alike {
        return None;
    }
    let mut out = Vec::new();
    let (mut ai, mut bi) = (0, 0);
    for (i, j) in pairs.into_iter().chain([(a.len(), b.len())]) {
        if !both_parts(&mut out, &a[ai..i], &b[bi..j]) {
            return None;
        }
        if let Some(line) = a.get(i) {
            out.push(line.clone());
        }
        (ai, bi) = (i + 1, j + 1);
    }
    Some(out)
}

/// One page out of two that were made with the same name, or `None` to keep both. The result
/// does not depend on which device asks, so three devices end up with the same page too.
pub fn join(mine: &str, theirs: &str) -> Option<String> {
    if mine.len() > MAX_MERGE_BYTES || theirs.len() > MAX_MERGE_BYTES {
        return None;
    }
    let (first, second) = if mine <= theirs { (mine, theirs) } else { (theirs, mine) };
    let (a, b) = (read_page(&first.replace("\r\n", "\n")), read_page(&second.replace("\r\n", "\n")));
    if a.front != b.front {
        return None;
    }
    if a.body.len() > MAX_LINES || b.body.len() > MAX_LINES {
        return None;
    }
    let id = match (&a.id, &b.id) {
        (Some(x), Some(y)) => Some(x.min(y)),
        (x, y) => x.as_ref().or(y.as_ref()),
    }
    .map(String::as_str);
    let trimmed = |lines: &[String]| lines.join("\n").trim_end().to_string();
    let body = if trimmed(&a.body) == trimmed(&b.body) {
        a.body
    } else if holds_all(&b.body, &a.body) {
        b.body
    } else if holds_all(&a.body, &b.body) {
        a.body
    } else {
        lines_of_both(&a.body, &b.body)?
    };
    let page = write_page(&a.front, id, &body);
    Some(if mine.contains("\r\n") && theirs.contains("\r\n") { page.replace('\n', "\r\n") } else { page })
}

#[cfg(test)]
mod tests {
    use super::join;

    const A: &str = "11111111-1111-1111-1111-111111111111";
    const B: &str = "22222222-2222-2222-2222-222222222222";

    fn page(id: &str, body: &str) -> String {
        format!("---\nid: {id}\n---\n\n{body}")
    }

    /// Joined both ways round, which must give the same.
    fn both(a: &str, b: &str) -> Option<String> {
        let one = join(a, b);
        assert_eq!(one, join(b, a), "the same on both devices");
        one
    }

    #[test]
    fn the_same_text_is_one_page_whatever_the_id_or_line_endings() {
        assert_eq!(both(&page(A, "# Day\n"), &page(B, "# Day\n")), Some(page(A, "# Day\n")));
        assert_eq!(both(&page(B, "# Day\r\nx\r\n").replace("---\n", "---\r\n"), &page(A, "# Day\nx\n")), Some(page(A, "# Day\nx\n")));
        assert_eq!(both(&page(A, ""), &page(B, "")), Some(page(A, "")));
        assert_eq!(both("plain\n", &page(B, "plain\n")), Some(page(B, "plain\n")));
        let crlf = |id| page(id, "# Day\n").replace('\n', "\r\n");
        assert_eq!(both(&crlf(A), &crlf(B)), Some(crlf(A)));
    }

    #[test]
    fn the_page_that_was_written_in_wins_from_the_untouched_template() {
        let template = "# Day\n\nPlan:\n\n- [ ]\n\n## Notes\n";
        let used = "# Day\n\nPlan: study\n\n- [ ] read\n- [ ] run\n\n## Notes\n\nIt rained.\n";
        assert_eq!(both(&page(B, template), &page(A, used)), Some(page(A, used)));
        assert_eq!(both(&page(A, template), &page(B, used)), Some(page(A, used)));
    }

    #[test]
    fn lines_of_both_are_kept_under_the_same_beginning() {
        let a = "# Day\n\n## Tasks\n- [ ] read\n\n## Notes\nPhone note.\n";
        let b = "# Day\n\n## Tasks\n- [ ] run\n\n## Notes\nLaptop note.\n";
        let joined = both(&page(A, a), &page(B, b)).expect("joined");
        assert_eq!(joined, page(A, "# Day\n\n## Tasks\n- [ ] read\n- [ ] run\n\n## Notes\nPhone note.\n\nLaptop note.\n"));
        for line in a.lines().chain(b.lines()) {
            assert!(joined.contains(line), "{line}");
        }
    }

    #[test]
    fn anything_unsure_keeps_both() {
        assert_eq!(both(&page(A, "Milk\n"), &page(B, "Bread\n")), None, "no shared beginning");
        assert_eq!(both(&page(A, "yes\n"), &page(B, "yes, we went\n")), None);
        assert_eq!(both("---\nid: 7\n---\nx\n", "---\nid: 8\n---\nx\n"), None, "an id of the person's own");
        assert_eq!(both("---\ntags: a\n---\nx\n", "---\ntags: b\n---\nx\n"), None, "other properties");
        assert_eq!(both("# T\n```\na\n```\n", "# T\n```\nb\n```\n"), None, "inside code");
        assert_eq!(both("# T\n\n| a |\n| - |\n| 1 |\n", "# T\n\n| a |\n| - |\n| 2 |\n"), None, "inside a table");
    }
}
