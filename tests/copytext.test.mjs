import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeMarkdown, plainTextOf } from "../web/copytext.js";

const t = (text) => ({ type: "text", text });
const p = (text) => ({ type: "paragraph", content: text ? [t(text)] : [] });
const li = (...content) => ({ type: "listItem", content });
const task = (checked, text) => ({ type: "taskItem", attrs: { checked }, content: [p(text)] });

test("markdown is recognised, ordinary text is not", () => {
  for (const text of ["# Title", "- a\n- b", "1. first", "> quote", "```\ncode\n```", "| a | b |\n| --- | --- |\n| 1 | 2 |", "see [x](https://example.org)", "so **bold** it is", "$$\nx\n$$", "a [[Page]] link", "one\n\n---\n\ntwo"]) assert.equal(looksLikeMarkdown(text), true, text);
  for (const text of ["", "Just a sentence.", "https://example.org/a-b", "2 * 3 * 4 = 24", "a - b", "#tag and more", "-5 degrees", "x_y_z", "one\ntwo", "3.14 is pi", "C:\\folder\\file", "a | b"]) assert.equal(looksLikeMarkdown(text), false, text);
  assert.equal(looksLikeMarkdown("- a\n".repeat(200_000)), false, "a huge text is pasted as it is");
});

test("copied text: one line per item, nesting pushed in, ticks, and numbers that go on", () => {
  const list = { type: "bulletList", content: [li(p("a"), { type: "bulletList", content: [li(p("b"))] }), li(p("c"))] };
  assert.equal(plainTextOf([p("Hi"), list], false), "Hi\n\n- a\n  - b\n- c");
  assert.equal(plainTextOf([{ type: "taskList", content: [task(true, "done"), task(false, "open")] }], true), "[x] done\n[ ] open");
  assert.equal(plainTextOf([{ type: "orderedList", attrs: { start: 3 }, content: [li(p("a")), li(p("b"))] }], true), "3. a\n4. b");
});

test("copied text: a table has a tab between cells, a formula is its source, titles stay", () => {
  const row = (...cells) => ({ type: "tableRow", content: cells.map((c) => ({ type: "tableCell", content: [p(c)] })) });
  assert.equal(plainTextOf([{ type: "table", content: [row("a", "b"), row("1", "")] }], true), "a\tb\n1\t");
  assert.equal(plainTextOf([{ type: "mathBlock", attrs: { latex: "x^2" } }, p("end")], false), "x^2\n\nend");
  assert.equal(plainTextOf([{ type: "callout", attrs: { title: "Exam" }, content: [p("Friday")] }, { type: "canvasBlock", attrs: { id: "abcdef" } }], false), "Exam\nFriday");
});

test("copied text: words inside one item, cell or box are only the words", () => {
  assert.equal(plainTextOf([{ type: "bulletList", content: [li(p("half"))] }], true), "half");
  assert.equal(plainTextOf([{ type: "callout", attrs: { title: "Exam" }, content: [p("one"), p("two")] }], true), "one\n\ntwo");
  assert.equal(plainTextOf([{ type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p("cell")] }] }] }], true), "cell");
  assert.equal(plainTextOf([{ type: "paragraph", content: [t("a"), { type: "hardBreak" }, { type: "inlineMath", attrs: { latex: "y" } }, { type: "wikilink", attrs: { raw: "[[P]]" } }] }], true), "a\n$y$[[P]]");
});
