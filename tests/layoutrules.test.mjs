// Tests the layout rules with the real functions, and checks the buttons they name against index.html.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DEFAULT_LAYOUT, PINNED, SIDE_ITEMS, TOP_ITEMS, applyLayout, normalizeLayout, placeItem, setHidden } from "../web/layoutrules.js";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../web/appearance.js";

const html = fs.readFileSync(new URL("../web/index.html", import.meta.url), "utf8");

test("every customisable button is in index.html, and only Settings of the pinned ones can be moved", () => {
  for (const id of [...TOP_ITEMS, ...SIDE_ITEMS, ...PINNED]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.deepEqual(PINNED.filter((id) => [...TOP_ITEMS, ...SIDE_ITEMS].includes(id)), ["openSettings"]);
});

test("nothing, or nonsense, gives the default layout", () => {
  assert.deepEqual(normalizeLayout(undefined), DEFAULT_LAYOUT);
  assert.deepEqual(normalizeLayout("text"), DEFAULT_LAYOUT);
  assert.deepEqual(normalizeLayout({ toolbarPosition: "left", top: 5, side: [] }), DEFAULT_LAYOUT);
});

test("unknown, repeated and pinned ids are dropped, and missing ones come back at the end", () => {
  const l = normalizeLayout({
    top: { order: ["sourceToggle", "nope", "sourceToggle", "toggle", "findButton"], hidden: ["toggle", "favorite", "__proto__", 7] },
    side: { order: ["openTrash", "openSettings"], hidden: ["openSettings", "openTags"] },
    sideNames: "no", sideRow: 9, sideIconRow: "4",
  });
  assert.deepEqual(l.top.order, ["sourceToggle", "findButton", "favorite", "historyButton", "inkButton", "viewButton"]);
  assert.deepEqual(l.top.hidden, ["favorite"]);
  assert.deepEqual(l.side.order, ["openTrash", "openSettings", "openHome", "openStudy", "openDaily", "openTemplates", "openCalendar", "openTags", "openStats", "openGraph", "openArchive"]);
  assert.deepEqual(l.side.hidden, ["openTags"]);
  assert.deepEqual([l.sideNames, l.sideRow, l.sideIconRow], [true, 2, 4]);
});

test("a list saved before 1.0.10 keeps the look it had, and an untouched one gets the new order", () => {
  const old = ["openHome", "openDaily", "openTemplates", "openCalendar", "openTags", "openArchive", "openTrash"];
  assert.deepEqual(normalizeLayout({ side: { order: old, hidden: ["openTrash"] } }).side, { order: [...SIDE_ITEMS], hidden: ["openTrash"] });
  // It was drawn as: the tools (Flashcards after Templates), Settings, the rest.
  const moved = ["openTrash", "openCalendar", "openTemplates", "openHome", "openDaily", "openArchive", "openTags"];
  const now = normalizeLayout({ side: { order: moved, hidden: [] } });
  assert.deepEqual(now.side.order, ["openCalendar", "openTemplates", "openStudy", "openHome", "openDaily", "openSettings", "openTrash", "openArchive", "openTags", "openStats", "openGraph"]);
  // Once saved again it is left alone.
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(now))), now);
});

test("a dragged button takes the place of the one it is dropped on, in both directions", () => {
  assert.deepEqual(placeItem(DEFAULT_LAYOUT, "top", "findButton", "historyButton").top.order.slice(0, 4), ["favorite", "historyButton", "findButton", "inkButton"]);
  assert.deepEqual(placeItem(DEFAULT_LAYOUT, "side", "openSettings", "openHome").side.order.slice(0, 3), ["openSettings", "openHome", "openStudy"]);
  for (const [id, target] of [["openTrash", "openTrash"], ["unknown", "openTrash"], ["openTrash", "unknown"]]) assert.deepEqual(placeItem(DEFAULT_LAYOUT, "side", id, target), DEFAULT_LAYOUT);
  assert.equal(placeItem(DEFAULT_LAYOUT, "top", "findButton", "favorite").side.order.join(), SIDE_ITEMS.join());
});

test("hiding and showing a button, and a pinned button cannot be hidden", () => {
  const hidden = setHidden(DEFAULT_LAYOUT, "side", "openTrash", true);
  assert.deepEqual(hidden.side.hidden, ["openTrash"]);
  assert.deepEqual(setHidden(hidden, "side", "openTrash", false), DEFAULT_LAYOUT);
  assert.deepEqual(setHidden(DEFAULT_LAYOUT, "side", "openSettings", true), DEFAULT_LAYOUT);
  assert.deepEqual(setHidden(DEFAULT_LAYOUT, "top", "toggle", true), DEFAULT_LAYOUT);
  assert.deepEqual(setHidden(DEFAULT_LAYOUT, "nobar", "openTrash", true), DEFAULT_LAYOUT);
});

test("applying sets the order and the hiding with a class, and leaves the hidden attribute alone", () => {
  const nodes = new Map();
  const make = (id) => {
    const classes = new Set();
    const node = { style: {}, hidden: id === "openCalendar", classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), has: (c) => classes.has(c) } };
    nodes.set(id, node);
    return node;
  };
  for (const id of [...TOP_ITEMS, ...SIDE_ITEMS]) make(id);
  const attrs = new Map();
  const doc = { getElementById: (id) => nodes.get(id) ?? null, documentElement: { setAttribute: (k, v) => attrs.set(k, v), style: { setProperty: (k, v) => attrs.set(k, v) } } };
  let l = placeItem(DEFAULT_LAYOUT, "top", "findButton", "favorite");
  l = setHidden(l, "side", "openCalendar", true);
  l = { ...l, toolbarPosition: "bottom" };
  applyLayout(doc, l);
  assert.equal(attrs.get("data-toolbar"), "bottom");
  assert.deepEqual([attrs.get("data-side"), attrs.get("--side-row")], ["names", "2"]);
  applyLayout(doc, { ...l, sideNames: false, sideIconRow: 5 });
  assert.deepEqual([attrs.get("data-side"), attrs.get("--side-row")], ["icons", "5"]);
  assert.equal(nodes.get("findButton").style.order, "1");
  assert.equal(nodes.get("favorite").style.order, "0");
  assert.equal(nodes.get("openCalendar").classList.has("layout-hidden"), true);
  assert.equal(nodes.get("openCalendar").hidden, true, "the app's own hidden state is untouched");
  assert.equal(nodes.get("openTrash").classList.has("layout-hidden"), false);
  // A button the page does not have (an older page) is skipped without an error.
  nodes.delete("openTags");
  applyLayout(doc, l);
});

test("the look settings carry the layout and clean it", () => {
  assert.deepEqual(DEFAULT_APPEARANCE.layout, DEFAULT_LAYOUT);
  assert.deepEqual(normalizeAppearance({ layout: { toolbarPosition: "bottom", top: { hidden: ["favorite", "x"] } } }).layout.top.hidden, ["favorite"]);
  assert.deepEqual(normalizeAppearance({ layout: "<script>" }).layout, DEFAULT_LAYOUT);
});
