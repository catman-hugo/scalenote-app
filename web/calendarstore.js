// Reading and writing the calendar's event pages (0.8.3). The rules for what is in a page are in
// calendarrules.js. Loaded only while the calendar is switched on.

import { applyChange, CALENDAR_FOLDER, endedBefore, CALENDARS_PAGE, isCalendarsText, isEventPath, MAX_EVENTS, parseCalendars, parseEvent, sortEvents, writeCalendars, writeEvent } from "./calendarrules.js";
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

const baseName = (path) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/**
 * The paths that belong to the calendar and are not shown as pages: the events, the list of
 * calendars, and the Calendar folder itself when it holds nothing else.
 */
export async function calendarPaths(backend, entries) {
  const { events } = await loadEvents(backend, entries);
  const hidden = new Set(events.map((event) => event.path));
  const list = entries.find((e) => e.path === CALENDARS_PAGE);
  if (list && isCalendarsText((await backend.readNote(list.path)).text)) hidden.add(list.path);
  const folder = entries.find((e) => e.kind === "folder" && e.path.toLowerCase() === CALENDAR_FOLDER.toLowerCase());
  if (folder && hidden.size && entries.every((e) => !e.path.startsWith(`${folder.path}/`) || hidden.has(e.path))) hidden.add(folder.path);
  return hidden;
}

/** Writes a new event and returns its path. */
export async function createEvent(backend, entries, title, fields) {
  const folder = await ensureFolder(backend, entries, CALENDAR_FOLDER);
  const path = await backend.createNote(folder, title);
  const made = await backend.readNote(path);
  // When the file had to be named otherwise (two events called the same), the title is kept.
  const own = baseName(path) === title ? "" : title;
  await backend.writeNote(path, writeEvent(made.text, { ...fields, title: own }), made.version);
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

/**
 * Saves what the event box holds (see applyChange). `rename(path, name)` renames an event's
 * file when its title changed. False when the event's properties cannot be changed.
 */
export async function saveEvent(backend, entries, event, title, fields, only, rename) {
  const { series, single } = applyChange(event, fields, only);
  if (series) {
    const note = await backend.readNote(event.path);
    const kept = parseEvent(event.path, note.text);
    // Only some days change: the series keeps its own title.
    const name = single ? kept.title : title;
    const text = writeEvent(note.text, { ...series, title: undefined });
    if (text === null) return false;
    if (text !== note.text) await backend.writeNote(event.path, text, note.version);
    if (name !== kept.title) {
      // A title kept as a property stays one; otherwise the title is the file's name.
      if (kept.title !== baseName(event.path)) await setTitle(backend, event.path, name);
      else await rename(event.path, name);
    }
  }
  if (single) await createEvent(backend, entries, title, single);
  return true;
}

async function setTitle(backend, path, title) {
  const note = await backend.readNote(path);
  const { front, body } = splitFrontmatter(note.text);
  const next = withProperty(front, "title", `"${title.replace(/["\\\r\n]/g, "'")}"`);
  if (next !== null) await backend.writeNote(path, next + body, note.version);
}

/** Removes this day of a repeating event and every later one. */
export function endSeries(backend, event) {
  return updateEvent(backend, event.path, { ...endedBefore(event.series, event.date), title: undefined });
}

/** Leaves one day out of a repeating event. */
export function skipDay(backend, event) {
  return updateEvent(backend, event.path, { ...event.series, title: undefined, skip: [...event.series.skip, event.date] });
}

export async function loadCalendars(backend, entries) {
  if (!entries.some((e) => e.path === CALENDARS_PAGE)) return [];
  return parseCalendars((await backend.readNote(CALENDARS_PAGE)).text);
}

/** Writes the list of calendars. A page of that name that is the person's own is left alone. */
export async function saveCalendars(backend, entries, list) {
  if (!entries.some((e) => e.path === CALENDARS_PAGE)) {
    const folder = await ensureFolder(backend, entries, CALENDAR_FOLDER);
    await backend.createNote(folder, "Calendars");
  }
  const note = await backend.readNote(CALENDARS_PAGE);
  if (note.text.trim() && !isCalendarsText(note.text)) return false;
  await backend.writeNote(CALENDARS_PAGE, writeCalendars(list), note.version);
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
