// Daily notes and templates (0.8.3), without any screen code, so the tests can load it.
//
// A daily note is an ordinary page, Daily/2026-12-03.md. A template is any page in the
// Templates folder. The words {{date}}, {{time}} and {{title}} in a template are filled in
// when a page is made from it; Obsidian's own templates use the same three.

import { splitFrontmatter } from "./blocks.js";
import { withoutProperty } from "./propertyrules.js";

export const DAILY_FOLDER = "Daily";
export const TEMPLATE_FOLDER = "Templates";
// The template in the Templates folder that new daily notes start from, when there is one.
export const DAILY_TEMPLATE = `${TEMPLATE_FOLDER}/Daily.md`;

const two = (n) => String(n).padStart(2, "0");

/** "2026-12-03", in the device's own time zone. */
export function isoDate(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function clockTime(date) {
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

export const dailyPath = (iso) => `${DAILY_FOLDER}/${iso}.md`;

// Folder names are compared without looking at capitals: on Windows "daily" and "Daily" are the
// same folder, and making a second one would give "Daily 2".
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export const findPage = (entries, path) => entries.find((e) => e.kind === "note" && same(e.path, path))?.path ?? null;

/** The folder of that name at the top of the notes folder, making it when there is none. */
export async function ensureFolder(backend, entries, name) {
  return entries.find((e) => e.kind === "folder" && same(e.path, name))?.path ?? backend.createFolder("", name);
}

/** The pages that can be used as templates: [{ path, name }], by name. */
export function templatesIn(entries) {
  const prefix = `${TEMPLATE_FOLDER}/`;
  return entries
    .filter((e) => e.kind === "note" && same(e.path.slice(0, prefix.length), prefix) && /\.md$/i.test(e.path))
    .map((e) => ({ path: e.path, name: e.path.slice(prefix.length).replace(/\.md$/i, "") }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The text of a new page made from a template. The template's page id must not be copied (two
 * pages would share one history), and a favourite template does not make favourite pages.
 */
export function fromTemplate(text, { date, time, title }) {
  const { front, body } = splitFrontmatter(text);
  let kept = front;
  for (const key of ["id", "favorite"]) kept = withoutProperty(kept, key) ?? kept;
  let rest = body;
  // A properties block that is now empty is left out altogether, with the blank line after it.
  if (/^---[ \t]*\r?\n---[ \t]*(\r?\n)*$/.test(kept)) {
    kept = "";
    rest = body.replace(/^(\r?\n)+/, "");
  }
  const values = { date, time, title };
  // A function as the replacement, so a "$" in a title stays a "$".
  return (kept + rest).replace(/\{\{(date|time|title)\}\}/g, (_, key) => values[key]);
}

/** Makes a page called `title` in `parent`, starting from `template` (a path) when given. */
export async function newPage(backend, { parent, title, template, now }) {
  const text = template ? (await backend.readNote(template)).text : "";
  const path = await backend.createNote(parent, title);
  if (!text) return path;
  const made = await backend.readNote(path);
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  await backend.writeNote(path, fromTemplate(text, { date: isoDate(now), time: clockTime(now), title: name }), made.version);
  return path;
}

/**
 * The daily note of a day: the page that is there, or a new one (from the Daily template when
 * there is one). `now` fills {{time}}; {{date}} is the note's own day.
 */
export async function dailyNote(backend, entries, iso, now) {
  const there = findPage(entries, dailyPath(iso));
  if (there) return there;
  const folder = await ensureFolder(backend, entries, DAILY_FOLDER);
  const template = findPage(entries, DAILY_TEMPLATE);
  const [year, month, day] = iso.split("-").map(Number);
  const when = new Date(year, month - 1, day, now.getHours(), now.getMinutes());
  return newPage(backend, { parent: folder, title: iso, template, now: when });
}
