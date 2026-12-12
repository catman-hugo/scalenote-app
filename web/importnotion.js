// Notion importer. In Notion: the three dots of a page or a workspace, "Export", format "Markdown & CSV",
// with sub pages. The result is a zip (sometimes a zip inside a zip) of .md pages, .csv tables and the
// pictures. Notion adds a 32 letter id to every name ("Plan 1f3a...c2.md"); the ids are dropped, the
// folders are kept, links between pages become [[links]] and pictures are kept in the vault.
// See importrules.js for what a plan is.

import { addPage, createNamer, emptyPlan, pictureLink, safeName } from "./importrules.js";
import { csvToMarkdown, CSV_LIMITS } from "./csvrules.js";
import { ZIP_LIMITS, cleanEntryName, readZip, textOf } from "./ziprules.js";

const PICTURE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const KEPT = /\.(md|markdown|csv|png|jpe?g|gif|webp|zip)$/i;
const MAX_PARTS = 20;
const ID_SUFFIX = /\s+[0-9a-f]{32}$/i;

const extensionOf = (name) => (/\.([a-z0-9]+)$/i.exec(name) || [])[1]?.toLowerCase() || "";
const dirOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const withoutExtension = (name) => name.replace(/\.[^.]*$/, "");

/** A name from the export without Notion's id: "Plan 1f3a...c2" gives "Plan". */
export const cleanSegment = (segment) => segment.replace(ID_SUFFIX, "").trim();

/** "A 1f.../B 2e....md" gives `{ folder: "A", stem: "B" }`. */
export function splitPath(path) {
  const parts = path.split("/");
  const file = parts.pop();
  return { folder: parts.map((p) => safeName(cleanSegment(p), "Folder")).join("/"), stem: cleanSegment(withoutExtension(file)) };
}

// Resolves "../x" and "./x" against a folder; null when it climbs out of the export.
function resolveRelative(folder, target) {
  const out = folder ? folder.split("/") : [];
  for (const part of target.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

/** Unpacks the export; a zip made of zips (Notion's "Part-1" files) is opened one level down. */
export function readExport(bytes) {
  const outer = readZip(bytes, (name) => KEPT.test(name));
  const files = new Map();
  let total = 0;
  let parts = 0;
  const add = (map) => {
    for (const [name, data] of map) {
      if (/\.zip$/i.test(name)) continue;
      total += data.length;
      if (total > ZIP_LIMITS.maxTotalBytes) throw Object.assign(new Error("zip_too_large"), { code: "zip_too_large" });
      files.set(name, data);
    }
  };
  add(outer);
  for (const [name, data] of outer) {
    if (!/\.zip$/i.test(name)) continue;
    if (++parts > MAX_PARTS) throw Object.assign(new Error("zip_too_many"), { code: "zip_too_many" });
    add(readZip(data, (inner) => KEPT.test(inner) && !/\.zip$/i.test(inner)));
  }
  return files;
}

const CODE_OR_LINK = /(`{3}[\s\S]*?`{3}|`[^`\n]*`)|(!?)\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)/g;

/**
 * Rewrites the links of one page. `lookup(path)` gives `{ kind: "page", link }` or `{ kind: "picture", id }`
 * or `{ kind: "other", name }` for a target inside the export, or null. Web links stay as they are.
 */
export function rewriteLinks(markdown, folder, lookup, report = () => {}) {
  return markdown.replace(CODE_OR_LINK, (whole, code, bang, text, target) => {
    if (code) return whole;
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)) return whole;
    let decoded;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      return whole;
    }
    const resolved = resolveRelative(folder, decoded.split("#")[0].split("?")[0]);
    const found = resolved === null ? null : lookup(resolved);
    if (!found) return text || "";
    if (found.kind === "picture") return pictureLink(found.id, bang ? text : text || "");
    if (found.kind === "other") {
      report("attachment_type", found.name);
      return text || found.name;
    }
    const label = text.replace(/[|\]\[]/g, " ").trim();
    return label && label.toLowerCase() !== found.title.toLowerCase() ? `[[${found.link}|${label}]]` : `[[${found.link}]]`;
  });
}

const firstHeadingIs = (markdown, title) => {
  const match = /^#\s+(.+?)\s*(\r?\n|$)/.exec(markdown);
  return match && match[1].trim().toLowerCase() === title.trim().toLowerCase() ? match[0].length : 0;
};

/** `files` is `[{ name, bytes }]`: normally the one zip. */
export function planNotion(files) {
  const plan = emptyPlan("notion");
  const entries = new Map();
  for (const file of files) {
    let one;
    try {
      one = readExport(file.bytes);
    } catch (error) {
      if (error && error.code === "not_zip") {
        plan.skipped.push({ name: file.name, reason: "not_zip" });
        continue;
      }
      throw error;
    }
    for (const [name, data] of one) entries.set(name, data);
  }

  // Which pages and tables there are, and what each is called in the vault.
  const namer = createNamer();
  const pages = []; // { path, folder, title, kind }
  const byPath = new Map();
  const csvBases = new Set([...entries.keys()].filter((p) => /\.csv$/i.test(p) && !/_all\.csv$/i.test(p)).map((p) => p.replace(/\.csv$/i, "").toLowerCase()));
  for (const path of [...entries.keys()].sort()) {
    const ext = extensionOf(path);
    const isPage = ext === "md" || ext === "markdown";
    const isTable = ext === "csv" && !(/_all\.csv$/i.test(path) && csvBases.has(path.replace(/_all\.csv$/i, "").toLowerCase()));
    if (!isPage && !isTable) continue;
    const { folder, stem } = splitPath(path);
    const title = namer(folder, stem || "Untitled");
    const page = { path, folder, title, kind: isPage ? "page" : "table" };
    pages.push(page);
    byPath.set(path.toLowerCase(), page);
  }

  const lookupFor = (fileList) => (resolved) => {
    const key = resolved.toLowerCase();
    const page = byPath.get(key);
    if (page) return { kind: "page", title: page.title, link: page.folder ? `${page.folder}/${page.title}` : page.title };
    const data = entries.get(resolved) || [...entries].find(([name]) => name.toLowerCase() === key)?.[1];
    if (data && PICTURE_EXTENSIONS.has(extensionOf(resolved))) {
      let known = fileList.find((f) => f.source === resolved);
      if (!known) {
        const ext = extensionOf(resolved);
        known = { id: fileList.length + 1, name: `${safeName(withoutExtension(cleanSegment(baseOf(resolved))), "picture")}.${ext === "jpeg" ? "jpg" : ext}`, bytes: data, key: `notion:${key}`, source: resolved };
        fileList.push(known);
      }
      return { kind: "picture", id: known.id };
    }
    if (data || /\.[a-z0-9]{1,5}$/i.test(resolved)) return { kind: "other", name: baseOf(resolved) };
    return null;
  };

  for (const page of pages) {
    const data = entries.get(page.path);
    const pictures = [];
    let markdown;
    if (page.kind === "page") {
      markdown = textOf(data);
      markdown = markdown.slice(firstHeadingIs(markdown, page.title));
      const sourceFolder = dirOf(page.path);
      markdown = rewriteLinks(markdown, sourceFolder, lookupFor(pictures), (reason, name) => plan.skipped.push({ name, reason })).replace(/^\s+/, "");
    } else {
      if (data.length > CSV_LIMITS.maxBytes) {
        plan.skipped.push({ name: baseOf(page.path), reason: "file_too_large" });
        continue;
      }
      const table = csvToMarkdown(textOf(data));
      if (!table.markdown) continue;
      markdown = table.markdown;
      if (table.cut) plan.skipped.push({ name: baseOf(page.path), reason: "rows_cut" });
    }
    if (!addPage(plan, { folder: page.folder, title: page.title, markdown: `${markdown.trimEnd()}\n`, files: pictures.map(({ id, name, bytes, key }) => ({ id, name, bytes, key })) })) break;
  }
  return plan;
}
