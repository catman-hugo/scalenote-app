// Tests for the plain rules of PDF import (web/pdfrules.js) and for how a PDF link is read from
// and written to a page (web/blocks.js, web/richblocks.js, web/compose.js).

import test from "node:test";
import assert from "node:assert/strict";
import { PDF_LIMITS, checkPdf, isPdfPath, pageFileName, pageScale, pdfTitle } from "../web/pdfrules.js";
import { splitBlocks } from "../web/blocks.js";
import { readImage, readRichBlock, writeBlock } from "../web/richblocks.js";

test("a PDF is accepted by type or by name, and refused when empty, too big or something else", () => {
  assert.equal(checkPdf({ name: "a.pdf", type: "application/pdf", size: 10 }), null);
  assert.equal(checkPdf({ name: "A.PDF", type: "", size: 10 }), null);
  assert.equal(checkPdf({ name: "scan", type: "application/pdf", size: 10 }), null);
  assert.equal(checkPdf({ name: "a.png", type: "image/png", size: 10 }), "unsupported_type");
  assert.equal(checkPdf({ name: "a.pdf.exe", type: "", size: 10 }), "unsupported_type");
  assert.equal(checkPdf({ name: "a.pdf", type: "application/pdf", size: 0 }), "unsupported_type");
  assert.equal(checkPdf({ name: "a.pdf", type: "application/pdf", size: PDF_LIMITS.bytes }), null);
  assert.equal(checkPdf({ name: "a.pdf", type: "application/pdf", size: PDF_LIMITS.bytes + 1 }), "too_large_pdf");
});

test("a page picture is 1.5 times its paper size but never has more pixels than allowed", () => {
  assert.equal(pageScale(595, 842), 1.5);
  const poster = pageScale(5000, 7000);
  assert.ok(poster < 1.5 && poster >= 0.1);
  assert.ok(5000 * poster * 7000 * poster <= PDF_LIMITS.pagePixels * 1.001);
  assert.equal(pageScale(0, 0), 1.5, "a page of no size gets the normal scale instead of NaN");
  assert.equal(pageScale(NaN, 5), 1.5);
  assert.equal(pageScale(1e9, 1e9), 0.1, "never smaller than a tenth");
  assert.ok(pageScale(595, 842, PDF_LIMITS.viewPixels, 2.7) <= 2.7);
});

test("names for the pages and the description are safe in a markdown link", () => {
  assert.equal(pdfTitle("Lecture 1 (slides).pdf"), "Lecture 1 (slides)");
  assert.equal(pdfTitle("C:\\Users\\alice\\Notes [draft]|v2.PDF"), "Notes draft v2");
  assert.equal(pdfTitle(".pdf"), "PDF");
  assert.equal(pdfTitle("x".repeat(200) + ".pdf").length, 80);
  assert.equal(pageFileName("Lecture 1.pdf", 7, 12), "Lecture 1-p07.jpg");
  assert.equal(pageFileName("a.pdf", 3, 9), "a-p3.jpg");
  assert.ok(isPdfPath("attachments/a.PDF"));
  assert.ok(!isPdfPath("attachments/a.pdf.png"));
  assert.ok(!isPdfPath(null));
});

test("a link to a PDF in attachments is its own block, and is written back exactly", () => {
  const src = "![Lecture 1](attachments/Lecture-1.pdf)";
  const { blocks } = splitBlocks(`before\n\n${src}\n\nafter\n`);
  assert.deepEqual(blocks.map((b) => b.kind), ["paragraph", "image", "paragraph"]);
  const node = readRichBlock("image", src);
  assert.deepEqual(node, { type: "pdfBlock", attrs: { alt: "Lecture 1", path: "attachments/Lecture-1.pdf" } });
  assert.equal(writeBlock(node), src);
  // A picture next to it is still a picture.
  assert.equal(readRichBlock("image", "![a](attachments/a.png)").type, "imageBlock");
});

test("a PDF link that is not a plain attachment link stays as it was", () => {
  for (const bad of ["![x](attachments/../secret.pdf)", "![x](https://example.local/a.pdf)", "![x](a.pdf)", "![x](attachments/sub/../a.pdf)", "![x](attachments/a.pdf \"title\")", "![x](attachments/a b.pdf)"]) {
    const { blocks } = splitBlocks(`${bad}\n`);
    assert.notEqual(blocks[0].kind === "image" && readRichBlock("image", bad) !== null, true, bad);
  }
  assert.equal(readImage("![x](attachments/a.pdf.exe)"), null);
});

test("a PDF keeps a width written after its name (since 0.5.6), and is written back byte for byte", () => {
  const node = readRichBlock("image", "![Notes|300](attachments/n.pdf)");
  assert.equal(node.type, "pdfBlock");
  assert.equal(node.attrs.alt, "Notes");
  assert.equal(node.attrs.width, 300);
  assert.equal(writeBlock(node), "![Notes|300](attachments/n.pdf)");
  assert.equal(writeBlock({ type: "pdfBlock", attrs: { alt: "a]b\nc", path: "attachments/n.pdf" } }), "![a b c](attachments/n.pdf)");
});

// ---------- 0.4.15: finding words in a PDF ----------
import { findInPages as findHits, TEXT_LIMITS as TEXT } from "../web/pdfrules.js";

test("findInPages finds every hit in reading order and ignores case", () => {
  const hits = findHits([["Hello world", "x"], ["say HELLO hello"]], "  hello ");
  assert.deepEqual(hits, [
    { page: 1, piece: 0, start: 0, end: 5 },
    { page: 2, piece: 0, start: 4, end: 9 },
    { page: 2, piece: 0, start: 10, end: 15 },
  ]);
});

test("findInPages finds a phrase that a PDF has cut into several pieces", () => {
  // From a real lecture slide: the look changes after "3", so " layers" is a piece of its own.
  const pages = [["Muscularis: 3", " layers", " mix food"]];
  assert.deepEqual(findHits(pages, "3 layers"), [
    { page: 1, piece: 0, start: 12, end: 13, parts: [{ piece: 0, start: 12, end: 13 }, { piece: 1, start: 0, end: 7 }] },
  ]);
  assert.equal(findHits(pages, "muscularis: 3 l").length, 1, "typing on does not lose the hit");
  assert.equal(findHits(pages, "layers mix").length, 1);
});

test("findInPages matches a space with no space, with a non-breaking space, and a word cut in two", () => {
  assert.equal(findHits([["layers", "mix"]], "layers mix").length, 1, "a line break gives pieces with no space between");
  assert.equal(findHits([["a\u00a0b"]], "a b").length, 1);
  const cut = findHits([["Mus", "cularis"]], "muscularis");
  assert.equal(cut.length, 1);
  assert.deepEqual(cut[0].parts, [{ piece: 0, start: 0, end: 3 }, { piece: 1, start: 0, end: 7 }]);
});

test("findInPages treats the letters of the query as letters, not as a pattern", () => {
  assert.deepEqual(findHits([["a (b) c", "x.y"]], "(b)"), [{ page: 1, piece: 0, start: 2, end: 5 }]);
  assert.equal(findHits([["xzy"]], "x.y").length, 0);
  assert.equal(findHits([["a+b"]], "a+b").length, 1);
});

test("findInPages gives nothing for an empty word and stops at the limit", () => {
  assert.deepEqual(findHits([["abc"]], "   "), []);
  assert.deepEqual(findHits([["abc"]], undefined), []);
  const many = [Array.from({ length: TEXT.hits + 50 }, () => "a")];
  assert.equal(findHits(many, "a").length, TEXT.hits);
});

// ---------- the time left of a long import ----------
import { roundEstimate, secondsLeft } from "../web/pdfrules.js";

test("the time left is worked out from the pages done, and not guessed from one page", () => {
  assert.equal(secondsLeft(0, 33, 5000), null);
  assert.equal(secondsLeft(1, 33, 9000), null, "the first page alone says too little");
  assert.equal(secondsLeft(2, 33, 6000), 93, "3 s a page, 31 pages to go");
  assert.equal(secondsLeft(33, 33, 99000), null, "nothing left");
  assert.equal(secondsLeft(5, 3, 1000), null, "more done than total is not an estimate");
  assert.equal(secondsLeft(2, 33, 0), null);
  assert.equal(secondsLeft(NaN, 10, 1000), null);
});

test("an estimate is rounded so it does not look more exact than it is", () => {
  assert.deepEqual(roundEstimate(1), { minutes: 0, seconds: 5 });
  assert.deepEqual(roundEstimate(42), { minutes: 0, seconds: 45 });
  assert.deepEqual(roundEstimate(59), { minutes: 1, seconds: 0 });
  assert.deepEqual(roundEstimate(93), { minutes: 2, seconds: 0 });
  assert.deepEqual(roundEstimate(600), { minutes: 10, seconds: 0 });
});

import { describeSize, estimatePagesBytes, longPdfNeedsAsking } from "../web/pdfrules.js";

test("long PDFs are asked about, never refused, and the space of their pictures is guessed and said in MB or GB", () => {
  // No page limit: a long PDF is only asked about, by pages or by the space of the pictures.
  assert.equal(PDF_LIMITS.importPages, undefined);
  assert.equal(longPdfNeedsAsking(100, 1_000_000), false);
  assert.equal(longPdfNeedsAsking(101, 1_000_000), true);
  assert.equal(longPdfNeedsAsking(40, 101 * 1024 * 1024), true);
  assert.equal(longPdfNeedsAsking(5000, 0), true);
  assert.equal(PDF_LIMITS.bytes, 64 * 1024 * 1024);
  // 400,000 base64 characters are 300,000 bytes; 200 pages of that are 60,000,000 bytes.
  assert.equal(estimatePagesBytes(400_000, 200), 60_000_000);
  assert.equal(estimatePagesBytes(-5, 10), 0);
  assert.equal(estimatePagesBytes("junk", 10), 0);
  assert.equal(describeSize(60_000_000), "57 MB");
  assert.equal(describeSize(10), "1 MB");
  assert.equal(describeSize(2 * 1024 ** 3), "2.0 GB");
  assert.equal(describeSize(undefined), "1 MB");
});

