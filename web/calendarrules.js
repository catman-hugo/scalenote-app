// The calendar's rules (0.8.3), without any screen code, so the tests can load it.
//
// An event is an ordinary markdown page in the Calendar folder, so it syncs, works offline and
// opens in Obsidian. Its file name is the event's title. Its properties say when:
//
//   date: 2026-12-03     (needed)
//   start: "09:00"       (left out for a whole day)
//   end: "10:00"         (optional)
//   folder: Biology      (optional: a linked folder)
//   color: green         (optional: only when chosen by hand, see eventColour)
//   calendar: "Subjects" (optional: which of the person's calendars it is in)
//   location: "Room 1"   (optional)
//   remind: 10           (optional: minutes before the start to be reminded, 0 is at the start)
//   repeat: weekly       (optional, with until: and skip: for the days left out)
//   title: "Lecture"     (optional: only when the file name could not be the title)
// Text below the properties that is not a link line is the event's description.
//
// Linked pages are normal [[links]], one per line as "- [[Page]]", so they follow renames and
// show up under "Linked from" on the page. Times are plain clock times with no time zone: a
// lecture at 09:00 is shown at 09:00 on every device.

import { splitFrontmatter } from "./blocks.js";
import { readProperty, withProperty, withoutProperty } from "./propertyrules.js";
import { isoDate } from "./daynotes.js";
import { COLOURS } from "./foldericons.js";

export const CALENDAR_FOLDER = "Calendar";
export const MAX_EVENTS = 2000;

// How long before an event a reminder can be set, in minutes (0.9.0). Any other number in a file
// is not a choice and counts as no reminder.
export const REMIND_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880];

/** The minutes of a reminder from a property or a choice, or null when there is none. */
export function cleanRemind(value) {
  if (value === null || value === undefined || value === "") return null;
  const minutes = Number(value);
  return REMIND_CHOICES.includes(minutes) ? minutes : null;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// A whole line that is only a link, with or without a list dash.
const LINK_LINE = /^(?:- )?\[\[([^[\]\r\n]{1,300})\]\][ \t]*\r?$/;

/** The Date at noon for "2026-12-03", or null. Noon keeps day arithmetic safe over clock changes. */
export function parseDate(text) {
  const match = DATE.exec(text || "");
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return isoDate(date) === text ? date : null;
}

export const isTime = (text) => TIME.test(text || "");

export function addDays(iso, days) {
  const date = parseDate(iso);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

/** The same day in another month, or that month's last day when it is shorter. */
export function addMonths(iso, months) {
  const date = parseDate(iso);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, last));
  return isoDate(date);
}

// The day a week starts on (Date.getDay(): Sunday 0, Monday 1, Saturday 6). Monday until the
// date settings say otherwise (regionalnow.js sets it).
let firstDay = 1;
export function setFirstDay(day) {
  firstDay = [0, 1, 6].includes(day) ? day : 1;
}

/** The seven days of the week holding `iso`, starting on the first day of the week. */
export function weekOf(iso) {
  const first = addDays(iso, -((parseDate(iso).getDay() - firstDay + 7) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

/** The weeks shown for the month holding `iso`: whole weeks, so a few days of its neighbours. */
export function monthWeeks(iso) {
  const month = iso.slice(0, 7);
  const weeks = [weekOf(`${month}-01`)];
  for (;;) {
    const next = addDays(weeks[weeks.length - 1][0], 7);
    if (next.slice(0, 7) !== month) return weeks;
    weeks.push(weekOf(next));
  }
}

export const isEventPath = (path) => path.toLowerCase().startsWith(`${CALENDAR_FOLDER.toLowerCase()}/`) && /\.md$/i.test(path);

/** What is inside the [[..]] of every line that is only a link. */
export function linkedPages(body) {
  return body.split("\n").map((line) => LINK_LINE.exec(line)?.[1]).filter(Boolean);
}

/** The event in a page of the Calendar folder, or null when it has no usable date. */
export function parseEvent(path, text) {
  const { front, body } = splitFrontmatter(text);
  const date = readProperty(front, "date");
  if (!parseDate(date)) return null;
  const start = readProperty(front, "start");
  const end = readProperty(front, "end");
  const color = readProperty(front, "color");
  const repeat = readProperty(front, "repeat");
  const until = readProperty(front, "until");
  return {
    path,
    title: readProperty(front, "title") || path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, ""),
    calendar: readProperty(front, "calendar") || "",
    location: readProperty(front, "location") || "",
    notes: notesOf(body),
    repeat: REPEATS.includes(repeat) ? repeat : "",
    until: parseDate(until) ? until : "",
    skip: (readProperty(front, "skip") || "").split(",").map((day) => day.trim()).filter((day) => parseDate(day)),
    date,
    start: isTime(start) ? start : "",
    end: isTime(start) && isTime(end) ? end : "",
    folder: readProperty(front, "folder") || "",
    color: COLOURS.includes(color) ? color : "",
    remind: cleanRemind(readProperty(front, "remind")),
    links: linkedPages(body),
  };
}

/** The description: everything below the properties that is not a link line. */
export function notesOf(body) {
  return body.split(/\r?\n/).filter((line) => !LINK_LINE.test(line)).join("\n").trim();
}

/** Whole days first, then by start time, then by title. */
export function sortEvents(events) {
  return [...events].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

// The body with the link lines made to match `links`. Lines that stay are not touched, and
// everything that is not a link line stays exactly as written.
function withLinks(body, links, newline) {
  const wanted = new Set(links);
  const had = new Set();
  const lines = body.split(/(?<=\n)/).filter((line) => {
    const inner = LINK_LINE.exec(line.replace(/\n$/, ""))?.[1];
    if (!inner) return true;
    had.add(inner);
    return wanted.has(inner);
  });
  let out = lines.join("");
  const added = links.filter((link) => !had.has(link));
  if (added.length) {
    if (out && !out.endsWith("\n")) out += newline;
    out += added.map((link) => `- [[${link}]]${newline}`).join("");
  }
  return out;
}

// One line, safe between double quotes in a page's properties.
const oneLine = (text) => text.replace(/["\\]/g, "'").replace(/[\r\n]+/g, " ").trim();
const quoted = (text) => (oneLine(text) ? `"${oneLine(text)}"` : "");

/**
 * The page's text with the event's fields set. `text` is "" for a new event. A field left
 * undefined is not touched. Returns null when the page's properties cannot be changed without
 * touching other things (see propertyrules.js).
 */
export function writeEvent(text, fields) {
  const { date, start, end, folder, color, links } = fields;
  const split = splitFrontmatter(text);
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  // A page without properties gets a block; whatever it said stays below it.
  let front = split.front;
  const set = (key, value) => {
    if (front === null) return;
    front = value ? withProperty(front, key, value) : withoutProperty(front, key);
  };
  const optional = (name, key, value) => {
    if (fields[name] !== undefined) set(key, value(fields[name]));
  };
  set("date", date);
  set("start", start ? `"${start}"` : "");
  set("end", start && end ? `"${end}"` : "");
  // A folder name is written quoted, so a name with ":" or "#" stays one value.
  set("folder", folder ? `"${folder.replace(/["\r\n]/g, "")}"` : "");
  set("color", COLOURS.includes(color) ? color : "");
  optional("title", "title", quoted);
  optional("calendar", "calendar", quoted);
  optional("location", "location", quoted);
  optional("remind", "remind", (value) => (cleanRemind(value) === null ? "" : String(value)));
  optional("repeat", "repeat", (value) => (REPEATS.includes(value) ? value : ""));
  optional("until", "until", (value) => (fields.repeat && parseDate(value) ? value : ""));
  optional("skip", "skip", (days) => (fields.repeat && days.length ? `"${days.join(", ")}"` : ""));
  if (front === null) return null;
  let body = withLinks(split.body, links, newline);
  // The description is only rewritten when it was changed, so its exact bytes otherwise stay.
  const notes = fields.notes?.replace(/\r\n/g, "\n").trim();
  if (notes !== undefined && notes !== notesOf(split.body)) {
    const lines = links.map((link) => `- [[${link}]]`);
    body = [...lines, ...(lines.length && notes ? [""] : []), ...(notes ? notes.split("\n") : [])].map((line) => line + newline).join("");
  }
  return front + body;
}

// ---- repeating events ----

export const REPEATS = ["daily", "weekdays", "weekly", "fortnightly", "monthly", "yearly"];

const daysBetween = (from, to) => Math.round((parseDate(to) - parseDate(from)) / 86400000);

/** Whether an event falls on `day`. A month without the 31st (or 29 February) is passed over. */
export function occursOn({ date, repeat, until, skip = [] }, day) {
  if (day < date || skip.includes(day)) return false;
  if (day === date) return true;
  if (!repeat || (until && day > until)) return false;
  const apart = daysBetween(date, day);
  if (repeat === "daily") return true;
  if (repeat === "weekdays") return parseDate(day).getDay() % 6 !== 0;
  if (repeat === "weekly") return apart % 7 === 0;
  if (repeat === "fortnightly") return apart % 14 === 0;
  if (repeat === "monthly") return day.slice(8) === date.slice(8);
  return day.slice(5) === date.slice(5);
}

/**
 * The events to show from `from` to `to`. Each time a repeating event happens is its own entry,
 * with that day as its date and the event itself as `series`.
 */
export function occurrences(events, from, to) {
  const out = [];
  for (const event of events) {
    if (!event.repeat) {
      if (event.date >= from && event.date <= to) out.push(event);
      continue;
    }
    for (let day = event.date > from ? event.date : from; day <= to; day = addDays(day, 1)) {
      if (occursOn(event, day)) out.push({ ...event, date: day, series: event });
    }
  }
  return sortEvents(out);
}

/**
 * What a change to an event means for its file or files. `event` is what was opened (null for a
 * new one), `fields` what the box holds, `only` whether just this day of a repeating event is
 * meant (true), this day and every later one ("after"), or all of them (false). Returns { series, single }: the new fields of the event that is there (or null), and of
 * a new event to make beside it (or null).
 */
export function applyChange(event, fields, only) {
  if (!event) return { series: null, single: fields };
  const series = event.series;
  if (!series) return { series: fields, single: null };
  // This day and later: the old series ends the day before, and a new one takes over from here.
  // From the first day that is the same as every time.
  if (only === "after" && event.date > series.date) {
    const shift = daysBetween(event.date, fields.date);
    return {
      series: endedBefore(series, event.date),
      single: { ...fields, skip: series.skip.filter((day) => day >= event.date).map((day) => addDays(day, shift)) },
    };
  }
  if (only === true) {
    return {
      series: { ...series, skip: [...series.skip, event.date] },
      single: { ...fields, repeat: "", until: "", skip: [] },
    };
  }
  // Every time: moving this one by some days moves them all by as much.
  const moved = daysBetween(event.date, fields.date);
  return { series: { ...fields, date: addDays(series.date, moved), skip: series.skip.map((day) => addDays(day, moved)) }, single: null };
}

/** A repeating event that stops before `day`, which must be after its first day. */
export function endedBefore(series, day) {
  return { ...series, until: addDays(day, -1), skip: series.skip.filter((left) => left < day) };
}

// ---- the person's calendars ----

// The list is a hidden page among the events, so it syncs with them. One "- name: colour" a line.
export const CALENDARS_PAGE = `${CALENDAR_FOLDER}/Calendars.md`;
export const MAX_CALENDARS = 50;
const CALENDARS_HEAD = "---\nscalenote: calendars\n---\n\n";
const CALENDAR_LINE = /^- (.{1,60}?)(?:: ([a-zA-Z]+))?[ \t]*\r?$/;

export const isCalendarsText = (text) => readProperty(splitFrontmatter(text).front, "scalenote") === "calendars";

export function parseCalendars(text) {
  if (!isCalendarsText(text)) return [];
  const found = new Map();
  for (const line of splitFrontmatter(text).body.split("\n")) {
    const match = CALENDAR_LINE.exec(line);
    if (match && found.size < MAX_CALENDARS) found.set(match[1], COLOURS.includes(match[2]) ? match[2] : "");
  }
  return [...found].map(([name, colour]) => ({ name, colour }));
}

/** A name that can be written in the list and read back the same. "" when nothing is left. */
export const calendarName = (typed) => oneLine(typed).replace(/:/g, " ").replace(/\s+/g, " ").slice(0, 60).trim();

export function writeCalendars(list) {
  return CALENDARS_HEAD + list.map(({ name, colour }) => `- ${name}${colour ? `: ${colour}` : ""}\n`).join("");
}

/** "9:05" or "9.05" as "09:05"; "" for nothing; null for anything else. */
export function cleanTime(text) {
  const typed = (text || "").trim();
  if (!typed) return "";
  // "9:30", "9.30", "930", "0930" and a bare hour such as "9" are all meant as times.
  const match = /^(\d{1,2})(?:[:.](\d{2})(?::\d{2})?|(\d{2}))?$/.exec(typed);
  const time = match && `${match[1].padStart(2, "0")}:${match[2] || match[3] || "00"}`;
  return time && isTime(time) ? time : null;
}

/**
 * The colour an event is shown in: the one chosen by hand, else that of the linked folder, else
 * that of the first linked page that has one, else that of its calendar, else "" (the accent). Because
 * nothing is stored for the automatic choice, recolouring a folder recolours its events.
 * `colourOf(path)` gives the colour set on a folder or page; `linked` are the linked page paths.
 */
export function eventColour({ color, folder }, linked, colourOf, calendarColour = "") {
  if (color) return color;
  for (const path of [folder, ...linked]) {
    const found = path ? colourOf(path) : "";
    if (found && found !== "none") return found;
  }
  return calendarColour;
}

// ---- times on the week grid ----

export const SNAP = 15;
export const DAY_MINUTES = 24 * 60;
// An event without an end is drawn and offered as this long.
export const DEFAULT_LENGTH = 60;

export const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** "HH:MM" for a number of minutes after midnight, kept inside the day (the last is 23:59). */
export function timeAt(minutes) {
  const kept = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  return `${String(Math.floor(kept / 60)).padStart(2, "0")}:${String(kept % 60).padStart(2, "0")}`;
}

/** The start and end of a drag between two places on the grid, in either direction. */
export function draggedTimes(from, to) {
  const down = (m) => Math.max(0, Math.min(DAY_MINUTES - SNAP, Math.floor(m / SNAP) * SNAP));
  const first = down(Math.min(from, to));
  const last = down(Math.max(from, to)) + SNAP;
  return { start: timeAt(first), end: timeAt(last) };
}

/**
 * The start and end of an event after it was moved by `minutes` (0.8.9): snapped to the grid's
 * steps and kept inside the day, with its length kept. An event without an end stays without
 * one, and an end that is not after the start (a night) is left as it was.
 */
export function movedTimes(start, end, minutes) {
  const from = minutesOf(start);
  const length = end ? minutesOf(end) - from : 0;
  const first = Math.max(0, Math.min(DAY_MINUTES - 1 - Math.max(0, length), from + Math.round(minutes / SNAP) * SNAP));
  return { start: timeAt(first), end: !end ? "" : length > 0 ? timeAt(first + length) : end };
}

/**
 * The end of a timed event after its bottom edge was dragged by `minutes` (0.8.10): snapped to the
 * grid's steps, at least one step after the start and kept inside the day. An event without an end
 * counts as DEFAULT_LENGTH long. Returns null for an event that runs over midnight (its end is not
 * after its start), which is not resized on the grid.
 */
export function resizedEnd(start, end, minutes) {
  const from = minutesOf(start);
  const base = end ? minutesOf(end) : from + DEFAULT_LENGTH;
  if (end && base <= from) return null;
  const wanted = base + Math.round(minutes / SNAP) * SNAP;
  return timeAt(Math.max(from + SNAP, Math.min(DAY_MINUTES - 1, wanted)));
}

/**
 * Where the timed events of one day go on the grid: [{ event, from, to, lane, lanes }], in
 * minutes. Events that overlap share the width: each gets a lane out of `lanes`.
 */
export function layoutDay(events) {
  const placed = events
    .filter((e) => e.start)
    .map((event) => {
      const from = minutesOf(event.start);
      const to = event.end ? minutesOf(event.end) : from + DEFAULT_LENGTH;
      // A very short event still needs room for its name.
      return { event, from, to: Math.min(DAY_MINUTES, Math.max(to, from + 2 * SNAP)), lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.from - b.from || b.to - a.to);
  let group = [];
  let ends = [];
  let groupEnd = -1;
  const close = () => {
    for (const item of group) item.lanes = ends.length;
    group = [];
    ends = [];
  };
  for (const item of placed) {
    if (item.from >= groupEnd) close();
    let lane = ends.findIndex((end) => end <= item.from);
    if (lane === -1) lane = ends.length;
    ends[lane] = item.to;
    item.lane = lane;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.to);
  }
  close();
  return placed;
}

/** "45 min", "1 h" or "1 h 30 min" between two times, with the words given. */
export function lengthText(start, end, words) {
  const minutes = minutesOf(end) - minutesOf(start);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return words.minutes.replace("{m}", rest);
  return rest ? words.both.replace("{h}", hours).replace("{m}", rest) : words.hours.replace("{h}", hours);
}
