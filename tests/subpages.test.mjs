import assert from "node:assert/strict";
import test from "node:test";
import { buildTree } from "../web/sidebar.js";
import { movedPages, nestSubpages, parentPage, subpageFolder } from "../web/subpages.js";

const entry = (path) => ({ path, name: path.slice(path.lastIndexOf("/") + 1), kind: path.endsWith(".md") ? "note" : "folder" });
const entries = ["Bio", "Bio/Cells", "Bio/Cells/ATP.md", "Bio/Cells.md", "Inbox", "Inbox/a.md", "Bio.md", "Inbox.md", "Plain.md"].map(entry);

test("a folder beside a page of the same name is drawn inside the page, at every depth", () => {
  const tree = nestSubpages(buildTree(entries).children, ["Inbox"]);
  assert.deepEqual(tree.map((n) => n.path), ["Inbox", "Bio.md", "Inbox.md", "Plain.md"]);
  const bio = tree[1];
  assert.equal(bio.folder.path, "Bio");
  assert.deepEqual(bio.children.map((n) => n.path), ["Bio/Cells.md"]);
  assert.deepEqual(bio.children[0].children.map((n) => n.path), ["Bio/Cells/ATP.md"]);
});

test("the page above, the folder below, and what a rename means for the pages inside", () => {
  const paths = entries.filter((e) => e.kind === "note").map((e) => e.path);
  assert.equal(parentPage(paths, "Bio/Cells/ATP.md"), "Bio/Cells.md");
  assert.equal(parentPage(paths, "Bio.md"), null);
  assert.equal(parentPage(paths, "Inbox/a.md", ["Inbox"]), null);
  assert.equal(subpageFolder(entries, "Bio.md"), "Bio");
  assert.equal(subpageFolder(entries, "Plain.md"), null);
  assert.deepEqual(movedPages(paths, "Bio.md", "School/Life.md", "Bio").map((m) => m.newPath), ["School/Life.md", "School/Life/Cells/ATP.md", "School/Life/Cells.md"]);
});
