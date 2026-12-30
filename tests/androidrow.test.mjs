import test from "node:test";
import assert from "node:assert/strict";
import { keyboardWatch } from "../web/keybar.js";
import { swipeStep } from "../web/swipe.js";
import { DEFAULT_LAYOUT, KEY_ITEMS, normalizeLayout, setHidden } from "../web/layoutrules.js";
import { strings } from "../web/strings.js";

test("the keyboard is seen by the window getting shorter, also after turning the phone", () => {
  const open = keyboardWatch(412, 900);
  assert.equal(open(412, 900), false);
  assert.equal(open(412, 850), false, "the system's own bars");
  assert.equal(open(412, 520), true);
  assert.equal(open(412, 900), false);
  assert.equal(open(900, 400), false, "turned on its side");
  assert.equal(open(900, 180), true);
});

test("a swipe is quick, far and sideways", () => {
  assert.equal(swipeStep({ dx: -120, dy: 10, ms: 200 }), 1);
  assert.equal(swipeStep({ dx: 120, dy: -20, ms: 200 }), -1);
  assert.equal(swipeStep({ dx: -40, dy: 0, ms: 200 }), 0);
  assert.equal(swipeStep({ dx: -120, dy: 90, ms: 200 }), 0);
  assert.equal(swipeStep({ dx: -120, dy: 0, ms: 1500 }), 0);
});

test("the row is on at the start, each button has a name, and a choice is kept", () => {
  assert.equal(DEFAULT_LAYOUT.keyRow, true);
  for (const id of KEY_ITEMS) assert.ok(strings.settings.layout.items[id], id);
  const off = setHidden({ ...DEFAULT_LAYOUT, keyRow: false }, "keys", "keyRedo", true);
  assert.equal(off.keyRow, false);
  assert.deepEqual(off.keys.hidden, ["keyRedo"]);
  assert.equal(normalizeLayout({ keyRow: "yes" }).keyRow, true);
});
