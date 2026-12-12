// Tests the graph view's rules with the real functions.
import test from "node:test";
import assert from "node:assert/strict";
import { MAX_NODES, buildGraph, layoutGraph, mostConnected, neighbourhood } from "../web/graphrules.js";

const page = (path, text = "") => ({ path, text });
const pages = [
  page("Biology/Cells.md", "See [[Plants]] and [[Plants#Leaves|leaves]]. Also [[Nowhere]] and ![[Cells.md]] and `[[Code]]`."),
  page("Biology/Plants.md", "Back to [[Cells]]. Then [[Soil]]."),
  page("Soil.md", "A [[Soil]] about itself."),
  page("Lonely.md", "no links"),
  page("Chem/Cells.md", "A page with the same name in another folder."),
];

test("links become lines: resolved only, once per pair, not to itself, not embeds, not in code", () => {
  const g = buildGraph(pages);
  const pairs = g.edges.map((e) => [e.from, e.to].sort().join(" | ")).sort();
  assert.deepEqual(pairs, ["Biology/Cells.md | Biology/Plants.md", "Biology/Plants.md | Soil.md"]);
  assert.equal(g.left, 0);
});

test("each page has its title and the number of lines it has", () => {
  const g = buildGraph(pages);
  const by = Object.fromEntries(g.nodes.map((n) => [n.path, n]));
  assert.equal(by["Biology/Plants.md"].degree, 2);
  assert.equal(by["Biology/Plants.md"].title, "Plants");
  assert.equal(by["Lonely.md"].degree, 0);
  assert.equal(by["Soil.md"].degree, 1);
});

test("a link means the page in the same folder first, like everywhere else", () => {
  const g = buildGraph([page("Chem/A.md", "[[Cells]]"), page("Chem/Cells.md"), page("Biology/Cells.md")]);
  assert.deepEqual(g.edges, [{ from: "Chem/A.md", to: "Chem/Cells.md" }]);
});

test("too many pages are cut, and the view is told how many were left out", () => {
  const many = Array.from({ length: MAX_NODES + 25 }, (_, i) => page(`p${i}.md`, i ? "[[p0]]" : ""));
  const g = buildGraph(many);
  assert.equal(g.nodes.length, MAX_NODES);
  assert.equal(g.left, 25);
  assert.equal(g.edges.length, MAX_NODES - 1);
});

test("empty, odd and huge text do not break it", () => {
  assert.deepEqual(buildGraph([]), { nodes: [], edges: [], left: 0 });
  const g = buildGraph([page("a.md", undefined), page("b.md", null), page("c.md", "[[".repeat(10000)), page("d.md", `${"x".repeat(300000)}[[a]]`)]);
  assert.equal(g.nodes.length, 4);
  assert.equal(g.edges.length, 0, "a link past the first 200000 letters is not read");
});

test("the neighbourhood is the page and what is within the given number of lines", () => {
  const g = buildGraph(pages);
  assert.deepEqual(neighbourhood(g, "Biology/Cells.md", 1).nodes.map((n) => n.path).sort(), ["Biology/Cells.md", "Biology/Plants.md"]);
  const two = neighbourhood(g, "Biology/Cells.md", 2);
  assert.deepEqual(two.nodes.map((n) => n.path).sort(), ["Biology/Cells.md", "Biology/Plants.md", "Soil.md"]);
  assert.equal(two.edges.length, 2);
  assert.deepEqual(neighbourhood(g, "Lonely.md").nodes.map((n) => n.path), ["Lonely.md"]);
  assert.deepEqual(neighbourhood(g, "missing.md").nodes, []);
});

test("the most connected pages come first and pages without lines are not listed", () => {
  const top = mostConnected(buildGraph(pages));
  assert.deepEqual(top.map((n) => n.title), ["Plants", "Cells", "Soil"]);
});

test("the layout is the same every time, inside the box, and handles no, one or two pages", () => {
  const g = buildGraph(pages);
  const a = layoutGraph(g);
  const b = layoutGraph(g);
  assert.deepEqual([...a], [...b]);
  for (const { x, y } of a.values()) assert.ok(x >= 24 && x <= 776 && y >= 24 && y <= 496 && Number.isFinite(x) && Number.isFinite(y));
  assert.equal(layoutGraph({ nodes: [], edges: [] }).size, 0);
  assert.equal(layoutGraph(buildGraph([page("a.md")])).size, 1);
  const two = layoutGraph(buildGraph([page("a.md", "[[b]]"), page("b.md")]));
  assert.ok(Math.hypot(two.get("a.md").x - two.get("b.md").x, two.get("a.md").y - two.get("b.md").y) > 1);
});

test("linked pages end up closer together than unlinked ones, and the biggest graph is laid out in good time", () => {
  const g = buildGraph([page("a.md", "[[b]]"), page("b.md"), page("c.md"), page("d.md"), page("e.md"), page("f.md")]);
  const spots = layoutGraph(g);
  const dist = (p, q) => Math.hypot(spots.get(p).x - spots.get(q).x, spots.get(p).y - spots.get(q).y);
  const others = ["c.md", "d.md", "e.md", "f.md"].map((q) => dist("a.md", q));
  assert.ok(dist("a.md", "b.md") < Math.max(...others));
  const many = buildGraph(Array.from({ length: MAX_NODES }, (_, i) => page(`p${i}.md`, `[[p${(i * 7 + 1) % MAX_NODES}]] [[p${(i * 3 + 2) % MAX_NODES}]]`)));
  const started = Date.now();
  assert.equal(layoutGraph(many).size, MAX_NODES);
  assert.ok(Date.now() - started < 4000, `${Date.now() - started} ms`);
});
