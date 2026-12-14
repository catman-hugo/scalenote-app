// Turns the text of an Evernote note (ENML, a small kind of HTML) into markdown. It only reads the
// tree made by xmlrules.js and writes text; nothing from the note is ever run. Anything it does not
// know is read as plain text, so no words are lost. Links are kept only for web and mail addresses.

import { pictureLink } from "./importrules.js";
import { parseXml, textOfNode } from "./xmlrules.js";

const BLOCKS = new Set(["div", "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table", "pre", "blockquote", "hr", "center", "section", "article", "header", "footer"]);
const SKIPPED = new Set(["script", "style", "head", "title", "meta", "link"]);
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

/** Makes text safe to put in a paragraph: characters that would turn into formatting are escaped. */
export function escapeText(text) {
  return text
    .replace(/[\\`*[\]<$]/g, "\\$&")
    .replace(/(^|[^\p{L}\p{N}])_|_([^\p{L}\p{N}]|$)/gu, (whole) => whole.replace("_", "\\_"))
    .replace(/~~/g, "\\~\\~");
}

// A paragraph that starts like a list, heading, quote or table would change meaning, so the first
// character is escaped.
const lineStart = (line) => line.replace(/^(\s*)([#>+-]|\d+[.)]|=+\s*$)/, (_, space, mark) => `${space}\\${mark}`);

function styleFlags(style) {
  const text = String(style || "").toLowerCase();
  return {
    bold: /font-weight:\s*(bold|[6-9]00)/.test(text),
    italic: /font-style:\s*italic/.test(text),
    strike: /text-decoration[^;]*line-through/.test(text),
  };
}

/**
 * `media(hash)` gives `{ id, name, kind }` for an attached file (kind "picture" or "other") or null.
 * `report(reason, name)` is told about things that were left out. Returns the markdown.
 */
export function enmlToMarkdown(enml, media, report = () => {}) {
  let root;
  try {
    root = parseXml(enml);
  } catch {
    return "";
  }

  function wrap(mark, inner) {
    // The marks must hug the words: "** bold **" is not bold in markdown.
    const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
    return match[2] ? `${match[1]}${mark}${match[2]}${mark}${match[3]}` : inner;
  }

  function inline(node) {
    if (typeof node === "string") return escapeText(node.replace(/\s+/g, " "));
    const name = node.name.toLowerCase();
    if (SKIPPED.has(name)) return "";
    if (name === "br") return "  \n";
    if (name === "en-todo") return node.attrs.checked === "true" ? "[x] " : "[ ] ";
    if (name === "en-crypt") {
      report("encrypted", "");
      return "";
    }
    if (name === "en-media") {
      const found = media(String(node.attrs.hash || "").toLowerCase());
      if (!found) return "";
      if (found.kind === "picture") return pictureLink(found.id, found.name);
      report("attachment_type", found.name);
      return `*${escapeText(found.name)}*`;
    }
    const inner = node.children.map(inline).join("");
    if (name === "b" || name === "strong") return wrap("**", inner);
    if (name === "i" || name === "em") return wrap("*", inner);
    if (name === "s" || name === "strike" || name === "del") return wrap("~~", inner);
    if (name === "code" || name === "tt" || name === "kbd") {
      const raw = textOfNode(node);
      return raw.trim() ? `\`${raw.replace(/`/g, "'")}\`` : "";
    }
    if (name === "a") {
      const href = String(node.attrs.href || "").trim();
      if (!SAFE_LINK.test(href) || !inner.trim()) return inner;
      return `[${inner.trim()}](${href.replace(/[()\s]/g, (c) => encodeURIComponent(c))})`;
    }
    if (name === "span" || name === "font") {
      const flags = styleFlags(node.attrs.style);
      let out = inner;
      if (flags.bold) out = wrap("**", out);
      if (flags.italic) out = wrap("*", out);
      if (flags.strike) out = wrap("~~", out);
      return out;
    }
    return inner;
  }

  // Blocks: a run of inline things is one paragraph; a block element closes the run.
  function blocks(children) {
    const out = [];
    let run = [];
    const flush = () => {
      const text = run.join("").replace(/^( {2}\n)+|( {2}\n)+$/g, "").trim();
      run = [];
      if (text) out.push(text.split("\n").map(lineStart).join("\n"));
    };
    for (const child of children) {
      if (typeof child === "string" || !BLOCKS.has(child.name.toLowerCase())) {
        run.push(inline(child));
        continue;
      }
      flush();
      out.push(...block(child));
    }
    flush();
    return out;
  }

  function list(node) {
    const ordered = node.name.toLowerCase() === "ol";
    const items = [];
    let number = Number.parseInt(node.attrs.start, 10) || 1;
    for (const item of node.children) {
      if (typeof item === "string" || item.name.toLowerCase() !== "li") continue;
      const parts = blocks(item.children);
      if (!parts.length) continue;
      const marker = ordered ? `${number++}. ` : "- ";
      // Everything after the first line is moved in under the marker, so a nested list stays nested.
      const lines = parts.join("\n").split("\n");
      items.push(marker + lines.map((l, i) => (i === 0 ? l : " ".repeat(marker.length) + l)).join("\n"));
    }
    return items.length ? [items.join("\n")] : [];
  }

  function table(node) {
    const rows = [];
    const collect = (parent) => {
      for (const child of parent.children) {
        if (typeof child === "string") continue;
        const name = child.name.toLowerCase();
        if (name === "tr") {
          const cells = child.children.filter((c) => typeof c !== "string" && /^t[dh]$/i.test(c.name));
          rows.push(cells.map((c) => c.children.map(inline).join("").replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim()));
        } else if (/^(tbody|thead|tfoot)$/.test(name)) collect(child);
      }
    };
    collect(node);
    const width = Math.max(0, ...rows.map((r) => r.length));
    if (!rows.length || !width) return [];
    const pad = (r) => Array.from({ length: width }, (_, i) => r[i] ?? "");
    const lines = rows.map((r) => `| ${pad(r).join(" | ")} |`);
    lines.splice(1, 0, `| ${Array(width).fill("---").join(" | ")} |`);
    return [lines.join("\n")];
  }

  function block(node) {
    const name = node.name.toLowerCase();
    if (SKIPPED.has(name)) return [];
    if (name === "hr") return ["---"];
    if (/^h[1-6]$/.test(name)) {
      const text = node.children.map(inline).join("").replace(/\s*\n\s*/g, " ").trim();
      return text ? [`${"#".repeat(Number(name[1]))} ${text}`] : [];
    }
    if (name === "ul" || name === "ol") return list(node);
    if (name === "table") return table(node);
    if (name === "pre") {
      const raw = textOfNode(node).replace(/\r/g, "").replace(/\n+$/, "");
      if (!raw.trim()) return [];
      const fence = raw.includes("```") ? "~~~~" : "```";
      return [`${fence}\n${raw}\n${fence}`];
    }
    if (name === "blockquote") return blocks(node.children).map((b) => b.split("\n").map((l) => `> ${l}`).join("\n"));
    // div, p, li outside a list, center and the rest: their content, block by block.
    return blocks(node.children);
  }

  const parts = blocks(root.children);
  // Tasks and list lines that follow one another stay one list.
  let text = "";
  for (const [i, part] of parts.entries()) {
    const task = /^\[[ x]\] /.test(part);
    if (i) text += task && /^\[[ x]\] /.test(parts[i - 1]) ? "\n" : "\n\n";
    text += task ? `- ${part}` : part;
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
