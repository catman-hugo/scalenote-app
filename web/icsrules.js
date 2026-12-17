// Reading a calendar file (.ics, RFC 5545) into the events the calendar shows (0.8.5). No screen
// code, so the tests can load it.
//
// The text comes from the internet, so it is untrusted: every size is capped, nothing in it is
// ever run or used as markup, and what cannot be understood is left out instead of guessed.
//
// An event from a subscribed calendar is shown like one of the person's own, but is not a page:
// it has `readOnly: true`. Times are turned into this device's clock (the file may say UTC or a
// city's time), because the calendar keeps plain clock times with no time zone. A repeating
// event is written out as one event for each day inside the window, so the calendar's own
// repeat rules (which are simpler than the file format's) never have to understand it.

import { addDays, parseDate } from "./calendarrules.js";

export const MAX_ICS_EVENTS = 5000;
// How many days one repeating or long event may fill, and how many times a rule is stepped
// through before giving up. These keep a hostile file from using all the memory or the time.
const MAX_SPAN_DAYS = 31;
const MAX_STEPS = 30000;
const MAX_PER_EVENT = 1500;

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const pad = (n, size = 2) => String(n).padStart(size, "0");
const dayText = (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

// ---------- lines ----------

/** The lines of a file with the folded ones joined back (a line may continue after a space or tab). */
export function unfold(text) {
  return text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

const unescapeText = (value) =>
  value.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));

// "DTSTART;TZID=Europe/Amsterdam:20261207T104500" -> { name, params, value }. Quoted parameter
// values may contain colons and semicolons.
export function parseLine(line) {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') inQuotes = !inQuotes;
    else if (line[i] === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 1) return null;
  const head = line.slice(0, colon);
  const parts = [];
  let current = "";
  inQuotes = false;
  for (const ch of head) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === ";" && !inQuotes) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  const params = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: parts[0].toUpperCase(), params, value: line.slice(colon + 1) };
}

// ---------- times and zones ----------

// The clock of `zone` (an IANA name, or undefined for this device) at `ms`, as numbers.
function wallAt(ms, zone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  }).formatToParts(new Date(ms));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute") };
}

const asUtc = ({ y, m, d, h, mi }) => Date.UTC(y, m - 1, d, h, mi);

/** The moment that shows `wall` on the clock of `zone`. Two passes are enough around a clock change. */
function instantOf(wall, zone) {
  const guess = asUtc(wall);
  let ms = guess - (asUtc(wallAt(guess, zone)) - guess);
  ms = guess - (asUtc(wallAt(ms, zone)) - ms);
  return ms;
}

function validZone(zone) {
  if (!zone) return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * "20261207", "20261207T104500" or "20261207T094500Z" (with its TZID parameter) as
 * { date, time, zone, allDay }; null when it is not a date. `zone` is "UTC", an IANA name, or
 * null for a clock time that belongs to no zone (it means the same clock time everywhere).
 */
export function parseWhen(value, params = {}) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!match) return null;
  const date = dayText(Number(match[1]), Number(match[2]), Number(match[3]));
  if (!parseDate(date)) return null;
  if (match[4] === undefined) return { date, time: "", zone: null, allDay: true };
  if (Number(match[4]) > 23 || Number(match[5]) > 59) return null;
  const zone = match[7] ? "UTC" : params.TZID && validZone(params.TZID) ? params.TZID : null;
  return { date, time: `${match[4]}:${match[5]}`, zone, allDay: false };
}

const wallOf = (when) => {
  const [y, m, d] = when.date.split("-").map(Number);
  return { y, m, d, h: Number(when.time.slice(0, 2)), mi: Number(when.time.slice(3)) };
};

/** A timed `when` on the clock of `zone` (undefined: this device); { date, time }. */
export function toClock(when, zone) {
  if (when.allDay || !when.zone) return { date: when.date, time: when.time };
  const w = wallAt(instantOf(wallOf(when), when.zone), zone);
  return { date: dayText(w.y, w.m, w.d), time: `${pad(w.h)}:${pad(w.mi)}` };
}

// "PT1H30M", "P1D", "P1W" in minutes; null when not understood.
function durationMinutes(text) {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(text.trim());
  if (!match) return null;
  const minutes = Number(match[2] || 0) * 10080 + Number(match[3] || 0) * 1440 + Number(match[4] || 0) * 60 + Number(match[5] || 0);
  return match[1] === "-" ? -minutes : minutes;
}

// ---------- repeat rules ----------

/** The rule as { freq, interval, count, until, byday, bymonthday, bymonth } or null when it is not supported. */
export function parseRule(text) {
  const rule = {};
  for (const part of text.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  // These need a way of counting that is not built; the event is then shown once, on its first day.
  if (["BYSETPOS", "BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE", "BYSECOND"].some((key) => key in rule)) return null;
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(rule.FREQ)) return null;
  const interval = rule.INTERVAL === undefined ? 1 : Number(rule.INTERVAL);
  if (!Number.isInteger(interval) || interval < 1 || interval > 1000) return null;
  const byday = [];
  for (const item of (rule.BYDAY || "").split(",").filter(Boolean)) {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(item);
    if (!m) return null;
    byday.push({ nth: m[1] ? Number(m[1]) : 0, day: WEEKDAYS.indexOf(m[2]) });
  }
  const numbers = (key, low, high) => {
    const list = (rule[key] || "").split(",").filter(Boolean).map(Number);
    return list.every((n) => Number.isInteger(n) && n >= low && n <= high && n !== 0) ? list : null;
  };
  const bymonthday = numbers("BYMONTHDAY", -31, 31);
  const bymonth = numbers("BYMONTH", 1, 12);
  if (!bymonthday || !bymonth) return null;
  let until = "";
  if (rule.UNTIL) {
    const when = parseWhen(rule.UNTIL);
    if (!when) return null;
    until = when.date;
  }
  const count = rule.COUNT === undefined ? 0 : Number(rule.COUNT);
  if (!Number.isInteger(count) || count < 0) return null;
  return { freq: rule.FREQ, interval, count, until, byday, bymonthday, bymonth, wkst: Math.max(0, WEEKDAYS.indexOf(rule.WKST || "MO")) };
}

const utcDay = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const isoOf = (ms) => {
  const date = new Date(ms);
  return dayText(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
};
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The days of one month a rule picks: BYMONTHDAY, BYDAY (also "the second Tuesday", "the last
// Friday"), or the start's own day of the month.
function monthDays(y, m, rule, startDay) {
  const last = daysInMonth(y, m);
  const picked = new Set();
  if (rule.bymonthday.length) {
    for (const n of rule.bymonthday) {
      const day = n > 0 ? n : last + n + 1;
      if (day >= 1 && day <= last) picked.add(day);
    }
  }
  if (rule.byday.length) {
    const byDay = new Set();
    for (const { nth, day } of rule.byday) {
      const days = [];
      for (let d = 1; d <= last; d += 1) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === day) days.push(d);
      if (!nth) days.forEach((d) => byDay.add(d));
      else if (days[nth > 0 ? nth - 1 : days.length + nth]) byDay.add(days[nth > 0 ? nth - 1 : days.length + nth]);
    }
    // With both BYMONTHDAY and BYDAY, only days in both count.
    if (rule.bymonthday.length) return [...picked].filter((d) => byDay.has(d)).sort((a, b) => a - b);
    return [...byDay].sort((a, b) => a - b);
  }
  if (!rule.bymonthday.length && startDay <= last) picked.add(startDay);
  return [...picked].sort((a, b) => a - b);
}

/**
 * The dates (year-month-day) a rule gives, starting with `start`, up to `last` at the latest.
 * Days before `from` are counted but not returned. COUNT and UNTIL are honoured. Steps are capped.
 */
export function ruleDates(rule, start, last, from = "", limit = MAX_PER_EVENT) {
  const out = [];
  // COUNT counts from the start, but only days from `from` on are kept (a daily event that began
  // years ago must still reach today).
  let seen = 0;
  const [sy, sm, sd] = start.split("-").map(Number);
  const startMs = utcDay(start);
  const ends = rule.until && rule.until < last ? rule.until : last;
  const take = (iso) => {
    if (utcDay(iso) < startMs) return true;
    if (iso > ends) return false;
    seen += 1;
    if (iso >= from) out.push(iso);
    return !(rule.count && seen >= rule.count) && out.length < limit;
  };
  const startWeekday = new Date(startMs).getUTCDay();
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const period = step * rule.interval;
    if (rule.freq === "DAILY") {
      const iso = isoOf(startMs + period * 86400000);
      if (iso > ends) break;
      const weekday = new Date(utcDay(iso)).getUTCDay();
      if (rule.byday.length && !rule.byday.some((b) => b.day === weekday)) continue;
      if (!take(iso)) break;
    } else if (rule.freq === "WEEKLY") {
      // The week starts on `wkst`; its first day is found, then each chosen weekday inside it.
      const back = (startWeekday - rule.wkst + 7) % 7;
      const weekStart = startMs - back * 86400000 + period * 7 * 86400000;
      if (isoOf(weekStart) > ends) break;
      const days = rule.byday.length ? rule.byday.map((b) => b.day) : [startWeekday];
      const dates = days.map((day) => isoOf(weekStart + ((day - rule.wkst + 7) % 7) * 86400000)).sort();
      let more = true;
      for (const iso of dates) if (more) more = take(iso);
      if (!more) break;
    } else if (rule.freq === "MONTHLY") {
      const index = sm - 1 + period;
      const y = sy + Math.floor(index / 12);
      const m = (index % 12) + 1;
      if (dayText(y, m, 1) > ends) break;
      if (rule.bymonth.length && !rule.bymonth.includes(m)) continue;
      let more = true;
      for (const d of monthDays(y, m, rule, sd)) if (more) more = take(dayText(y, m, d));
      if (!more) break;
    } else {
      const y = sy + period;
      if (dayText(y, 1, 1) > ends) break;
      const months = rule.bymonth.length ? rule.bymonth : [sm];
      let more = true;
      for (const m of [...months].sort((a, b) => a - b)) {
        const days = rule.bymonthday.length || rule.byday.length ? monthDays(y, m, rule, sd) : daysInMonth(y, m) >= sd ? [sd] : [];
        for (const d of days) if (more) more = take(dayText(y, m, d));
      }
      if (!more) break;
    }
  }
  return out;
}

// ---------- events ----------

const clip = (text, size) => (text.length > size ? text.slice(0, size) : text).replace(/\u0000/g, "");

// The VEVENT blocks of a file as lists of parsed lines (alarms inside them are left out).
function blocks(lines) {
  const found = [];
  let current = null;
  let depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = [];
      depth = 0;
    } else if (current && line.startsWith("BEGIN:")) depth += 1;
    else if (current && line.startsWith("END:")) {
      if (depth > 0) depth -= 1;
      else if (line === "END:VEVENT") {
        found.push(current);
        current = null;
      }
    } else if (current && depth === 0) {
      const parsed = parseLine(line);
      if (parsed) current.push(parsed);
    }
    if (found.length >= MAX_ICS_EVENTS * 2) break;
  }
  return found;
}

function readEvent(lines) {
  const first = (name) => lines.find((l) => l.name === name);
  const all = (name) => lines.filter((l) => l.name === name);
  const start = first("DTSTART") && parseWhen(first("DTSTART").value, first("DTSTART").params);
  if (!start) return null;
  const event = {
    uid: first("UID")?.value || "",
    title: clip(unescapeText(first("SUMMARY")?.value || ""), 200),
    location: clip(unescapeText(first("LOCATION")?.value || ""), 200),
    notes: clip(unescapeText(first("DESCRIPTION")?.value || ""), 2000),
    cancelled: (first("STATUS")?.value || "").toUpperCase() === "CANCELLED",
    start,
    end: null,
    minutes: null,
    rule: null,
    ruleText: first("RRULE")?.value || "",
    ex: [],
    extra: [],
    recurrenceId: first("RECURRENCE-ID") ? parseWhen(first("RECURRENCE-ID").value, first("RECURRENCE-ID").params) : null,
  };
  const end = first("DTEND") && parseWhen(first("DTEND").value, first("DTEND").params);
  if (end) event.end = end;
  else if (first("DURATION")) event.minutes = durationMinutes(first("DURATION").value);
  if (event.ruleText) event.rule = parseRule(event.ruleText);
  for (const line of all("EXDATE")) for (const v of line.value.split(",")) event.ex.push(parseWhen(v, line.params));
  for (const line of all("RDATE")) for (const v of line.value.split(",")) event.extra.push(parseWhen(v, line.params));
  event.ex = event.ex.filter(Boolean);
  event.extra = event.extra.filter(Boolean);
  return event;
}

// A key that is the same for the same occurrence however its time was written (used to match
// EXDATE and RECURRENCE-ID to the occurrence they mean).
const instantKey = (when) => {
  if (when.allDay) return when.date;
  if (!when.zone) return `${when.date}T${when.time}`;
  return `@${instantOf(wallOf(when), when.zone)}`;
};

/**
 * The events of an .ics text for the days from `from` to `to` (year-month-day):
 * { events, name, truncated }. `zone` is the clock to show times on (default: this device's).
 * Each event: { title, date, start, end, location, notes, uid, readOnly: true } in the shape the
 * calendar uses (see parseEvent in calendarrules.js).
 */
export function parseIcs(text, { from, to, zone } = {}) {
  const lines = unfold(String(text));
  const calName = parseLine(lines.find((l) => l.startsWith("X-WR-CALNAME")) || "")?.value || "";
  const parsed = blocks(lines).map(readEvent).filter(Boolean);

  // Changed single occurrences replace the day they stand for.
  const replaced = new Map();
  for (const event of parsed) {
    if (event.recurrenceId) {
      if (!replaced.has(event.uid)) replaced.set(event.uid, new Set());
      replaced.get(event.uid).add(instantKey(event.recurrenceId));
    }
  }

  const out = [];
  let truncated = false;
  const push = (event, startWhen, length) => {
    if (out.length >= MAX_ICS_EVENTS) {
      truncated = true;
      return;
    }
    emit(out, event, startWhen, length, { from, to, zone });
  };

  for (const event of parsed) {
    if (event.cancelled) continue;
    // How long it lasts: from DTEND, else DURATION, else a day (all day) or nothing (timed).
    let length = 0;
    if (event.start.allDay) {
      length = event.end ? Math.round((utcDay(event.end.date) - utcDay(event.start.date)) / 86400000) : event.minutes ? Math.ceil(event.minutes / 1440) : 1;
    } else if (event.end && !event.end.allDay) {
      length = Math.round((instantOf(wallOf(event.end), event.end.zone || "UTC") - instantOf(wallOf(event.start), event.start.zone || "UTC")) / 60000);
    } else if (event.minutes) length = event.minutes;
    length = Math.max(0, length);

    if (event.recurrenceId || (!event.rule && !event.extra.length)) {
      push(event, event.start, length);
      continue;
    }
    const hidden = new Set([...event.ex.map(instantKey), ...(replaced.get(event.uid) || [])]);
    // A rule that is not supported shows the first day only.
    // One day either side of the window, because a zone change can move a time over midnight.
    const days = event.rule ? ruleDates(event.rule, event.start.date, to ? addDays(to, 1) : "9999-12-31", from ? addDays(from, -1) : "") : [event.start.date];
    const times = [...days.map((date) => ({ ...event.start, date })), ...event.extra.map((when) => ({ ...event.start, ...when, allDay: event.start.allDay && when.allDay }))];
    let made = 0;
    for (const when of times) {
      if (hidden.has(instantKey(when))) continue;
      push(event, when, length);
      made += 1;
      if (made >= MAX_PER_EVENT) break;
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  return { events: out, name: clip(unescapeText(calName), 60), truncated };
}

// Adds the days of one occurrence that fall inside the window.
function emit(out, event, startWhen, length, { from, to, zone }) {
  const title = event.title || "";
  const base = { title, calendar: "", remind: null, location: event.location, notes: event.notes, repeat: "", until: "", skip: [], folder: "", color: "", links: [], readOnly: true, uid: event.uid };
  const inside = (date) => (!from || date >= from) && (!to || date <= to);
  if (startWhen.allDay) {
    for (let i = 0; i < Math.max(1, Math.min(length, MAX_SPAN_DAYS)); i += 1) {
      const date = addDays(startWhen.date, i);
      if (inside(date)) out.push({ ...base, date, start: "", end: "" });
    }
    return;
  }
  const begin = toClock(startWhen, zone);
  if (!inside(begin.date)) return;
  let end = "";
  if (length > 0) {
    const endMs = instantOf(wallOf(startWhen), startWhen.zone || "UTC") + length * 60000;
    const w = startWhen.zone ? wallAt(endMs, zone) : wallAt(endMs, "UTC");
    // Over midnight there is no end on this day: the event shows as starting then.
    if (dayText(w.y, w.m, w.d) === begin.date) end = `${pad(w.h)}:${pad(w.mi)}`;
  }
  out.push({ ...base, date: begin.date, start: begin.time, end: end > begin.time ? end : "" });
}
