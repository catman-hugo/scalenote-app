// Tests the statistics rules with the real functions.
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATS, HEAT_LEVELS, HEAT_WEEKS, MAX_DAYS, countWords, heatMap, hoursChart, normalizeStats, recordWriting, streak, todaySummary, weekCompare, wordsOn } from "../web/statsrules.js";
import { resetSettings } from "../web/startrules.js";

const on = { ...DEFAULT_STATS, on: true };
const write = (stats, iso, hour, words) => recordWriting(stats, { iso, hour, before: "", after: Array(words).fill("w").join(" ") });

test("words are counted by whitespace, and not-text counts nothing", () => {
  assert.equal(countWords("one two\n three\t four"), 4);
  assert.equal(countWords(""), 0);
  assert.equal(countWords(null), 0);
  assert.equal(countWords(5), 0);
  assert.equal(countWords("---\nid: abc123\ntags: a b\n---\none two"), 2, "the properties block is not writing");
});

test("statistics are off and empty until switched on, and nothing is counted while off", () => {
  assert.deepEqual(normalizeStats(undefined), DEFAULT_STATS);
  const off = recordWriting(DEFAULT_STATS, { iso: "2026-12-12", hour: 9, before: "", after: "a b c" });
  assert.deepEqual(off, DEFAULT_STATS);
});

test("only the words a page gained are counted, never deleted ones, in the hour they were saved", () => {
  let s = recordWriting(on, { iso: "2026-12-12", hour: 9, before: "one two", after: "one two three four five" });
  assert.equal(wordsOn(s, "2026-12-12"), 3);
  s = recordWriting(s, { iso: "2026-12-12", hour: 9, before: "one two three four five", after: "one" });
  assert.equal(wordsOn(s, "2026-12-12"), 3, "a shorter page adds nothing and takes nothing");
  s = write(s, "2026-12-12", 14, 5);
  assert.deepEqual(todaySummary(s, "2026-12-12"), { words: 8, activeHours: 2, busiestHour: 14 });
  assert.deepEqual(todaySummary(on, "2026-12-12"), { words: 0, activeHours: 0, busiestHour: null });
});

test("a bad day, hour or number changes nothing", () => {
  for (const bad of [{ iso: "nope", hour: 9 }, { iso: "2026-02-30", hour: 9 }, { iso: "2026-12-12", hour: 24 }, { iso: "2026-12-12", hour: 1.5 }, { iso: "2026-12-12", hour: -1 }]) {
    assert.deepEqual(recordWriting(on, { ...bad, before: "", after: "a b" }), on);
  }
});

test("saved statistics from an untrusted file are cleaned and limited", () => {
  const s = normalizeStats({ on: true, streak: "yes", days: { "2026-12-12": { hours: [5, -3, "x", 1e99] }, "bad": { hours: [1] }, "2026-12-11": { hours: [] }, "__proto__": { hours: [1] } } });
  assert.equal(s.on, true);
  assert.equal(s.streak, false);
  assert.deepEqual(Object.keys(s.days), ["2026-12-12"]);
  assert.equal(s.days["2026-12-12"].hours.length, 24);
  assert.equal(s.days["2026-12-12"].hours[1], 0);
  assert.ok(s.days["2026-12-12"].hours[3] <= 10_000_000);
  const many = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i, 12)).toISOString().slice(0, 10), { hours: [1] }]));
  assert.equal(Object.keys(normalizeStats({ days: many }).days).length, MAX_DAYS);
});

test("this week is set against last week", () => {
  let s = write(on, "2026-12-08", 9, 100);
  s = write(s, "2026-12-12", 9, 50);
  s = write(s, "2026-12-03", 9, 120);
  assert.deepEqual(weekCompare(s, "2026-12-12"), { thisWeek: 150, lastWeek: 120, change: 30 });
});

test("the heat map has whole weeks, no future days, and levels against the busiest day", () => {
  let s = write(on, "2026-12-12", 9, 100);
  s = write(s, "2026-12-11", 9, 10);
  const grid = heatMap(s, "2026-12-12");
  assert.equal(grid.length, HEAT_WEEKS);
  assert.ok(grid.every((week) => week.length === 7));
  assert.equal(grid.at(-1)[6], null, "Sunday 13 December is still to come");
  assert.equal(grid.at(-1)[5].level, HEAT_LEVELS);
  assert.equal(grid.at(-1)[4].level, 1);
  assert.equal(grid.at(-1)[0].level, 0);
  assert.equal(heatMap(on, "2026-12-12").flat().filter(Boolean).every((c) => c.level === 0), true);
});

test("the hours chart adds the same hour of the last thirty days", () => {
  let s = write(on, "2026-12-12", 9, 10);
  s = write(s, "2026-12-01", 9, 5);
  s = write(s, "2026-10-01", 9, 99);
  const chart = hoursChart(s, "2026-12-12");
  assert.equal(chart.length, 24);
  assert.equal(chart[9], 15);
});

test("the streak counts days in a row, and today may still be empty", () => {
  let s = write(on, "2026-12-11", 9, 1);
  s = write(s, "2026-12-10", 9, 1);
  s = write(s, "2026-12-08", 9, 1);
  assert.equal(streak(s, "2026-12-12"), 2, "yesterday and the day before");
  assert.equal(streak(write(s, "2026-12-12", 9, 1), "2026-12-12"), 3);
  assert.equal(streak(on, "2026-12-12"), 0);
});

test("Reset to defaults switches statistics off but keeps the numbers already counted", () => {
  const counted = write(on, "2026-12-12", 9, 5);
  const reset = resetSettings({ stats: counted });
  assert.equal(reset.stats.on, false);
  assert.deepEqual(reset.stats.days, counted.days);
  assert.deepEqual(resetSettings({}).stats, DEFAULT_STATS);
});
