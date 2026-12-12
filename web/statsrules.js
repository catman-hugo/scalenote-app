// The rules of the statistics page. Nothing is counted until it is switched on in Settings. What is
// kept is only a number of words per hour of each day, on this device, never in the notes and
// never sent anywhere; the person can clear it at any time.
//
// "Words written" is the number of words a page gained when it was saved. A page that got shorter
// adds nothing and takes nothing away, so deleting is never counted as writing.

import { splitFrontmatter } from "./blocks.js";
import { addDays, parseDate, weekOf } from "./calendarrules.js";

export const DEFAULT_STATS = { on: false, streak: false, days: {} };
// A little over a year is kept; older days are dropped as new ones are added.
export const MAX_DAYS = 400;
export const HEAT_WEEKS = 26;
export const HEAT_LEVELS = 4;
const MAX_WORDS = 10_000_000;

const whole = (value) => (Number.isFinite(value) && value > 0 ? Math.min(MAX_WORDS, Math.floor(value)) : 0);

/** The number of words in a page's text, not counting its properties block (the lines between the two `---`). */
export function countWords(text) {
  return typeof text === "string" ? (splitFrontmatter(text).body.match(/\S+/g) || []).length : 0;
}

function cleanHours(raw) {
  const hours = Array.from({ length: 24 }, (_, i) => whole(Array.isArray(raw) ? raw[i] : 0));
  return hours;
}

/** Reads the statistics from untrusted json: off unless it says on, only real days, numbers kept in range. */
export function normalizeStats(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const days = {};
  const given = source.days && typeof source.days === "object" ? source.days : {};
  const keys = Object.keys(given).filter((key) => parseDate(key)).sort().slice(-MAX_DAYS);
  for (const key of keys) {
    const hours = cleanHours(given[key]?.hours);
    if (hours.some((n) => n > 0)) days[key] = { hours };
  }
  return { on: source.on === true, streak: source.streak === true, days };
}

/** The words of one day: the sum of its hours. */
export const wordsOn = (stats, iso) => (stats.days[iso]?.hours || []).reduce((sum, n) => sum + n, 0);

/**
 * The statistics after a page went from `before` to `after` text on day `iso` at `hour` (0 to 23).
 * Returns the same statistics when they are off or nothing was gained.
 */
export function recordWriting(stats, { iso, hour, before, after }) {
  const s = normalizeStats(stats);
  const gained = countWords(after) - countWords(before);
  if (!s.on || gained <= 0 || !parseDate(iso) || !Number.isInteger(hour) || hour < 0 || hour > 23) return s;
  const hours = [...(s.days[iso]?.hours || cleanHours())];
  hours[hour] = whole(hours[hour] + gained);
  return normalizeStats({ ...s, days: { ...s.days, [iso]: { hours } } });
}

/** Today: words written, the hours with any writing, and the busiest hour (null when there is none). */
export function todaySummary(stats, iso) {
  const hours = stats.days[iso]?.hours || cleanHours();
  const best = Math.max(...hours);
  return { words: hours.reduce((a, b) => a + b, 0), activeHours: hours.filter((n) => n > 0).length, busiestHour: best > 0 ? hours.indexOf(best) : null };
}

/** The words of the week holding `iso` against the week before it. */
export function weekCompare(stats, iso) {
  const total = (days) => days.reduce((sum, day) => sum + wordsOn(stats, day), 0);
  const thisWeek = total(weekOf(iso));
  const lastWeek = total(weekOf(addDays(iso, -7)));
  return { thisWeek, lastWeek, change: thisWeek - lastWeek };
}

/**
 * The heat map: HEAT_WEEKS weeks ending with the week of `iso`, Monday first. Each day has its words and a
 * level from 0 (nothing) to HEAT_LEVELS (the most), set against the busiest day shown. A day after `iso`
 * is null.
 */
export function heatMap(stats, iso, weeks = HEAT_WEEKS) {
  const start = weekOf(addDays(iso, -7 * (weeks - 1)))[0];
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const most = Math.max(0, ...days.filter((d) => d <= iso).map((d) => wordsOn(stats, d)));
  const grid = [];
  for (let w = 0; w < weeks; w += 1) {
    grid.push(days.slice(w * 7, w * 7 + 7).map((day) => {
      if (day > iso) return null;
      const words = wordsOn(stats, day);
      return { iso: day, words, level: words === 0 ? 0 : Math.max(1, Math.ceil((words / most) * HEAT_LEVELS)) };
    }));
  }
  return grid;
}

/** Words per hour of the day over the last `days` days ending with `iso`: 24 numbers. */
export function hoursChart(stats, iso, days = 30) {
  const totals = Array.from({ length: 24 }, () => 0);
  for (let i = 0; i < days; i += 1) {
    const hours = stats.days[addDays(iso, -i)]?.hours;
    if (hours) hours.forEach((n, h) => { totals[h] += n; });
  }
  return totals;
}

/** The days in a row, ending today (or yesterday, while today has nothing yet), with any writing. */
export function streak(stats, iso) {
  let day = wordsOn(stats, iso) > 0 ? iso : addDays(iso, -1);
  let count = 0;
  while (wordsOn(stats, day) > 0 && count < MAX_DAYS) {
    count += 1;
    day = addDays(day, -1);
  }
  return count;
}
