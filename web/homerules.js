// The rules of the home screen: which widgets it has, what each one lists. It is off until it is switched
// on in Settings; while it is off none of this is loaded (homeview.js is fetched when first used).

import { occurrences, weekOf } from "./calendarrules.js";

// The widgets, in the order they are drawn.
export const WIDGETS = ["week", "today", "recent", "favourites"];
export const MAX_TODAY = 8;
export const MAX_LISTED = 8;

export const DEFAULT_HOME = { on: false, widgets: { week: true, today: true, recent: true, favourites: true } };

/** Reads the home settings from untrusted json: off unless it says on, each widget on unless it says off. */
export function normalizeHome(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const widgets = source.widgets && typeof source.widgets === "object" ? source.widgets : {};
  return { on: source.on === true, widgets: Object.fromEntries(WIDGETS.map((id) => [id, widgets[id] !== false])) };
}

/** The home settings with one widget switched on or off. An unknown widget changes nothing. */
export function setWidget(home, id, on) {
  const h = normalizeHome(home);
  if (!WIDGETS.includes(id)) return h;
  return { ...h, widgets: { ...h.widgets, [id]: on === true } };
}

/** The seven days of the week holding `todayIso` (from the first day of the week), the day of the month and which one is today. */
export function weekStrip(todayIso) {
  return weekOf(todayIso).map((iso) => ({ iso, day: Number(iso.slice(8)), today: iso === todayIso }));
}

/** The events of one day, repeats included, soonest first, at most MAX_TODAY. */
export function todaysEvents(events, iso) {
  return occurrences(events, iso, iso).slice(0, MAX_TODAY);
}

/** Pages to list: only paths that still exist, each once, in the order given, at most MAX_LISTED. */
export function listedPages(paths, exists) {
  const seen = new Set();
  const out = [];
  for (const path of paths) {
    if (typeof path !== "string" || seen.has(path) || !exists(path)) continue;
    seen.add(path);
    out.push(path);
    if (out.length === MAX_LISTED) break;
  }
  return out;
}
