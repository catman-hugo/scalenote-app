// Date and time settings (0.9.0): the date format, the 12 or 24 hour clock, the first day of the
// week and week numbers. No screen code here, so the tests can load it.
//
// Dates and times are stored the same way for everyone (2026-12-03 and "09:00" in the page's
// properties). These settings only change how they are shown, so changing one never changes a
// file and never disagrees with another device.

export const DATE_FORMATS = ["system", "iso", "dmy", "mdy"];
export const TIME_FORMATS = ["24h", "12h"];
// The number is what Date.getDay() gives for that day: Sunday 0, Monday 1, Saturday 6.
export const WEEK_STARTS = { monday: 1, sunday: 0, saturday: 6 };

export const DEFAULT_REGIONAL = { dateFormat: "system", timeFormat: "24h", weekStart: "monday", weekNumbers: false };

/** Reads saved settings (untrusted json): anything that is not one of the choices is the default. */
export function normalizeRegional(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_REGIONAL;
  return {
    dateFormat: DATE_FORMATS.includes(source.dateFormat) ? source.dateFormat : d.dateFormat,
    timeFormat: TIME_FORMATS.includes(source.timeFormat) ? source.timeFormat : d.timeFormat,
    weekStart: Object.hasOwn(WEEK_STARTS, source.weekStart) ? source.weekStart : d.weekStart,
    weekNumbers: source.weekNumbers === true,
  };
}

/** "09:00" as "09:00" (24h) or "9:00 AM" (12h). Anything that is not a clock time is returned as it is. */
export function clockText(time, format) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || "");
  if (!match || format !== "12h") return time;
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
}

/** "2026-12-03" as "2026-12-03" (iso), "03/12/2026" (dmy) or "12/03/2026" (mdy). "system" has no fixed form: null. */
export function numericDate(iso, format) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return null;
  const [, year, month, day] = match;
  if (format === "iso") return `${year}-${month}-${day}`;
  if (format === "dmy") return `${day}/${month}/${year}`;
  if (format === "mdy") return `${month}/${day}/${year}`;
  return null;
}

/** The ISO week number (the week with the year's first Thursday is week 1) of the week holding `iso`. */
export function isoWeekNumber(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Move to the Thursday of this week: it decides which year the week belongs to.
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const first = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.ceil(((date.getTime() - first) / 86400000 + 1) / 7);
}
