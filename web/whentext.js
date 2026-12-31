// A moment in words, in the date and clock format chosen in Settings. Kept apart so every screen that
// says when something happened says it the same way.

import { clock, dateNumbers } from "./regionalnow.js";
import { strings } from "./strings.js";

/**
 * A moment in this device's own time: "3 December 2026 at 14:30". `value` is what the Rust side gives
 * ("2026-11-25T09:15:47Z", or a date alone) or milliseconds. Today and yesterday are said in words. What
 * cannot be read is shown as it came.
 */
export function whenText(value, { time = true, now = new Date() } = {}) {
  const text = String(value ?? "");
  const date = new Date(typeof value === "number" ? value : /^\d{4}-\d\d-\d\d$/.test(text) ? `${text}T12:00:00` : text);
  if (text === "" || Number.isNaN(date.getTime())) return text;
  const two = (n) => String(n).padStart(2, "0");
  const iso = (day) => `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  const t = strings.when;
  const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const written = dateNumbers(iso(date)) || new Intl.DateTimeFormat(strings.calendar.locale, { day: "numeric", month: "long", year: "numeric" }).format(date);
  if (!time) return written;
  const day = iso(date) === iso(now) ? t.today : iso(date) === iso(before) ? t.yesterday : written;
  return t.at.replace("{day}", day).replace("{time}", clock(`${two(date.getHours())}:${two(date.getMinutes())}`));
}
