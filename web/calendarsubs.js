// Subscribed calendars on the calendar page (0.8.5): reading their last copies into events, and
// keeping them fresh. The fetching itself is in Rust (calsub.rs); the reading of the file is
// icsrules.js. Loaded only while the calendar is switched on.

import { addDays, sortEvents } from "./calendarrules.js";
import { isoDate } from "./daynotes.js";
import { MAX_ICS_EVENTS, parseIcs } from "./icsrules.js";

// How far around today the events are written out: a year back and two years ahead.
const DAYS_BACK = 366;
const DAYS_AHEAD = 732;
// A calendar is read again when its copy is older than this, while the calendar page is open.
export const STALE_SECONDS = 15 * 60;

/**
 * The events of every subscribed calendar, from the copies on this device (nothing is fetched
 * here): { events, subs }. A calendar whose copy cannot be read is left out, the others stay.
 * `api` is { list(), read(id) }.
 */
export async function loadSubscribed(api, today = isoDate(new Date())) {
  let subs = [];
  try {
    subs = await api.list();
  } catch {
    return { events: [], subs: [] };
  }
  const window = { from: addDays(today, -DAYS_BACK), to: addDays(today, DAYS_AHEAD) };
  const events = [];
  for (const sub of subs) {
    try {
      const text = await api.read(sub.id);
      if (!text) continue;
      parseIcs(text, window).events.forEach((event, index) => {
        if (events.length >= MAX_ICS_EVENTS) return;
        // The path only has to be different for each event; no page is behind it.
        events.push({ ...event, path: `ics:${sub.id}:${index}`, calendar: sub.name, subColour: sub.colour, subscription: sub.id });
      });
    } catch {
      // A copy that cannot be read is shown as no events, not as an error for the whole page.
    }
  }
  return { events, subs };
}

/** The subscriptions whose copy is older than STALE_SECONDS (or never read). */
export const staleOnes = (subs, nowSeconds = Math.floor(Date.now() / 1000)) => subs.filter((sub) => nowSeconds - sub.fetched > STALE_SECONDS);

/** The person's own events and those of the subscribed calendars, in one list in date order. */
export const mergeEvents = (own, others) => sortEvents([...own, ...others]);
