import test from "node:test";
import assert from "node:assert/strict";
import { createTapCounter, isTap } from "../web/pentaps.js";

test("three quick taps in one place are a right click, two are not", () => {
  const counter = createTapCounter();
  assert.equal(counter.tap({ x: 100, y: 100, time: 0 }), false);
  assert.equal(counter.tap({ x: 103, y: 99, time: 250 }), false);
  assert.equal(counter.tap({ x: 98, y: 102, time: 500 }), true);
  // The count starts again after a triple.
  assert.equal(counter.tap({ x: 100, y: 100, time: 600 }), false);
});

test("taps that are slow or far apart do not add up", () => {
  const slow = createTapCounter();
  slow.tap({ x: 0, y: 0, time: 0 });
  slow.tap({ x: 0, y: 0, time: 500 });
  assert.equal(slow.tap({ x: 0, y: 0, time: 1000 }), false, "over 900 ms since the first");
  const far = createTapCounter();
  far.tap({ x: 0, y: 0, time: 0 });
  far.tap({ x: 5, y: 0, time: 100 });
  assert.equal(far.tap({ x: 200, y: 0, time: 200 }), false, "somewhere else");
});

test("a stroke or a long press is not a tap", () => {
  assert.equal(isTap({ x: 0, y: 0, time: 0 }, { x: 3, y: 4, time: 120 }), true);
  assert.equal(isTap({ x: 0, y: 0, time: 0 }, { x: 40, y: 0, time: 120 }), false);
  assert.equal(isTap({ x: 0, y: 0, time: 0 }, { x: 0, y: 0, time: 800 }), false);
});
