// Word importer. A .docx file is a zip of XML parts; this reads the text of the main part
// (word/document.xml) and writes it as markdown: headings, bold, italic, strike through, links, lists,
// tables and pictures. The parts are read with ziprules.js (limits and name checks) and xmlrules.js
// (no entity tricks), nothing in the file is run, and macros are never looked at.
// Left out: headers and footers, footnotes, text boxes, comments, tracked deletions, shapes, page layout.
// See importrules.js for what a plan is.

import { escapeText } from "./enmlrules.js";
import { addPage, createNamer, emptyPlan, pictureLink, safeName } from "./importrules.js";
import { readZip, textOf } from "./ziprules.js";
import { childNamed, childrenNamed, parseXml, textOfNode } from "./xmlrules.js";

const PICTURE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const WANTED = /^word\/(document\.xml|styles\.xml|numbering\.xml|_rels\/document\.xml\.rels|media\/[^/]+)$/;
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

const elements = (node) => node.children.filter((c) => typeof c !== "string");
const named = (node, name) => elements(node).filter((c) => c.name === name);
const val = (node) => (node ? node.attrs["w:val"] : undefined);

// Looks through a whole subtree for the first element with this name.
function findDeep(node, name) {
  for (const child of elements(node)) {
    if (child.name === name) return child;
    const inner = findDeep(child, name);
    if (inner) return inner;
  }
  return null;
}

/** word/styles.xml: style id -> heading level (1 to 6) or 0. Word names its built in styles in English whatever the language of the program. */
export function readStyles(xml) {
  const levels = new Map();
  if (!xml) return levels;
  let root;
  try {
    root = parseXml(xml);
  } catch {
    return levels;
  }
  for (const style of named(root, "w:style")) {
    const id = style.attrs["w:styleId"];
    if (!id) continue;
    const name = String(val(childNamed(style, "w:name")) || "").toLowerCase();
    const heading = /^heading ?([1-6])$/.exec(name);
    const outline = childNamed(childNamed(style, "w:pPr") || { children: [] }, "w:outlineLvl");
    if (heading) levels.set(id, Number(heading[1]));
    else if (name === "title") levels.set(id, 1);
    else if (outline && Number(val(outline)) < 6) levels.set(id, Number(val(outline)) + 1);
  }
  return levels;
}

/** word/numbering.xml: "numId:level" -> true for a numbered level, false for bullets. */
export function readNumbering(xml) {
  const ordered = new Map();
  if (!xml) return ordered;
  let root;
  try {
    root = parseXml(xml);
  } catch {
    return ordered;
  }
  const abstracts = new Map();
  for (const abstract of named(root, "w:abstractNum")) {
    const levels = new Map();
    for (const level of named(abstract, "w:lvl")) levels.set(level.attrs["w:ilvl"], val(childNamed(level, "w:numFmt")) !== "bullet");
    abstracts.set(abstract.attrs["w:abstractNumId"], levels);
  }
  for (const num of named(root, "w:num")) {
    const levels = abstracts.get(val(childNamed(num, "w:abstractNumId")));
    if (levels) for (const [level, isOrdered] of levels) ordered.set(`${num.attrs["w:numId"]}:${level}`, isOrdered);
  }
  return ordered;
}

/** word/_rels/document.xml.rels: relationship id -> { target, external }. */
export function readRelationships(xml) {
  const map = new Map();
  if (!xml) return map;
  try {
    for (const rel of named(parseXml(xml), "Relationship")) map.set(rel.attrs.Id, { target: String(rel.attrs.Target || ""), external: rel.attrs.TargetMode === "External" });
  } catch {
    /* no relationships: no links and no pictures */
  }
  return map;
}

const extensionOf = (name) => (/\.([a-z0-9]+)$/i.exec(name) || [])[1]?.toLowerCase() || "";

/**
 * Reads the parts of a .docx (a Map of zip entries) into `{ markdown, files }`. `report(reason, name)` is
 * told about what was left out. Throws an error with code "not_docx" when there is no main part.
 */
export function docxToMarkdown(parts, report = () => {}) {
  const documentXml = parts.get("word/document.xml");
  if (!documentXml) throw Object.assign(new Error("not_docx"), { code: "not_docx" });
  let body;
  try {
    body = childNamed(parseXml(textOf(documentXml)), "w:body");
  } catch {
    throw Object.assign(new Error("not_docx"), { code: "not_docx" });
  }
  if (!body) throw Object.assign(new Error("not_docx"), { code: "not_docx" });
  const headings = readStyles(parts.has("word/styles.xml") ? textOf(parts.get("word/styles.xml")) : "");
  const numbering = readNumbering(parts.has("word/numbering.xml") ? textOf(parts.get("word/numbering.xml")) : "");
  const rels = readRelationships(parts.has("word/_rels/document.xml.rels") ? textOf(parts.get("word/_rels/document.xml.rels")) : "");
  const files = [];
  const stored = new Map(); // media part name -> picture id

  function picture(relId, alt) {
    const rel = rels.get(relId);
    if (!rel || rel.external) return "";
    const part = `word/${rel.target.replace(/^\/?(word\/)?/, "")}`.replace(/\/\.\//g, "/");
    const data = parts.get(part);
    const name = safeName(part.slice(part.lastIndexOf("/") + 1).replace(/\.[^.]*$/, ""), "picture");
    if (!data || !PICTURE_EXTENSIONS.has(extensionOf(part))) {
      report("picture_refused", name);
      return "";
    }
    if (!stored.has(part)) {
      const id = files.length + 1;
      files.push({ id, name: `${name}.${extensionOf(part) === "jpeg" ? "jpg" : extensionOf(part)}`, bytes: data, key: null });
      stored.set(part, id);
    }
    return pictureLink(stored.get(part), alt);
  }

  // Runs become segments { text, bold, italic, strike, link }; neighbours with the same marks are joined
  // afterwards so that "**a****b**" never appears.
  function runSegments(run, link, out) {
    const props = childNamed(run, "w:rPr");
    const on = (tag) => {
      const node = props && childNamed(props, tag);
      return Boolean(node) && !["0", "false", "off"].includes(String(val(node)).toLowerCase());
    };
    const base = { bold: on("w:b"), italic: on("w:i"), strike: on("w:strike") || on("w:dstrike"), link };
    for (const child of elements(run)) {
      if (child.name === "w:t") out.push({ ...base, text: textOfNode(child) });
      else if (child.name === "w:tab") out.push({ ...base, text: " " });
      else if (child.name === "w:br" || child.name === "w:cr") {
        if (child.attrs["w:type"] !== "page") out.push({ ...base, text: "\n", raw: true });
      } else if (child.name === "w:drawing" || child.name === "mc:AlternateContent") {
        const holder = child.name === "mc:AlternateContent" ? elements(child)[0] || child : child;
        const blip = findDeep(holder, "a:blip");
        if (blip) {
          const properties = findDeep(holder, "wp:docPr");
          out.push({ text: picture(blip.attrs["r:embed"], properties ? properties.attrs.descr || "" : ""), raw: true, plain: true });
        }
      } else if (child.name === "w:pict") {
        const image = findDeep(child, "v:imagedata");
        if (image) out.push({ text: picture(image.attrs["r:id"], ""), raw: true, plain: true });
      }
    }
  }

  function paragraphSegments(node, link = null, out = []) {
    for (const child of elements(node)) {
      if (child.name === "w:r") runSegments(child, link, out);
      else if (child.name === "w:hyperlink") {
        const rel = rels.get(child.attrs["r:id"]);
        const target = rel && rel.external && SAFE_LINK.test(rel.target) ? rel.target : null;
        paragraphSegments(child, target || link, out);
      } else if (child.name === "w:ins" || child.name === "w:smartTag" || child.name === "w:fldSimple" || child.name === "w:sdt" || child.name === "w:sdtContent") paragraphSegments(child, link, out);
    }
    return out;
  }

  const wrap = (mark, inner) => {
    const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
    return match[2] ? `${match[1]}${mark}${match[2]}${mark}${match[3]}` : inner;
  };

  function render(segments) {
    // Join neighbours with the same marks and the same link.
    const joined = [];
    for (const seg of segments) {
      const last = joined[joined.length - 1];
      if (last && !seg.raw && !last.raw && last.bold === seg.bold && last.italic === seg.italic && last.strike === seg.strike && last.link === seg.link) last.text += seg.text;
      else joined.push({ ...seg });
    }
    let out = "";
    let at = 0;
    while (at < joined.length) {
      const seg = joined[at];
      if (seg.raw) {
        out += seg.plain ? seg.text : "  \n";
        at++;
        continue;
      }
      // One link can hold several differently marked pieces: they are rendered inside it.
      if (seg.link) {
        let end = at;
        while (end < joined.length && !joined[end].raw && joined[end].link === seg.link) end++;
        const inside = joined.slice(at, end).map((s) => marks(s)).join("");
        out += inside.trim() ? `[${inside.trim()}](${seg.link.replace(/[()\s]/g, (c) => encodeURIComponent(c))})` : inside;
        at = end;
        continue;
      }
      out += marks(seg);
      at++;
    }
    return out;
  }

  function marks(seg) {
    let text = escapeText(seg.text.replace(/\s+/g, " "));
    if (seg.bold) text = wrap("**", text);
    if (seg.italic) text = wrap("*", text);
    if (seg.strike) text = wrap("~~", text);
    return text;
  }

  const blocks = [];
  const push = (kind, text) => text && blocks.push({ kind, text });

  function paragraph(node) {
    const props = childNamed(node, "w:pPr");
    const text = render(paragraphSegments(node)).replace(/^( {2}\n)+|( {2}\n)+$/g, "").trim();
    if (!text) return;
    const level = props ? headings.get(val(childNamed(props, "w:pStyle"))) : 0;
    if (level) return push("heading", `${"#".repeat(level)} ${text.replace(/\s*\n\s*/g, " ")}`);
    const numPr = props && childNamed(props, "w:numPr");
    const numId = numPr && val(childNamed(numPr, "w:numId"));
    if (numPr && numId && numId !== "0") {
      const depth = Math.min(8, Number(val(childNamed(numPr, "w:ilvl")) || 0));
      const marker = numbering.get(`${numId}:${depth}`) === true ? "1. " : "- ";
      return push("item", `${" ".repeat(3 * depth)}${marker}${text.replace(/\s*\n\s*/g, " ")}`);
    }
    push("para", text.split("\n").map((l) => l.replace(/^(\s*)([#>+-]|\d+[.)])/, "$1\\$2")).join("\n"));
  }

  function table(node) {
    const rows = [];
    for (const row of named(node, "w:tr")) {
      rows.push(
        named(row, "w:tc").map((cell) =>
          named(cell, "w:p")
            .map((p) => render(paragraphSegments(p)).trim())
            .filter(Boolean)
            .join("<br>")
            .replace(/\|/g, "\\|")
            .replace(/\s*\n\s*/g, " "),
        ),
      );
    }
    const width = Math.max(0, ...rows.map((r) => r.length));
    if (!rows.length || !width) return;
    const pad = (r) => Array.from({ length: width }, (_, i) => r[i] ?? "");
    const lines = rows.map((r) => `| ${pad(r).join(" | ")} |`);
    lines.splice(1, 0, `| ${Array(width).fill("---").join(" | ")} |`);
    push("table", lines.join("\n"));
  }

  for (const child of elements(body)) {
    if (child.name === "w:p") paragraph(child);
    else if (child.name === "w:tbl") table(child);
    else if (child.name === "w:sdt") for (const inner of elements(childNamed(child, "w:sdtContent") || child)) if (inner.name === "w:p") paragraph(inner);
  }

  let markdown = "";
  blocks.forEach((block, i) => {
    if (i) markdown += block.kind === "item" && blocks[i - 1].kind === "item" ? "\n" : "\n\n";
    markdown += block.text;
  });
  const used = new Set([...markdown.matchAll(/\(import-file:(\d+)\)/g)].map((m) => Number(m[1])));
  return { markdown: `${markdown.trim()}\n`, files: files.filter((f) => used.has(f.id)) };
}

const stem = (name) => String(name).replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");

/** `files` is `[{ name, bytes }]`, one page per .docx. */
export function planDocx(files) {
  const plan = emptyPlan("word");
  const name = createNamer();
  for (const file of files) {
    let parts;
    try {
      parts = readZip(file.bytes, (entry) => WANTED.test(entry));
    } catch (error) {
      if (error && error.code === "not_zip") {
        plan.skipped.push({ name: file.name, reason: "not_docx" });
        continue;
      }
      throw error;
    }
    try {
      const { markdown, files: pictures } = docxToMarkdown(parts, (reason, what) => plan.skipped.push({ name: what || file.name, reason }));
      if (!markdown.trim()) {
        plan.skipped.push({ name: file.name, reason: "empty" });
        continue;
      }
      if (!addPage(plan, { title: name("", stem(file.name)), markdown, files: pictures })) break;
    } catch (error) {
      if (error && error.code === "not_docx") plan.skipped.push({ name: file.name, reason: "not_docx" });
      else throw error;
    }
  }
  return plan;
}
