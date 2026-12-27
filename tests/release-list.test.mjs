import test from "node:test";
import assert from "node:assert/strict";
import { judge } from "../scripts/check-release-list.mjs";

test("the release list may use half of what the app accepts", () => {
  assert.equal(judge(210, 1000).ok, true);
  assert.equal(judge(500, 1000).ok, true);
  assert.equal(judge(501, 1000).ok, false);
  assert.match(judge(210, 1000).text, /21%/);
});
