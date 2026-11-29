// Footnotes (0.8.0): `[^1]` in the text and `[^1]: the note` as a line of its own, as in
// Obsidian. The rules for where a mark starts and ends, and checks that the editor keeps every
// mark exactly. No editor code here, so it can be tested on its own.
//
// A mark is `[^` and a label of letters, digits, `-` or `_` and `]`, not followed by `:` (that
// would be the note itself). The note lines stay plain text blocks, exactly as written.

/** A label longer than this is not taken as a footnote. */
export const LABEL_LIMIT = 40;

const LABEL = `[A-Za-z0-9_-]{1,${LABEL_LIMIT}}`;
const MARK_AT_START = new RegExp(`^\\[\\^(${LABEL})\\](?!:)`);
const NOTE_LINE = new RegExp(`^\\[\\^(${LABEL})\\]:[ \\t]?(.*)$`);
const CODE_SPAN = /(`+)[\s\S]*?\1/g;

/** Reads a footnote mark at the very start of `src`, or returns null. */
export function footnoteAt(src) {
  const match = MARK_AT_START.exec(src);
  return match ? { raw: match[0], label: match[1] } : null;
}

/** Every footnote mark in a line of markdown, in order, by label. Code spans are left out. */
export function footnotesIn(text) {
  const plain = text.replace(CODE_SPAN, (code) => " ".repeat(code.length));
  const found = [];
  for (let i = 0; i < plain.length; i++) {
    if (plain[i] === "\\") {
      i++;
      continue;
    }
    if (plain[i] !== "[") continue;
    const hit = footnoteAt(plain.slice(i));
    if (hit) {
      found.push(hit.label);
      i += hit.raw.length - 1;
    }
  }
  return found;
}

export function hasFootnotes(text) {
  return footnotesIn(text).length > 0;
}

/** True when `base` (what the editor would write) has exactly the marks of `src`. */
export function sameFootnotes(src, base) {
  const a = footnotesIn(src);
  const b = footnotesIn(base);
  return a.length === b.length && a.every((label, index) => label === b[index]);
}

/** The note of a footnote line (`[^1]: text`), as `{ label, text }`, or null. */
export function readNoteLine(line) {
  const match = NOTE_LINE.exec(line);
  return match ? { label: match[1], text: match[2] } : null;
}

/**
 * The notes in a page's text blocks, by label. A note can go on over the following lines
 * when they are indented, as in Obsidian; those lines are joined with a space for showing.
 */
export function notesIn(sources) {
  const notes = new Map();
  for (const src of sources) {
    const lines = String(src).split("\n");
    for (let i = 0; i < lines.length; i++) {
      const note = readNoteLine(lines[i]);
      if (!note || notes.has(note.label)) continue;
      let text = note.text;
      while (i + 1 < lines.length && /^( {2,}|\t)\S/.test(lines[i + 1])) text += " " + lines[++i].trim();
      notes.set(note.label, text);
    }
  }
  return notes;
}

/** The next free number label for a new footnote, given the labels already used. */
export function nextLabel(used) {
  let n = 1;
  const taken = new Set(used);
  while (taken.has(String(n))) n++;
  return String(n);
}
