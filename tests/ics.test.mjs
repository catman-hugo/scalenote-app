// Tests for web/icsrules.js: they call the real functions on files written like Google
// Calendar writes them (made-up people and events).

import test from "node:test";
import assert from "node:assert/strict";
import { parseIcs, parseLine, parseRule, parseWhen, ruleDates, toClock, unfold } from "../web/icsrules.js";

const AMS = "Europe/Amsterdam";
const file = (...events) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Study", ...events.flat(), "END:VCALENDAR"].join("\r\n");
const event = (...lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
const window = { from: "2026-01-01", to: "2027-12-31", zone: AMS };

test("folded lines are joined and parameters with quotes are read", () => {
  assert.deepEqual(unfold("SUMMARY:Cell\r\n  Biology\r\nX:1"), ["SUMMARY:Cell Biology", "X:1"]);
  const line = parseLine('DTSTART;TZID="Europe/Amsterdam";X-A="a:b;c":20261204T104500');
  assert.equal(line.name, "DTSTART");
  assert.equal(line.params.TZID, "Europe/Amsterdam");
  assert.equal(line.params["X-A"], "a:b;c");
  assert.equal(line.value, "20261204T104500");
});

test("dates and times are checked", () => {
  assert.equal(parseWhen("20261340"), null);
  assert.equal(parseWhen("20261204T2561"), null);
  assert.deepEqual(parseWhen("20261204"), { date: "2026-12-04", time: "", zone: null, allDay: true });
  assert.equal(parseWhen("20261204T094500Z").zone, "UTC");
  // A zone the system does not know is treated as no zone, not as an error.
  assert.equal(parseWhen("20261204T094500", { TZID: "No/Such_Place" }).zone, null);
});

test("UTC and city times are shown on the chosen clock, winter and summer", () => {
  assert.deepEqual(toClock(parseWhen("20261204T094500Z"), AMS), { date: "2026-12-04", time: "10:45" });
  assert.deepEqual(toClock(parseWhen("20260704T094500Z"), AMS), { date: "2026-07-04", time: "11:45" });
  assert.deepEqual(toClock(parseWhen("20261204T104500", { TZID: "America/New_York" }), AMS), { date: "2026-12-04", time: "16:45" });
  // Over midnight: 23:30 in UTC is already the next day in Amsterdam.
  assert.deepEqual(toClock(parseWhen("20261204T233000Z"), AMS), { date: "2026-12-05", time: "00:30" });
  // No zone: the clock time is kept as it is.
  assert.deepEqual(toClock(parseWhen("20261204T104500"), AMS), { date: "2026-12-04", time: "10:45" });
});

test("a plain timed event with an end", () => {
  const { events, name } = parseIcs(
    file(event("UID:a1", "SUMMARY:Cell Biology", "LOCATION:Room 1\\, ground floor", "DESCRIPTION:Week 3 \; 4\\nbring notes", `DTSTART;TZID=${AMS}:20261204T104500`, `DTEND;TZID=${AMS}:20261204T121500`)),
    window,
  );
  assert.equal(name, "Study");
  assert.equal(events.length, 1);
  assert.deepEqual(
    { title: events[0].title, date: events[0].date, start: events[0].start, end: events[0].end, location: events[0].location, notes: events[0].notes, readOnly: events[0].readOnly },
    { title: "Cell Biology", date: "2026-12-04", start: "10:45", end: "12:15", location: "Room 1, ground floor", notes: "Week 3 ; 4\nbring notes", readOnly: true },
  );
});

test("all-day events, including several days, and events over midnight", () => {
  const { events } = parseIcs(
    file(
      event("UID:b1", "SUMMARY:Exam week", "DTSTART;VALUE=DATE:20261214", "DTEND;VALUE=DATE:20261217"),
      event("UID:b2", "SUMMARY:Night shift", "DTSTART:20261204T213000Z", "DTEND:20261205T053000Z"),
    ),
    window,
  );
  const week = events.filter((e) => e.title === "Exam week");
  assert.deepEqual(week.map((e) => [e.date, e.start]), [["2026-12-14", ""], ["2026-12-15", ""], ["2026-12-16", ""]]);
  const night = events.find((e) => e.title === "Night shift");
  assert.deepEqual([night.date, night.start, night.end], ["2026-12-04", "22:30", ""]);
});

test("a weekly rule keeps its local time across the clock change, honours EXDATE and COUNT", () => {
  const { events } = parseIcs(
    file(event("UID:c1", "SUMMARY:Lecture", `DTSTART;TZID=${AMS}:20261023T090000`, `DTEND;TZID=${AMS}:20261023T103000`, "RRULE:FREQ=WEEKLY;COUNT=6", `EXDATE;TZID=${AMS}:20261106T090000`)),
    window,
  );
  assert.deepEqual(events.map((e) => e.date), ["2026-10-23", "2026-10-30", "2026-11-13", "2026-11-20", "2026-11-27"]);
  assert.ok(events.every((e) => e.start === "09:00" && e.end === "10:30"));
});

test("a rule in UTC follows the zone's clock change", () => {
  const { events } = parseIcs(file(event("UID:d1", "SUMMARY:Call", "DTSTART:20261023T070000Z", "RRULE:FREQ=WEEKLY;COUNT=2;BYDAY=FR")), window);
  assert.deepEqual(events.map((e) => [e.date, e.start]), [["2026-10-23", "09:00"], ["2026-10-30", "08:00"]]);
});

test("a changed single occurrence replaces its day, a cancelled one is dropped", () => {
  const { events } = parseIcs(
    file(
      event("UID:e1", "SUMMARY:Lab", `DTSTART;TZID=${AMS}:20261201T130000`, "RRULE:FREQ=WEEKLY;COUNT=3"),
      event("UID:e1", "SUMMARY:Lab (moved)", `RECURRENCE-ID;TZID=${AMS}:20261208T130000`, `DTSTART;TZID=${AMS}:20261209T150000`),
      event("UID:e1", "SUMMARY:Lab", `RECURRENCE-ID;TZID=${AMS}:20261215T130000`, `DTSTART;TZID=${AMS}:20261215T130000`, "STATUS:CANCELLED"),
    ),
    window,
  );
  assert.deepEqual(events.map((e) => [e.title, e.date, e.start]), [["Lab", "2026-12-01", "13:00"], ["Lab (moved)", "2026-12-09", "15:00"]]);
});

test("a daily event that began years ago still reaches the window, with a bounded number of days", () => {
  const { events } = parseIcs(file(event("UID:f1", "SUMMARY:Standing", "DTSTART;VALUE=DATE:20150101", "RRULE:FREQ=DAILY")), { from: "2026-12-01", to: "2026-12-07", zone: AMS });
  assert.equal(events.length, 7);
  assert.equal(events[0].date, "2026-12-01");
});

test("monthly rules: the second Tuesday, the last Friday, a day of the month", () => {
  const dates = (text, start, to) => ruleDates(parseRule(text), start, to);
  assert.deepEqual(dates("FREQ=MONTHLY;BYDAY=2TU;COUNT=3", "2026-12-08", "2027-12-31"), ["2026-12-08", "2027-01-12", "2027-02-09"]);
  assert.deepEqual(dates("FREQ=MONTHLY;BYDAY=-1FR;COUNT=3", "2026-12-25", "2027-12-31"), ["2026-12-25", "2027-01-29", "2027-02-26"]);
  assert.deepEqual(dates("FREQ=MONTHLY;COUNT=3", "2026-01-31", "2027-12-31"), ["2026-01-31", "2026-03-31", "2026-05-31"]);
  assert.deepEqual(dates("FREQ=YEARLY;COUNT=2", "2024-02-29", "2040-12-31"), ["2024-02-29", "2028-02-29"]);
  assert.deepEqual(dates("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4", "2026-12-07", "2027-12-31"), ["2026-12-07", "2026-12-09", "2026-12-21", "2026-12-23"]);
  assert.deepEqual(dates("FREQ=DAILY;UNTIL=20261209", "2026-12-07", "2027-12-31"), ["2026-12-07", "2026-12-08", "2026-12-09"]);
});

test("rules that are not supported show the event once", () => {
  assert.equal(parseRule("FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO,TU,WE,TH,FR"), null);
  assert.equal(parseRule("FREQ=SECONDLY"), null);
  assert.equal(parseRule("FREQ=DAILY;INTERVAL=0"), null);
  const { events } = parseIcs(file(event("UID:g1", "SUMMARY:Odd", "DTSTART;VALUE=DATE:20261207", "RRULE:FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO")), window);
  assert.equal(events.length, 1);
});

test("a hostile file stays bounded and nothing in it is trusted", () => {
  const title = "x".repeat(100000);
  const { events } = parseIcs(file(event("UID:h1", `SUMMARY:${title}`, "DTSTART;VALUE=DATE:20261207", "DTEND;VALUE=DATE:29991231", "RRULE:FREQ=DAILY")), window);
  assert.ok(events.length <= 1500 * 31);
  assert.ok(events.every((e) => e.title.length === 200));
  // Garbage: no events and no error.
  assert.deepEqual(parseIcs("not a calendar \u0000\u0001").events, []);
  assert.deepEqual(parseIcs("BEGIN:VEVENT\r\nDTSTART:zzz\r\nEND:VEVENT").events, []);
  // Markup stays text (the screen sets it with textContent).
  assert.equal(parseIcs(file(event("UID:h2", "SUMMARY:<img src=x onerror=alert(1)>", "DTSTART;VALUE=DATE:20261207")), window).events[0].title, "<img src=x onerror=alert(1)>");
});

test("alarms inside an event do not end it early", () => {
  const { events } = parseIcs(file(event("UID:i1", "SUMMARY:With alarm", "DTSTART;VALUE=DATE:20261207", "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT10M", "END:VALARM")), window);
  assert.equal(events.length, 1);
});
