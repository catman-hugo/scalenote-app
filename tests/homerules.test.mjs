// Tests the home screen's rules with the real functions.
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HOME, MAX_LISTED, MAX_TODAY, WIDGETS, listedPages, normalizeHome, setWidget, todaysEvents, weekStrip } from "../web/homerules.js";
import { RESETTABLE, resetSettings } from "../web/startrules.js";

test("the home screen is off and every widget is on until the person says otherwise", () => {
  assert.deepEqual(normalizeHome(undefined), DEFAULT_HOME);
  assert.deepEqual(normalizeHome("on"), DEFAULT_HOME);
  assert.equal(normalizeHome({ on: "yes" }).on, false);
  assert.equal(normalizeHome({ on: true }).on, true);
  assert.deepEqual(normalizeHome({ on: true, widgets: { week: false, other: true, today: 0 } }).widgets, { week: false, today: true, recent: true, favourites: true });
  assert.deepEqual(Object.keys(normalizeHome({}).widgets), WIDGETS);
});

test("one widget is switched on or off, and an unknown one changes nothing", () => {
  const off = setWidget({ on: true }, "recent", false);
  assert.equal(off.widgets.recent, false);
  assert.equal(off.on, true);
  assert.deepEqual(setWidget(DEFAULT_HOME, "nothing", false), DEFAULT_HOME);
  assert.equal(setWidget(DEFAULT_HOME, "week", "yes").widgets.week, false);
});

test("the week strip has seven days, Monday first, with today marked", () => {
  const strip = weekStrip("2026-12-12");
  assert.equal(strip.length, 7);
  assert.equal(strip[0].iso, "2026-12-07");
  assert.equal(strip[6].iso, "2026-12-13");
  assert.deepEqual(strip.filter((d) => d.today).map((d) => d.iso), ["2026-12-12"]);
  assert.equal(strip[0].day, 7);
});

test("today's events include a repeating one, soonest first, and are limited", () => {
  const one = (title, date, start, extra = {}) => ({ title, date, start, ...extra });
  const events = [one("Later", "2026-12-12", "15:00"), one("Early", "2026-12-12", "08:00"), one("Other day", "2026-12-13", "09:00"), one("Daily", "2026-12-01", "10:00", { repeat: "daily" })];
  assert.deepEqual(todaysEvents(events, "2026-12-12").map((e) => e.title), ["Early", "Daily", "Later"]);
  const many = Array.from({ length: 20 }, (_, i) => one(`E${i}`, "2026-12-12", "09:00"));
  assert.equal(todaysEvents(many, "2026-12-12").length, MAX_TODAY);
});

test("listed pages keep order, drop repeats and missing pages, and stop at the limit", () => {
  assert.deepEqual(listedPages(["a.md", "b.md", "a.md", "gone.md", 5, null], (p) => p !== "gone.md"), ["a.md", "b.md"]);
  const many = Array.from({ length: 30 }, (_, i) => `p${i}.md`);
  assert.equal(listedPages(many, () => true).length, MAX_LISTED);
});

test("Reset to defaults turns the home screen off again", () => {
  assert.deepEqual(RESETTABLE.home, DEFAULT_HOME);
  assert.equal(resetSettings({ home: { on: true, widgets: {} }, vaultPath: "x" }).home.on, false);
});
