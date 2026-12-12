import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { cleanSegment, planNotion, readExport, rewriteLinks, splitPath } from "../web/importnotion.js";

const ID1 = "1f3a9b2c4d5e6f708192a3b4c5d6e7f8";
const ID2 = "aa11bb22cc33dd44ee55ff6600778899";
const ID3 = "0123456789abcdef0123456789abcdef";
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
const zip = (entries) => zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));

test("notion ids are dropped from names", () => {
  assert.equal(cleanSegment(`Plan ${ID1}`), "Plan");
  assert.equal(cleanSegment("Plan"), "Plan");
  assert.equal(cleanSegment(`${ID1}`), ID1);
  assert.deepEqual(splitPath(`Top ${ID1}/Sub ${ID2}/Page ${ID3}.md`), { folder: "Top/Sub", stem: "Page" });
});

test("links between pages become wikilinks, pictures become picture links, web links stay", () => {
  const lookup = (path) => ({
    "Other Page.md": { kind: "page", title: "Other Page", link: "Other Page" },
    "Top/Deep.md": { kind: "page", title: "Deep", link: "Top/Deep" },
    "Top/pic.png": { kind: "picture", id: 4 },
    "Top/doc.pdf": { kind: "other", name: "doc.pdf" },
  })[path] || null;
  const seen = [];
  const text = "see [Other Page](Other%20Page.md) and [the deep one](Top/Deep.md#x) ![alt](Top/pic.png) [file](Top/doc.pdf) [web](https://example.local/a_(b)) [gone](Missing.md) `[code](Top/Deep.md)`";
  assert.equal(rewriteLinks(text, "", lookup, (r, n) => seen.push([r, n])), "see [[Other Page]] and [[Top/Deep|the deep one]] ![alt](import-file:4) file [web](https://example.local/a_(b)) gone `[code](Top/Deep.md)`");
  assert.deepEqual(seen, [["attachment_type", "doc.pdf"]]);
});

test("links are resolved against the folder of the page and cannot climb out", () => {
  const lookup = (path) => (path === "A/B.md" ? { kind: "page", title: "B", link: "A/B" } : null);
  assert.equal(rewriteLinks("[x](B.md) [y](../A/B.md) [z](../../A/B.md)", "A", lookup), "[[A/B|x]] [[A/B|y]] z");
});

test("a whole export: folders, titles, links, pictures, tables and the repeated title line", () => {
  const bytes = zip({
    [`Home ${ID1}.md`]: `# Home\n\nOpen [Sub page](Home%20${ID1}/Sub%20page%20${ID2}.md) and ![shot](Home%20${ID1}/shot.png)\n`,
    [`Home ${ID1}/Sub page ${ID2}.md`]: `# Sub page\n\nBack to [Home](../Home%20${ID1}.md)\n`,
    [`Home ${ID1}/shot.png`]: png,
    [`Tasks ${ID3}.csv`]: "Name,Done\nbuy,yes\n",
    [`Tasks ${ID3}_all.csv`]: "Name,Done\nbuy,yes\n",
    "random.exe": "ignored",
  });
  const plan = planNotion([{ name: "Export.zip", bytes }]);
  const byTitle = Object.fromEntries(plan.pages.map((p) => [`${p.folder}/${p.title}`, p]));
  assert.deepEqual(Object.keys(byTitle).sort(), ["Home/Sub page", "/Home", "/Tasks"].sort());
  assert.equal(byTitle["/Home"].markdown, "Open [[Home/Sub page]] and\n\n![shot](import-file:1)\n");
  assert.equal(byTitle["/Home"].files.length, 1);
  assert.equal(byTitle["/Home"].files[0].name, "shot.png");
  assert.deepEqual([...byTitle["/Home"].files[0].bytes], [...png]);
  assert.equal(byTitle["Home/Sub page"].markdown, "Back to [[Home]]\n");
  assert.equal(byTitle["/Tasks"].markdown, "| Name | Done |\n| --- | --- |\n| buy | yes |\n");
});

test("two pages with the same name in one folder get numbers and links go to the right one", () => {
  const bytes = zip({ [`A ${ID1}.md`]: "one\n", [`A ${ID2}.md`]: "two\n" });
  const plan = planNotion([{ name: "x.zip", bytes }]);
  assert.deepEqual(plan.pages.map((p) => p.title).sort(), ["A", "A 2"]);
});

test("a zip made of zips is opened", () => {
  const inner = zip({ [`Page ${ID1}.md`]: "inside\n" });
  const bytes = zip({ "Export-1-Part-1.zip": inner });
  const plan = planNotion([{ name: "Export.zip", bytes }]);
  assert.deepEqual(plan.pages.map((p) => p.title), ["Page"]);
  assert.equal(readExport(bytes).size, 1);
});

test("something that is not a zip is reported, not thrown", () => {
  const plan = planNotion([{ name: "x.zip", bytes: strToU8("nope") }]);
  assert.deepEqual(plan.skipped, [{ name: "x.zip", reason: "not_zip" }]);
});

test("names with slashes or climbing parts cannot make folders outside the import", () => {
  const bytes = zip({ "../evil.md": "x\n", "ok/../../evil2.md": "y\n", "fine.md": "z\n" });
  const plan = planNotion([{ name: "x.zip", bytes }]);
  assert.deepEqual(plan.pages.map((p) => p.title), ["fine"]);
});

test("a picture used on two pages is one stored picture (same key)", () => {
  const bytes = zip({ "a.md": "![x](p.png)\n", "b.md": "![y](p.png)\n", "p.png": png });
  const plan = planNotion([{ name: "x.zip", bytes }]);
  assert.equal(plan.pages[0].files[0].key, plan.pages[1].files[0].key);
});
