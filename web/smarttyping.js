// Smart typing: a few arrows are put in place as they are typed. The note then holds the arrow
// itself, which every markdown app shows. Backspace straight after puts the typed signs back
// (Tiptap's input rules do that), and nothing is touched in code or formulas.

import { Extension, InputRule } from "@tiptap/core";

// Longest first. "←>" is what is there after typing "<->": the "<-" has already become "←".
// `not` is a character before the signs that means something else is being typed ("-->", "!=>").
export const ARROWS = [
  { typed: "<=>", arrow: "⇔" },
  { typed: "←>", arrow: "↔" },
  { typed: "->", arrow: "→", not: "-" },
  { typed: "=>", arrow: "⇒", not: "=<>!" },
  { typed: "<-", arrow: "←" },
];

// True inside something that is read as written: code or a formula that is being typed and not yet
// closed, or the name of a linked page. A "$" followed by a space is money, not a formula.
function readAsWritten(before) {
  if ((before.match(/`/g) || []).length % 2 === 1) return true;
  if (before.lastIndexOf("[[") > before.lastIndexOf("]]")) return true;
  const open = before.replace(/\$[^$\s](?:[^$]*[^$\s\\])?\$/g, "");
  return /\$(?!\s)/.test(open);
}

/** The arrow to put in for the text of a line up to the cursor, as `{ index, text, arrow }`, or null. */
export function arrowAt(text) {
  for (const rule of ARROWS) {
    if (!text.endsWith(rule.typed)) continue;
    const index = text.length - rule.typed.length;
    if (rule.not && index > 0 && rule.not.includes(text[index - 1])) return null;
    if (readAsWritten(text.slice(0, index))) return null;
    return { index, text: rule.typed, arrow: rule.arrow };
  }
  return null;
}

// `enabled()` is read at each key press, so the switch in Settings works at once.
export const SmartTyping = Extension.create({
  name: "smartTyping",
  addOptions() {
    return { enabled: () => true };
  },
  addInputRules() {
    return [
      new InputRule({
        find: (text) => {
          const hit = this.options.enabled() ? arrowAt(text) : null;
          return hit ? { index: hit.index, text: hit.text, data: { arrow: hit.arrow } } : null;
        },
        handler: ({ state, range, match }) => {
          state.tr.insertText(match.data.arrow, range.from, range.to);
        },
      }),
    ];
  },
});
