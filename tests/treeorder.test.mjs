import test from "node:test";
import assert from "node:assert/strict";
import { parseIcons } from "../web/foldericons.js";
import { applyOrder, ordersOf, withOrderMoved, withPlacement } from "../web/treeorder.js";

const nodes = (...names) => names.map((name) => ({ name }));
const names = (list) => list.map((node) => node.name);

test("listed names come first in the listed order; the others follow in their usual order", () => {
  assert.deepEqual(names(applyOrder(nodes("A", "B", "C", "D"), ["C", "A", "Gone"])), ["C", "A", "B", "D"]);
  assert.deepEqual(names(applyOrder(nodes("A", "B"), null)), ["A", "B"]);
  assert.deepEqual(names(applyOrder(nodes("A", "B"), ["B", "B"])), ["B", "A"]);
});

test("putting an entry before or after another saves the whole shown order", () => {
  const parsed = parseIcons(null);
  const text = withPlacement(parsed, "School", ["Bio", "Chem", "Maths"], "Maths", "before", "Bio");
  const orders = ordersOf(parseIcons(text));
  assert.deepEqual(orders.get("School"), ["Maths", "Bio", "Chem"]);
  const after = withPlacement(parseIcons(text), "School", ["Maths", "Bio", "Chem"], "Maths", "after", "Chem");
  assert.deepEqual(ordersOf(parseIcons(after)).get("School"), ["Bio", "Chem", "Maths"]);
  assert.equal(withPlacement(parsed, "School", ["Bio"], "Maths", "before", "Missing"), null);
});

test("the top folder is kept under the empty name, and the entry is a valid look for older versions", () => {
  const text = withPlacement(parseIcons(null), "", ["a.md", "b.md"], "b.md", "before", "a.md");
  const raw = JSON.parse(text).icons;
  assert.deepEqual(raw[":order:"], { style: "folder", colour: "none", order: ["b.md", "a.md"] });
  assert.deepEqual([...parseIcons(text).icons[":order:"].style], [..."folder"]);
});

test("renaming keeps the place, moving to another folder takes the name out, and folders carry their list", () => {
  let text = withPlacement(parseIcons(null), "School", ["Bio", "Chem"], "Chem", "before", "Bio");
  text = withPlacement(parseIcons(text), "School/Chem", ["x.md", "y.md"], "y.md", "before", "x.md");
  const renamed = withOrderMoved(parseIcons(text), "School/Chem", "School/Chemistry");
  const orders = ordersOf(parseIcons(renamed));
  assert.deepEqual(orders.get("School"), ["Chemistry", "Bio"]);
  assert.deepEqual(orders.get("School/Chemistry"), ["y.md", "x.md"]);
  assert.equal(orders.has("School/Chem"), false);
  const moved = withOrderMoved(parseIcons(renamed), "School/Chemistry", "Chemistry");
  assert.deepEqual(ordersOf(parseIcons(moved)).get("School"), ["Bio"]);
  assert.equal(withOrderMoved(parseIcons(null), "A", "B"), null);
});
