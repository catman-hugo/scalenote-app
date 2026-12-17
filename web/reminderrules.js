// Reminders (0.9.0), without any screen code, so the tests can load it.
//
// Any event can have a reminder: a number of minutes before it starts (the `remind` property of
// the event page). The app works out which reminders come next and hands the list to the
// computer or phone, which shows each one at its time, so a reminder also comes while the window
// is hidden in the tray, and on Android also while the app is closed. Nothing is reminded until
// the person has switched reminders on (the opt-in rule).
//
// Times are plain clock times of the person's own place, like everywhere in the calendar. An
// all-day event has no start, so it counts as starting at ALL_DAY_TIME.

import { addDays, cleanRemind, isTime, occurrences } from "./calendarrules.js";

export const ALL_DAY_TIME = "09:00";
// How many days ahead reminders are worked out, and the most that are handed over at once.
export const LOOKAHEAD_DAYS = 3;
export const MAX_PENDING = 100;

export const DEFAULT_REMINDERS = { on: false, forNew: null, internet: null };

/** Reads the saved reminder settings (untrusted json). `forNew` is what new events start with, `internet` what events from internet calendars get (they cannot hold a property). */
export function normalizeReminders(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return { on: source.on === true, forNew: cleanRemind(source.forNew), internet: cleanRemind(source.internet) };
}

/** The moment an event starts, in milliseconds. */
export function startMillis(date, start) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = (isTime(start) ? start : ALL_DAY_TIME).split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute).getTime();
}

const isoOf = (millis) => {
  const date = new Date(millis);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

/**
 * The reminders that come next, soonest first: for every event (repeats included) starting in
 * the next LOOKAHEAD_DAYS days, the moment to remind and what to say. An event whose reminder
 * time has passed but that has not started yet is still listed (with `late`), so the caller can
 * decide whether it was already shown.
 */
export function pendingReminders(events, nowMillis, settings) {
  const { on, internet } = normalizeReminders(settings);
  if (!on) return [];
  const today = isoOf(nowMillis);
  const found = [];
  for (const event of occurrences(events, addDays(today, -1), addDays(today, LOOKAHEAD_DAYS))) {
    const minutes = event.readOnly ? internet : cleanRemind(event.remind);
    if (minutes === null) continue;
    const startAt = startMillis(event.date, event.start);
    if (startAt <= nowMillis) continue;
    const at = startAt - minutes * 60000;
    found.push({
      key: `${event.path || event.uid || event.title}|${event.date}|${event.start || ""}`,
      at,
      startAt,
      title: event.title,
      time: event.start || "",
      place: event.location || "",
      allDay: !event.start,
      late: at <= nowMillis,
    });
  }
  return found.sort((a, b) => a.at - b.at || a.title.localeCompare(b.title)).slice(0, MAX_PENDING);
}

/**
 * Splits the list into reminders still to come and ones missed while the program was not
 * running: those whose time fell after `lastRun` (when it last ran) and before now, and whose
 * event has not started. Reminders already shown (`seen`) are left out of the missed ones.
 */
export function splitMissed(pending, nowMillis, lastRun, seen) {
  const coming = pending.filter((item) => item.at > nowMillis);
  const missed = pending.filter((item) => item.late && item.at > lastRun && !seen.has(item.key));
  return { coming, missed };
}
