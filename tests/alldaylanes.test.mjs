import test from "node:test";
import assert from "node:assert/strict";
import { allDayLanes } from "../web/calendarview.js";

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
