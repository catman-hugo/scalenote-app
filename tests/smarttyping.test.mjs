import test from "node:test";
import assert from "node:assert/strict";
import { arrowAt } from "../web/smarttyping.js";

test("the typed signs become arrows", () => {
  for (const [text, arrow] of [["a ->", "→"], ["a <-", "←"], ["a ←>", "↔"], ["a =>", "⇒"], ["a <=>", "⇔"], ["->", "→"]]) {
    assert.equal(arrowAt(text)?.arrow, arrow, text);
  }
});

test("signs that mean something else stay as typed", () => {
  for (const text of ["", "a -", "-->", "!=>", "==>", ">=>", "<!--", "a <=", "`x ->", "$a ->", "see [[b ->", "x $f(x) ->"]) {
    assert.equal(arrowAt(text), null, text);
  }
});

test("after code, a formula or a link is closed, arrows work again", () => {
  for (const text of ["`x` ->", "$x$ ->", "[[b]] ->", "costs 5 $ ->"]) assert.equal(arrowAt(text)?.arrow, "→", text);
});

test("a very long line is handled", () => {
  assert.equal(arrowAt(`${"$a ".repeat(2000)}->`), null);
  assert.equal(arrowAt(`${"a".repeat(100000)}->`)?.arrow, "→");
});
