// Tests for toggle headings (0.8.0): the real `sectionEnd` from web/headingfold.js. Folding on
// the page is checked in tests/editor.spec.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { sectionEnd } from "../web/headingfold.js";

test("a heading's section runs to the next heading of the same or a higher level", () => {
  //               0  1  2  3  4  5  6
  const levels = [1, 0, 2, 0, 0, 1, 0];
  assert.equal(sectionEnd(levels, 0), 5, "a level 1 heading takes the level 2 heading with it");
  assert.equal(sectionEnd(levels, 2), 5, "a level 2 heading stops at the next level 1");
  assert.equal(sectionEnd(levels, 5), 7, "the last section runs to the end");
  assert.equal(sectionEnd([2, 0, 3, 0, 2], 2), 4);
  assert.equal(sectionEnd([0, 0], 0), 1, "not a heading: nothing to fold");
});
