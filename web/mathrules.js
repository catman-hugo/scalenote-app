// Math in the text (0.8.0): the rules for where a formula starts and ends, and checks that the
// editor keeps every formula exactly as it was written. No editor code here, so it can be
// tested on its own.
//
// The rules follow Obsidian, so a page reads the same in both:
//   - `$x^2$` in a sentence: the dollar signs must hug the formula (no space just inside them),
//     and no digit may follow the closing one, so "it costs $5 and $6" stays text;
//   - `$$ ... $$` as a block of its own: either on one line, or with each `$$` on a line of its
//     own and the formula on the lines between (no empty line inside).
// A backslash before a dollar sign (`\$`) is a plain dollar sign.

/** Formulas longer than this stay plain text: a page cannot make the app work on a giant one. */
export const MATH_LIMIT = 4000;

// One inline formula at the start of `src`. Group 1 is the formula exactly as written.
const INLINE_AT_START = /^\$((?:[^\s$\\]|\\[\s\S])(?:(?:[^$\\\n]|\\[\s\S])*?(?:[^\s$\\]|\\[\s\S]))?)\$(?!\d)/;

/** Reads an inline formula at the very start of `src`, or returns null. */
export function inlineMathAt(src) {
  const match = INLINE_AT_START.exec(src);
  if (!match || match[1].length > MATH_LIMIT) return null;
  return { raw: match[0], latex: match[1] };
}

// Code spans are taken out first: a `$` inside `code` is code, not math.
const CODE_SPAN = /(`+)[\s\S]*?\1/g;

/**
 * Every inline formula in a line of markdown, in order, as written. Used to check that the
 * editor writes back the same formulas it read (see `sameMath`).
 */
export function inlineMathIn(text) {
  const plain = text.replace(CODE_SPAN, (code) => " ".repeat(code.length));
  const found = [];
  let i = 0;
  while (i < plain.length) {
    const ch = plain[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "$") {
      // `$$` inside a line is not inline math; it is left alone.
      if (plain[i + 1] === "$") {
        i += 2;
        continue;
      }
      const hit = inlineMathAt(plain.slice(i));
      if (hit) {
        found.push(hit.latex);
        i += hit.raw.length;
        continue;
      }
    }
    i++;
  }
  return found;
}

export function hasMath(text) {
  return inlineMathIn(text).length > 0;
}

/** True when `base` (what the editor would write) has exactly the formulas of `src`. */
export function sameMath(src, base) {
  const a = inlineMathIn(src);
  const b = inlineMathIn(base);
  return a.length === b.length && a.every((latex, index) => latex === b[index]);
}

// ---------- blocks ----------

const FENCE_LINE = /^\$\$[ \t]*$/;
const ONE_LINE = /^\$\$((?:[^$\\]|\\[\s\S])+?)\$\$[ \t]*$/;

/** True when the line at `index` opens a math block (one line, or `$$` alone). */
export function opensMathBlock(line) {
  return FENCE_LINE.test(line) || ONE_LINE.test(line);
}

/**
 * Where the math block that starts at `lines[i]` ends (an index into `lines`), or -1 when it is
 * not a well formed math block. `lines` are plain strings without line ends.
 */
export function mathBlockEnd(lines, i) {
  const first = lines[i];
  if (ONE_LINE.test(first)) return i;
  if (!FENCE_LINE.test(first)) return -1;
  for (let j = i + 1; j < lines.length; j++) {
    if (FENCE_LINE.test(lines[j])) return j > i + 1 ? j : -1;
    if (lines[j].trim() === "") return -1;
  }
  return -1;
}

/**
 * Reads a math block's text into `{ latex, oneLine }`, or null. The formula is kept exactly as
 * written; `oneLine` says which of the two shapes to write back.
 */
export function readMathBlock(src) {
  const lines = src.split("\n");
  if (lines.length === 1) {
    const match = ONE_LINE.exec(lines[0]);
    if (!match || /[ \t]$/.test(lines[0])) return null;
    return match[1].length > MATH_LIMIT ? null : { latex: match[1], oneLine: true };
  }
  if (lines[0] !== "$$" || lines[lines.length - 1] !== "$$") return null;
  const latex = lines.slice(1, -1).join("\n");
  if (latex.trim() === "" || latex.length > MATH_LIMIT || lines.slice(1, -1).some((line) => line.trim() === "")) return null;
  return { latex, oneLine: false };
}

/** Writes a math block back in the shape it was read in. */
export function writeMathBlock({ latex, oneLine }) {
  const text = String(latex || "");
  return oneLine && !text.includes("\n") ? `$$${text}$$` : `$$\n${text}\n$$`;
}

// ---------- showing a formula ----------

/**
 * The KaTeX settings. MathML is the only output: it needs no style sheet or font files, and the
 * app's content rules forbid the inline styles of KaTeX's other output. `trust: false` keeps
 * commands like \href and \includegraphics off; the size limits keep a hostile formula from
 * making the page huge or slow.
 */
export function katexOptions(displayMode) {
  return { output: "mathml", displayMode, throwOnError: true, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500 };
}
