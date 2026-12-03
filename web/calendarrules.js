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

/** The seven days of the week holding `iso`, Monday first. */
export function weekOf(iso) {
  const monday = addDays(iso, -((parseDate(iso).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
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
  return {
    path,
    title: path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, ""),
    date,
    start: isTime(start) ? start : "",
    end: isTime(start) && isTime(end) ? end : "",
    folder: readProperty(front, "folder") || "",
    color: COLOURS.includes(color) ? color : "",
    links: linkedPages(body),
  };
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

/**
 * The page's text with the event's date, times, folder, colour and links set. `text` is "" for a new
 * event. Returns null when the page's properties cannot be changed without touching other
 * things (see propertyrules.js).
 */
export function writeEvent(text, { date, start, end, folder, color, links }) {
  const split = splitFrontmatter(text);
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  // A page without properties gets a block; whatever it said stays below it.
  let front = split.front;
  const set = (key, value) => {
    if (front === null) return;
    front = value ? withProperty(front, key, value) : withoutProperty(front, key);
  };
  set("date", date);
  set("start", start ? `"${start}"` : "");
  set("end", start && end ? `"${end}"` : "");
  // A folder name is written quoted, so a name with ":" or "#" stays one value.
  set("folder", folder ? `"${folder.replace(/["\r\n]/g, "")}"` : "");
  set("color", COLOURS.includes(color) ? color : "");
  return front === null ? null : front + withLinks(split.body, links, newline);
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
 * that of the first linked page that has one, else "" (the app's own accent colour). Because
 * nothing is stored for the automatic choice, recolouring a folder recolours its events.
 * `colourOf(path)` gives the colour set on a folder or page; `linked` are the linked page paths.
 */
export function eventColour({ color, folder }, linked, colourOf) {
  if (color) return color;
  for (const path of [folder, ...linked]) {
    const found = path ? colourOf(path) : "";
    if (found && found !== "none") return found;
  }
  return "";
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
