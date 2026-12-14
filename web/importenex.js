// Evernote importer. An .enex file is one notebook exported from Evernote: a list of notes, each with a
// title, a date, tags, the text (ENML, read by enmlrules.js) and attached files (base64). Every notebook
// file becomes a folder, every note a page. Tags are written as #tags on the last line, the way the rest
// of the app reads them. See importrules.js for what a plan is.

import { enmlToMarkdown } from "./enmlrules.js";
import { addPage, createNamer, emptyPlan, safeName } from "./importrules.js";
import { md5 } from "./md5.js";
import { textOf } from "./ziprules.js";
import { childNamed, childrenNamed, parseXml, textOfNode } from "./xmlrules.js";

export const ENEX_LIMITS = { maxResourceBytes: 32 * 1024 * 1024 };

const PICTURE_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "application/pdf": "pdf" };

// "20240512T093000Z" as "2024-05-12", or null.
export function enexDate(text) {
  const match = /^(\d{4})(\d{2})(\d{2})T\d{6}Z?$/.exec(String(text || "").trim());
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** A tag as the app writes tags: letters, digits, "_", "-" and "/" only, spaces become "-". */
export function tagName(tag) {
  return String(tag || "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_/-]/gu, "")
    .replace(/^[-/]+|[-/]+$/g, "");
}

function bytesOfBase64(text) {
  try {
    const binary = atob(text.replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Reads one `<note>` element into pages' parts. Returns `{ title, markdown, files }`. */
export function convertNote(note, report) {
  const title = textOfNode(childNamed(note, "title") || "").trim();
  const created = enexDate(textOfNode(childNamed(note, "created") || ""));
  const tags = childrenNamed(note, "tag").map((t) => tagName(textOfNode(t))).filter(Boolean);

  const resources = new Map(); // md5 hash -> { id, name, kind, bytes }
  const files = [];
  for (const resource of childrenNamed(note, "resource")) {
    const mime = textOfNode(childNamed(resource, "mime") || "").trim().toLowerCase();
    const dataNode = childNamed(resource, "data");
    const attributes = childNamed(resource, "resource-attributes");
    const given = attributes ? textOfNode(childNamed(attributes, "file-name") || "").trim() : "";
    const encoded = dataNode ? textOfNode(dataNode) : "";
    // Base64 is 4 letters for 3 bytes: a file too big is refused before it is turned into bytes.
    if (!encoded || (encoded.length * 3) / 4 > ENEX_LIMITS.maxResourceBytes) {
      if (encoded) report("picture_too_large", given || mime);
      continue;
    }
    const bytes = bytesOfBase64(encoded);
    if (!bytes || !bytes.length) continue;
    const kind = mime in PICTURE_TYPES ? "picture" : "other";
    const hash = md5(bytes);
    if (resources.has(hash)) continue;
    const extension = PICTURE_TYPES[mime] || "";
    const name = safeName(given.replace(/\.[^.]*$/, ""), "attachment") + (extension ? `.${extension}` : "");
    const id = files.length + 1;
    const entry = { id, name, kind, bytes, hash };
    resources.set(hash, entry);
    // Only pictures and PDFs are kept in the vault (the app takes no other file types).
    if (kind === "picture") files.push({ id, name, bytes, key: `enex:${hash}` });
  }

  const enml = textOfNode(childNamed(note, "content") || "");
  let body = enml ? enmlToMarkdown(enml, (hash) => resources.get(hash) || null, report) : "";
  const used = new Set();
  body = body.replace(/\(import-file:(\d+)\)/g, (m, id) => (used.add(Number(id)), m));
  const properties = created ? `---\ncreated: ${created}\n---\n\n` : "";
  const tagLine = tags.length ? `\n\n${tags.map((t) => `#${t}`).join(" ")}` : "";
  const markdown = `${properties}${body}${tagLine}`.trimEnd() + "\n";
  return { title, markdown, files: files.filter((f) => used.has(f.id)) };
}

/** Splits the text of an .enex file into its `<note>...</note>` pieces without building one huge tree. */
export function* noteChunks(text) {
  let at = 0;
  for (;;) {
    const start = text.indexOf("<note>", at);
    if (start === -1) return;
    const end = text.indexOf("</note>", start);
    if (end === -1) return;
    yield text.slice(start, end + 7);
    at = end + 7;
  }
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
const stem = (name) => String(name).replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");

/** `files` is `[{ name, bytes }]`, one per notebook. */
export async function planEnex(files) {
  const plan = emptyPlan("evernote");
  const name = createNamer();
  const folderNamer = createNamer();
  let count = 0;
  for (const file of files) {
    const text = textOf(file.bytes);
    if (!text.includes("<en-export") && !text.includes("<note>")) {
      plan.skipped.push({ name: file.name, reason: "not_enex" });
      continue;
    }
    const folder = folderNamer("", stem(file.name));
    for (const chunk of noteChunks(text)) {
      if (++count % 25 === 0) await pause();
      let note;
      try {
        note = parseXml(chunk);
      } catch {
        plan.skipped.push({ name: "?", reason: "note_unreadable" });
        continue;
      }
      const heading = safeName(textOfNode(childNamed(note, "title") || ""), "Untitled");
      const { title, markdown, files: pictures } = convertNote(note, (reason, what) => plan.skipped.push({ name: what || heading, reason }));
      if (!addPage(plan, { folder, title: name(folder, title || "Untitled"), markdown, files: pictures })) return plan;
    }
  }
  return plan;
}
