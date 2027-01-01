// Picks the parts of a long text that fit a question. A model on someone's own computer can read only so
// much at once, and sending the beginning of a page would hide everything that stands further on.
// Plain counting of words: no model, nothing to download, the same answer every time.

const PIECE = 600;
export const GAP = "[...]";

// Words that say nothing about the subject, in the languages the app is used in most.
const EMPTY = new Set("the and for are was were that this with from what which when where who whom why how does did can could should would have has had not but you your about into than then there their they them its page note notes please explain give make tell een het der van dat die dit deze voor met aan uit niet maar ook als dan bij door over naar wat welke welk wie waar waarom wanneer hoe wordt worden zijn was waren heeft hebben kan kunnen moet moeten mijn jouw pagina leg geef maak noem und das die den dem ist sind wie was warum".split(" "));

/** The words of a text that carry its subject. Numbers count, however short: "day 7" is about the 7. */
export function subjectWords(text) {
  const words = String(text).toLowerCase().match(/[\p{L}\d]+/gu) || [];
  return [...new Set(words.filter((word) => /\d/.test(word) || (word.length > 2 && !EMPTY.has(word))))];
}

// "leaf" and "leafs", "enzym" and "enzymen": the same beginning is enough for a longer word.
const begin = (word) => (/\d/.test(word) || word.length < 5 ? word : word.slice(0, Math.max(4, word.length - 3)));
const same = (a, b) => a === b || (a.length > 4 && b.length > 4 && (a.startsWith(begin(b)) || b.startsWith(begin(a))));

/** Cuts a text into pieces at empty lines and headings, and a very long paragraph at the end of a line or sentence. */
export function splitText(text) {
  const pieces = [];
  let heading = "";
  let held = "";
  const keep = () => {
    if (held.trim()) pieces.push({ heading, text: held.replace(/\n+$/, "") });
    held = "";
  };
  for (const block of String(text).split(/\n{2,}|\n(?=#{1,6} )/)) {
    const title = /^#{1,6} .*/.exec(block)?.[0];
    if (title) {
      keep();
      heading = title;
    }
    let rest = block;
    while (rest.length > PIECE) {
      keep();
      const part = rest.slice(0, PIECE);
      const line = part.lastIndexOf("\n");
      const sentence = part.lastIndexOf(". ") + 1;
      const space = part.lastIndexOf(" ");
      let at = [line, sentence, space].find((end) => end > PIECE / 3) || PIECE;
      // Never through the middle of a letter that takes two places, such as an emoji.
      if (/[\uD800-\uDBFF]/.test(rest[at - 1])) at -= 1;
      pieces.push({ heading, text: rest.slice(0, at) });
      rest = rest.slice(at).replace(/^[ \n]/, "");
    }
    if (held && held.length + rest.length > PIECE) keep();
    held += `${held ? "\n\n" : ""}${rest}`;
  }
  keep();
  return pieces;
}

// How well each piece fits: a word that stands in few pieces says more than one that stands in all of them.
function scores(pieces, wanted) {
  const found = pieces.map((piece) => {
    const words = subjectWords(`${piece.heading} ${piece.text}`);
    return wanted.map((word) => words.some((one) => same(one, word)));
  });
  const weight = wanted.map((_, i) => {
    const times = found.filter((row) => row[i]).length;
    return times ? Math.log(1 + pieces.length / times) : 0;
  });
  return found.map((row) => row.reduce((sum, yes, i) => sum + (yes ? weight[i] : 0), 0));
}

/**
 * At most `room` characters of `text`: all of it when it fits, or else the pieces that fit the question, in the
 * order of the page with GAP where something is left out. Every piece is word for word, so a change that copies
 * words from it can still be found on the page. Without a word to go by, pieces from all over the text are taken.
 * Returns { text, cut }.
 */
export function pickPieces(text, question, room) {
  if (text.length <= room) return { text, cut: false };
  const pieces = splitText(text);
  const marks = scores(pieces, subjectWords(question));
  const order = pieces.map((_, i) => i);
  if (marks.some((mark) => mark > 0)) {
    // Beside a good piece often stands the rest of the same story, so its neighbours come before the others.
    const near = marks.map((mark, i) => mark + 0.3 * Math.max(marks[i - 1] || 0, marks[i + 1] || 0));
    order.sort((a, b) => near[b] - near[a] || a - b);
  } else {
    const share = Math.max(1, Math.ceil(pieces.length / Math.max(1, Math.floor(room / PIECE))));
    order.sort((a, b) => (a % share) - (b % share) || a - b);
  }
  const taken = new Set();
  let left = room;
  for (const at of order) {
    const cost = pieces[at].text.length + pieces[at].heading.length + GAP.length + 4;
    if (cost > left) continue;
    taken.add(at);
    left -= cost;
  }
  if (!taken.size) return { text: text.slice(0, Math.max(0, room)), cut: true };
  const out = [];
  let before = -1;
  for (const at of [...taken].sort((a, b) => a - b)) {
    const { heading, text: words } = pieces[at];
    const jumped = at !== before + 1;
    if (jumped) out.push(GAP);
    // After a jump the reader has to know again under which heading this stood.
    if (jumped && heading && !words.startsWith(heading)) out.push(heading);
    out.push(words);
    before = at;
  }
  if (before < pieces.length - 1) out.push(GAP);
  return { text: out.join("\n\n"), cut: true };
}
