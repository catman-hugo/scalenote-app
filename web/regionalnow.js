// The date and time settings as they are right now, for the screens that show dates and times.
// main.js hands them over when settings are loaded and when one is changed.

import { setFirstDay } from "./calendarrules.js";
import { DEFAULT_REGIONAL, WEEK_STARTS, clockText, normalizeRegional, numericDate } from "./regionalrules.js";

let now = DEFAULT_REGIONAL;

export function setRegional(raw) {
  now = normalizeRegional(raw);
  setFirstDay(WEEK_STARTS[now.weekStart]);
}

export const regionalNow = () => now;

/** A clock time the way the settings want it ("09:00" or "9:00 AM"). */
export const clock = (time) => clockText(time, now.timeFormat);

/** A whole date (day, month and year) as the numbers the settings want, or null when they say "written out". */
export const dateNumbers = (iso) => numericDate(iso, now.dateFormat);
