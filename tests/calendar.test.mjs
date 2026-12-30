import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChange, calendarName, isCalendarsText, occurrences, parseCalendars, writeCalendars, cleanTime, addDays, addMonths, draggedTimes, eventColour, layoutDay, lengthText, resizedEnd, isEventPath, monthWeeks, parseDate, parseEvent, sortEvents, weekOf, writeEvent, movedTimes } from "../web/calendarrules.js";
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
  assert.deepEqual(parseEvent("Calendar/Exam.md", text), { path: "Calendar/Exam.md", title: "Exam", date: "2026-12-03", start: "09:00", end: "10:30", folder: "Study/Biology", color: "", links: ["Cells", "Study/Notes"], calendar: "", location: "", notes: "", repeat: "", until: "", skip: [], remind: null });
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

const daysOf = (event, from, to) => occurrences([event], from, to).map((e) => e.date);
const base = { title: "Lecture", date: "2026-12-04", start: "09:00", end: "10:00", repeat: "", until: "", skip: [] };

test("repeating events fall on the right days", () => {
  assert.deepEqual(daysOf({ ...base, repeat: "weekly" }, "2026-11-30", "2026-12-31"), ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"]);
  assert.deepEqual(daysOf({ ...base, repeat: "weekly", until: "2026-12-18", skip: ["2026-12-11"] }, "2026-12-01", "2026-12-31"), ["2026-12-04", "2026-12-18"]);
  assert.deepEqual(daysOf({ ...base, repeat: "fortnightly" }, "2026-12-01", "2026-12-31"), ["2026-12-04", "2026-12-18"]);
  assert.deepEqual(daysOf({ ...base, repeat: "weekdays" }, "2026-12-04", "2026-12-08"), ["2026-12-04", "2026-12-07", "2026-12-08"]);
  assert.deepEqual(daysOf({ ...base, repeat: "daily" }, "2026-12-01", "2026-12-06"), ["2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(daysOf({ ...base, date: "2026-12-31", repeat: "monthly" }, "2027-02-01", "2027-03-31"), ["2027-03-31"]);
  assert.deepEqual(daysOf({ ...base, repeat: "yearly" }, "2027-11-29", "2027-12-05"), ["2027-12-04"]);
  assert.deepEqual(daysOf(base, "2026-12-05", "2026-12-31"), []);
});

test("changing one day leaves the others, changing every time moves them all", () => {
  const series = { ...base, repeat: "weekly", skip: ["2026-12-25"] };
  const second = occurrences([series], "2026-12-11", "2026-12-11")[0];
  const fields = { ...series, date: "2026-12-12", start: "11:00" };
  const one = applyChange(second, fields, true);
  assert.deepEqual(one.series.skip, ["2026-12-25", "2026-12-11"]);
  assert.equal(one.series.start, "09:00");
  assert.deepEqual([one.single.date, one.single.start, one.single.repeat, one.single.skip], ["2026-12-12", "11:00", "", []]);
  const all = applyChange(second, fields, false);
  assert.equal(all.single, null);
  assert.deepEqual([all.series.date, all.series.start, all.series.skip], ["2026-12-05", "11:00", ["2026-12-26"]]);
  assert.deepEqual(applyChange(null, fields, false), { series: null, single: fields });
});

test("location, description, calendar and repeat are kept in the file", () => {
  const fields = { date: "2026-12-04", start: "", end: "", folder: "", color: "", links: ["Cells"], calendar: "Self study", location: 'Room "A"', notes: "Bring the\nbook", repeat: "weekly", until: "2027-01-29", skip: ["2026-12-25"] };
  const text = writeEvent("", fields);
  assert.equal(text, `---\ndate: 2026-12-04\ncalendar: "Self study"\nlocation: "Room 'A'"\nrepeat: weekly\nuntil: 2027-01-29\nskip: "2026-12-25"\n---\n\n- [[Cells]]\n\nBring the\nbook\n`);
  const read = parseEvent("Calendar/a.md", text);
  assert.deepEqual([read.calendar, read.location, read.notes, read.repeat, read.until, read.skip, read.links], ["Self study", "Room 'A'", "Bring the\nbook", "weekly", "2027-01-29", ["2026-12-25"], ["Cells"]]);
  assert.equal(writeEvent(text, { ...read, title: undefined }), text);
  const without = writeEvent(text, { ...read, title: undefined, repeat: "", location: "", notes: "" });
  assert.ok(!/repeat|until|skip|location|Bring/.test(without), without);
});

test("an unchanged description keeps its bytes", () => {
  const text = "---\r\ndate: 2026-12-04\r\n---\r\n\r\n  indented  \r\n\r\n\r\n- [[Cells]]\r\ntail";
  const read = parseEvent("Calendar/a.md", text);
  assert.equal(writeEvent(text, { ...read, title: undefined }), text);
});

test("the list of calendars reads back, and a page of the person's own is not one", () => {
  const list = [{ name: "Subjects", colour: "green" }, { name: "Public transport", colour: "" }];
  assert.deepEqual(parseCalendars(writeCalendars(list)), list);
  assert.deepEqual(parseCalendars("- Subjects: green\n"), []);
  assert.equal(isCalendarsText("my own page\n"), false);
  assert.equal(calendarName('  A: "b"\n '), "A 'b'");
  assert.equal(eventColour({ color: "", folder: "" }, [], () => "", "teal"), "teal");
  assert.equal(eventColour({ color: "", folder: "S" }, [], () => "red", "teal"), "red");
});

test("resizing an event by its bottom edge snaps, keeps the start and stays inside the day", () => {
  assert.equal(resizedEnd("08:00", "09:00", 60), "10:00");
  assert.equal(resizedEnd("08:00", "09:00", -20), "08:45", "20 minutes snap to 15");
  assert.equal(resizedEnd("08:00", "09:00", -600), "08:15", "at least one step long");
  assert.equal(resizedEnd("22:00", "23:00", 600), "23:59", "not after the end of the day");
  assert.equal(resizedEnd("08:00", "", 30), "09:30", "no end counts as an hour");
  assert.equal(resizedEnd("23:00", "01:00", 60), null, "a night event is not resized on the grid");
});

test("moving an event by minutes snaps to the grid, keeps its length and stays inside the day", () => {
  assert.deepEqual(movedTimes("08:00", "09:30", 120), { start: "10:00", end: "11:30" });
  assert.deepEqual(movedTimes("08:00", "09:30", -50), { start: "07:15", end: "08:45" }, "50 minutes snap to 45");
  assert.deepEqual(movedTimes("08:00", "", 20), { start: "08:15", end: "" }, "no end stays no end");
  assert.deepEqual(movedTimes("00:30", "01:30", -600), { start: "00:00", end: "01:00" }, "not before midnight");
  assert.deepEqual(movedTimes("22:00", "23:00", 600), { start: "22:59", end: "23:59" }, "not after the end of the day");
  assert.deepEqual(movedTimes("23:00", "01:00", 60), { start: "23:59", end: "01:00" }, "a night keeps its end");
  assert.deepEqual(movedTimes("08:00", "09:00", 0), { start: "08:00", end: "09:00" });
});

test("this and later days: the old series ends and a new one takes over", () => {
  const series = { path: "Calendar/Run.md", title: "Run", date: "2026-03-02", repeat: "weekly", until: "2026-05-04", skip: ["2026-03-09", "2026-03-30"], start: "09:00", end: "10:00" };
  const third = occurrences([series], "2026-03-16", "2026-03-16")[0];
  const fields = { ...series, date: "2026-03-17", start: "11:00", end: "12:00" };
  const { series: before, single: after } = applyChange(third, fields, "after");
  assert.deepEqual([before.date, before.until, before.skip, before.start], ["2026-03-02", "2026-03-15", ["2026-03-09"], "09:00"]);
  // The new one starts on the chosen day, keeps its end, and its left-out days move with it.
  assert.deepEqual([after.date, after.until, after.repeat, after.skip, after.start], ["2026-03-17", "2026-05-04", "weekly", ["2026-03-31"], "11:00"]);
  // From the first day it is the same as every time.
  const first = occurrences([series], "2026-03-02", "2026-03-02")[0];
  assert.equal(applyChange(first, { ...fields, date: "2026-03-02" }, "after").single, null);
});
