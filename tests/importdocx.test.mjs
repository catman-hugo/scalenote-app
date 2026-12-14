import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { docxToMarkdown, planDocx, readNumbering, readStyles } from "../web/importdocx.js";
import { readZip } from "../web/ziprules.js";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const doc = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`;
const run = (text, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (inner, props = "") => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${inner}</w:p>`;
const styles = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Kop1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Kop2"><w:name w:val="heading 2"/></w:style><w:style w:type="paragraph" w:styleId="Titel"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Outl"><w:name w:val="Custom"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style></w:styles>`;
const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/hyperlink" Target="https://example.local/page" TargetMode="External"/><Relationship Id="rId2" Type="x/hyperlink" Target="javascript:alert(1)" TargetMode="External"/><Relationship Id="rId3" Type="x/image" Target="media/image1.png"/><Relationship Id="rId4" Type="x/image" Target="media/chart.emf"/></Relationships>`;
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 5, 6, 7]);

function build(body, extra = {}) {
  const zip = zipSync({ "word/document.xml": strToU8(doc(body)), "word/styles.xml": strToU8(styles), "word/numbering.xml": strToU8(numbering), "word/_rels/document.xml.rels": strToU8(rels), "word/media/image1.png": png, "word/media/chart.emf": new Uint8Array(4), ...extra });
  return readZip(zip);
}
const convert = (body, report = () => {}) => docxToMarkdown(build(body), report);

test("styles: headings are found by their built in name, whatever the id says", () => {
  const levels = readStyles(styles);
  assert.equal(levels.get("Kop1"), 1);
  assert.equal(levels.get("Kop2"), 2);
  assert.equal(levels.get("Titel"), 1);
  assert.equal(levels.get("Outl"), 3);
});

test("numbering: bullets and numbered levels are told apart", () => {
  const map = readNumbering(numbering);
  assert.equal(map.get("1:0"), false);
  assert.equal(map.get("2:0"), true);
});

test("headings, paragraphs and empty paragraphs", () => {
  const out = convert(para(run("Big"), '<w:pStyle w:val="Kop1"/>') + para("") + para(run("text")) + para(run("Small"), '<w:pStyle w:val="Kop2"/>'));
  assert.equal(out.markdown, "# Big\n\ntext\n\n## Small\n");
});

test("bold, italic and strike, joined across runs and hugging the words", () => {
  const out = convert(para(run("one ", "<w:b/>") + run("two", "<w:b/>") + run(" plain ") + run("it", "<w:i/>") + run("x", '<w:strike/>') + run(" off ", '<w:b w:val="0"/>')));
  assert.equal(out.markdown, "**one two** plain *it*~~x~~ off\n");
});

test("links keep web and mail targets only", () => {
  const good = convert(para(`<w:hyperlink r:id="rId1">${run("site", "<w:b/>")}</w:hyperlink>`));
  assert.equal(good.markdown, "[**site**](https://example.local/page)\n");
  const bad = convert(para(`<w:hyperlink r:id="rId2">${run("bad")}</w:hyperlink>`));
  assert.equal(bad.markdown, "bad\n");
});

test("lists: bullets, numbers and nesting", () => {
  const item = (text, id, level) => para(run(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`);
  const out = convert(item("a", 1, 0) + item("b", 1, 1) + item("c", 1, 0) + para(run("break")) + item("x", 2, 0) + item("y", 2, 0));
  assert.equal(out.markdown, "- a\n   - b\n- c\n\nbreak\n\n1. x\n1. y\n");
});

test("tables become markdown tables with the first row as heading", () => {
  const cell = (t) => `<w:tc>${para(run(t))}</w:tc>`;
  const out = convert(`<w:tbl><w:tr>${cell("a")}${cell("b")}</w:tr><w:tr>${cell("1")}<w:tc>${para(run("x|y"))}${para(run("z"))}</w:tc></w:tr></w:tbl>`);
  assert.equal(out.markdown, "| a | b |\n| --- | --- |\n| 1 | x\\|y<br>z |\n");
});

test("pictures: a png is kept and linked, an unsupported type is reported and left out", () => {
  const seen = [];
  const drawing = (rid, alt) => `<w:r><w:drawing><wp:inline><wp:docPr id="1" name="p" descr="${alt}"/><a:graphic><a:graphicData><a:pic><a:blipFill><a:blip r:embed="${rid}"/></a:blipFill></a:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const out = convert(para(run("see ") + drawing("rId3", "a dot") + drawing("rId3", "again") + drawing("rId4", "")), (r, n) => seen.push([r, n]));
  assert.equal(out.markdown, "see ![a dot](import-file:1)![again](import-file:1)\n");
  assert.equal(out.files.length, 1);
  assert.deepEqual([...out.files[0].bytes], [...png]);
  assert.equal(out.files[0].name, "image1.png");
  assert.deepEqual(seen, [["picture_refused", "chart"]]);
});

test("text that looks like markdown stays text", () => {
  const out = convert(para(run("# not a heading *x* [y]")) + para(run("1. nor this")));
  assert.equal(out.markdown, "\\# not a heading \\*x\\* \\[y\\]\n\n\\1. nor this\n");
});

test("line breaks inside a paragraph", () => {
  const out = convert(para(run("a") + "<w:r><w:br/></w:r>" + run("b")));
  assert.equal(out.markdown, "a  \nb\n");
});

test("a zip without the main part is not a Word file", () => {
  assert.throws(() => docxToMarkdown(readZip(zipSync({ "x.txt": strToU8("hi") }))), { code: "not_docx" });
});

test("planDocx: one page per file named after the file, and bad files reported", () => {
  const good = zipSync({ "word/document.xml": strToU8(doc(para(run("hello")))) });
  const plan = planDocx([
    { name: "Report.docx", bytes: good },
    { name: "Report.docx", bytes: good },
    { name: "notes.docx", bytes: strToU8("not a zip") },
    { name: "empty.docx", bytes: zipSync({ "word/document.xml": strToU8(doc("")) }) },
  ]);
  assert.deepEqual(plan.pages.map((p) => p.title), ["Report", "Report 2"]);
  assert.deepEqual(plan.skipped, [{ name: "notes.docx", reason: "not_docx" }, { name: "empty.docx", reason: "empty" }]);
});

test("a big document is read quickly", () => {
  const start = Date.now();
  const out = convert(para(run("line ")).repeat(20000));
  assert.ok(out.markdown.length > 100000);
  assert.ok(Date.now() - start < 5000);
});
