// Tests for the plain rules of finding a word in a page (web/findrules.js).

import test from "node:test";
import assert from "node:assert/strict";
import { FIND_LIMIT, findAcross, findAll, foldText, orderHits } from "../web/findrules.js";

test("findAll ignores case, trims the word and does not overlap hits", () => {
  assert.deepEqual(findAll("Hello hello HELLO", "  Hello "), [
    { start: 0, end: 5 },
    { start: 6, end: 11 },
    { start: 12, end: 17 },
  ]);
  assert.deepEqual(findAll("aaaa", "aa"), [{ start: 0, end: 2 }, { start: 2, end: 4 }]);
});

test("findAll gives nothing for an empty or missing word", () => {
  assert.deepEqual(findAll("abc", ""), []);
  assert.deepEqual(findAll("abc", "   "), []);
  assert.deepEqual(findAll("abc", undefined), []);
  assert.deepEqual(findAll("", "a"), []);
});

test("a letter that changes length when made small does not move later hits", () => {
  // A capital dotted I becomes two characters when made small.
  const text = "İİ word";
  assert.equal(foldText(text).folded.length, text.length + 2);
  const [hit] = findAll(text, "word");
  assert.equal(text.slice(hit.start, hit.end), "word");
});

test("findAll stops at the limit", () => {
  assert.equal(findAll("a".repeat(FIND_LIMIT + 50), "a").length, FIND_LIMIT);
  assert.equal(findAll("a a a a", "a", 2).length, 2);
});

test("orderHits puts text and PDF hits in reading order", () => {
  const order = orderHits([{ pos: 5 }, { pos: 40 }], [{ pos: 20, count: 2 }]);
  assert.deepEqual(order, [
    { kind: "text", index: 0 },
    { kind: "pdf", block: 0, index: 0 },
    { kind: "pdf", block: 0, index: 1 },
    { kind: "text", index: 1 },
  ]);
  assert.deepEqual(orderHits([], [{ pos: 1, count: 0 }]), []);
});

test("findAcross reads the pieces as one run of text, so a hit may reach over a cut", () => {
  assert.deepEqual(findAcross(["Muscularis: 3", " ", "layers"], "3 layers"), [
    [{ piece: 0, start: 12, end: 13 }, { piece: 1, start: 0, end: 1 }, { piece: 2, start: 0, end: 6 }],
  ]);
  assert.deepEqual(findAcross(["Mus", "cularis"], "MUSCULARIS"), [[{ piece: 0, start: 0, end: 3 }, { piece: 1, start: 0, end: 7 }]]);
  assert.deepEqual(findAcross(["a cat", "b cat"], "cat"), [[{ piece: 0, start: 2, end: 5 }], [{ piece: 1, start: 2, end: 5 }]]);
});

test("findAcross lets a space match no space or a non-breaking one, and takes the query literally", () => {
  assert.equal(findAcross(["layers", "mix"], "layers mix").length, 1);
  assert.equal(findAcross(["a\u00a0b"], "a b").length, 1);
  assert.equal(findAcross(["a (b) c"], "(b)").length, 1);
  assert.equal(findAcross(["xzy"], "x.y").length, 0);
  assert.deepEqual(findAcross(["abc"], "   "), []);
  assert.deepEqual(findAcross(["abc"], undefined), []);
  assert.equal(findAcross(["a".repeat(50)], "a", 7).length, 7, "stops at the limit");
});
