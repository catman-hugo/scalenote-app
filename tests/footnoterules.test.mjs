// Tests for footnotes (0.8.0). They call the real functions from web/footnoterules.js,
// web/blocks.js and web/compose.js; the editor part is checked in tests/editor.spec.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { footnoteAt, footnotesIn, hasFootnotes, LABEL_LIMIT, nextLabel, notesIn, readNoteLine, sameFootnotes } from "../web/footnoterules.js";
import { splitBlocks } from "../web/blocks.js";
import { composeNote, loadNote } from "../web/compose.js";

test("a footnote mark is [^label], and not the note line [^label]:", () => {
  assert.deepEqual(footnoteAt("[^1] rest"), { raw: "[^1]", label: "1" });
  assert.deepEqual(footnoteAt("[^my-note_2]"), { raw: "[^my-note_2]", label: "my-note_2" });
  assert.equal(footnoteAt("[^1]: the note"), null);
  assert.equal(footnoteAt("[^has space]"), null);
  assert.equal(footnoteAt("[^]"), null);
  assert.equal(footnoteAt("[^" + "a".repeat(LABEL_LIMIT + 1) + "]"), null);
});

test("every mark in a line is found, but not in code or after a backslash", () => {
  assert.deepEqual(footnotesIn("One[^1] and two[^b]."), ["1", "b"]);
  assert.deepEqual(footnotesIn("Code `[^1]` and \\[^2]"), []);
  assert.equal(hasFootnotes("plain"), false);
  assert.equal(sameFootnotes("a[^1]b", "a[^1]b"), true);
  assert.equal(sameFootnotes("a[^1]b", "a\\[^1\\]b"), false);
});

test("notes are read from their lines, also over indented following lines", () => {
  assert.deepEqual(readNoteLine("[^1]: The source."), { label: "1", text: "The source." });
  assert.equal(readNoteLine("Text [^1]: no"), null);
  const notes = notesIn(["[^1]: First\n    goes on\n[^b]: Second", "[^1]: a second note for 1 is ignored"]);
  assert.deepEqual([...notes], [["1", "First goes on"], ["b", "Second"]]);
});

test("a new footnote gets the next free number", () => {
  assert.equal(nextLabel([]), "1");
  assert.equal(nextLabel(["1", "2", "note"]), "3");
  assert.equal(nextLabel(["2"]), "1");
});

test("a paragraph with a footnote mark is editable, the note line stays text, and the page saves byte for byte", () => {
  assert.deepEqual(splitBlocks("Text[^1] here").blocks.map((b) => b.kind), ["paragraph"]);
  assert.deepEqual(splitBlocks("[^1]: The note").blocks.map((b) => b.kind), ["raw"]);
  const parse = (md) => ({ type: "doc", content: splitBlocks(md).blocks.map((b) => ({ type: "paragraph", content: [{ type: "text", text: b.src }] })) });
  const serialize = (doc) => doc.content.map((n) => (n.content || []).map((c) => c.text || "").join("")).join("\n\n");
  const page = "Claim[^1] and more[^src].\n\n[^1]: First source.\n[^src]: Second.\n";
  const { parts, doc } = loadNote(page, { parse, serialize });
  assert.equal(composeNote(parts, doc, { serialize, assignId: false }), page);
});
