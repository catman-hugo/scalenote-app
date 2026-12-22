//! Ink from a reader (0.9.1): the one thing a reader may send back.
//!
//! A reader (the 3DS app) may not change any file here (exchange.rs refuses `PUT`, `DEL` and the
//! rest). To write on a page it sends one more request, `INK`: the strokes it drew since its last
//! sync, as a small file, for one page's drawing. This device checks every stroke itself, then
//! adds the strokes to the page's `.canvas.json`. It never replaces the drawing, never removes
//! or changes a stroke that is already there, and only touches the drawing of a page that was
//! chosen for this reader.
//!
//! Strokes carry no id in a drawing file, so a stroke that is already in the drawing exactly
//! (same colour, width and points) is not added twice. That makes a repeated send safe when the
//! answer was lost on the way.

use super::files::{self, Done, Expect};
use super::manifest::hash_bytes;
use super::{Result, SyncError};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::Path;

/// The most a reader may send in one go. A 3DS drawing session is small.
pub const MAX_INK_BYTES: usize = 2 * 1024 * 1024;
/// The limits of the drawing format (web/canvasrules.js `LIMITS`), repeated here because this is
/// the side that decides what goes into a file.
const MAX_ITEMS: usize = 20_000;
const MAX_POINTS_PER_STROKE: usize = 5_000;
const MAX_TOTAL_POINTS: usize = 1_000_000;
const MAX_COORDINATE: f64 = 1_000_000.0;
/// The newest drawing format this device writes (web/canvasrules.js `FORMAT`).
const NEWEST_FORMAT: i64 = 7;
/// The colours of the pen palette, in the order of web/canvasrules.js `PEN_COLOURS`.
const PEN_COLOURS: [&str; 17] = [
    "red", "orange", "yellow", "lime", "green", "sky", "blue", "navy", "indigo", "purple", "raspberry", "pink", "ink", "charcoal", "grey",
    "silver", "white",
];

/// Whether `path` is the drawing of a page the reader was given: `Plan.canvas.json` is allowed
/// when `Plan.md` is. The drawing itself may not exist yet.
pub fn is_ink_target(allowed: &BTreeSet<String>, path: &str) -> bool {
    let Some(stem) = path.strip_suffix(".canvas.json") else { return false };
    !stem.is_empty() && allowed.contains(&format!("{stem}.md"))
}

fn number(value: &Value) -> Option<f64> {
    value.as_f64().filter(|n| n.is_finite())
}

/// One stroke from the reader, rebuilt with only the fields the drawing format knows. `None` when
/// anything about it is wrong.
fn clean_stroke(item: &Value) -> Option<Value> {
    let object = item.as_object()?;
    let tool = object.get("tool")?.as_str()?;
    if tool != "pen" && tool != "highlighter" {
        return None;
    }
    let colour = object.get("color")?.as_str()?;
    if !PEN_COLOURS.contains(&colour) {
        return None;
    }
    let width = number(object.get("width")?)?;
    if width <= 0.0 || width > 100.0 {
        return None;
    }
    let points = object.get("points")?.as_array()?;
    if points.is_empty() || points.len() > MAX_POINTS_PER_STROKE {
        return None;
    }
    let mut clean = Vec::with_capacity(points.len());
    for point in points {
        let parts = point.as_array().filter(|p| p.len() == 3)?;
        let (x, y, pressure) = (number(&parts[0])?, number(&parts[1])?, number(&parts[2])?);
        if x.abs() > MAX_COORDINATE || y.abs() > MAX_COORDINATE || !(0.0..=1.0).contains(&pressure) {
            return None;
        }
        clean.push(json!([x, y, pressure]));
    }
    Some(json!({ "tool": tool, "color": colour, "width": width, "points": clean }))
}

/// The strokes in what a reader sent (`{"format":1,"items":[...]}`). All or nothing: one bad
/// stroke refuses the lot, so a damaged file never half applies.
pub fn read_strokes(body: &[u8]) -> Result<Vec<Value>> {
    if body.len() > MAX_INK_BYTES {
        return Err(SyncError::Refused("ink too big"));
    }
    let data: Value = serde_json::from_slice(body).map_err(|_| SyncError::Refused("ink damaged"))?;
    let list = data.get("items").and_then(Value::as_array).ok_or(SyncError::Refused("ink damaged"))?;
    if list.is_empty() || list.len() > MAX_ITEMS {
        return Err(SyncError::Refused("ink damaged"));
    }
    list.iter().map(|item| clean_stroke(item).ok_or(SyncError::Refused("ink damaged"))).collect()
}

fn point_count(items: &[Value]) -> usize {
    items.iter().filter_map(|i| i.get("points").and_then(Value::as_array)).map(Vec::len).sum()
}

/// The drawing with the new strokes added after the existing items, as the text of the file. The
/// drawing that is there keeps everything else it has (paper, frames, animations, ink over the
/// text). A drawing that is missing becomes a new one. Refused: a drawing in the very old format
/// 1, a newer format than this device writes, or one that would pass the size limits.
pub fn join(current: Option<&[u8]>, strokes: &[Value]) -> Result<Vec<u8>> {
    let mut data: Value = match current {
        None => json!({ "format": 2, "items": [] }),
        Some(bytes) => serde_json::from_slice(bytes).map_err(|_| SyncError::Refused("drawing is damaged"))?,
    };
    let object = data.as_object_mut().ok_or(SyncError::Refused("drawing is damaged"))?;
    let format = object.get("format").and_then(Value::as_i64).ok_or(SyncError::Refused("drawing is damaged"))?;
    if !(2..=NEWEST_FORMAT).contains(&format) {
        return Err(SyncError::Refused("drawing format not supported"));
    }
    let items = object.get_mut("items").and_then(Value::as_array_mut).ok_or(SyncError::Refused("drawing is damaged"))?;
    let mut added = 0;
    for stroke in strokes {
        if !items.contains(stroke) {
            items.push(stroke.clone());
            added += 1;
        }
    }
    if added == 0 {
        // Everything was there already (a resend): the drawing stays byte for byte.
        return current.map(<[u8]>::to_vec).ok_or(SyncError::Refused("nothing to add"));
    }
    if items.len() > MAX_ITEMS || point_count(items) > MAX_TOTAL_POINTS {
        return Err(SyncError::Refused("drawing would be too big"));
    }
    serde_json::to_vec(&data).map_err(|_| SyncError::Refused("drawing is damaged"))
}

/// Adds a reader's strokes to the drawing at `path` in the notes folder. A few tries, because the
/// drawing may change here between reading and writing; the write itself only happens if the file
/// is still what was read (files.rs).
pub fn apply(root: &Path, path: &str, body: &[u8]) -> Result<Done> {
    let strokes = read_strokes(body)?;
    for _ in 0..3 {
        let found = read_current(root, path)?;
        let (current, expect) = match &found {
            Some((hash, bytes)) => (Some(bytes.as_slice()), Expect::Hash(hash.as_str())),
            None => (None, Expect::Absent),
        };
        let joined = join(current, &strokes)?;
        if current == Some(joined.as_slice()) {
            return Ok(Done::Applied);
        }
        if let Done::Applied = files::put(root, path, expect, &joined, None)? {
            return Ok(Done::Applied);
        }
    }
    Ok(Done::Changed)
}

fn read_current(root: &Path, path: &str) -> Result<Option<(String, Vec<u8>)>> {
    let Some(hash) = files::current_hash(root, path)? else { return Ok(None) };
    Ok(files::read_expected(root, path, &hash)?.map(|bytes| (hash_bytes(&bytes), bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stroke(x: f64) -> Value {
        json!({ "tool": "pen", "color": "blue", "width": 4.0, "points": [[x, 1.0, 0.5], [x + 1.0, 2.0, 0.5]] })
    }

    fn body(items: Vec<Value>) -> Vec<u8> {
        serde_json::to_vec(&json!({ "format": 1, "items": items })).expect("json")
    }

    #[test]
    fn only_the_drawing_of_a_chosen_page_is_a_target() {
        let allowed: BTreeSet<String> = ["Year 1/Biology.md".to_string()].into();
        assert!(is_ink_target(&allowed, "Year 1/Biology.canvas.json"));
        assert!(!is_ink_target(&allowed, "Year 1/Chemistry.canvas.json"));
        assert!(!is_ink_target(&allowed, "Year 1/Biology.md"));
        assert!(!is_ink_target(&allowed, "Year 1/Biology.canvas.json.md"));
        assert!(!is_ink_target(&allowed, ".canvas.json"));
    }

    #[test]
    fn good_strokes_are_rebuilt_with_known_fields_only() {
        let mut item = stroke(1.0);
        item["evil"] = json!("<script>");
        item["__proto__"] = json!({ "x": 1 });
        let strokes = read_strokes(&body(vec![item])).expect("read");
        assert_eq!(strokes, vec![stroke(1.0)]);
    }

    #[test]
    fn one_bad_stroke_refuses_everything() {
        let bad = [
            json!({ "tool": "eraser", "color": "blue", "width": 4, "points": [[0, 0, 0.5]] }),
            json!({ "tool": "pen", "color": "mauve", "width": 4, "points": [[0, 0, 0.5]] }),
            json!({ "tool": "pen", "color": "blue", "width": 0, "points": [[0, 0, 0.5]] }),
            json!({ "tool": "pen", "color": "blue", "width": 101, "points": [[0, 0, 0.5]] }),
            json!({ "tool": "pen", "color": "blue", "width": 4, "points": [] }),
            json!({ "tool": "pen", "color": "blue", "width": 4, "points": [[0, 0]] }),
            json!({ "tool": "pen", "color": "blue", "width": 4, "points": [[0, 0, 1.5]] }),
            json!({ "tool": "pen", "color": "blue", "width": 4, "points": [[2000000, 0, 0.5]] }),
            json!({ "tool": "pen", "color": "blue", "width": 4, "points": [["a", 0, 0.5]] }),
            json!({ "tool": "shape", "kind": "line", "color": "blue", "width": 4, "a": [0, 0], "b": [1, 1] }),
            json!("text"),
        ];
        for item in bad {
            assert!(read_strokes(&body(vec![stroke(1.0), item.clone()])).is_err(), "{item}");
        }
        assert!(read_strokes(b"not json").is_err());
        assert!(read_strokes(&body(vec![])).is_err());
        assert!(read_strokes(br#"{"format":1}"#).is_err());
        let too_long: Vec<Value> = (0..=MAX_ITEMS).map(|i| stroke(i as f64)).collect();
        assert!(read_strokes(&body(too_long)).is_err());
        let huge = vec![b' '; MAX_INK_BYTES + 1];
        assert!(read_strokes(&huge).is_err());
    }

    #[test]
    fn a_stroke_with_too_many_points_is_refused() {
        let points: Vec<Value> = (0..=MAX_POINTS_PER_STROKE).map(|i| json!([i as f64, 0.0, 0.5])).collect();
        let long = json!({ "tool": "pen", "color": "red", "width": 2, "points": points });
        assert!(read_strokes(&body(vec![long])).is_err());
    }

    #[test]
    fn a_new_drawing_is_made_when_there_is_none() {
        let joined = join(None, &[stroke(1.0)]).expect("join");
        let data: Value = serde_json::from_slice(&joined).expect("json");
        assert_eq!(data["format"], 2);
        assert_eq!(data["items"], json!([stroke(1.0)]));
    }

    #[test]
    fn strokes_are_added_after_the_old_ones_and_the_rest_is_kept() {
        let old = json!({ "format": 7, "items": [stroke(9.0)], "paper": "grid", "ink": [{ "keep": "me" }], "animations": [] });
        let joined = join(Some(&serde_json::to_vec(&old).expect("json")), &[stroke(1.0)]).expect("join");
        let data: Value = serde_json::from_slice(&joined).expect("json");
        assert_eq!(data["items"], json!([stroke(9.0), stroke(1.0)]));
        assert_eq!(data["paper"], "grid");
        assert_eq!(data["ink"], json!([{ "keep": "me" }]));
        assert_eq!(data["format"], 7);
    }

    #[test]
    fn a_resend_changes_nothing() {
        let old = serde_json::to_vec(&json!({ "format": 2, "items": [stroke(1.0)] })).expect("json");
        let joined = join(Some(&old), &[stroke(1.0)]).expect("join");
        assert_eq!(joined, old);
        // Half new, half already there: only the new one is added.
        let joined = join(Some(&old), &[stroke(1.0), stroke(2.0)]).expect("join");
        let data: Value = serde_json::from_slice(&joined).expect("json");
        assert_eq!(data["items"], json!([stroke(1.0), stroke(2.0)]));
    }

    #[test]
    fn drawings_that_cannot_be_joined_safely_are_refused() {
        for old in [
            br#"{"format":1,"strokes":[]}"#.as_slice(),
            br#"{"format":8,"items":[]}"#,
            br#"{"format":"2","items":[]}"#,
            br#"{"format":2}"#,
            br#"[]"#,
            b"nope",
        ] {
            assert!(join(Some(old), &[stroke(1.0)]).is_err(), "{}", String::from_utf8_lossy(old));
        }
        let full: Vec<Value> = (0..MAX_ITEMS).map(|i| stroke(i as f64)).collect();
        let old = serde_json::to_vec(&json!({ "format": 2, "items": full })).expect("json");
        assert!(join(Some(&old), &[stroke(-5.0)]).is_err());
    }
}
