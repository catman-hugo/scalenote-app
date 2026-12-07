import assert from "node:assert/strict";
import test from "node:test";
import { parseIcons } from "../web/foldericons.js";
import { colourKey, hexOfTag, tagColours, withTagColour, withTagMoved } from "../web/tagcolours.js";

test("a tag colour is stored by the lower case name and read back", () => {
  const text = withTagColour(parseIcons(null), "#Plan", "red");
  const parsed = parseIcons(text);
  assert.deepEqual(JSON.parse(text), { format: 1, icons: { ":tag:plan": { style: "folder", colour: "red" } } });
  assert.equal(tagColours(parsed).plan, "red");
  assert.equal(hexOfTag(tagColours(parsed), "PLAN"), "#d9453b");
  assert.equal(hexOfTag(tagColours(parsed), "other"), "");
});

test("taking a colour away removes the entry, and other entries stay as they were", () => {
  const start = parseIcons(JSON.stringify({ format: 1, icons: { "School": { style: "notebook", colour: "blue" }, ":tag:plan": { style: "folder", colour: "red" }, "Odd": { style: "mystery" } } }));
  const text = withTagColour(start, "plan", "none");
  assert.deepEqual(JSON.parse(text).icons, { School: { style: "notebook", colour: "blue" }, Odd: { style: "mystery" } });
});

test("a colour that is not on the list, a bad name or a read-only file changes nothing", () => {
  const empty = parseIcons(null);
  assert.equal(withTagColour(empty, "plan", "pink"), null);
  assert.equal(withTagColour(empty, "", "red"), null);
  assert.equal(withTagColour(empty, "x".repeat(101), "red"), null);
  assert.equal(withTagColour(parseIcons("{ nope"), "plan", "red"), null);
  assert.equal(withTagColour(parseIcons(JSON.stringify({ format: 2, icons: {} })), "plan", "red"), null);
});

test("folders and pages that look like tag keys cannot be mistaken, and odd names are safe", () => {
  const parsed = parseIcons(JSON.stringify({ format: 1, icons: { "Notes/a.md": { style: "folder", colour: "red" }, "__proto__": { style: "folder", colour: "green" } } }));
  assert.deepEqual(Object.keys(tagColours(parsed)), []);
  const text = withTagColour(parsed, "__proto__", "blue");
  assert.equal(tagColours(parseIcons(text)).__proto__, "blue");
  assert.equal(Object.prototype.polluted, undefined);
});

test("a renamed tag takes its colour and its subtags' colours along; a merged one never repaints the target", () => {
  const start = parseIcons(JSON.stringify({ format: 1, icons: { ":tag:a": { style: "folder", colour: "red" }, ":tag:a/x": { style: "folder", colour: "green" }, ":tag:b": { style: "folder", colour: "blue" } } }));
  const renamed = parseIcons(withTagMoved(start, "a", "c"));
  assert.deepEqual(tagColours(renamed), Object.assign(Object.create(null), { c: "red", "c/x": "green", b: "blue" }));
  const merged = parseIcons(withTagMoved(start, "a", "b"));
  assert.equal(tagColours(merged).b, "blue");
  assert.equal(tagColours(merged)["b/x"], "green");
  assert.equal(tagColours(merged).a, undefined);
  assert.equal(withTagMoved(start, "zzz", "yyy"), null);
  assert.equal(withTagMoved(parseIcons("{ nope"), "a", "b"), null);
});

test("colourKey ignores a leading # and case", () => {
  assert.equal(colourKey("#Plan/Maths"), ":tag:plan/maths");
});
