// The rules for copying and pasting as plain text. No editor code is in this file, so every rule
// can be tested on its own.

const MAX_PASTE = 500_000;

// Text that means something in markdown: a line that starts a block, or a mark inside a line.
const BLOCK_LINE = /^(?: {0,3}(?:#{1,6}[ \t]+\S|[-*+][ \t]+\S|\d{1,9}[.)][ \t]+\S|>[ \t]?\S|```|~~~)|\$\$)/m;
const TABLE = /^[ \t]*\|?.*\|.*\r?\n[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*\|/m;
const RULE_LINE = /\n[ \t]*\r?\n[ \t]*(?:-{3,}|\*{3,})[ \t]*(?:\r?\n|$)/;
const INLINE = /\[[^\]\n]+\]\((?:https?:|mailto:)[^)\s]+\)|\*\*[^*\s](?:[^*\n]*[^*\s])?\*\*|(?:^|[\s(])`[^`\n]+`|~~[^~\s][^~\n]*~~|==[^=\s](?:[^=\n]*[^=\s])?==|\[\[[^\]\n]+\]\]/;

/** Whether pasted text should be read as markdown. Ordinary sentences and addresses are not. */
export function looksLikeMarkdown(text) {
  if (text.length > MAX_PASTE) return false;
  return BLOCK_LINE.test(text) || TABLE.test(text) || RULE_LINE.test(text) || INLINE.test(text);
}

const indent = (text) => text.replace(/\n(?=[^\n])/g, "\n  ");

function inline(node) {
  if (node.type === "text") return node.text;
  switch (node.type) {
    case "hardBreak":
      return "\n";
    case "inlineMath":
      return `$${node.attrs.latex}$`;
    case "wikilink":
      return node.attrs.raw;
    case "footnoteRef":
      return `[^${node.attrs.label}]`;
    default:
      return (node.content || []).map(inline).join("");
  }
}

const inlineAll = (node) => (node.content || []).map(inline).join("");

// One list item: its own line, then anything under it pushed in.
function item(node, marker) {
  const [first, ...rest] = (node.content || []).map(block).filter(Boolean);
  return marker + [first || "", ...rest].map(indent).join("\n  ");
}

function block(node) {
  const content = node.content || [];
  const attrs = node.attrs || {};
  switch (node.type) {
    case "bulletList":
      return content.map((one) => item(one, "- ")).join("\n");
    case "orderedList":
      return content.map((one, index) => item(one, `${(attrs.start || 1) + index}. `)).join("\n");
    case "taskList":
      return content.map((one) => item(one, one.attrs && one.attrs.checked ? "[x] " : "[ ] ")).join("\n");
    case "listItem":
      return item(node, "- ");
    case "taskItem":
      return item(node, attrs.checked ? "[x] " : "[ ] ");
    case "table":
      return content.map(block).join("\n");
    case "tableRow":
      // A tab between the cells: a spreadsheet puts each in its own cell.
      return content.map((cell) => (cell.content || []).map(block).join(" ").replace(/\s+/g, " ").trim()).join("\t");
    case "callout":
      return [attrs.title, ...content.map(block)].filter(Boolean).join("\n");
    case "toggle":
      return [attrs.summary, ...content.map(block)].filter(Boolean).join("\n");
    case "columns":
    case "column":
    case "blockquote":
      return content.map(block).filter(Boolean).join("\n\n");
    case "mathBlock":
      return attrs.latex;
    case "imageBlock":
    case "pdfBlock":
      return attrs.alt;
    case "canvasBlock":
    case "animationBlock":
      return "";
    case "horizontalRule":
      return "---";
    case "rawBlock":
      return attrs.src;
    default:
      return inlineAll(node);
  }
}

const TEXT_BLOCKS = new Set(["paragraph", "heading", "codeBlock"]);

/**
 * The plain text of copied content. `nodes` is the copied content as json, and `partial` says that
 * the selection begins and ends inside the first and last block: words out of one list item are
 * then just words, without the bullet, and text out of one callout has no title.
 */
export function plainTextOf(nodes, partial) {
  let list = nodes;
  while (partial && list.length === 1 && list[0].content && !TEXT_BLOCKS.has(list[0].type) && (list[0].content.length === 1 || ["callout", "toggle", "blockquote"].includes(list[0].type))) {
    list = list[0].content;
  }
  if (list.length > 0 && ["tableRow", "listItem", "taskItem"].includes(list[0].type)) return list.map(block).join("\n");
  return list.map(block).filter((text) => text !== "").join("\n\n");
}
