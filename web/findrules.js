// The plain rules of finding a word in the text of a page. No page or library code in here, so
// the tests can load it on their own.
//
// Case is ignored. Some letters change length when they are made small (a capital dotted I
// becomes two characters), so the text is made small one character at a time and every character
// remembers where it came from; a hit is always reported in positions of the text as it was.

/** The most hits one search gives, so a word that is everywhere cannot use all the memory. */
export const FIND_LIMIT = 2000;

/** The text in small letters, and for each of its characters the index it came from. */
export function foldText(text) {
  let folded = "";
  const from = [];
  const source = String(text);
  for (let i = 0; i < source.length; i++) {
    const small = source[i].toLowerCase();
    for (let j = 0; j < small.length; j++) from.push(i);
    folded += small;
  }
  return { folded, from };
}

/**
 * Every place `needle` occurs in `text`, as `{ start, end }` (end is just after the last
 * character), in reading order and never overlapping, at most `limit`. A needle that is empty
 * after trimming finds nothing.
 */
export function findAll(text, needle, limit = FIND_LIMIT) {
  const word = String(needle || "").trim().toLowerCase();
  const out = [];
  if (!word) return out;
  const { folded, from } = foldText(text);
  let at = 0;
  while (out.length < limit) {
    const found = folded.indexOf(word, at);
    if (found === -1) break;
    const last = found + word.length - 1;
    out.push({ start: from[found], end: from[last] + 1 });
    at = found + word.length;
  }
  return out;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Finds `query` in a list of text pieces read as one run of text (0.8.9). A PDF reports a line in
 * several pieces wherever the look changes ("Muscularis: 3" and "layers" are two pieces), so a
 * hit may reach over the cut between pieces. Case is ignored. A space in the query matches any
 * amount of white space, also none and also a non-breaking one, because the space between two
 * pieces is often not in either of them. The letters of the query are letters, not a pattern.
 *
 * Returns, in reading order and never overlapping, at most `limit` hits, each as
 * `[{ piece, start, end }]`: one entry for each piece the hit touches, with its letters inside
 * that piece (a hit inside one piece has one entry).
 */
export function findAcross(pieces, query, limit = FIND_LIMIT) {
  const words = String(query || "").trim().split(/\s+/).filter(Boolean);
  const out = [];
  if (!words.length) return out;
  const pattern = new RegExp(words.map((word) => escapeRegExp(foldText(word).folded)).join("\\s*"), "g");
  const texts = pieces.map(String);
  const starts = [];
  let joined = "";
  for (const text of texts) {
    starts.push(joined.length);
    joined += text;
  }
  const { folded, from } = foldText(joined);
  let piece = 0;
  for (let found = pattern.exec(folded); found && out.length < limit; found = pattern.exec(folded)) {
    // The hit in the letters of the text as it was (made small, letters can change places).
    const start = from[found.index];
    const end = from[found.index + found[0].length - 1] + 1;
    const parts = [];
    // Hits come in order, so the search for the piece carries on from the last one.
    while (piece + 1 < texts.length && starts[piece + 1] <= start) piece++;
    for (let at = piece; at < texts.length && starts[at] < end; at++) {
      const first = Math.max(start, starts[at]) - starts[at];
      const last = Math.min(end, starts[at] + texts[at].length) - starts[at];
      if (last > first) parts.push({ piece: at, start: first, end: last });
    }
    if (parts.length) out.push(parts);
  }
  return out;
}

/**
 * Puts the hits of the text blocks and of the PDF blocks of a page into one list in reading
 * order. `text` is `[{ pos }]`, `pdf` is `[{ pos, count }]` (a block's place in the page and
 * how many hits it has). Returns `[{ kind: "text", index }]` and `[{ kind: "pdf", block, index }]`
 * where `index` counts inside its own source.
 */
export function orderHits(text, pdf) {
  const list = text.map((hit, index) => ({ kind: "text", index, pos: hit.pos, sub: 0 }));
  pdf.forEach((block, b) => {
    for (let index = 0; index < block.count; index++) list.push({ kind: "pdf", block: b, index, pos: block.pos, sub: index + 1 });
  });
  list.sort((a, b) => a.pos - b.pos || a.sub - b.sub);
  return list.map(({ pos, sub, ...rest }) => rest);
}
