// Tests for math in the text (0.8.0). They call the real functions from web/mathrules.js,
// web/blocks.js, web/richblocks.js and web/compose.js. The editor's own markdown reading is
// checked in the browser tests (tests/editor.spec.mjs).

import test from "node:test";
import assert from "node:assert/strict";
import { hasMath, inlineMathAt, inlineMathIn, katexOptions, mathBlockEnd, MATH_LIMIT, readMathBlock, sameMath, writeMathBlock } from "../web/mathrules.js";
import { splitBlocks } from "../web/blocks.js";
import { readRichBlock, writeBlock } from "../web/richblocks.js";
import { composeNote, loadNote } from "../web/compose.js";

test("inline math follows Obsidian's rule: the dollar signs hug the formula", () => {
  assert.deepEqual(inlineMathAt("$x^2$ rest"), { raw: "$x^2$", latex: "x^2" });
  assert.deepEqual(inlineMathAt("$x$"), { raw: "$x$", latex: "x" });
  assert.deepEqual(inlineMathAt("$\\frac{a}{b}$."), { raw: "$\\frac{a}{b}$", latex: "\\frac{a}{b}" });
  assert.equal(inlineMathAt("$ x$"), null, "a space after the opening sign");
  assert.equal(inlineMathAt("$x $"), null, "a space before the closing sign");
  assert.equal(inlineMathAt("$5 and $6"), null, "two prices");
  assert.equal(inlineMathAt("$x$5"), null, "a digit right after the closing sign");
  assert.equal(inlineMathAt("$a\nb$"), null, "no line break inside");
  assert.deepEqual(inlineMathAt("$a\\$b$"), { raw: "$a\\$b$", latex: "a\\$b" }, "an escaped dollar sign is part of the formula");
  assert.equal(inlineMathAt("$" + "x".repeat(MATH_LIMIT + 1) + "$"), null, "too long stays text");
});

test("every formula in a line is found, but not in code or after a backslash", () => {
  assert.deepEqual(inlineMathIn("Area $\\pi r^2$ and $E=mc^2$."), ["\\pi r^2", "E=mc^2"]);
  assert.deepEqual(inlineMathIn("Costs $5 and $6 each"), []);
  assert.deepEqual(inlineMathIn("Code `$x$` and \\$y$"), []);
  assert.deepEqual(inlineMathIn("A block $$x$$ inline"), []);
  assert.equal(hasMath("plain text"), false);
  assert.equal(hasMath("with $x$"), true);
});

test("the editor's text must keep every formula exactly", () => {
  assert.equal(sameMath("a $x$ b $y$", "a $x$ b $y$"), true);
  assert.equal(sameMath("a $x$", "a $ x $"), false);
  assert.equal(sameMath("a $x$ b", "a \\$x\\$ b"), false);
  assert.equal(sameMath("price $5", "price $5"), true);
});

test("a math block is read in both shapes and written back the same", () => {
  for (const src of ["$$\nx^2 + y^2\n$$", "$$x^2$$", "$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$"]) {
    const read = readMathBlock(src);
    assert.ok(read, src);
    assert.equal(writeMathBlock(read), src);
    const node = readRichBlock("mathblock", src, {});
    assert.equal(node.type, "mathBlock");
    assert.equal(writeBlock(node, () => ""), src);
  }
  assert.equal(readMathBlock("$$\n\n$$"), null, "empty");
  assert.equal(readMathBlock("$$\na\n\nb\n$$"), null, "an empty line inside");
  assert.equal(readMathBlock("$$ \nx\n$$"), null, "spaces after the opening $$ would not be written back");
  assert.equal(writeMathBlock({ latex: "a\nb", oneLine: true }), "$$\na\nb\n$$", "a formula on two lines cannot be one line");
});

test("where a math block ends", () => {
  assert.equal(mathBlockEnd(["$$", "x", "$$", "after"], 0), 2);
  assert.equal(mathBlockEnd(["$$x$$"], 0), 0);
  assert.equal(mathBlockEnd(["$$", "x"], 0), -1);
  assert.equal(mathBlockEnd(["$$", "$$"], 0), -1);
  assert.equal(mathBlockEnd(["$$", "x", "", "$$"], 0), -1);
});

test("a page with math opens and saves byte for byte", () => {
  const TYPE = { paragraph: "paragraph", heading: "heading" };
  const parse = (md) => ({ type: "doc", content: splitBlocks(md).blocks.map((b) => ({ type: TYPE[b.kind] || "paragraph", content: [{ type: "text", text: b.src }] })) });
  const serialize = (doc) => doc.content.map((n) => (n.content || []).map((c) => c.text || "").join("")).join("\n\n");
  const page = "Intro with $x^2$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n$$E=mc^2$$\n\nCosts $5 and $6.\n";
  const { parts, doc } = loadNote(page, { parse, serialize });
  assert.deepEqual(doc.content.filter((n) => n.type === "mathBlock").map((n) => n.attrs.latex), ["\\int_0^1 x\\,dx", "E=mc^2"]);
  assert.equal(composeNote(parts, doc, { serialize, assignId: false }), page);
});

test("KaTeX is asked for MathML only, with no trusted commands and size limits", () => {
  const options = katexOptions(true);
  assert.equal(options.output, "mathml");
  assert.equal(options.trust, false);
  assert.equal(options.throwOnError, true);
  assert.ok(options.maxSize > 0 && options.maxExpand > 0);
});
