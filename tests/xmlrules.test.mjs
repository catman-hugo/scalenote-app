import { test } from "node:test";
import assert from "node:assert/strict";
import { childNamed, childrenNamed, decodeEntities, parseXml, textOfNode, XML_LIMITS } from "../web/xmlrules.js";

test("elements, attributes, text, self closing tags and cdata are read", () => {
  const root = parseXml(`<?xml version="1.0"?><a x="1" y='two'><b>hi &amp; bye</b><c/><d><![CDATA[<raw> & text]]></d></a>`);
  assert.equal(root.name, "a");
  assert.deepEqual(root.attrs, { x: "1", y: "two" });
  assert.equal(textOfNode(childNamed(root, "b")), "hi & bye");
  assert.equal(childrenNamed(root, "c").length, 1);
  assert.equal(textOfNode(childNamed(root, "d")), "<raw> & text");
});

test("entities: the standard five, numbers and a few html names; others stay as written", () => {
  assert.equal(decodeEntities("&lt;&gt;&amp;&quot;&apos;"), "<>&\"'");
  assert.equal(decodeEntities("&#65;&#x42;"), "AB");
  assert.equal(decodeEntities("a&nbsp;b"), "a b");
  assert.equal(decodeEntities("&unknown; &#0; &#xD800; &#99999999;"), "&unknown; &#0; &#xD800; &#99999999;");
});

test("a doctype is skipped and its entities are never expanded", () => {
  const root = parseXml(`<?xml version="1.0"?><!DOCTYPE en-note [<!ENTITY boom "BOOM">]><en-note>&boom;</en-note>`);
  assert.equal(textOfNode(root), "&boom;");
});

test("comments are dropped and stray end tags ignored", () => {
  const root = parseXml("<a><!-- no --><b>x</b></zz></a>");
  assert.equal(textOfNode(root), "x");
});

test("html style end tags close the nearest open element", () => {
  const root = parseXml("<a><b><c>text</a>");
  assert.equal(textOfNode(root), "text");
});

test("bad input throws an error with a code and never hangs", () => {
  for (const text of ["", "no tags", "<a", "<a x=", '<a x="1', "<!-- open", "<![CDATA[ open", "<a><b"]) {
    assert.throws(() => parseXml(text), (error) => error.code === "xml_invalid" || text === "<a><b", text);
  }
});

test("depth and size are limited", () => {
  assert.throws(() => parseXml("<a>".repeat(XML_LIMITS.maxDepth + 5)), { code: "xml_invalid" });
  assert.throws(() => parseXml("<a>" + "<b/>".repeat(30) + "</a>", { maxDepth: 10, maxNodes: 20 }), { code: "xml_invalid" });
  const start = Date.now();
  parseXml("<a>" + "<b>x</b>".repeat(100000) + "</a>");
  assert.ok(Date.now() - start < 3000);
});
