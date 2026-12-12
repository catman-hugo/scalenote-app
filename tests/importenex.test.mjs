import { test } from "node:test";
import assert from "node:assert/strict";
import { md5 } from "../web/md5.js";
import { enmlToMarkdown, escapeText } from "../web/enmlrules.js";
import { enexDate, noteChunks, planEnex, tagName } from "../web/importenex.js";

const enc = new TextEncoder();
const wrap = (inner) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note>${inner}</en-note>`;
const md = (inner, media = () => null, report = () => {}) => enmlToMarkdown(wrap(inner), media, report);

test("paragraphs, line breaks and empty lines", () => {
  assert.equal(md("<div>one</div><div><br/></div><div>two<br/>three</div>"), "one\n\ntwo  \nthree");
});

test("bold, italic, strike, code, links and span styles", () => {
  assert.equal(md('<div><b>b</b> <i>i</i> <strike>s</strike> <code>c</code> <a href="https://example.local/x">link</a></div>'), "**b** *i* ~~s~~ `c` [link](https://example.local/x)");
  assert.equal(md('<div><span style="font-weight: bold;">B</span><span style="font-style:italic">I</span></div>'), "**B***I*");
  assert.equal(md("<div><b> spaced </b>x</div>"), " **spaced** x".trim());
});

test("links that are not web or mail addresses keep only their words", () => {
  assert.equal(md('<div><a href="javascript:alert(1)">bad</a> <a href="evernote:///view/1">note</a></div>'), "bad note");
});

test("headings, rules, quotes and code blocks", () => {
  assert.equal(md("<h1>One</h1><h3>Three</h3><hr/><blockquote><div>quoted</div></blockquote><pre>a\n  b</pre>"), "# One\n\n### Three\n\n---\n\n> quoted\n\n```\na\n  b\n```");
});

test("lists, nested lists and numbered lists", () => {
  assert.equal(md("<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul><ol><li>x</li><li>y</li></ol>"), "- a\n- b\n  - c\n\n1. x\n2. y");
});

test("to do items become tasks, in a row as one list", () => {
  assert.equal(md('<div><en-todo checked="true"/>done</div><div><en-todo/>open</div><div>plain</div>'), "- [x] done\n- [ ] open\n\nplain");
});

test("tables become markdown tables", () => {
  assert.equal(md("<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>x|y</td></tr></tbody></table>"), "| a | b |\n| --- | --- |\n| 1 | x\\|y |");
});

test("text that looks like markdown is escaped so it stays text", () => {
  assert.equal(escapeText("a*b [c] `d` $5 <e> snake_case _x_"), "a\\*b \\[c\\] \\`d\\` \\$5 \\<e> snake_case \\_x\\_");
  assert.equal(md("<div># not a heading</div><div>- not a list</div><div>1. not numbered</div>"), "\\# not a heading\n\n\\- not a list\n\n\\1. not numbered");
});

test("entities, a doctype with entities and html names are read as text", () => {
  assert.equal(md("<div>a&nbsp;b &amp; c &lt;d&gt;</div>"), "a b & c \\<d>");
});

test("attached files: a picture becomes a picture link, other types are named and reported", () => {
  const seen = [];
  const media = (hash) => ({ aa: { id: 1, name: "cat.png", kind: "picture" }, bb: { id: 2, name: "paper.docx", kind: "other" } })[hash] || null;
  const out = md('<div><en-media hash="aa" type="image/png"/></div><div><en-media hash="bb" type="application/x"/></div><div><en-media hash="zz" type="image/png"/></div>', media, (r, n) => seen.push([r, n]));
  assert.equal(out, "![cat.png](import-file:1)\n\n*paper.docx*");
  assert.deepEqual(seen, [["attachment_type", "paper.docx"]]);
});

test("encrypted text is left out and reported", () => {
  const seen = [];
  assert.equal(md("<div>before</div><div><en-crypt>xyz</en-crypt></div>", () => null, (r) => seen.push(r)), "before");
  assert.deepEqual(seen, ["encrypted"]);
});

test("a broken note gives an empty text, not an error", () => {
  assert.equal(enmlToMarkdown("<en-note><div>open", () => null), "open");
  assert.equal(enmlToMarkdown("nothing", () => null), "");
});

test("dates and tags", () => {
  assert.equal(enexDate("20240512T093000Z"), "2024-05-12");
  assert.equal(enexDate("nonsense"), null);
  assert.equal(tagName(" My Tag! "), "My-Tag");
  assert.equal(tagName("a/b"), "a/b");
  assert.equal(tagName("##"), "");
});

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const enex = (notes) => `<?xml version="1.0" encoding="UTF-8"?><en-export export-date="20240601T000000Z" application="Evernote">${notes}</en-export>`;
const note = ({ title = "A note", body = "<div>hello</div>", tags = [], resources = "" }) =>
  `<note><title>${title}</title><created>20240512T093000Z</created>${tags.map((t) => `<tag>${t}</tag>`).join("")}<content><![CDATA[${wrap(body)}]]></content>${resources}</note>`;
const resource = (bytes, mime, fileName) => `<resource><data encoding="base64">${Buffer.from(bytes).toString("base64")}</data><mime>${mime}</mime><resource-attributes><file-name>${fileName}</file-name></resource-attributes></resource>`;

test("a notebook file becomes a folder of pages with the date, the tags and the pictures", async () => {
  const hash = md5(png);
  const text = enex(
    note({ title: "Trip", body: `<div>Day one</div><div><en-media hash="${hash}" type="image/png"/></div>`, tags: ["travel plans", "2024"], resources: resource(png, "image/png", "beach.png") }) +
      note({ title: "Trip", body: "<div>again</div>" }) +
      note({ title: "", body: "<div>no title</div>" }),
  );
  const plan = await planEnex([{ name: "Holidays.enex", bytes: enc.encode(text) }]);
  assert.deepEqual(plan.pages.map((p) => [p.folder, p.title]), [["Holidays", "Trip"], ["Holidays", "Trip 2"], ["Holidays", "Untitled"]]);
  const first = plan.pages[0];
  assert.equal(first.markdown, "---\ncreated: 2024-05-12\n---\n\nDay one\n\n![beach.png](import-file:1)\n\n#travel-plans #2024\n");
  assert.equal(first.files.length, 1);
  assert.deepEqual([...first.files[0].bytes], [...png]);
  assert.equal(first.files[0].name, "beach.png");
});

test("a file that is not an Evernote export is left out", async () => {
  const plan = await planEnex([{ name: "x.enex", bytes: enc.encode("hello") }]);
  assert.equal(plan.pages.length, 0);
  assert.deepEqual(plan.skipped, [{ name: "x.enex", reason: "not_enex" }]);
});

test("an unreadable note is skipped and the others still come", async () => {
  const text = enex(`<note><title>Bad<content>` + "</note>" + note({ title: "Good" }));
  const plan = await planEnex([{ name: "n.enex", bytes: enc.encode(text) }]);
  assert.ok(plan.pages.some((p) => p.title === "Good"));
});

test("note chunks are cut without a huge tree", () => {
  assert.equal([...noteChunks("<en-export><note>a</note><note>b</note></en-export>")].length, 2);
  assert.equal([...noteChunks("<note>open")].length, 0);
});

test("many notes are planned quickly", async () => {
  const text = enex(Array.from({ length: 2000 }, (_, i) => note({ title: `n${i}`, body: "<div>x</div>".repeat(20) })).join(""));
  const start = Date.now();
  const plan = await planEnex([{ name: "big.enex", bytes: enc.encode(text) }]);
  assert.equal(plan.pages.length, 2000);
  assert.ok(Date.now() - start < 5000);
});
