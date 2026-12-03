// Reading and writing the calendar's event pages (0.8.3). The rules for what is in a page are in
// calendarrules.js. Loaded only while the calendar is switched on.

import { CALENDAR_FOLDER, MAX_EVENTS, isEventPath, parseEvent, sortEvents, writeEvent } from "./calendarrules.js";
import { ensureFolder } from "./daynotes.js";
import { readProperty, withProperty } from "./propertyrules.js";
import { splitFrontmatter } from "./blocks.js";

const BATCH = 20;

/** Every event in the Calendar folder: { events, truncated }. A page that cannot be read is left out. */
export async function loadEvents(backend, entries, skip = []) {
  const away = new Set(skip);
  const paths = entries.filter((e) => e.kind === "note" && isEventPath(e.path) && !away.has(e.path)).map((e) => e.path);
  const events = [];
  for (let i = 0; i < Math.min(paths.length, MAX_EVENTS); i += BATCH) {
    const read = await Promise.all(
      paths.slice(i, Math.min(i + BATCH, MAX_EVENTS)).map(async (path) => {
        try {
          return parseEvent(path, (await backend.readNote(path)).text);
        } catch {
          return null;
        }
      }),
    );
    events.push(...read.filter(Boolean));
  }
  return { events: sortEvents(events), truncated: paths.length > MAX_EVENTS };
}

/** Writes a new event and returns its path. */
export async function createEvent(backend, entries, title, fields) {
  const folder = await ensureFolder(backend, entries, CALENDAR_FOLDER);
  const path = await backend.createNote(folder, title);
  const made = await backend.readNote(path);
  await backend.writeNote(path, writeEvent(made.text, fields), made.version);
  return path;
}

/** Changes an event that is there. False when its properties cannot be changed safely. */
export async function updateEvent(backend, path, fields) {
  const note = await backend.readNote(path);
  const text = writeEvent(note.text, fields);
  if (text === null) return false;
  if (text !== note.text) await backend.writeNote(path, text, note.version);
  return true;
}

/** After a folder was renamed or moved: events linked to it (or to one inside it) follow. */
export async function carryFolder(backend, entries, oldPath, newPath) {
  for (const entry of entries) {
    if (entry.kind !== "note" || !isEventPath(entry.path)) continue;
    const note = await backend.readNote(entry.path);
    const { front, body } = splitFrontmatter(note.text);
    const folder = readProperty(front, "folder");
    if (!folder || (folder !== oldPath && !folder.startsWith(`${oldPath}/`))) continue;
    const next = withProperty(front, "folder", `"${(newPath + folder.slice(oldPath.length)).replace(/["\r\n]/g, "")}"`);
    if (next !== null) await backend.writeNote(entry.path, next + body, note.version);
  }
}
