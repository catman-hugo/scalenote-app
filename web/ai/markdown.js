// The assistant's answers, shown with their Markdown. A model's words are untrusted (a page it
// read may have told it what to write), so nothing here ever becomes HTML: the text is read into
// a small tree of known parts and each part is built as an element with its words set as text.
// Nothing is loaded from anywhere: there are no pictures, and a link is shown with its address
// as words, not as something to press.

const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const NUMBER = /^(\s*)(\d{1,6})[.)]\s+(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

// Code first, so marks inside it stay as they are. An underscore inside a word is not a mark.
const INLINE = /`([^`\n]+)`|\*\*(?=\S)([^\n]*?\S)\*\*|(?<![\w\\])__(?=\S)([^\n]*?\S)__(?!\w)|~~(?=\S)([^\n]*?\S)~~|(?<![*\w\\])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])|(?<![\w\\])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)|!?\[([^\]\n]*)\]\(([^()\s]*)\)/;

export function parseInline(text, depth = 0) {
  const parts = [];
  let rest = text;
  while (rest) {
    const found = depth < 4 ? INLINE.exec(rest) : null;
    if (!found) {
      parts.push(rest);
      break;
    }
    if (found.index) parts.push(rest.slice(0, found.index));
    const [whole, code, strong, strong2, gone, emphasis, emphasis2, label, address] = found;
    if (code !== undefined) parts.push({ type: "code", children: [code] });
    else if (strong ?? strong2) parts.push({ type: "strong", children: parseInline(strong ?? strong2, depth + 1) });
    else if (gone !== undefined) parts.push({ type: "del", children: parseInline(gone, depth + 1) });
    else if (emphasis ?? emphasis2) parts.push({ type: "em", children: parseInline(emphasis ?? emphasis2, depth + 1) });
    else parts.push(label && label !== address ? `${label} (${address})` : address);
    rest = rest.slice(found.index + whole.length);
  }
  return parts;
}

const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function parseMarkdown(source) {
  const lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let at = 0;
  const startsBlock = (line) => FENCE.test(line) || HEADING.test(line) || RULE.test(line) || BULLET.test(line) || NUMBER.test(line) || line.startsWith(">");
  while (at < lines.length) {
    const line = lines[at];
    let found;
    if (!line.trim()) at++;
    else if ((found = FENCE.exec(line))) {
      const fence = found[1];
      const code = [];
      for (at++; at < lines.length && !lines[at].trim().startsWith(fence); at++) code.push(lines[at]);
      at++;
      blocks.push({ type: "pre", text: code.join("\n") });
    } else if ((found = HEADING.exec(line))) {
      blocks.push({ type: "heading", level: found[1].length, children: parseInline(found[2]) });
      at++;
    } else if (RULE.test(line)) {
      blocks.push({ type: "hr" });
      at++;
    } else if (line.includes("|") && TABLE_RULE.test(lines[at + 1] || "") && lines[at + 1].includes("-")) {
      const head = cells(line).map((c) => parseInline(c));
      const rows = [];
      for (at += 2; at < lines.length && lines[at].includes("|"); at++) rows.push(cells(lines[at]).map((c) => parseInline(c)));
      blocks.push({ type: "table", head, rows });
    } else if (BULLET.test(line) || NUMBER.test(line)) {
      const ordered = NUMBER.test(line);
      const items = [];
      const start = ordered ? Number(NUMBER.exec(line)[2]) : 1;
      for (; at < lines.length; at++) {
        const bullet = BULLET.exec(lines[at]);
        const number = NUMBER.exec(lines[at]);
        const item = bullet || number;
        if (item) {
          // A change between points and numbers at the left edge starts a new list.
          if (items.length && !item[1].length && Boolean(number) !== ordered) break;
          items.push({ depth: Math.min(3, Math.floor(item[1].length / 2)), children: parseInline(item[item.length - 1]) });
        } else if (/^\s+\S/.test(lines[at]) && items.length) {
          items.at(-1).children.push(" ", ...parseInline(lines[at].trim()));
        } else if (lines[at].trim() || !(BULLET.test(lines[at + 1] || "") || NUMBER.test(lines[at + 1] || ""))) break;
      }
      blocks.push({ type: "list", ordered, start, items });
    } else if (line.startsWith(">")) {
      const quoted = [];
      for (; at < lines.length && lines[at].startsWith(">"); at++) quoted.push(lines[at].replace(/^>\s?/, ""));
      blocks.push({ type: "quote", children: parseInline(quoted.join("\n")) });
    } else {
      const words = [line];
      for (at++; at < lines.length && lines[at].trim() && !startsBlock(lines[at]); at++) words.push(lines[at]);
      blocks.push({ type: "paragraph", children: parseInline(words.join("\n")) });
    }
  }
  return blocks;
}

function element(tag, parts = []) {
  const node = document.createElement(tag);
  for (const part of parts) node.append(typeof part === "string" ? part : element(part.type, part.children));
  return node;
}

function block(part) {
  if (part.type === "heading") {
    const node = element("div", part.children);
    node.className = "ai-heading";
    node.setAttribute("role", "heading");
    node.setAttribute("aria-level", String(Math.min(6, part.level + 2)));
    return node;
  }
  if (part.type === "pre") return element("pre", [part.text]);
  if (part.type === "hr") return element("hr");
  if (part.type === "quote") return element("blockquote", part.children);
  if (part.type === "list") {
    const list = element(part.ordered ? "ol" : "ul");
    if (part.ordered && part.start !== 1) list.setAttribute("start", String(part.start));
    for (const item of part.items) {
      const node = element("li", item.children);
      if (item.depth) node.className = `is-depth-${item.depth}`;
      list.append(node);
    }
    return list;
  }
  if (part.type === "table") {
    const table = element("table");
    const row = (cellsOfRow, tag) => {
      const tr = element("tr");
      for (const cell of cellsOfRow) tr.append(element(tag, cell));
      table.append(tr);
    };
    row(part.head, "th");
    for (const each of part.rows) row(each, "td");
    return table;
  }
  return element("p", part.children);
}

export function showMarkdown(node, source) {
  node.replaceChildren(...parseMarkdown(source).map(block));
}
