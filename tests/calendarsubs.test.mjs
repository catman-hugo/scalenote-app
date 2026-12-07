// Tests for web/calendarsubs.js with a stand-in for the Rust side.

import test from "node:test";
import assert from "node:assert/strict";
import { loadSubscribed, staleOnes, STALE_SECONDS } from "../web/calendarsubs.js";

const ics = (title, date) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${title}\r\nSUMMARY:${title}\r\nDTSTART;VALUE=DATE:${date}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

test("events of every subscription are read, named after it and coloured by it", async () => {
  const subs = [{ id: "a".repeat(16), name: "Study", colour: "blue", fetched: 1, error: "" }, { id: "b".repeat(16), name: "Work", colour: "", fetched: 1, error: "" }];
  const texts = { [subs[0].id]: ics("Lecture", "20261207"), [subs[1].id]: ics("Shift", "20261208") };
  const loaded = await loadSubscribed({ list: async () => subs, read: async (id) => texts[id] }, "2026-12-07");
  assert.deepEqual(loaded.events.map((e) => [e.title, e.calendar, e.subColour, e.readOnly]), [["Lecture", "Study", "blue", true], ["Shift", "Work", "", true]]);
  assert.equal(new Set(loaded.events.map((e) => e.path)).size, 2);
});

test("a calendar with no copy, or a copy that cannot be read, does not stop the others", async () => {
  const subs = [{ id: "a".repeat(16), name: "One", colour: "", fetched: 0, error: "" }, { id: "b".repeat(16), name: "Two", colour: "", fetched: 0, error: "" }, { id: "c".repeat(16), name: "Three", colour: "", fetched: 0, error: "" }];
  const read = async (id) => {
    if (id === subs[0].id) return null;
    if (id === subs[1].id) throw new Error("gone");
    return ics("Fine", "20261207");
  };
  const loaded = await loadSubscribed({ list: async () => subs, read }, "2026-12-07");
  assert.deepEqual(loaded.events.map((e) => e.calendar), ["Three"]);
});

test("when the list cannot be read there are no subscriptions", async () => {
  const loaded = await loadSubscribed({ list: async () => { throw new Error("x"); }, read: async () => null });
  assert.deepEqual(loaded, { events: [], subs: [] });
});

test("only events around today are written out", async () => {
  const subs = [{ id: "a".repeat(16), name: "Old", colour: "", fetched: 1, error: "" }];
  const text = `${ics("Ancient", "20100101")}${ics("Far", "20400101")}`.replace(/END:VCALENDAR\r\nBEGIN:VCALENDAR\r\n/, "");
  const loaded = await loadSubscribed({ list: async () => subs, read: async () => text }, "2026-12-07");
  assert.deepEqual(loaded.events, []);
});

test("stale means older than the limit or never read", () => {
  const now = 10_000_000;
  const subs = [{ fetched: now - 10 }, { fetched: now - STALE_SECONDS - 1 }, { fetched: 0 }];
  assert.deepEqual(staleOnes(subs, now), [subs[1], subs[2]]);
});
