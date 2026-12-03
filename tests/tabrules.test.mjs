import test from "node:test";
import assert from "node:assert/strict";
import { MAX_TABS, cleanTabs, closeTab, dropTabs, newTab, noTabs, remapTabs, showTab, tabAlong } from "../web/tabrules.js";

const abc = { list: ["a.md", "b.md", "c.md"], active: 1 };

test("opening a page takes the place of the one on show, or switches to its tab", () => {
  const one = showTab(noTabs(), "a.md");
  assert.deepEqual(one, { list: ["a.md"], active: 0 });
  assert.deepEqual(showTab(one, "b.md", "a.md"), { list: ["b.md"], active: 0 });
  assert.deepEqual(showTab(abc, "c.md", "b.md"), { list: abc.list, active: 2 });
  assert.deepEqual(showTab(abc, "d.md", "b.md").list, ["a.md", "d.md", "c.md"]);
});

test("with no page on show (a folder just opened), a tab is not written over", () => {
  assert.deepEqual(showTab(abc, "d.md", null), { list: ["a.md", "b.md", "d.md", "c.md"], active: 2 });
});

test("a new tab goes right of the active one, and only once", () => {
  assert.deepEqual(newTab(abc, "d.md"), { list: ["a.md", "b.md", "d.md", "c.md"], active: 2 });
  assert.deepEqual(newTab(abc, "a.md"), { list: abc.list, active: 0 });
});

test("closing keeps a sensible page active", () => {
  assert.deepEqual(closeTab(abc, "b.md"), { list: ["a.md", "c.md"], active: 1 });
  assert.deepEqual(closeTab(abc, "a.md"), { list: ["b.md", "c.md"], active: 0 });
  assert.deepEqual(closeTab({ list: abc.list, active: 2 }, "c.md"), { list: ["a.md", "b.md"], active: 1 });
  assert.deepEqual(closeTab({ list: ["a.md"], active: 0 }, "a.md"), noTabs());
  assert.deepEqual(closeTab(abc, "nothing.md"), abc);
});

test("renames and deletions follow into the tabs", () => {
  assert.deepEqual(remapTabs(abc, (p) => (p === "b.md" ? "x/b.md" : p)).list, ["a.md", "x/b.md", "c.md"]);
  assert.deepEqual(dropTabs(abc, (p) => p !== "c.md"), { list: ["c.md"], active: 0 });
});

test("moving along goes round at the ends", () => {
  assert.equal(tabAlong(abc, 1), "c.md");
  assert.equal(tabAlong({ ...abc, active: 2 }, 1), "a.md");
  assert.equal(tabAlong({ ...abc, active: 0 }, -1), "c.md");
  assert.equal(tabAlong(noTabs(), 1), null);
});

test("there is a most, and the active tab is never the one dropped", () => {
  let tabs = noTabs();
  for (let i = 0; i < MAX_TABS + 5; i++) tabs = newTab(tabs, `${i}.md`);
  assert.equal(tabs.list.length, MAX_TABS);
  assert.equal(tabs.list[tabs.active], `${MAX_TABS + 4}.md`);
});

test("damaged settings give no or fewer tabs", () => {
  for (const bad of [null, 5, "x", {}, { list: "a.md" }]) assert.deepEqual(cleanTabs(bad), noTabs());
  assert.deepEqual(cleanTabs({ list: ["a.md", 4, "", "a.md", "x".repeat(2000)], active: 9 }), { list: ["a.md"], active: 0 });
});
