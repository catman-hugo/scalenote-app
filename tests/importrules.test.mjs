import { test } from "node:test";
import assert from "node:assert/strict";
import { IMPORT_LIMITS, addPage, createNamer, describePlan, emptyPlan, fillPictures, pictureIds, pictureLink, safeName } from "../web/importrules.js";
import { runImport } from "../web/importrunner.js";
import { planCsv } from "../web/importcsv.js";

// A pretend vault that works like the real one: names are made unique, writes need the version.
function fakeBackend({ refuse = () => false, failOn = null } = {}) {
  const folders = new Set([""]);
  const notes = new Map();
  const files = [];
  const unique = (parent, name, taken) => {
    let n = 1;
    let path;
    do path = `${parent ? `${parent}/` : ""}${n === 1 ? name : `${name} ${n}`}`;
    while (taken(path) && ++n);
    return path;
  };
  return {
    folders, notes, files,
    createFolder: async (parent, name) => {
      const path = unique(parent, name, (p) => folders.has(p));
      folders.add(path);
      return path;
    },
    createNote: async (parent, title) => {
      if (failOn === title) throw Object.assign(new Error("x"), { code: "disk_full" });
      const path = `${unique(parent, title, (p) => notes.has(`${p}.md`))}.md`;
      notes.set(path, "");
      return path;
    },
    readNote: async (path) => ({ text: notes.get(path), version: `v:${notes.get(path).length}` }),
    writeNote: async (path, text, expected) => {
      assert.equal(expected, `v:${notes.get(path).length}`);
      notes.set(path, text);
    },
    saveAttachment: async (name, data) => {
      if (refuse(name)) throw Object.assign(new Error("no"), { code: "unsupported_type" });
      files.push({ name, data });
      return `attachments/${name}`;
    },
  };
}

test("names are made safe and never empty", () => {
  assert.equal(safeName("a/b:c*d"), "a b c d");
  assert.equal(safeName("  ..hidden  "), "hidden");
  assert.equal(safeName("[[x]] #y"), "x y");
  assert.equal(safeName(""), "Untitled");
  assert.equal(safeName(null, "Page"), "Page");
  assert.ok(safeName("x".repeat(500)).length <= IMPORT_LIMITS.maxTitle);
});

test("titles are unique inside a folder, ignoring case", () => {
  const name = createNamer();
  assert.equal(name("", "Plan"), "Plan");
  assert.equal(name("", "plan"), "plan 2");
  assert.equal(name("", "Plan"), "Plan 3");
  assert.equal(name("sub", "Plan"), "Plan");
});

test("picture links are found and filled", () => {
  const text = `a ${pictureLink(1, "cat")} b ${pictureLink(2)} ${pictureLink(1, "cat")}`;
  assert.deepEqual(pictureIds(text), [1, 2, 1]);
  assert.equal(fillPictures(text, (id) => (id === 1 ? "attachments/c.png" : null)), "a ![cat](attachments/c.png) b  ![cat](attachments/c.png)");
  assert.equal(fillPictures(pictureLink(5, "gone"), () => null), "*gone*");
});

test("the page limit marks the plan as cut and a long page is cut", () => {
  const plan = emptyPlan("x");
  for (let i = 0; i < IMPORT_LIMITS.maxPages; i++) assert.equal(addPage(plan, { title: `p${i}`, markdown: "x" }), true);
  assert.equal(addPage(plan, { title: "more", markdown: "x" }), false);
  assert.equal(plan.cut, true);
  const second = emptyPlan("x");
  addPage(second, { title: "long", markdown: "y".repeat(IMPORT_LIMITS.maxPageChars + 5) });
  assert.equal(second.pages[0].markdown.length, IMPORT_LIMITS.maxPageChars);
  assert.equal(second.skipped[0].reason, "page_cut");
  assert.deepEqual(describePlan(second), { pages: 1, pictures: 0, skipped: 1, cut: false });
});

test("a plan is carried out in a new folder, with sub folders, pictures and whole pages", async () => {
  const plan = emptyPlan("x");
  addPage(plan, { title: "Top", markdown: `# Top\n${pictureLink(1, "dog")}\n` , files: [{ id: 1, name: "dog.png", bytes: new Uint8Array([1, 2, 3]) }] });
  addPage(plan, { folder: "A/B", title: "Deep", markdown: "deep\n" });
  const backend = fakeBackend();
  backend.folders.add("Imported");
  const seen = [];
  const result = await runImport(plan, backend, { rootName: "Imported", progress: (d, t) => seen.push([d, t]) });
  assert.equal(result.root, "Imported 2");
  assert.equal(result.pages, 2);
  assert.equal(result.pictures, 1);
  assert.equal(backend.notes.get("Imported 2/Top.md"), "# Top\n\n![dog](attachments/dog.png)\n");
  assert.equal(backend.notes.get("Imported 2/A/B/Deep.md"), "deep\n");
  assert.deepEqual(seen, [[1, 2], [2, 2]]);
  assert.equal(result.failed, null);
  assert.equal(backend.files[0].data, btoa("\u0001\u0002\u0003"));
});

test("a picture the app refuses is left out and the page still comes", async () => {
  const plan = emptyPlan("x");
  addPage(plan, { title: "P", markdown: pictureLink(1, "odd"), files: [{ id: 1, name: "odd.bmp", bytes: new Uint8Array(1) }] });
  const backend = fakeBackend({ refuse: () => true });
  const result = await runImport(plan, backend, { rootName: "I" });
  assert.equal(backend.notes.get("I/P.md"), "*odd*");
  assert.deepEqual(result.skipped, [{ name: "odd.bmp", reason: "picture_refused" }]);
});

test("stopping keeps the pages already made and says so", async () => {
  const plan = emptyPlan("x");
  for (const t of ["a", "b", "c"]) addPage(plan, { title: t, markdown: t });
  const backend = fakeBackend();
  let calls = 0;
  const result = await runImport(plan, backend, { rootName: "I", stopped: () => ++calls > 2 });
  assert.equal(result.stopped, true);
  assert.equal(result.pages, 2);
  assert.equal(backend.notes.size, 2);
});

test("a backend error ends the import with a code and keeps what was made", async () => {
  const plan = emptyPlan("x");
  for (const t of ["a", "b", "c"]) addPage(plan, { title: t, markdown: t });
  const backend = fakeBackend({ failOn: "b" });
  const result = await runImport(plan, backend, { rootName: "I" });
  assert.equal(result.failed, "disk_full");
  assert.equal(result.pages, 1);
});

test("the csv importer makes one page per file and says what it left out", () => {
  const enc = new TextEncoder();
  const plan = planCsv([
    { name: "people.csv", bytes: enc.encode("name,age\nalice,30\n") },
    { name: "empty.csv", bytes: enc.encode("") },
    { name: "people.csv", bytes: enc.encode("a;b\n1;2\n") },
  ]);
  assert.deepEqual(plan.pages.map((p) => p.title), ["people", "people 2"]);
  assert.match(plan.pages[0].markdown, /^\| name \| age \|/);
  assert.deepEqual(plan.skipped, [{ name: "empty.csv", reason: "empty" }]);
});

test("pictures are put on lines of their own, except inside code, lists, quotes and tables", async () => {
  const { picturesOnOwnLines } = await import("../web/importrules.js");
  assert.equal(picturesOnOwnLines("See ![a](import-file:1) and ![b](import-file:2) now\n"), "See\n\n![a](import-file:1)\n\nand\n\n![b](import-file:2)\n\nnow\n");
  assert.equal(picturesOnOwnLines("text\n![a](import-file:1)\nmore\n"), "text\n\n![a](import-file:1)\n\nmore\n");
  assert.equal(picturesOnOwnLines("```\nx ![a](import-file:1) y\n```\n- item ![a](import-file:1)\n> quote ![a](import-file:1)\n"), "```\nx ![a](import-file:1) y\n```\n- item ![a](import-file:1)\n> quote ![a](import-file:1)\n");
  assert.equal(picturesOnOwnLines("plain\n"), "plain\n");
  assert.equal(picturesOnOwnLines("![a](import-file:1)\n"), "![a](import-file:1)\n");
});
