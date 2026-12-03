import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTime, addDays, addMonths, draggedTimes, eventColour, layoutDay, lengthText, isEventPath, monthWeeks, parseDate, parseEvent, sortEvents, weekOf, writeEvent } from "../web/calendarrules.js";
import { dailyPath, fromTemplate, isoDate, templatesIn } from "../web/daynotes.js";

test("dates: real ones only, and day arithmetic over months and years", () => {
  assert.equal(parseDate("2026-02-30"), null);
  assert.equal(parseDate("3 Dec"), null);
  assert.equal(isoDate(parseDate("2026-12-03")), "2026-12-03");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-28", 1), "2027-03-29"); // a clock change in Europe
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2027-01-15", -1), "2026-12-15");
});

test("weeks start on Monday and a month shows whole weeks", () => {
  assert.deepEqual(weekOf("2026-12-03"), ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.equal(weekOf("2026-12-06")[0], "2026-11-30");
  const weeks = monthWeeks("2026-12-15");
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0][0], "2026-11-30");
  assert.equal(weeks[4][6], "2027-01-03");
  assert.equal(monthWeeks("2027-02-01").length, 4);
});

test("a new event is a page with properties and link lines", () => {
  const text = writeEvent("", { date: "2026-12-03", start: "09:00", end: "10:30", folder: "Study/Biology", links: ["Cells", "Study/Notes"] });
  assert.equal(text, '---\ndate: 2026-12-03\nstart: "09:00"\nend: "10:30"\nfolder: "Study/Biology"\n---\n\n- [[Cells]]\n- [[Study/Notes]]\n');
  assert.deepEqual(parseEvent("Calendar/Exam.md", text), { path: "Calendar/Exam.md", title: "Exam", date: "2026-12-03", start: "09:00", end: "10:30", folder: "Study/Biology", color: "", links: ["Cells", "Study/Notes"] });
});

test("changing an event keeps everything else byte for byte", () => {
  const before = '---\r\nid: abc\r\ndate: 2026-12-03\r\nstart: "09:00"\r\ncolour: blue\r\n---\r\n\r\nBring a pen.\r\n\r\n- [[Cells]]\r\n- [[Old page]]\r\nSee [[Cells]] again. ==odd== %%kept%%';
  const after = writeEvent(before, { date: "2026-12-04", start: "", end: "", folder: "", links: ["Cells", "New page"] });
  assert.equal(after, '---\r\nid: abc\r\ndate: 2026-12-04\r\ncolour: blue\r\n---\r\n\r\nBring a pen.\r\n\r\n- [[Cells]]\r\nSee [[Cells]] again. ==odd== %%kept%%\r\n- [[New page]]\r\n');
});

test("pages that are not events are left alone", () => {
  assert.equal(parseEvent("Calendar/Notes.md", "Just a page"), null);
  assert.equal(parseEvent("Calendar/Bad.md", "---\ndate: soon\n---\n"), null);
  assert.equal(parseEvent("Calendar/T.md", "---\ndate: 2026-12-03\nstart: 25:00\nend: 10:00\n---\n").end, "");
  assert.equal(isEventPath("Calendar/2027/Exam.md"), true);
  assert.equal(isEventPath("Study/Calendar.md"), false);
  // A value over several lines is not ours to change.
  assert.equal(writeEvent("---\ndate:\n  - 1\n---\n", { date: "2026-12-03", links: [] }), null);
});

test("events are ordered by day, whole days first, then time", () => {
  const e = (title, date, start) => ({ title, date, start });
  assert.deepEqual(sortEvents([e("c", "2026-12-04", ""), e("b", "2026-12-03", "09:00"), e("a", "2026-12-03", "")]).map((x) => x.title), ["a", "b", "c"]);
});

test("a template loses its page id and has its words filled in", () => {
  const template = "---\nid: 123\nfavorite: true\ntags: [study]\n---\n\n# {{title}}\n\n{{date}} {{time}} {{date}} {{other}}\n";
  assert.equal(fromTemplate(template, { date: "2026-12-03", time: "09:05", title: "Cost $& more" }), "---\ntags: [study]\n---\n\n# Cost $& more\n\n2026-12-03 09:05 2026-12-03 {{other}}\n");
  assert.equal(fromTemplate("---\nid: 1\n---\n\nHi\n", { date: "", time: "", title: "" }), "Hi\n");
});

test("templates are the pages in the Templates folder", () => {
  const entries = [{ kind: "folder", path: "Templates" }, { kind: "note", path: "Templates/Lecture.md" }, { kind: "note", path: "Templates/Daily.md" }, { kind: "note", path: "Other.md" }];
  assert.deepEqual(templatesIn(entries).map((t) => t.name), ["Daily", "Lecture"]);
  assert.equal(dailyPath("2026-12-03"), "Daily/2026-12-03.md");
});

test("an event takes the colour of its folder or page unless one is chosen", () => {
  const colourOf = (path) => ({ Study: "green", "Cells.md": "red", Plain: "none" })[path] || "";
  assert.equal(eventColour({ color: "", folder: "Study" }, ["Cells.md"], colourOf), "green");
  assert.equal(eventColour({ color: "", folder: "Plain" }, ["Other.md", "Cells.md"], colourOf), "red");
  assert.equal(eventColour({ color: "blue", folder: "Study" }, [], colourOf), "blue");
  assert.equal(eventColour({ color: "", folder: "" }, [], colourOf), "");
});

test("a chosen colour is stored, and only a known one", () => {
  const text = writeEvent("", { date: "2026-12-03", color: "teal", links: [] });
  assert.equal(text, "---\ndate: 2026-12-03\ncolor: teal\n---\n\n");
  assert.equal(parseEvent("Calendar/a.md", text).color, "teal");
  assert.equal(parseEvent("Calendar/a.md", "---\ndate: 2026-12-03\ncolor: url(x)\n---\n").color, "");
  assert.ok(!writeEvent(text, { date: "2026-12-03", color: "", links: [] }).includes("color"));
});

test("a drag snaps to quarters in either direction and stays in the day", () => {
  assert.deepEqual(draggedTimes(547, 640), { start: "09:00", end: "10:45" });
  assert.deepEqual(draggedTimes(640, 547), { start: "09:00", end: "10:45" });
  assert.deepEqual(draggedTimes(-5, -5), { start: "00:00", end: "00:15" });
  assert.deepEqual(draggedTimes(1439, 1500), { start: "23:45", end: "23:59" });
});

test("overlapping events share the width, others get all of it", () => {
  const e = (title, start, end = "") => ({ title, start, end });
  const out = layoutDay([e("a", "09:00", "11:00"), e("b", "10:00"), e("c", "11:00", "12:00"), e("d", "14:00"), e("all day", "")]);
  assert.deepEqual(out.map((p) => [p.event.title, p.lane, p.lanes]), [["a", 0, 2], ["b", 1, 2], ["c", 0, 1], ["d", 0, 1]]);
  assert.equal(lengthText("09:00", "10:30", { minutes: "{m} min", hours: "{h} h", both: "{h} h {m} min" }), "1 h 30 min");
});

test("times can be typed without a colon", () => {
  for (const [typed, time] of [["9", "09:00"], ["930", "09:30"], ["0930", "09:30"], ["1415", "14:15"], ["7.05", "07:05"]]) assert.equal(cleanTime(typed), time);
  for (const typed of ["24", "1260", "9:5", "12345", "noon"]) assert.equal(cleanTime(typed), null);
});
