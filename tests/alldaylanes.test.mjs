import test from "node:test";
import assert from "node:assert/strict";
import { allDayLanes, multiDayKeys } from "../web/calendarview.js";

const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
const week = (title, from, to, extra = {}) => days.slice(from, to + 1).map((date) => [date, { title, date, start: "", calendar: "Study", uid: "w", ...extra }]);

test("an all-day event on five days is one run in one lane", () => {
  const byDate = new Map();
  for (const [date, event] of week("Week 5", 0, 4)) byDate.set(date, [event]);
  const lanes = allDayLanes(days, byDate);
  assert.equal(lanes.length, 1);
  assert.equal(lanes[0].length, 1);
  assert.deepEqual([lanes[0][0].from, lanes[0][0].to], [0, 4]);
});

test("different events share a lane when their days do not meet, and stay apart when they do", () => {
  const byDate = new Map();
  for (const [date, event] of [...week("Week 5", 0, 4), ...week("Holiday", 5, 6, { uid: "h" }), ...week("Trip", 3, 5, { uid: "t" })]) {
    byDate.set(date, [...(byDate.get(date) || []), event]);
  }
  const lanes = allDayLanes(days, byDate);
  const names = lanes.map((lane) => lane.map((run) => [...run.byDay.values()][0].title));
  assert.deepEqual(names, [["Week 5", "Holiday"], ["Trip"]]);
});

test("timed events are left out, and a gap in the days makes two runs", () => {
  const byDate = new Map([[days[0], [{ title: "A", start: "09:00", calendar: "", uid: "" }]]]);
  for (const [date, event] of [...week("B", 0, 0), ...week("B", 2, 2)]) byDate.set(date, [...(byDate.get(date) || []), event]);
  const lanes = allDayLanes(days, byDate);
  assert.equal(lanes.flat().length, 2);
});

test("an all-day event on neighbouring days is a multi-day one; a single day or a timed event is not", () => {
  const byDate = new Map([[days[0], [{ title: "Solo", start: "", calendar: "", uid: "s" }, { title: "Timed", start: "09:00", calendar: "", uid: "t" }]], [days[1], [{ title: "Timed", start: "09:00", calendar: "", uid: "t" }]]]);
  for (const [date, event] of week("Week 5", 2, 4)) byDate.set(date, [...(byDate.get(date) || []), event]);
  assert.deepEqual([...multiDayKeys(days, byDate)], ["Study|w|Week 5"]);
});

test("an event that goes on over the end of a week is a multi-day one in both weeks", () => {
  const next = ["2026-12-14", "2026-12-15"];
  const byDate = new Map();
  for (const date of [days[5], days[6], next[0]]) byDate.set(date, [{ title: "Trip", start: "", calendar: "", uid: "t" }]);
  assert.deepEqual([...multiDayKeys([...days, ...next], byDate)], ["|t|Trip"]);
  // Each week's bar is cut at the week's end and starts again in the next one.
  assert.deepEqual(allDayLanes(days, byDate).flat().map((run) => [run.from, run.to]), [[5, 6]]);
  assert.deepEqual(allDayLanes(next, byDate).flat().map((run) => [run.from, run.to]), [[0, 0]]);
});
