import assert from "node:assert/strict";
import test from "node:test";
import { cleanRemind, parseEvent, writeEvent } from "../web/calendarrules.js";
import { LOOKAHEAD_DAYS, MAX_PENDING, normalizeReminders, pendingReminders, splitMissed, startMillis } from "../web/reminderrules.js";

const at = (date, time) => startMillis(date, time);
const ev = (fields) => ({ path: "Calendar/Lecture.md", title: "Lecture", date: "2026-12-17", start: "10:00", end: "11:00", location: "", repeat: "", until: "", skip: [], remind: 10, ...fields });
const ON = { on: true };

test("the remind property: only the listed choices count", () => {
  assert.equal(cleanRemind("10"), 10);
  assert.equal(cleanRemind(0), 0);
  assert.equal(cleanRemind("0"), 0);
  assert.equal(cleanRemind("7"), null);
  assert.equal(cleanRemind("-5"), null);
  assert.equal(cleanRemind("abc"), null);
  assert.equal(cleanRemind(""), null);
  assert.equal(cleanRemind(null), null);
  assert.equal(cleanRemind("1e3"), null);
});

test("an event keeps its reminder when written and read back, and the property is removed with null", () => {
  const text = "---\ndate: 2026-12-17\nstart: \"10:00\"\n---\nNotes here\n";
  const withIt = writeEvent(text, { date: "2026-12-17", start: "10:00", end: "", folder: "", color: "", links: [], remind: 30 });
  assert.match(withIt, /remind: 30\n/);
  assert.equal(parseEvent("Calendar/A.md", withIt).remind, 30);
  assert.ok(withIt.endsWith("Notes here\n"), "the text below stays as it was");
  const none = writeEvent(withIt, { date: "2026-12-17", start: "10:00", end: "", folder: "", color: "", links: [], remind: null });
  assert.doesNotMatch(none, /remind/);
  assert.equal(parseEvent("Calendar/A.md", none).remind, null);
  const zero = writeEvent(text, { date: "2026-12-17", start: "10:00", end: "", folder: "", color: "", links: [], remind: 0 });
  assert.equal(parseEvent("Calendar/A.md", zero).remind, 0, "0 is a reminder at the start, not no reminder");
  // Left out of the fields, the property is not touched.
  assert.match(writeEvent(withIt, { date: "2026-12-18", start: "10:00", end: "", folder: "", color: "", links: [] }), /remind: 30/);
  assert.equal(parseEvent("Calendar/B.md", "---\ndate: 2026-12-17\nremind: 7\n---\n").remind, null);
});

test("settings are off until switched on, and read safely", () => {
  assert.deepEqual(normalizeReminders(undefined), { on: false, forNew: null, internet: null });
  assert.deepEqual(normalizeReminders({ on: "yes", forNew: 99 }), { on: false, forNew: null, internet: null });
  assert.deepEqual(normalizeReminders({ on: true, forNew: 15, internet: 60 }), { on: true, forNew: 15, internet: 60 });
});

test("nothing is listed while reminders are off", () => {
  assert.deepEqual(pendingReminders([ev({})], at("2026-12-17", "08:00"), { on: false }), []);
});

test("the reminder time is the start minus the minutes; past and started events are left out", () => {
  const now = at("2026-12-17", "08:00");
  const list = pendingReminders([ev({}), ev({ path: "Calendar/Past.md", title: "Past", start: "07:00" })], now, ON);
  assert.equal(list.length, 1);
  assert.equal(list[0].at, at("2026-12-17", "09:50"));
  assert.equal(list[0].startAt, at("2026-12-17", "10:00"));
  assert.equal(list[0].title, "Lecture");
  assert.equal(list[0].late, false);
  assert.equal(list[0].key, "Calendar/Lecture.md|2026-12-17|10:00");
});

test("an event without a reminder is not listed; a reminder of 0 is at the start", () => {
  const now = at("2026-12-17", "08:00");
  assert.equal(pendingReminders([ev({ remind: null })], now, ON).length, 0);
  assert.equal(pendingReminders([ev({ remind: 0 })], now, ON)[0].at, at("2026-12-17", "10:00"));
});

test("an all-day event counts as starting at 09:00", () => {
  const now = at("2026-12-17", "06:00");
  const [item] = pendingReminders([ev({ start: "", end: "", remind: 1440 })], now, ON);
  assert.equal(item.at, at("2026-12-16", "09:00"), "a day before, at 09:00");
  assert.equal(item.allDay, true);
  assert.equal(item.late, true, "that time has passed while the event is still to come");
});

test("repeating events remind for each day in the next days, and not further ahead", () => {
  const now = at("2026-12-17", "08:00");
  const list = pendingReminders([ev({ repeat: "daily", date: "2026-12-01" })], now, ON);
  assert.deepEqual(list.map((i) => i.key.split("|")[1]), ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"].slice(0, LOOKAHEAD_DAYS + 1));
  assert.ok(list.every((i, n) => n === 0 || list[n - 1].at < i.at), "soonest first");
});

test("events from internet calendars get the internet reminder, or none", () => {
  const now = at("2026-12-17", "08:00");
  const web = ev({ readOnly: true, path: undefined, uid: "abc", remind: null });
  assert.equal(pendingReminders([web], now, ON).length, 0);
  const [item] = pendingReminders([web], now, { on: true, internet: 30 });
  assert.equal(item.at, at("2026-12-17", "09:30"));
  assert.equal(item.key, "abc|2026-12-17|10:00");
});

test("at most MAX_PENDING are handed over", () => {
  const many = Array.from({ length: 300 }, (_, i) => ev({ path: `Calendar/E${i}.md`, title: `E${i}` }));
  assert.equal(pendingReminders(many, at("2026-12-17", "08:00"), ON).length, MAX_PENDING);
});

test("missed reminders: after the last run, before now, event not started, not shown before", () => {
  const now = at("2026-12-17", "09:58");
  const pending = pendingReminders([ev({}), ev({ path: "Calendar/B.md", title: "B", start: "10:30", remind: 60 })], now, ON);
  const lastRun = at("2026-12-17", "09:00");
  const { coming, missed } = splitMissed(pending, now, lastRun, new Set());
  assert.deepEqual(missed.map((i) => i.title), ["B", "Lecture"], "09:30 and 09:50 were both after the last run");
  assert.deepEqual(coming.map((i) => i.title), []);
  const none = splitMissed(pending, now, now - 1000, new Set());
  assert.deepEqual(none.missed.map((i) => i.title), [], "it was not missed: the program was running");
  const seen = splitMissed(pending, now, lastRun, new Set(["Calendar/Lecture.md|2026-12-17|10:00"]));
  assert.deepEqual(seen.missed.map((i) => i.title), ["B"], "the one already shown is left out, the other is not");
});

import { reminderText } from "../web/reminders.js";

test("what a notification says; with the app lock on, no title", () => {
  const item = { title: "Lecture", time: "10:00", place: "Room 2", allDay: false };
  assert.deepEqual(reminderText(item, false), { title: "Lecture", body: "Starts at 10:00 · Room 2" });
  assert.deepEqual(reminderText({ ...item, place: "" }, false), { title: "Lecture", body: "Starts at 10:00" });
  assert.deepEqual(reminderText({ ...item, allDay: true, time: "", place: "" }, false), { title: "Lecture", body: "All day" });
  const hidden = reminderText(item, true);
  assert.equal(JSON.stringify(hidden).includes("Lecture"), false);
  assert.equal(JSON.stringify(hidden).includes("Room 2"), false);
});
