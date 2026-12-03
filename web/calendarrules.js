// The calendar's rules (0.8.3), without any screen code, so the tests can load it.
//
// An event is an ordinary markdown page in the Calendar folder, so it syncs, works offline and
// opens in Obsidian. Its file name is the event's title. Its properties say when:
//
//   date: 2026-12-03     (needed)
//   start: "09:00"       (left out for a whole day)
//   end: "10:00"         (optional)
//   folder: Biology      (optional: a linked folder)
//
// Linked pages are normal [[links]], one per line as "- [[Page]]", so they follow renames and
// show up under "Linked from" on the page. Times are plain clock times with no time zone: a
// lecture at 09:00 is shown at 09:00 on every device.

import { splitFrontmatter } from "./blocks.js";
import { readProperty, withProperty, withoutProperty } from "./propertyrules.js";
import { isoDate } from "./daynotes.js";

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
  return {
    path,
    title: path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, ""),
    date,
    start: isTime(start) ? start : "",
    end: isTime(start) && isTime(end) ? end : "",
    folder: readProperty(front, "folder") || "",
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
 * The page's text with the event's date, times, folder and links set. `text` is "" for a new
 * event. Returns null when the page's properties cannot be changed without touching other
 * things (see propertyrules.js).
 */
export function writeEvent(text, { date, start, end, folder, links }) {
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
  return front === null ? null : front + withLinks(split.body, links, newline);
}

/** "9:05" or "9.05" as "09:05"; "" for nothing; null for anything else. */
export function cleanTime(text) {
  const typed = (text || "").trim();
  if (!typed) return "";
  const match = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(typed);
  const time = match && `${match[1].padStart(2, "0")}:${match[2]}`;
  return time && isTime(time) ? time : null;
}
