import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTagList } from "../web/tagindex.js";
import { suggestTags } from "../web/tagsuggestrules.js";

const list = buildTagList([
  { path: "a.md", tags: ["plan", "school/maths"] },
  { path: "b.md", tags: ["Plan", "planet"] },
  { path: "c.md", tags: ["plan", "school/art", "1984-notes"] },
]);

test("tags that start with the typed letters are offered, the most used first", () => {
  assert.deepEqual(suggestTags(list, "pl"), [
    { name: "plan", count: 3 },
    { name: "planet", count: 1 },
  ]);
});

test("case does not matter, and the tag typed in full is not offered again", () => {
  assert.deepEqual(suggestTags(list, "PLANE"), [{ name: "planet", count: 1 }]);
  assert.deepEqual(suggestTags(list, "planet"), []);
  assert.deepEqual(suggestTags(list, "PLAN").map((t) => t.name), ["planet"]);
});

test("nested tags are offered by their whole name and their parent counts the pages inside", () => {
  assert.deepEqual(suggestTags(list, "school/"), [
    { name: "school/art", count: 1 },
    { name: "school/maths", count: 1 },
  ]);
  assert.deepEqual(suggestTags(list, "sch"), [
    { name: "school", count: 2 },
    { name: "school/art", count: 1 },
    { name: "school/maths", count: 1 },
  ]);
});

test("nothing for an empty or impossible start, and a number can start a tag", () => {
  assert.deepEqual(suggestTags(list, ""), []);
  assert.deepEqual(suggestTags(list, "pl an"), []);
  assert.deepEqual(suggestTags(list, "#pl"), []);
  assert.deepEqual(suggestTags(list, "pl.", 8), []);
  assert.deepEqual(suggestTags(list, "19"), [{ name: "1984-notes", count: 1 }]);
});

test("the number of rows is limited", () => {
  const many = buildTagList([{ path: "x.md", tags: Array.from({ length: 30 }, (_, i) => `t${String.fromCharCode(97 + (i % 26))}${i}`) }]);
  assert.equal(suggestTags(many, "t").length, 8);
  assert.equal(suggestTags(many, "t", 3).length, 3);
});
