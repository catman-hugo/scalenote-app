// What every importer shares. An importer reads a file from another app and makes a plan, with no
// reading or writing of the vault: pages to create (a folder, a title, markdown) and the pictures
// those pages use. importrunner.js then carries the plan out in a new folder, so an import can
// never change or replace anything that was already in the vault.
//
// In the markdown of a plan a picture is written `![alt](import-file:7)`; the number is the id of
// an entry in the page's `files`. The runner stores the picture and puts its real path in.

export const IMPORT_LIMITS = {
  maxPages: 5000,
  maxPageChars: 1_000_000,
  maxPictures: 2000,
  maxTitle: 80,
};

/** A page name that every system accepts: no slashes or other path characters, never empty. */
export function safeName(name, fallback = "Untitled") {
  const cleaned = String(name ?? "")
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .trim();
  const cut = cleaned.length > IMPORT_LIMITS.maxTitle ? cleaned.slice(0, IMPORT_LIMITS.maxTitle).trim() : cleaned;
  return cut || fallback;
}

/** Hands out titles that are unique inside each folder, ignoring case: "Plan", "Plan 2", "Plan 3". */
export function createNamer() {
  const taken = new Set();
  return (folder, wanted) => {
    const base = safeName(wanted);
    let title = base;
    for (let n = 2; taken.has(`${folder}/${title}`.toLowerCase()); n++) title = `${base} ${n}`;
    taken.add(`${folder}/${title}`.toLowerCase());
    return title;
  };
}

export const pictureLink = (id, alt = "") => `![${String(alt).replace(/[\][\r\n]/g, " ").trim()}](import-file:${id})`;

const PICTURE = /!\[([^\]]*)\]\(import-file:(\d+)\)/g;

/** The ids of the pictures a markdown text asks for. */
export function pictureIds(markdown) {
  return [...markdown.matchAll(PICTURE)].map((m) => Number(m[2]));
}

/** Replaces each picture link: `lookup(id)` gives the stored path, or null to leave it out (the alt text stays). */
export function fillPictures(markdown, lookup) {
  return markdown.replace(PICTURE, (_, alt, id) => {
    const path = lookup(Number(id));
    return path ? `![${alt}](${path})` : alt ? `*${alt}*` : "";
  });
}

// The editor shows a picture as a block of its own, so a picture in the middle of a line would not
// open as written. Every picture is put on a line of its own with an empty line before and after.
// Lines inside code fences, lists, quotes and tables are left as they are.
export function picturesOnOwnLines(markdown) {
  const out = [];
  let fenced = false;
  const blank = () => {
    if (out.length && out[out.length - 1] !== "") out.push("");
  };
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced || !line.includes("](import-file:") || /^\s*([-*+>|]|\d+[.)]\s)/.test(line)) {
      if (!fenced && out.length && /^!\[[^\]]*\]\(import-file:\d+\)$/.test(out[out.length - 1]) && line.trim() !== "") out.push("");
      out.push(line);
      continue;
    }
    const pieces = line.split(/(!\[[^\]]*\]\(import-file:\d+\))/).map((piece) => piece.trim()).filter(Boolean);
    for (const piece of pieces) {
      if (piece.startsWith("![")) {
        blank();
        out.push(piece);
        out.push("");
      } else out.push(piece);
    }
    if (!pieces.length) out.push(line);
  }
  const text = out.join("\n").replace(/\n{3,}/g, "\n\n");
  return markdown.endsWith("\n") ? `${text.replace(/\n+$/, "")}\n` : text.replace(/\n+$/, "");
}

/** An empty plan. `kind` is the importer's name (for the folder name and the summary). */
export function emptyPlan(kind) {
  return { kind, pages: [], skipped: [], cut: false };
}

/**
 * Adds a page to a plan if the limits allow it. `files` is `[{ id, name, bytes }]`. Returns false when
 * the page was not added (the plan is then marked `cut`).
 */
export function addPage(plan, { folder = "", title, markdown, files = [] }) {
  if (plan.pages.length >= IMPORT_LIMITS.maxPages) {
    plan.cut = true;
    return false;
  }
  let text = markdown;
  if (text.length > IMPORT_LIMITS.maxPageChars) {
    text = text.slice(0, IMPORT_LIMITS.maxPageChars);
    plan.skipped.push({ name: title, reason: "page_cut" });
  }
  plan.pages.push({ folder, title, markdown: files.length ? picturesOnOwnLines(text) : text, files });
  return true;
}

/** Counts for the summary shown before and after an import. */
export function describePlan(plan) {
  let pictures = 0;
  for (const page of plan.pages) pictures += page.files.length;
  return { pages: plan.pages.length, pictures, skipped: plan.skipped.length, cut: plan.cut };
}
