// The rules behind the settings screens that need no screen: moments in words, the changes to what a
// device keeps, and internet calendars grouped by their site.
import test from "node:test";
import assert from "node:assert/strict";
import { bySite } from "../web/calendarsettings.js";
import { changesBetween } from "../web/keepsettings.js";
import { setRegional } from "../web/regionalnow.js";
import { whenText } from "../web/whentext.js";

test("a moment is said in the chosen date format and clock, with today and yesterday in words", () => {
  const now = new Date(2026, 11, 31, 20, 0);
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime();
  assert.equal(whenText(at(31, 9, 5), { now }), "today at 09:05");
  assert.equal(whenText(at(30, 23, 59), { now }), "yesterday at 23:59");
  assert.equal(whenText(at(27, 17, 55), { now }), "27 December 2026 at 17:55");
  setRegional({ dateFormat: "dmy", timeFormat: "12h" });
  assert.equal(whenText(at(27, 17, 55), { now }), "27/12/2026 at 5:55 PM");
  assert.equal(whenText("2026-12-27", { time: false, now }), "27/12/2026");
  setRegional(null);
  // The sync service writes UTC; it is shown in this device's own time.
  assert.equal(whenText("2026-12-27T17:55:00Z", { now }), whenText(Date.UTC(2026, 11, 27, 17, 55), { now }));
  for (const odd of ["", "never", null, undefined]) assert.equal(whenText(odd, { now }), String(odd ?? ""));
});

test("only what differs from the saved choices is sent", () => {
  const saved = new Map([["", "td"], ["Year 1", "-"], ["Year 2", "t"]]);
  assert.deepEqual(changesBetween(saved, new Map(saved)), []);
  assert.deepEqual(changesBetween(saved, new Map([["", "td"], ["Year 2", "tdif"], ["Year 3", "-"]])), [{ path: "Year 2", kinds: "tdif" }, { path: "Year 3", kinds: "-" }, { path: "Year 1", kinds: null }]);
});

test("calendars from one site are one group, in the order they were added", () => {
  const sub = (id, site) => ({ id, site });
  assert.deepEqual(bySite([sub("a", "one.example"), sub("b", "two.example"), sub("c", "one.example"), sub("d")]).map((g) => [g.site, g.subs.map((s) => s.id).join("")]), [["one.example", "ac"], ["two.example", "b"], ["", "d"]]);
  assert.deepEqual(bySite([]), []);
});
