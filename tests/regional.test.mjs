import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_REGIONAL, clockText, isoWeekNumber, normalizeRegional, numericDate } from "../web/regionalrules.js";
import { monthWeeks, setFirstDay, weekOf } from "../web/calendarrules.js";
import { clock, dateNumbers, regionalNow, setRegional } from "../web/regionalnow.js";

test("saved regional settings: anything unknown is the default", () => {
  assert.deepEqual(normalizeRegional(undefined), DEFAULT_REGIONAL);
  assert.deepEqual(normalizeRegional("x"), DEFAULT_REGIONAL);
  assert.deepEqual(normalizeRegional({ dateFormat: "iso", timeFormat: "12h", weekStart: "sunday", weekNumbers: true }), { dateFormat: "iso", timeFormat: "12h", weekStart: "sunday", weekNumbers: true });
  assert.deepEqual(normalizeRegional({ dateFormat: "ymd", timeFormat: 12, weekStart: "__proto__", weekNumbers: "yes" }), DEFAULT_REGIONAL);
});

test("the clock: 24 hours stays as it is, 12 hours gets AM and PM, other text is left alone", () => {
  assert.equal(clockText("09:05", "24h"), "09:05");
  assert.equal(clockText("00:30", "12h"), "12:30 AM");
  assert.equal(clockText("09:05", "12h"), "9:05 AM");
  assert.equal(clockText("12:00", "12h"), "12:00 PM");
  assert.equal(clockText("23:59", "12h"), "11:59 PM");
  assert.equal(clockText("", "12h"), "");
  assert.equal(clockText("soon", "12h"), "soon");
  assert.equal(clockText(undefined, "12h"), undefined);
});

test("numeric dates", () => {
  assert.equal(numericDate("2026-12-03", "iso"), "2026-12-03");
  assert.equal(numericDate("2026-12-03", "dmy"), "03/12/2026");
  assert.equal(numericDate("2026-12-03", "mdy"), "12/03/2026");
  assert.equal(numericDate("2026-12-03", "system"), null);
  assert.equal(numericDate("nonsense", "iso"), null);
});

test("ISO week numbers, also around new year", () => {
  assert.equal(isoWeekNumber("2026-12-17"), 51);
  assert.equal(isoWeekNumber("2027-01-01"), 53, "1 January 2027 is still in the last week of 2026");
  assert.equal(isoWeekNumber("2024-12-30"), 1, "30 December 2024 is in week 1 of 2025");
  assert.equal(isoWeekNumber("2026-01-01"), 1);
  assert.equal(isoWeekNumber("2026-03-02"), 10);
});

test("the first day of the week moves the weeks and the month grid", () => {
  try {
    setFirstDay(1);
    assert.equal(weekOf("2026-12-17")[0], "2026-12-14");
    setFirstDay(0);
    assert.deepEqual(weekOf("2026-12-17"), ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
    assert.equal(weekOf("2026-12-13")[0], "2026-12-13", "a Sunday starts its own week");
    assert.equal(monthWeeks("2026-12-15")[0][0], "2026-11-29");
    setFirstDay(6);
    assert.equal(weekOf("2026-12-17")[0], "2026-12-12");
    setFirstDay(3);
    assert.equal(weekOf("2026-12-17")[0], "2026-12-14", "only Saturday, Sunday and Monday are accepted; anything else is Monday");
    for (const first of [0, 1, 6]) {
      setFirstDay(first);
      for (const week of monthWeeks("2027-02-01")) assert.equal(week.length, 7);
      assert.equal(parseWeekday(monthWeeks("2027-02-01")[0][0]), first);
    }
  } finally {
    setFirstDay(1);
  }
});

const parseWeekday = (iso) => new Date(`${iso}T12:00:00`).getDay();

test("the settings in use: set once, read by the screens", () => {
  try {
    setRegional({ dateFormat: "dmy", timeFormat: "12h", weekStart: "sunday", weekNumbers: true });
    assert.equal(clock("14:30"), "2:30 PM");
    assert.equal(dateNumbers("2026-12-03"), "03/12/2026");
    assert.equal(regionalNow().weekNumbers, true);
    assert.equal(weekOf("2026-12-17")[0], "2026-12-13");
  } finally {
    setRegional(undefined);
  }
  assert.equal(clock("14:30"), "14:30");
  assert.equal(weekOf("2026-12-17")[0], "2026-12-14");
});
