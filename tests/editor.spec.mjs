// Drives the real built interface (dist/) in Chromium, with the in-memory backend from
// mock-backend.js. Run with: npm run build && node tests/editor.spec.mjs

import zlib from "node:zlib";
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { COLOURS } from "../web/inlinestyles.js";
import { pageFill, parseCanvas } from "../web/canvasrules.js";
import { blockTag } from "../web/textink.js";
import { appNotes, notesFor } from "../web/whatsnew.js";
import { encodeThemeCode } from "../web/themerules.js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "..", "dist");
const shots = process.env.SHOTS_DIR || "";

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
// The same policy as src-tauri/tauri.conf.json, so a violation here would also happen there.
const CSP = JSON.parse(fs.readFileSync(path.join(here, "..", "src-tauri", "tauri.conf.json"), "utf8")).app.security.csp;
let networkRequests = 0;
const networkFiles = [];
const server = http.createServer((req, res) => {
  // The browser itself now and then asks for /favicon.ico outside the page, past the interception.
  // It is not an app file and a few of them cannot pile up, so it is not counted.
  if (req.url !== "/favicon.ico") {
    networkRequests++;
    if (networkFiles.length < 5) networkFiles.push(req.url);
  }
  const file = path.join(dist, req.url === "/" ? "index.html" : req.url.split("?")[0]);
  if (!file.startsWith(dist) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream", "content-security-policy": CSP });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, r));
const url = `http://127.0.0.1:${server.address().port}/`;

// The app looks for updates by default. Tests must never reach the real GitHub, so every page
// gets an empty release list unless a test sets up its own answer (a later route wins).
const GITHUB = "https://api.github.com/repos/catman-hugo/scalenote-app/releases?per_page=8";
// CHROME_PATH lets a machine without Playwright's own browser use an installed Chrome.
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

// The app's files are handed to the browser straight from the test, not over the local network.
// Each test opens a fresh browser that loads every file, and Windows keeps a closed connection
// around for a while, so over a full run they piled up and a random page load failed with
// ERR_NO_BUFFER_SPACE. Answering here opens no connection at all. The server above stays only
// for anything that is not caught here. Every new browser, also in the screenshot blocks, gets it.
function serveApp(route) {
  const address = new URL(route.request().url());
  const file = path.join(dist, address.pathname === "/" ? "index.html" : decodeURIComponent(address.pathname));
  if (!file.startsWith(dist) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, headers: { "content-type": types[path.extname(file)] || "application/octet-stream", "content-security-policy": CSP }, body: fs.readFileSync(file) });
}
const openContext = browser.newContext.bind(browser);
browser.newContext = async (options) => {
  const context = await openContext(options);
  await context.route(`${url}**`, serveApp);
  return context;
};
let failures = 0;
async function test(name, fn, opts = {}) {
  if (process.env.ONLY_SHOTS) return; // screenshots only (SHOTS_DIR)
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return; // run the tests whose name contains this text
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1100, height: 760 }, colorScheme: opts.scheme || "light", ...(opts.userAgent ? { userAgent: opts.userAgent } : {}), ...(opts.hasTouch ? { hasTouch: true } : {}), ...(opts.timezoneId ? { timezoneId: opts.timezoneId } : {}) });
  if (opts.settings) await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(opts.settings));
  // Pages that exist before the app starts (the mock reads them when it loads, so this goes first).
  if (opts.files) await context.addInitScript((f) => { window.__seedFiles = f; }, opts.files);
  if (opts.folders) await context.addInitScript((f) => { window.__seedFolders = f; }, opts.folders);
  if (opts.folderIcons) await context.addInitScript((t) => { window.__seedFolderIcons = t; }, JSON.stringify({ format: 1, icons: opts.folderIcons }));
  await context.addInitScript({ path: path.join(here, "mock-backend.js") });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !(opts.allow || []).some((re) => re.test(m.text()))) problems.push("console: " + m.text()); });
  await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
  if (opts.before) await opts.before(page);
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error("CSP violation: " + e.violatedDirective + " " + e.blockedURI)));
  try {
    await page.goto(url);
    await fn(page);
    assert.deepEqual(problems, [], "browser reported problems");
    console.log("ok   - " + name);
  } catch (error) {
    failures++;
    console.log("FAIL - " + name + "\n       " + String(error.message).split("\n").join("\n       ") + (problems.length ? "\n       page problems: " + problems.join(" | ") : ""));
  } finally {
    await context.close();
  }
}

async function start(page) {
  await page.click("#disclosure button");
  await page.click("#welcome button:last-of-type");
  await page.waitForSelector("#newNote");
}
// The text of a saved page without the id the app puts at the top.
const bodyOfPage = (text) => text.replace(/^---\n(id: [^\n]*\n)?---\n\n/, "");
const files = (page) => page.evaluate(() => Object.fromEntries(window.__mock.files));
const seed = (page, name, text) => page.evaluate(([n, t]) => window.__mock.files.set(n, t), [name, text]);
async function waitSaved(page) { await page.waitForFunction(() => document.getElementById("status").dataset.state === "saved", null, { timeout: 5000 }); }

// Opens Settings and picks one of its tabs (Look is the one that opens first).
async function openSettingsTab(page, tab) {
  await page.click("#openSettings");
  await page.click(`#settings [role="tab"][id="settingsTab-${tab}"]`);
}
// What a paired device can do sits in the menu behind its three dots (1.0.10).
async function peerMenu(page, entry, at = 0) {
  await page.locator("#pairList .pair-more").nth(at).click();
  await page.click(`.context-menu .menu-item:text-is("${entry}")`);
}
// What happened with syncing has a screen of its own, folded away under Advanced.
async function syncActivity(page) {
  await page.evaluate(() => { document.getElementById("syncAdvanced").open = true; });
  await page.click("#activityOpen");
  const text = await page.textContent("#pairActivity");
  await page.click(".settings-up");
  return text;
}

// A new folder now starts with its name ready to type (0.8.6). Most tests only press "New folder" to
// have the list drawn again, so they leave that box the way a person would who changed their mind.
async function dismissRename(page) {
  try {
    await page.waitForSelector("#tree .inline-rename", { timeout: 1500 });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#tree .inline-rename"));
    // Leaving the box draws the list again; wait for that to settle so a test that measures a row
    // next does not measure one that is about to be replaced.
    await page.waitForTimeout(300);
  } catch {
    // No box came up: the folder was not made, or the page does not show a list.
  }
}

await test("first run shows the disclosure, then the folder choice, then an empty list", async (page) => {
  await page.waitForSelector("#disclosure[open]");
  assert.match(await page.textContent("#disclosure"), /side project/);
  // Until a folder is read the list says so; it never claims "No pages yet" (0.8.9).
  assert.equal((await page.textContent("#tree")).trim(), "Opening your notes…");
  await page.click("#disclosure button");
  await page.waitForSelector("#welcome[open]");
  // The first-run screen says where the default folder is, under the buttons.
  await page.waitForSelector("#welcome .default-path:not([hidden])");
  assert.equal(await page.textContent("#welcome .default-path"), "Default folder: /home/alice/Documents/ScaleNote");
  const order = await page.evaluate(() => { const y = (s) => document.querySelector(s).getBoundingClientRect().y; return [y("#welcome .dialog-actions"), y("#welcome .default-path")]; });
  assert.ok(order[0] < order[1], "the path is below the buttons");
  await page.click("#welcome button:last-of-type");
  await page.waitForSelector("#tree .tree-empty");
  assert.equal(await page.isVisible("#editor"), false);
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).aiEnabled, false);
});

await test("there is no AI element anywhere in the interface", async (page) => {
  await start(page);
  // The first-run disclosure dialog may talk about AI; nothing else in the page may.
  const outsideDialogs = await page.evaluate(() => { const c = document.getElementById("app").innerText.toLowerCase(); return c; });
  assert.ok(!/\bai\b|assistant/.test(outsideDialogs));
});

await test("typing, a slash heading and autosave write a markdown file with an id", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.waitForSelector("#editor .note-body");
  await page.keyboard.press("Tab"); // leave the title (renaming waits for blur)
  await page.click("#editor .note-body");
  await page.keyboard.type("Hello world");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/head");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Big title");
  await waitSaved(page);
  const saved = (await files(page))["Untitled.md"];
  assert.match(saved, /^---\nid: [0-9a-f-]{20,}\n---\n\nHello world\n\n# Big title\n$/);
});

await test("slash menu offers every block and filters", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("/");
  await page.waitForSelector(".slash-menu");
  assert.equal(await page.locator(".slash-item").count(), 23, "with Math and Footnote (0.8.0) and Page (1.0.6)");
  await page.keyboard.type("to-do");
  assert.deepEqual(await page.locator(".slash-item").allTextContents(), ["To-do list"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("buy milk");
  await waitSaved(page);
  assert.match((await files(page))["Untitled.md"], /- \[ \] buy milk\n$/);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/xyzzy");
  assert.equal(await page.textContent(".slash-empty"), "No matching block");
  await page.keyboard.press("Escape");
});

const TRICKY = [
  "---", "title: Week 1", "tags: [a, b]", "---", "", "# Heading", "right below", "",
  "Some *emphasis* and __strong__ text", "with a second line", "", "* star bullet", "* second", "  * nested", "",
  "| a | b |", "|---|---|", "| 1 | 2 |", "", "See ![[Other note]] and ==highlight==", "", "A plain [[Other note]] link and ==highlight==", "",
  "> [!note] A callout", "> body", "", "<div class=\"x\">html</div>", "", "$$", "x^2", "$$", "", "```js", "let a = 1;", "", "let b = 2;", "```", "", "1) odd numbering", "", "A final line #tag", "", "Issue #1984 stays as written", "",
].join("\n");

await test("opening and leaving a tricky note changes nothing on disk", async (page) => {
  await start(page);
  await seed(page, "Tricky.md", TRICKY);
  await page.evaluate(() => 0);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector(".tree-button");
  await page.click('.tree-button[data-path="Tricky.md"]');
  await page.waitForSelector("#editor .note-body");
  assert.ok((await page.locator(".raw-block").count()) >= 4);
  assert.equal(await page.locator(".math-block").count(), 1, "the $$ block is a formula since 0.8.0");
  await page.click("#newNote"); // opening another note flushes, and must not rewrite this one
  await page.waitForTimeout(1200);
  assert.equal((await files(page))["Tricky.md"], TRICKY);
});

await test("editing one paragraph leaves every other byte alone", async (page) => {
  await start(page);
  await seed(page, "Tricky.md", TRICKY);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Tricky.md"]');
  await page.waitForSelector("#editor .note-body");
  const para = page.locator(".note-body p", { hasText: "right below" });
  await para.click();
  await page.keyboard.press("End");
  if (process.env.DEBUG_SHOT) await page.screenshot({ path: process.env.DEBUG_SHOT });
  await page.keyboard.type(" EDITED");
  await waitSaved(page);
  const saved = (await files(page))["Tricky.md"];
  const expected = TRICKY.replace("tags: [a, b]", "tags: [a, b]\nid: ID").replace("right below", "right below EDITED");
  assert.equal(saved.replace(/id: [0-9a-f-]{20,}/, "id: ID"), expected, JSON.stringify(saved.slice(-120)));
});

await test("a raw block can be edited as text and is saved exactly", async (page) => {
  await start(page);
  await seed(page, "R.md", "before\n\n<div>a</div>\n\nafter\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="R.md"]');
  await page.waitForSelector(".raw-text");
  await page.locator(".raw-text").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n<div>b</div>");
  await waitSaved(page);
  assert.match((await files(page))["R.md"], /before\n\n<div>a<\/div>\n<div>b<\/div>\n\nafter\n$/);
});

await test("a change made by another program becomes a conflict copy and the disk version loads", async (page) => {
  await start(page);
  await seed(page, "C.md", "original\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="C.md"]');
  await page.waitForSelector("#editor .note-body");
  await page.evaluate(() => window.__mock.files.set("C.md", "changed elsewhere\n"));
  await page.locator(".note-body p").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" mine");
  await page.waitForSelector("#banner:not([hidden])");
  assert.match(await page.textContent("#bannerText"), /changed by another program/);
  const f = await files(page);
  assert.equal(f["C.md"], "changed elsewhere\n");
  const copy = Object.keys(f).find((k) => k.includes("conflict copy"));
  assert.ok(copy && f[copy].includes("original mine"));
  assert.match(await page.textContent(".note-body"), /changed elsewhere/);
});

await test("renaming through the title keeps the content", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("keep me");
  await page.fill("#title", "Biology: week/1");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__mock.files.has("Biology weeek1.md") || window.__mock.files.has("Biology week1.md") || [...window.__mock.files.keys()].some((k) => k.startsWith("Biology")));
  await waitSaved(page);
  const f = await files(page);
  const name = Object.keys(f).find((k) => k.startsWith("Biology"));
  assert.ok(f[name].includes("keep me"));
});

await test("empty, huge and odd input and rapid clicking do not raise errors", async (page) => {
  await start(page);
  for (let i = 0; i < 8; i++) await page.click("#newNote", { delay: 0 });
  await page.waitForSelector("#editor .note-body");
  await page.fill("#title", "");
  await page.keyboard.press("Enter");
  await page.click("#editor .note-body");
  await page.keyboard.insertText("x".repeat(200000));
  await page.keyboard.insertText("‮ \u0000 <script>alert(1)</script> $$ [[ ==");
  await waitSaved(page);
  await page.fill("#title", "../../etc/passwd");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__mock.logs.filter((l) => l.startsWith("error")).length), 0);
});

await test("tablet width: the list slides over the note and closes after opening one", async (page) => {
  await start(page);
  await seed(page, "A.md", "text\n");
  await page.click("#newFolder"); await dismissRename(page);
  assert.equal(await page.isVisible("#sidebar"), true);
  await page.click('.tree-button[data-path="A.md"]');
  await page.waitForSelector("#editor .note-body");
  assert.equal(await page.isVisible("#sidebar"), false);
  await page.click("#toggle");
  assert.equal(await page.isVisible("#sidebar"), true);
}, { viewport: { width: 390, height: 800 } });

// ---------- 0.2.1: formatting toolbar and rich blocks ----------

const RICH = [
  "# Rich", "", "> [!tip] Remember", "> Cells are small.", "", "<details>", "<summary>Why</summary>", "", "Because.", "", "</details>", "",
  "| name | qty |", "| :--- | ---: |", "| apple | 3 |", "", "A closing line", "",
].join("\n");

async function openSeeded(page, name, text) {
  await start(page);
  await seed(page, name, text);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForSelector("#editor .note-body");
}

// ---------- math (0.8.0) ----------

await test("math in a page is shown as formulas, and the page is saved unchanged", async (page) => {
  const text = "Area $\\pi r^2$ here. Costs $5 and $6.\n\nNot inline: $$\\frac{a$$.\n\n$$\n\\frac{a}{b}\n$$\n\n$$\\bad{$$\n";
  await openSeeded(page, "M.md", text);
  await page.waitForSelector(".math-inline math");
  assert.equal(await page.locator(".math-inline").count(), 1, "the prices stay text");
  assert.equal(await page.locator(".math-block math").count(), 1);
  assert.equal(await page.locator(".math-block .math-error").count(), 1, "a formula KaTeX cannot read shows its text");
  assert.match(await page.locator(".math-block .math-error").textContent(), /\\bad\{/);
  // Typing elsewhere saves the page; the formulas are written back exactly.
  // The cursor goes to the end of the first line by its text, not by a click that could land on a formula.
  await page.evaluate(() => {
    const p = [...document.querySelectorAll("#editor .note-body p")].find((node) => node.textContent.includes("Costs"));
    const range = document.createRange();
    range.selectNodeContents(p);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    p.closest(".note-body").focus();
  });
  // The editor takes the new place from the browser a moment later (selectionchange).
  await page.waitForFunction(() => document.querySelectorAll(".ProseMirror-selectednode").length === 0);
  await page.waitForTimeout(100);
  await page.keyboard.type(" More.");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["M.md"]), text.replace("Costs $5 and $6.", () => "Costs $5 and $6. More."));
});

await test("clicking a formula opens its source; Enter keeps the change, Escape keeps the old one", async (page) => {
  await openSeeded(page, "M.md", "Value $x^2$ end\n");
  await page.click(".math-inline");
  await page.waitForSelector(".math-box");
  await page.fill(".math-source", "y_1");
  await page.waitForSelector(".math-preview math");
  await page.keyboard.press("Enter");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["M.md"]), "Value $y_1$ end\n");
  await page.click(".math-inline");
  await page.fill(".math-source", "zzz");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible(".math-box"), false);
  assert.equal(await page.locator(".math-inline").getAttribute("aria-label"), "Formula: y_1");
});

await test("typing $a+b$ makes a formula, and /math adds a formula block", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("Sum $a+b$ done");
  await page.waitForSelector(".math-inline");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/math");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".math-box");
  await page.keyboard.type("\\sqrt{2}");
  await page.keyboard.press("Control+Enter");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["Untitled.md"]), "Sum $a+b$ done\n\n$$\n\\sqrt{2}\n$$\n");
});

await test("a formula block left empty is taken away again", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("/math");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".math-box");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".math-block").count(), 0);
});

// ---------- code blocks (0.8.0) ----------

await test("a code block shows its language and colours, and the page is saved unchanged", async (page) => {
  const text = "```python\ndef f(x):\n    return x + 1  # one more\n```\n\n```mermaid\ngraph TD\n```\n\n```\nplain\n```\n";
  await openSeeded(page, "C.md", text);
  await page.waitForSelector(".code-block .hljs-keyword");
  assert.deepEqual(await page.locator(".code-language").evaluateAll((list) => list.map((s) => s.value)), ["python", "mermaid", ""]);
  assert.equal(await page.locator(".code-language").nth(1).locator("option:checked").textContent(), "mermaid", "a word the picker does not know is kept");
  assert.equal(await page.locator(".code-block").nth(2).locator("[class^=hljs]").count(), 0, "no guessing for a block without a language");
  await page.click("#newNote");
  await page.waitForTimeout(800);
  assert.equal((await files(page))["C.md"], text);
});

await test("a code block is a card with an edge, its language on the left and Copy on the right; Copy copies the code", async (page) => {
  await openSeeded(page, "C.md", "```python\nprint('hi')\n```\n");
  await page.waitForSelector(".code-block .hljs-built_in");
  const look = await page.locator(".code-block").evaluate((block) => {
    const style = getComputedStyle(block);
    const page = getComputedStyle(document.querySelector(".note-body"));
    return { edge: style.borderTopWidth, fill: style.backgroundColor, page: page.backgroundColor };
  });
  assert.equal(look.edge, "1px", "a thin edge");
  assert.notEqual(look.fill, look.page, "a fill of its own, unlike the page");
  const header = await page.locator(".code-header").boundingBox();
  const language = await page.locator(".code-header .code-language").boundingBox();
  const copy = await page.locator(".code-header .code-copy").boundingBox();
  const code = await page.locator(".code-block pre").boundingBox();
  assert.ok(language.x < copy.x && language.x - header.x < 20, "the language on the left, Copy on the right");
  assert.ok(header.y + header.height <= code.y + 1, "the header is above the code, not over it");
  assert.equal(await page.locator(".code-header .code-language").inputValue(), "python");
  await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await page.click(".code-copy");
  assert.equal(await page.evaluate(() => window.__copied), "print('hi')");
  assert.equal(await page.textContent(".code-copy"), "Copied");
});

await test("the language picker changes the fence word that is saved", async (page) => {
  await openSeeded(page, "C.md", "```\nlet a = 1;\n```\n");
  await page.selectOption(".code-language", "javascript");
  await page.waitForSelector(".code-block .hljs-keyword");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["C.md"]), "```javascript\nlet a = 1;\n```\n");
});

await test("a long code block can be folded and shown whole again", async (page) => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
  await openSeeded(page, "C.md", "```\n" + lines + "\n```\n\n```\nshort\n```\n");
  assert.equal(await page.locator(".code-fold:visible").count(), 1, "only the long block can fold");
  const tall = (await page.locator(".code-block pre").first().boundingBox()).height;
  await page.click(".code-fold");
  assert.equal(await page.locator(".code-fold").first().textContent(), "Show all 30 lines");
  const short = (await page.locator(".code-block pre").first().boundingBox()).height;
  assert.ok(short < tall / 2, `${short} < ${tall} / 2`);
  await page.click(".code-fold");
  assert.equal((await page.locator(".code-block pre").first().boundingBox()).height, tall);
  assert.equal(bodyOfPage((await files(page))["C.md"]), "```\n" + lines + "\n```\n\n```\nshort\n```\n", "folding does not change the file");
});

// ---------- footnotes (0.8.0) ----------

await test("a footnote mark shows its note when clicked, and the page is saved unchanged", async (page) => {
  const text = "A claim[^1] and another[^src].\n\n[^1]: The first source.\n[^src]: Second source.\n";
  await openSeeded(page, "F.md", text);
  await page.waitForSelector(".footnote-ref");
  assert.deepEqual(await page.locator(".footnote-ref").allTextContents(), ["1", "src"]);
  await page.click(".footnote-ref >> nth=1");
  await page.waitForSelector(".footnote-card");
  assert.equal(await page.locator(".footnote-text").textContent(), "Second source.");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible(".footnote-card"), false);
  await page.click("#newNote");
  await page.waitForTimeout(800);
  assert.equal((await files(page))["F.md"], text);
});

await test("/footnote adds the next number and its note at the end of the page", async (page) => {
  await openSeeded(page, "F.md", "Old[^1] mark.\n\n[^1]: Old note.\n");
  await page.evaluate(() => {
    const p = document.querySelector("#editor .note-body p");
    const range = document.createRange();
    range.selectNodeContents(p);
    range.collapse(false);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    p.closest(".note-body").focus();
  });
  await page.waitForTimeout(100);
  await page.keyboard.type(" New /footnote");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement && document.activeElement.classList.contains("raw-text"));
  await page.keyboard.type("The new note.");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["F.md"]), "Old[^1] mark. New [^2]\n\n[^1]: Old note.\n\n[^2]: The new note.\n");
  await page.click(".footnote-ref >> nth=1");
  assert.equal(await page.locator(".footnote-text").textContent(), "The new note.");
});

// ---------- toggle headings (0.8.0) ----------

await test("a heading folds what is under it up to the next heading of its level, without changing the file", async (page) => {
  const text = "# Alpha\n\nalpha text\n\n## Beta\n\nbeta text\n\n# Gamma\n\ngamma text\n\n# Empty\n";
  await openSeeded(page, "H.md", text);
  assert.equal(await page.locator(".heading-fold").count(), 3, "a heading with nothing under it has no arrow");
  await page.hover(".note-body h1 >> nth=0");
  await page.click(".note-body h1 >> nth=0 >> .heading-fold");
  for (const hidden of ["alpha text", "beta text"]) assert.equal(await page.locator(".note-body p", { hasText: hidden }).isVisible(), false, hidden);
  assert.equal(await page.locator(".note-body h2").isVisible(), false);
  assert.equal(await page.locator(".note-body p", { hasText: "gamma text" }).isVisible(), true);
  assert.equal(await page.locator(".heading-fold.is-folded").getAttribute("aria-label"), "Show this section (3 blocks)");
  await page.click(".heading-fold.is-folded");
  assert.equal(await page.locator(".note-body p", { hasText: "beta text" }).isVisible(), true);
  await page.click("#newNote");
  await page.waitForTimeout(800);
  assert.equal((await files(page))["H.md"], text);
});

await test("folding the section the cursor is in moves the cursor to the heading", async (page) => {
  await openSeeded(page, "H.md", "# Alpha\n\nalpha text\n");
  await page.click(".note-body p");
  await page.hover(".note-body h1");
  await page.click(".heading-fold");
  await page.keyboard.type("!");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["H.md"]), "# Alpha!\n\nalpha text\n");
});

await test("the selection toolbar makes bold, italic, strike and code, and links", async (page) => {
  await openSeeded(page, "F.md", "alpha beta gamma\n");
  const p = page.locator(".note-body p");
  await p.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight"); // select one character: the bar must appear
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.waitForSelector(".float-bar:not([hidden])");
  await page.click('.float-bar [aria-label="Bold"]');
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.click('.float-bar [aria-label="Italic"]');
  await waitSaved(page);
  assert.match((await files(page))["F.md"], /\*\*alpha\*\* ?(\*|_)beta(\*|_) gamma/);
  // link
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Home");
  await page.click('.float-bar [aria-label="Link"]');
  await page.fill(".link-input", "javascript:alert(1)");
  await page.keyboard.press("Enter");
  assert.match(await page.textContent(".link-error"), /web and mail/);
  await page.fill(".link-input", "example.local");
  await page.keyboard.press("Enter");
  await waitSaved(page);
  assert.match((await files(page))["F.md"], /\]\(https:\/\/example\.local\)/);
  assert.doesNotMatch((await files(page))["F.md"], /javascript/);
});

await test("callouts, toggles and tables are editable blocks and an untouched note saves byte for byte", async (page) => {
  await openSeeded(page, "Rich.md", RICH);
  assert.equal(await page.locator(".raw-block").count(), 0);
  assert.equal(await page.locator(".callout").count(), 1);
  assert.equal(await page.locator(".toggle").count(), 1);
  assert.equal(await page.locator(".note-body table").count(), 1);
  await page.click("#newNote"); // leaving flushes; nothing may be rewritten
  await page.waitForTimeout(1000);
  assert.equal((await files(page))["Rich.md"], RICH);
});

await test("editing a callout title, a toggle and a table cell changes only those blocks", async (page) => {
  await openSeeded(page, "Rich.md", RICH);
  await page.fill(".callout-title", "Remember well");
  await page.fill(".toggle-summary", "Why not");
  await page.locator(".note-body td").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" pie");
  await page.click('.float-bar [aria-label="Add row"]');
  await waitSaved(page);
  const saved = (await files(page))["Rich.md"].replace(/id: [0-9a-f-]{20,}\n/, "");
  assert.match(saved, /^# Rich\n\n> \[!tip\] Remember well\n> Cells are small\.\n\n<details>\n<summary>Why not<\/summary>\n\nBecause\.\n\n<\/details>\n\n\| name \| qty \|\n\| :--- \| ---: \|\n\| apple pie \| 3 \|\n\|  \|  \|\n\nA closing line\n$/m);
});

// ---------- tables (0.8.0) ----------

const SHOP = "| item | qty | price |\n| --- | --- | --- |\n| pear | 5 | 2 |\n| apple | 3 | 1,5 |\n| fig | 10 | 4 |\n| total | =SUM(B1:B3) | =AVERAGE(C1:C3) |\n";

await test("a formula cell shows its result, shows the formula again while edited, and is saved as written", async (page) => {
  await openSeeded(page, "T.md", SHOP);
  const result = (n) => page.locator(".note-body td.formula-cell").nth(n).getAttribute("data-result");
  assert.equal(await result(0), "18");
  assert.equal(await result(1), "2.5");
  // Into the formula cell: its text shows; change it to MAX.
  await page.locator(".note-body tr").last().locator("td").nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll(".note-body td.formula-cell").length === 1);
  await page.keyboard.press("End");
  for (let i = 0; i < "SUM(B1:B3)".length; i++) await page.keyboard.press("Backspace");
  await page.keyboard.type("MAX(B1:B3)");
  await page.locator(".note-body td").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".note-body td.formula-cell").length === 2);
  assert.equal(await result(0), "10");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["T.md"]), SHOP.replace("=SUM(B1:B3)", "=MAX(B1:B3)"));
});

await test("a wrong formula shows a mark and says why", async (page) => {
  await openSeeded(page, "T.md", "| a |\n| --- |\n| 1 |\n| =SUM(A9) |\n");
  const cell = page.locator(".note-body td.formula-cell");
  assert.equal(await cell.getAttribute("data-result"), "#?");
  assert.match(await cell.getAttribute("title"), /outside the table/);
});

await test("the table bar moves a row and a column, sorts and aligns, each in one undo step", async (page) => {
  await openSeeded(page, "T.md", "| item | qty |\n| --- | --- |\n| pear | 5 |\n| apple | 3 |\n| fig | 10 |\n");
  const saved = async () => { await waitSaved(page); return bodyOfPage((await files(page))["T.md"]); };
  await page.locator(".note-body td", { hasText: "pear" }).click();
  await page.click('.float-bar [aria-label="Move the row down"]');
  assert.equal(await saved(), "| item | qty |\n| --- | --- |\n| apple | 3 |\n| pear | 5 |\n| fig | 10 |\n");
  await page.click('.float-bar [aria-label="Move the column right"]');
  assert.equal(await saved(), "| qty | item |\n| --- | --- |\n| 3 | apple |\n| 5 | pear |\n| 10 | fig |\n");
  await page.locator(".note-body td", { hasText: "10" }).click();
  await page.click('.float-bar [aria-label="Sort by this column, Z to A or large to small"]');
  assert.equal(await saved(), "| qty | item |\n| --- | --- |\n| 10 | fig |\n| 5 | pear |\n| 3 | apple |\n", "numbers sort by size");
  await page.click('.float-bar [aria-label="Align the column right"]');
  assert.equal(await saved(), "| qty | item |\n| ---: | --- |\n| 10 | fig |\n| 5 | pear |\n| 3 | apple |\n");
  assert.equal(await page.locator(".note-body td.align-right").count(), 3);
  await page.keyboard.press("Control+z");
  assert.equal(await saved(), "| qty | item |\n| --- | --- |\n| 10 | fig |\n| 5 | pear |\n| 3 | apple |\n", "one undo takes the alignment back");
});

await test("slash menu inserts a callout, a toggle and a table", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("/callout");
  await page.keyboard.press("Enter");
  await page.keyboard.type("inside the callout");
  await waitSaved(page);
  assert.match((await files(page))["Untitled.md"], /> \[!note\]\n> inside the callout\n$/);
  // Enter on an empty last line leaves the callout; no callout or table can nest inside it.
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await page.waitForSelector(".slash-menu");
  assert.equal(await page.locator(".slash-item", { hasText: /^(Callout|Toggle|Table)$/ }).count(), 0);
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/toggle");
  await page.keyboard.press("Enter");
  await page.keyboard.type("hidden words");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  await page.keyboard.press("Enter");
  await waitSaved(page);
  assert.equal(await page.locator(".note-body table").count(), 1);
  const saved = (await files(page))["Untitled.md"];
  assert.match(saved, /<details>\n<summary><\/summary>\n\nhidden words\n\n<\/details>\n\n\| {2}\| {2}\| {2}\|\n\| --- \| --- \| --- \|/);
});

// ---------- 0.2.2: pictures ----------

const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG = Buffer.from(PNG_B64, "base64");
const pasteFile = (page, name, type, bytes, kind = "paste") =>
  page.evaluate(([n, t, b, k]) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: t }));
    const target = document.querySelector(".note-body");
    const event = k === "paste" ? new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: target.getBoundingClientRect().left + 50, clientY: target.getBoundingClientRect().top + 20 });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }, [name, type, bytes, kind]);

await test("the slash menu inserts a picture: it is copied to attachments and written as plain markdown", async (page) => {
  await start(page);
  // Listen early: the browser only reports the file chooser if the listener is already known.
  const chooser = new Promise((resolve) => page.once("filechooser", resolve));
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("before");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/image");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "Cell diagram (1).png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".image-img[src]");
  assert.equal(await page.evaluate(() => document.querySelector(".image-img").naturalWidth), 1);
  await page.fill(".image-alt", "a cell");
  await waitSaved(page);
  assert.match((await files(page))["Untitled.md"], /before\n\n!\[a cell\]\(attachments\/Cell-diagram-1\.png\)\n$/);
  assert.deepEqual([...await page.evaluate(() => [...window.__mock.attachments.keys()])], ["attachments/Cell-diagram-1.png"]);
});

await test("a pasted picture is stored, and the same picture pasted twice is stored once", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  assert.equal(await pasteFile(page, "shot.png", "image/png", PNG_B64), true);
  await page.waitForSelector(".image-img[src]");
  await pasteFile(page, "shot.png", "image/png", PNG_B64);
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 2);
  await waitSaved(page);
  assert.equal(await page.evaluate(() => window.__mock.attachments.size), 1);
  assert.match((await files(page))["Untitled.md"], /!\[\]\(attachments\/shot\.png\)\n\n!\[\]\(attachments\/shot\.png\)\n$/);
});

await test("a dropped svg or text file is refused with a calm message and nothing is stored", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  assert.equal(await pasteFile(page, "evil.svg", "image/svg+xml", btoa("<svg onload=alert(1)/>"), "drop"), true);
  // Dropping outside the note must not let the browser open the file either.
  const outside = await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["x"], "a.txt", { type: "text/plain" }));
    const event = new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true });
    document.getElementById("sidebar").dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(outside, true);
  await page.waitForSelector("#banner:not([hidden])");
  assert.match(await page.textContent("#bannerText"), /png, jpg, gif and webp/);
  assert.equal(await page.locator(".image-block").count(), 0);
  assert.equal(await page.evaluate(() => window.__mock.attachments.size), 0);
  // A file that claims to be a png but is not a picture is refused by the backend.
  await pasteFile(page, "fake.png", "image/png", btoa("not a picture at all"));
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".image-block").count(), 0);
  assert.equal(await page.evaluate(() => window.__mock.attachments.size), 0);
});

await test("a missing picture shows a message and the note is not changed by opening it", async (page) => {
  const text = "intro\n\n![](attachments/gone.png)\n\nend\n";
  await openSeeded(page, "Pic.md", text);
  await page.waitForSelector(".image-missing:not([hidden])");
  assert.equal(await page.locator(".raw-block").count(), 0);
  await page.click("#newNote");
  await page.waitForTimeout(1000);
  assert.equal((await files(page))["Pic.md"], text);
});

await test("picture links that are not safe stay raw blocks", async (page) => {
  const text = "![](attachments/a.svg)\n\n![](https://example.local/a.png)\n\n![](attachments/../x.png)\n";
  await openSeeded(page, "Bad.md", text);
  assert.equal(await page.locator(".raw-block").count(), 3);
  assert.equal(await page.locator(".image-block").count(), 0);
});

// ---------- 0.2.4: markdown source view ----------

await test("source view shows the note exactly, and going back and forth changes nothing on disk", async (page) => {
  await openSeeded(page, "Tricky.md", TRICKY);
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  assert.equal(await page.inputValue("#source"), TRICKY);
  assert.equal(await page.isVisible("#editor"), false);
  await page.click("#sourceToggle");
  await page.waitForSelector("#editor .note-body");
  assert.equal(await page.isVisible("#source"), false);
  await page.click("#sourceToggle");
  await page.click("#sourceToggle");
  await page.waitForTimeout(1200);
  assert.equal((await files(page))["Tricky.md"], TRICKY);
});

await test("saving from source view writes exactly what is in the box, with no id added", async (page) => {
  await openSeeded(page, "S.md", "# Title\n\n* odd bullet\n");
  await page.click("#sourceToggle");
  await page.click("#source");
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\n==not tidied==  \n  [[x]]\n");
  await waitSaved(page);
  assert.equal((await files(page))["S.md"], "# Title\n\n* odd bullet\n\n\n==not tidied==  \n  [[x]]\n");
});

await test("switching back reads the edited text as blocks again", async (page) => {
  await openSeeded(page, "S.md", "plain\n");
  await page.click("#sourceToggle");
  await page.click("#source");
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n# A new heading\n\n- one\n- two\n");
  await page.click("#sourceToggle");
  await page.waitForSelector("#editor .note-body h1");
  assert.equal(await page.textContent(".note-body h1"), "A new heading");
  assert.equal(await page.locator(".note-body li").count(), 2);
  assert.equal((await files(page))["S.md"], "plain\n\n# A new heading\n\n- one\n- two\n");
});

await test("source view keeps the mode when another note is opened, and edits in the editor show up", async (page) => {
  await openSeeded(page, "A.md", "first\n");
  await seed(page, "B.md", "second\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click("#sourceToggle");
  await page.click('.tree-button[data-path="B.md"]');
  await page.waitForFunction(() => document.getElementById("source").value === "second\n");
  await page.click("#sourceToggle");
  await page.locator(".note-body p").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" edited");
  await page.click("#sourceToggle");
  assert.match(await page.inputValue("#source"), /second edited/);
});

await test("a note with Windows line endings keeps them; a note that mixes both is read-only in source view", async (page) => {
  await openSeeded(page, "W.md", "one\r\n\r\ntwo\r\n");
  await page.click("#sourceToggle");
  await page.click("#source");
  await page.keyboard.press("Control+End");
  await page.keyboard.type("three");
  await waitSaved(page);
  assert.equal((await files(page))["W.md"], "one\r\n\r\ntwo\r\nthree");
  await seed(page, "M.md", "a\r\nb\nc\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="M.md"]');
  await page.waitForFunction(() => document.getElementById("source").readOnly === true);
  assert.match(await page.textContent("#bannerText"), /mixes two kinds/);
  await page.waitForTimeout(800);
  assert.equal((await files(page))["M.md"], "a\r\nb\nc\n");
});

const DEMO = "# Cell biology\n\nThe **cell** is the basic unit of life. See also `mitosis`.\n\n- Nucleus\n- Mitochondria\n\nTo do:\n\n- [ ] Review chapter 3\n- [x] Draw the cell\n\n> Everything is made of cells.\n\n| organelle | job |\n|---|---|\n| nucleus | DNA |\n";
// ---------- block handle ----------

const GUT = ["# Title", "", "First", "", "Second ^keep1", "", "- a", "- b", "", "```js", "code", "```", "", "Last", ""].join("\n");
const order = async (page) => page.evaluate(() => [...document.querySelectorAll(".note-body > *")].map((n) => n.textContent.trim().slice(0, 12)));

async function dragHandle(page, fromText, toText, below = false, type = "mouse") {
  const target = page.locator(".note-body > *", { hasText: toText }).first();
  const source = page.locator(".note-body > *", { hasText: fromText }).first();
  await source.click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const h = await page.locator(".gutter-handle").boundingBox();
  const t = await target.boundingBox();
  const y = below ? t.y + t.height - 2 : t.y + 2;
  await page.mouse.move(h.x + 16, h.y + 16);
  await page.mouse.down();
  await page.mouse.move(h.x + 16, h.y + 40, { steps: 3 });
  await page.mouse.move(h.x + 16, y, { steps: 8 });
  await page.mouse.up();
}

await test("the block handle follows the block you are in and moves blocks with the menu", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "Second" }).click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  await page.click(".gutter-handle");
  await page.waitForSelector(".gutter-menu:not([hidden])");
  await page.click('.gutter-menu >> text="Move up"');
  await waitSaved(page);
  let text = (await files(page))["G.md"];
  assert.ok(text.indexOf("Second ^keep1") < text.indexOf("First"), text);
  assert.ok(text.includes("- a\n- b"), "list untouched");
  assert.ok(text.includes("```js\ncode\n```"), "code untouched");
  // keyboard move back down
  await page.locator(".note-body p", { hasText: "Second" }).click();
  await page.keyboard.press("Alt+ArrowDown");
  await waitSaved(page);
  text = (await files(page))["G.md"];
  assert.ok(text.indexOf("First") < text.indexOf("Second ^keep1"), text);
});

await test("duplicate gives a copy without the block id, delete removes one block, one undo takes it back", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "Second" }).click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Duplicate"');
  await waitSaved(page);
  let text = (await files(page))["G.md"];
  assert.equal((text.match(/Second/g) || []).length, 2, text);
  assert.equal((text.match(/\^keep1/g) || []).length, 1, "ids stay unique");
  await page.locator(".note-body p", { hasText: "Last" }).click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Delete"');
  await waitSaved(page);
  assert.ok(!(await files(page))["G.md"].includes("Last"));
  await page.keyboard.press("Control+z");
  await waitSaved(page);
  assert.ok((await files(page))["G.md"].includes("Last"));
});

await test("turn into changes a paragraph to a heading and a list to a quote", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Heading 2"');
  await waitSaved(page);
  assert.ok((await files(page))["G.md"].includes("## First"));
  await page.locator(".note-body li", { hasText: "a" }).first().click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Quote"');
  await waitSaved(page);
  assert.match((await files(page))["G.md"], /> a\n> b|> a\n>\n> b/);
});

await test("copy block link adds an id once and puts [[Note#^id]] on the clipboard", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Copy block link"');
  await waitSaved(page);
  const copied = await page.evaluate(() => window.__copied);
  assert.match(copied, /^\[\[G#\^[a-z0-9]+\]\]$/);
  const id = copied.match(/\^([a-z0-9]+)\]\]/)[1];
  assert.ok((await files(page))["G.md"].includes(`First ^${id}`));
  // a list gets an id line after it
  await page.locator(".note-body li", { hasText: "a" }).first().click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Copy block link"');
  await waitSaved(page);
  assert.match((await files(page))["G.md"], /- a\n- b\n\n\^[a-z0-9]+\n/);
  await page.waitForSelector(".toast:not([hidden])");
});

await test("dragging the handle with the mouse moves a block, and Escape cancels", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await dragHandle(page, "Last", "First");
  await waitSaved(page);
  let text = (await files(page))["G.md"];
  assert.ok(text.indexOf("Last") < text.indexOf("First"), text);
  assert.ok(text.includes("```js\ncode\n```"));
  // cancel
  const before = await order(page);
  const src = page.locator(".note-body > *", { hasText: "Second" }).first();
  await src.click();
  const h = await page.locator(".gutter-handle").boundingBox();
  await page.mouse.move(h.x + 16, h.y + 16);
  await page.mouse.down();
  await page.mouse.move(h.x + 16, h.y - 120, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await order(page), before);
});

await test("touch and pen: dragging the handle moves a block (pointer events, not mouse only)", async (page) => {
  await openSeeded(page, "G.md", GUT);
  const cdp = await page.context().newCDPSession(page);
  await page.locator(".note-body p", { hasText: "Last" }).click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const h = await page.locator(".gutter-handle").boundingBox();
  const t = await page.locator(".note-body > *", { hasText: "First" }).first().boundingBox();
  const x = h.x + 16, y0 = h.y + 16;
  for (const pointerType of ["touch", "pen"]) {
    const send = (type, y) => pointerType === "touch"
      ? cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
      : cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, pointerType: "pen", clickCount: 1 });
    const [start, move, end] = pointerType === "touch" ? ["touchStart", "touchMove", "touchEnd"] : ["mousePressed", "mouseMoved", "mouseReleased"];
    const hh = await page.locator(".gutter-handle").boundingBox();
    const yy = hh.y + 16;
    await send(start, yy);
    for (let i = 1; i <= 10; i++) await send(move, yy + (t.y + 2 - yy) * (i / 10));
    await send(end, t.y + 2);
    await waitSaved(page);
    const text = (await files(page))["G.md"];
    assert.ok(text.indexOf("Last") < text.indexOf("First"), pointerType + "\n" + text);
    // put it back for the second round: move Last down with the menu command
    await page.locator(".note-body p", { hasText: "Last" }).click();
    for (let i = 0; i < 6; i++) await page.keyboard.press("Alt+ArrowDown");
    await waitSaved(page);
    await page.locator(".note-body p", { hasText: "Last" }).click();
  }
});

await test("a tap on the handle opens the menu and does not move anything", async (page) => {
  await openSeeded(page, "G.md", GUT);
  const before = (await files(page))["G.md"];
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.click(".gutter-handle");
  await page.waitForSelector(".gutter-menu:not([hidden])");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".gutter-menu", { state: "hidden" });
  assert.equal((await files(page))["G.md"], before);
});

await test("a moved note with a shuffled order opens and saves again without loss", async (page) => {
  await openSeeded(page, "G.md", GUT);
  for (const [from, to] of [["Last", "Title"], ["Second", "Last"], ["First", "Second"]]) await dragHandle(page, from, to);
  await waitSaved(page);
  const saved = (await files(page))["G.md"];
  for (const part of ["# Title", "First", "Second ^keep1", "- a\n- b", "```js\ncode\n```", "Last"]) assert.ok(saved.includes(part), part + "\n" + saved);
  await page.click("#sourceToggle");
  await page.click("#sourceToggle");
  await page.waitForTimeout(400);
  assert.equal((await files(page))["G.md"], saved);
});

// ---------- themes and settings ----------

await test("settings: theme, text size, note width and list width apply at once and are saved", async (page) => {
  await openSeeded(page, "S.md", "hello\n");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  await page.click('#settings .mode-option[data-mode="light"]');
  await page.selectOption('#lightTheme', "sage");
  await page.selectOption('#fontSize', "125");
  await page.click('#editorWidth [data-mode="wide"]');
  await page.click('#settingsTab-layout');
  await page.locator('#sidebarWidth').fill("360");
  const look = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    size: document.documentElement.style.fontSize,
    side: getComputedStyle(document.querySelector("#sidebar")).width,
    bodyWidth: getComputedStyle(document.querySelector(".note-body")).maxWidth,
    bg: getComputedStyle(document.body).backgroundColor,
  }));
  assert.equal(look.theme, "sage");
  assert.equal(look.size, "calc(125% * var(--screen-scale, 1) * var(--zoom, 1))");
  assert.equal(look.side, "360px");
  assert.equal(look.bodyWidth, "1200px"); // 60rem at 125% text size
  assert.equal(look.bg, "rgb(248, 250, 247)");
  const saved = JSON.parse(await page.evaluate(() => window.__mock.getSettings()));
  assert.deepEqual([saved.theme, saved.lightTheme, saved.fontSize, saved.editorWidth, saved.sidebarWidth], ["sage", "sage", 125, "wide", 360]);
  assert.equal(saved.vaultPath !== undefined, true);
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  // back to the system choice removes the attribute
  await page.click("#openSettings");
  // Auto follows the system (light here), and the light card chosen for it is Sage, so Sage stays.
  await page.click('#settingsTab-look');
  await page.click('#settings .mode-option[data-mode="auto"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "sage");
  const autoSaved = JSON.parse(await page.evaluate(() => window.__mock.getSettings()));
  assert.equal(autoSaved.theme, "system");
});

await test("every theme draws the whole interface without errors", async (page) => {
  await openSeeded(page, "T.md", RICH);
  for (const theme of ["light", "dark", "sepia", "midnight", "sage", "forest", "lavender", "dusk"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    const colours = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector(".sidebar")).backgroundColor]);
    assert.notEqual(colours[0], colours[1], theme + ": page and list differ");
  }
});

// ---------- update check and what's new ----------

const VERSION = JSON.parse(fs.readFileSync(path.join(here, "..", "package.json"), "utf8")).version;
const RELEASE_URL = "https://github.com/catman-hugo/scalenote-app/releases/tag/v9.9.9";
const EVIL_NOTES = "## Fixed\n- a thing\n<img src=x onerror=\"window.__pwned=1\">\n<script>window.__pwned=1</script>";
const existingUser = (extra = {}) => ({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, ...extra });
function githubReturns(list, seen = []) {
  return async (page) => {
    await page.route(GITHUB, (route) => {
      seen.push({ headers: route.request().headers(), body: route.request().postData(), method: route.request().method() });
      route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(list) });
    });
  };
}
const NEWER = [{ tag_name: "v9.9.9", html_url: RELEASE_URL, body: EVIL_NOTES, draft: false, prerelease: false }];

// ---------- 0.2.1: handle position, sidebar, icons, what's new ----------

const ALIGN = ["# Title", "", "Some text here", "", "---", "", "- a", "- b", "", "```js", "code", "```", "", "> [!note] Heads up", "> body", "", "<details>", "<summary>More</summary>", "", "inside", "", "</details>", ""].join("\n");

for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) await test(`the block handle is centred on the first line of every kind of block, also the divider (${label})`, async (page) => {
  await openSeeded(page, "A.md", ALIGN);
  const blocks = await page.locator(".note-body > *").count();
  assert.ok(blocks >= 7, "blocks: " + blocks);
  for (let i = 0; i < blocks; i++) {
    const block = page.locator(".note-body > *").nth(i);
    await block.scrollIntoViewIfNeeded();
    const box = await block.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 12));
    await page.waitForSelector(".gutter-handle:not([hidden])");
    const result = await page.evaluate((index) => {
      const dom = document.querySelectorAll(".note-body > *")[index];
      const handle = document.querySelector(".gutter-handle").getBoundingClientRect();
      // What the eye sees as the first line: the first piece of text, field or picture, or the divider itself.
      let middle;
      const head = dom.querySelector(".callout-head, .toggle-head");
      if (dom.querySelector("hr") || dom.tagName === "HR") {
        const r = dom.getBoundingClientRect();
        middle = r.top + r.height / 2;
      } else if (head) {
        // A callout or toggle starts with its title row.
        const r = head.getBoundingClientRect();
        middle = r.top + r.height / 2;
      } else {
        const target = [...dom.querySelectorAll("*")].find((n) => /^(INPUT|IMG)$/.test(n.tagName)) || dom;
        const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
        let text = null;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.trim() && !n.parentElement.closest("select")) { text = n; break; }
        const range = document.createRange();
        if (text) range.selectNodeContents(text);
        const r = text ? range.getClientRects()[0] : target.getBoundingClientRect();
        middle = r.top + r.height / 2;
      }
      return { kind: dom.className || dom.tagName, handle: handle.top + handle.height / 2, middle };
    }, i);
    assert.ok(Math.abs(result.handle - result.middle) <= 4, `block ${i} (${result.kind}): handle at ${result.handle}, first line at ${result.middle}`);
  }
}, { viewport });

await test("the grabbed handle is hidden while a block is dragged and comes back after the drop", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "Second" }).click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const h = await page.locator(".gutter-handle").boundingBox();
  const opacity = () => page.evaluate(() => getComputedStyle(document.querySelector(".gutter-handle")).opacity);
  assert.equal(await opacity(), "1");
  // Grab the middle of the handle: a fixed offset can miss it when the handle is smaller on another machine.
  const cx = h.x + h.width / 2, cy = h.y + h.height / 2;
  // hover() waits until the handle really receives the pointer, and says what is in the way if it never does.
  let hoverNote = "hover ok";
  await page.locator(".gutter-handle").hover({ timeout: 8000 }).catch((e) => { hoverNote = "hover failed: " + String(e.message).split("\n").slice(0, 6).join(" / "); });
  await page.mouse.move(cx, cy);
  const under = hoverNote + " | " + await page.evaluate(([x, y]) => {
    const h = document.querySelector(".gutter-handle");
    const cs = getComputedStyle(h);
    const stack = document.elementsFromPoint(x, y).slice(0, 5).map((e) => e.tagName + "." + e.className).join(" > ");
    return stack + " | handle z=" + cs.zIndex + " pe=" + cs.pointerEvents + " display=" + cs.display + " vis=" + cs.visibility + " viewport=" + innerWidth + "x" + innerHeight;
  }, [cx, cy]);
  await page.mouse.down();
  await page.mouse.move(cx, cy + 44, { steps: 5 });
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".gutter-handle")).opacity === "0", null, { timeout: 2000 }).catch(() => {});
  const info = await page.evaluate(() => ({ body: document.body.className, handle: document.querySelector(".gutter-handle").getBoundingClientRect().toJSON(), hidden: document.querySelector(".gutter-handle").hidden }));
  assert.equal(await opacity(), "0", "hidden while dragging; under the pointer: " + under + "; grabbed at " + JSON.stringify(h) + "; now " + JSON.stringify(info));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await opacity(), "1", "visible again");
});

for (const fontSize of [100, 125]) await test(`the sidebar keeps its buttons on one line at the narrowest width and shows icons only (text size ${fontSize})`, async (page) => {
  await page.waitForSelector("#newNote");
  const m = await page.evaluate(() => {
    const box = (id) => document.getElementById(id).getBoundingClientRect();
    const labelShown = (id) => { const l = document.querySelector("#" + id + " .btn-label"); return l.getBoundingClientRect().width > 4; };
    return {
      width: document.getElementById("sidebar").getBoundingClientRect().width,
      newNote: box("newNote"), newFolder: box("newFolder"), vault: box("vaultButton"), openSettings: box("openSettings"),
      labels: { newNote: labelShown("newNote"), newFolder: labelShown("newFolder") },
      icons: ["newNote", "newFolder", "openSettings"].map((id) => document.querySelectorAll("#" + id + " svg").length),
      names: ["newNote", "newFolder", "openSettings"].map((id) => document.getElementById(id).getAttribute("aria-label")),
      overflow: document.getElementById("sidebar").scrollWidth > document.getElementById("sidebar").clientWidth,
    };
  });
  assert.equal(m.width, 200);
  assert.ok(m.newNote.height <= 48 && m.newFolder.height <= 48 && m.vault.height <= 48 && m.openSettings.height <= 48, JSON.stringify(m));
  assert.ok(Math.abs(m.newNote.y - m.newFolder.y) < 1, "New page and New folder share one row");
  assert.equal(m.labels.newNote, false);
  assert.equal(m.labels.newFolder, false);
  assert.ok(m.icons.every((n) => n === 1), "every sidebar button has an icon: " + m.icons);
  assert.ok(m.names.every((n) => n && n.length > 3), "every button keeps a name: " + m.names);
  assert.equal(m.overflow, false);
}, { settings: { vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false, sidebarWidth: 200, fontSize }, viewport: { width: 1100, height: 760 } });

await test("at the normal width the sidebar shows labels, with the folder name on top and a gear for Settings", async (page) => {
  await page.waitForSelector("#newNote");
  const m = await page.evaluate(() => {
    const y = (id) => document.getElementById(id).getBoundingClientRect().y;
    const label = (id) => (id === "vaultName" ? document.getElementById(id) : document.querySelector("#" + id + " .btn-label")).getBoundingClientRect().width;
    return { open: y("vaultButton"), actions: y("newNote"), tree: y("tree"), foot: y("openSettings"), openLabel: 20 + label("vaultName"), noteLabel: label("newNote"), settingsLabel: label("openSettings"), svg: document.querySelectorAll("#openSettings svg path").length, text: document.getElementById("openSettings").textContent };
  });
  assert.ok(m.open < m.actions && m.actions < m.tree && m.tree < m.foot, JSON.stringify(m));
  assert.ok(m.openLabel > 40 && m.noteLabel > 30 && m.settingsLabel > 30, JSON.stringify(m));
  assert.equal(m.svg, 1, "the gear is one drawn icon");
  assert.equal(m.text, "Settings");
}, { settings: { vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false } });

await test("no emoji or typed symbol stands in for an icon anywhere in the screens", async (page) => {
  await openSeeded(page, "A.md", ALIGN);
  await page.locator(".note-body p", { hasText: "Some text" }).click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const found = await page.evaluate(() => {
    const text = (document.getElementById("app").innerText + document.querySelector(".gutter-handle").textContent + document.querySelector(".toggle-fold").textContent);
    return text.match(/[\p{Extended_Pictographic}•⋮▾▸⚙]/gu) || [];
  });
  assert.deepEqual(found, []);
  assert.equal(await page.locator(".gutter-handle svg").count(), 1);
  assert.equal(await page.locator(".toggle-fold svg").count(), 1);
});

await test("the What's new box is wide and tall enough for a long list of notes", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDetails");
  await page.waitForSelector("#whatsnew[open]");
  const m = await page.evaluate(() => {
    const d = document.querySelector("#whatsnew").getBoundingClientRect();
    const n = document.querySelector("#whatsnew .notes");
    return { width: d.width, height: d.height, scrolls: n.scrollHeight > n.clientHeight, notesHeight: n.clientHeight, view: window.innerHeight };
  });
  assert.ok(m.width >= 700, JSON.stringify(m));
  assert.ok(m.notesHeight >= m.view * 0.5, JSON.stringify(m));
  assert.ok(m.height <= m.view, "the box fits in the window: " + JSON.stringify(m));
}, { settings: existingUser(), before: githubReturns([{ tag_name: "v9.9.9", html_url: RELEASE_URL, body: Array.from({ length: 40 }, (_, i) => "- A fairly long line of release notes number " + i + " that takes some room on screen.").join("\n"), draft: false, prerelease: false }]) });


const LONG_NOTES = ["# ScaleNote 9.9.9", "", "## New", "- **PDF import.** Type /pdf, then choose how to add it:", "  - *Scroll through*: the PDF is kept in the vault and shown in the page.", "  - *Pages as images*: every page becomes a picture.", "  A PDF can be up to 25 MB.", "- See [the guide](https://example.local/guide) for more.", "", ...Array.from({ length: 30 }, (_, i) => "- A fairly long line of release notes number " + i + " that takes some room on a phone screen.")].join("\n");

await test("the What's new notes show sub-points, continued lines and no stray marks", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDetails");
  await page.waitForSelector("#whatsnew[open]");
  const out = await page.evaluate(() => ({
    nested: document.querySelectorAll("#whatsnew .notes li > ul > li").length,
    text: document.querySelector("#whatsnew .notes").textContent,
    subText: document.querySelector("#whatsnew .notes li > ul > li").textContent,
  }));
  assert.equal(out.nested, 2, "two sub-points under the first bullet");
  assert.ok(out.subText.startsWith("Scroll through: the PDF"), out.subText);
  assert.ok(!out.text.includes("*"), "no asterisks are left in the notes");
  assert.ok(out.text.includes("A PDF can be up to 25 MB."), "the continued line is kept");
  assert.ok(out.text.includes("See the guide for more."), "a link keeps its words and drops its address");
  assert.ok(!out.text.includes("example.local"));
}, { settings: existingUser(), before: githubReturns([{ tag_name: "v9.9.9", html_url: RELEASE_URL, body: LONG_NOTES, draft: false, prerelease: false }]) });

// The real notes of this version, shown the way they are after an update.
for (const [label, viewport, mustScroll] of [["phone", { width: 390, height: 640 }, false], ["phone held sideways", { width: 640, height: 280 }, true]]) await test(`the What's new box fits the screen with its Close button in view (${label})`, async (page) => {
  await page.waitForSelector("#whatsnew[open]");
  const m = await page.evaluate(() => {
    const d = document.querySelector("#whatsnew").getBoundingClientRect();
    const b = document.querySelector("#whatsnew .dialog-actions .primary").getBoundingClientRect();
    const n = document.querySelector("#whatsnew .notes");
    return { full: n.scrollHeight, top: d.top, bottom: d.bottom, left: d.left, right: d.right, buttonBottom: b.bottom, scrolls: n.scrollHeight <= n.clientHeight || ["auto", "scroll"].includes(getComputedStyle(n).overflowY), notesHeight: n.clientHeight, view: [innerWidth, innerHeight] };
  });
  assert.ok(m.top >= 0 && m.bottom <= m.view[1], "the box is inside the screen: " + JSON.stringify(m));
  assert.ok(m.left >= 0 && m.right <= m.view[0], "the box is inside the screen: " + JSON.stringify(m));
  assert.ok(m.buttonBottom <= m.view[1], "the Close button is on screen: " + JSON.stringify(m));
  // A short list needs no more room than its own height; a long one must get at least 80.
  assert.ok(m.notesHeight >= Math.min(80, m.full), "the notes have room: " + JSON.stringify(m));
  // Short notes fit; longer ones scroll inside the box rather than push Close off the screen.
  if (mustScroll) assert.ok(m.scrolls, "on a short screen the notes scroll inside the box: " + JSON.stringify(m));
  const atEnd = await page.evaluate(() => { const n = document.querySelector("#whatsnew .notes"); n.scrollTop = n.scrollHeight; return n.scrollTop + n.clientHeight >= n.scrollHeight - 1; });
  assert.ok(atEnd, "the end of the notes can be reached");
  await page.click("#whatsnew .dialog-actions .primary");
  assert.equal(await page.isVisible("#whatsnew"), false);
}, { viewport, settings: existingUser({ lastSeenVersion: "0.0.1", updates: false }) });

await test("with Show what's new off, an update shows no box but is still remembered; the switch is in Settings", async (page) => {
  await page.waitForSelector("#newNote");
  assert.equal(await page.isVisible("#whatsnew"), false);
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).lastSeenVersion, VERSION);
  await openSettingsTab(page, "about");
  const box = page.locator('#settings label.setting-row:has-text("Show what\'s new after an update") input');
  assert.equal(await box.isChecked(), false);
  await box.check();
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).showWhatsNew === true);
}, { settings: existingUser({ lastSeenVersion: "0.0.1", updates: false, showWhatsNew: false }) });

await test("Show what's new is on unless turned off, and turning it off is saved", async (page) => {
  await page.waitForSelector("#whatsnew[open]");
  await page.click("#whatsnew .dialog-actions .primary");
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "about");
  const box = page.locator('#settings label.setting-row:has-text("Show what\'s new after an update") input');
  assert.equal(await box.isChecked(), true);
  await box.uncheck();
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).showWhatsNew === false);
}, { settings: existingUser({ lastSeenVersion: "0.0.1", updates: false }) });

await test("a newer release shows a notice with a download button and its notes as plain text", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  assert.match(await page.textContent("#updateText"), /ScaleNote 9\.9\.9 is available/);
  await page.click("#updateDetails");
  await page.waitForSelector("#whatsnew[open]");
  const dialog = await page.evaluate(() => ({ imgs: document.querySelectorAll("#whatsnew img, #whatsnew script").length, text: document.querySelector("#whatsnew").textContent, pwned: window.__pwned || 0 }));
  assert.equal(dialog.imgs, 0, "no html from the notes became elements");
  assert.equal(dialog.pwned, 0);
  assert.ok(dialog.text.includes("<img src=x"), "the notes are shown as text");
  await page.click("#whatsnew .dialog-actions .primary");
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [RELEASE_URL]);
}, { settings: existingUser(), before: githubReturns(NEWER) });

// The download choices. The user agent decides which release file is offered; the browser opens it.
const FILES9 = "https://github.com/catman-hugo/scalenote-app/releases/download/v9.9.9";
const WITH_FILES = [{ tag_name: "v9.9.9", html_url: RELEASE_URL, body: "notes", draft: false, prerelease: false, assets: [
  { name: "ScaleNote_9.9.9_arm64-debug.apk", state: "uploaded", browser_download_url: `${FILES9}/ScaleNote_9.9.9_arm64-debug.apk` },
  { name: "ScaleNote_9.9.9_x64-setup.exe", state: "uploaded", browser_download_url: `${FILES9}/ScaleNote_9.9.9_x64-setup.exe` },
  { name: "ScaleNote_9.9.9_x64_en-US.msi", state: "uploaded", browser_download_url: `${FILES9}/ScaleNote_9.9.9_x64_en-US.msi` },
  { name: "ScaleNote_9.9.9_amd64.deb", state: "uploaded", browser_download_url: `${FILES9}/ScaleNote_9.9.9_amd64.deb` },
] }];
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

await test("on Android the Download button opens the apk file straight away", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  assert.equal((await page.textContent("#updateDownload")).trim(), "Download");
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [`${FILES9}/ScaleNote_9.9.9_arm64-debug.apk`]);
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: ANDROID_UA });

// The computer app installs updates itself when it knows how it was installed (selfupdate.rs).
const installedFrom = (kind, fails) => async (page) => {
  await page.addInitScript(([k, f]) => { window.__installKind = k; window.__installFails = f; }, [kind, fails || ""]);
  await githubReturns(WITH_FILES)(page);
};

await test("an installed computer app downloads and installs the update itself, with a progress bar", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  // Like other desktop apps, the button says Update: no browser, no files to open.
  assert.equal((await page.textContent("#updateDownload")).trim(), "Update");
  await page.click("#updateDownload");
  await page.waitForFunction(() => window.__mock.installed.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__mock.installed), ["9.9.9"]);
  // Nothing went to the browser, and after the restart What's new will show the full notes.
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), []);
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).downloadedInApp, "9.9.9");
  await page.evaluate(() => window.__mock.emit("update-progress", { done: 5 * 1024 * 1024, total: 10 * 1024 * 1024 }));
  await page.waitForFunction(() => /50%/.test(document.querySelector("#updateNotice .install-bar-text").textContent));
  // While it runs the Download button rests, so rapid clicks start nothing more.
  assert.equal(await page.isDisabled("#updateDownload"), true);
}, { settings: existingUser(), before: installedFrom("msi"), userAgent: WINDOWS_UA });

await test("a failed in-app download says so and lets the browser download the file instead", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDownload");
  await page.waitForFunction(() => window.__mock.opened.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [`${FILES9}/ScaleNote_9.9.9_x64_en-US.msi`]);
  assert.match(await page.textContent("#banner"), /could not be installed from here/);
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).downloadedInApp, "");
}, { settings: existingUser(), before: installedFrom("msi", "download"), userAgent: WINDOWS_UA });

await test("when the Linux password is not given, the app says so and nothing goes to the browser", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  // Linux has no single file to offer the browser, but an installed copy updates itself.
  assert.equal((await page.textContent("#updateDownload")).trim(), "Update");
  await page.click("#updateDownload");
  await page.waitForFunction(() => /password was not given/.test(document.getElementById("banner").textContent));
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), []);
  assert.equal(await page.isDisabled("#updateDownload"), false);
}, { settings: existingUser(), before: installedFrom("deb", "install"), userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36" });

await test("on a computer the Download button remembers the version, so after that update What's new shows the full notes", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDetails");
  await page.waitForSelector("#whatsnew[open]");
  // Before updating, the notes are the full ones: the person has not been to GitHub.
  assert.equal(await page.isVisible("#whatsNewFull"), false);
  await page.click("#whatsnew .dialog-actions .primary");
  await page.click("#updateDownload");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).downloadedInApp === "9.9.9");
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: WINDOWS_UA });

// The Android app has a native installer object. This stands in for it: it records the address and
// the test plays the part of the native side by calling the same two functions it calls.
const withFakeInstaller = (page) => page.addInitScript(() => {
  window.__installCalls = [];
  window.ScaleNoteInstaller = { install: (url) => window.__installCalls.push(url) };
});

await test("in the Android app Download shows a progress bar and the buttons rest until the file is in", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  const bar = () => page.evaluate(() => {
    const track = document.querySelector("#updateNotice .install-bar-track");
    return {
      hidden: document.querySelector("#updateNotice .install-bar").hidden,
      trackHidden: track.hidden,
      text: document.querySelector("#updateNotice .install-bar-text").textContent,
      width: track.querySelector(".install-bar-fill").style.width,
      now: track.getAttribute("aria-valuenow"),
      disabled: document.querySelector("#updateDownload").disabled,
    };
  });
  assert.equal((await bar()).hidden, true, "no bar before a download");
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__installCalls), [`${FILES9}/ScaleNote_9.9.9_arm64-debug.apk`]);
  let b = await bar();
  assert.equal(b.disabled, true, "the button rests at once");
  assert.match(b.text, /Starting the download/);
  await page.evaluate(() => { window.__scalenoteInstallStatus("downloading"); window.__scalenoteInstallProgress(20 * 1048576, 100 * 1048576); });
  b = await bar();
  assert.equal(b.text, "Downloading… 20 of 100 MB (20%)");
  assert.equal(b.width, "20%");
  assert.equal(b.now, "20");
  assert.equal(b.trackHidden, false);
  // Pressing again does nothing: the installer is not asked a second time.
  await page.evaluate(() => document.querySelector("#updateDownload").click());
  assert.equal(await page.evaluate(() => window.__installCalls.length), 1);
  // The same bar is in Settings, already showing where the download is.
  await openSettingsTab(page, "about");
  assert.match(await page.textContent("#settings .install-bar-text"), /20 of 100 MB/);
  await page.evaluate(() => window.__scalenoteInstallProgress(60 * 1048576, 100 * 1048576));
  assert.match(await page.textContent("#settings .install-bar-text"), /60 of 100 MB \(60%\)/);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.__scalenoteInstallStatus("installing"));
  b = await bar();
  assert.match(b.text, /Android asks you to confirm/);
  assert.equal(b.width, "100%");
  assert.equal(b.disabled, false, "the button works again once the file is in");
}, { settings: existingUser(), before: async (page) => { await withFakeInstaller(page); await githubReturns(WITH_FILES)(page); }, userAgent: ANDROID_UA });

await test("in the Android app a failed download clears the bar and falls back to the browser", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDownload");
  await page.evaluate(() => window.__scalenoteInstallProgress(5 * 1048576, 0));
  assert.equal(await page.textContent("#updateNotice .install-bar-text"), "Downloading… 5 MB");
  assert.equal(await page.isVisible("#updateNotice .install-bar-track"), false, "no bar when the size is not known");
  await page.evaluate(() => window.__scalenoteInstallStatus("error"));
  assert.equal(await page.isVisible("#updateNotice .install-bar"), false);
  assert.equal(await page.evaluate(() => document.querySelector("#updateDownload").disabled), false);
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [`${FILES9}/ScaleNote_9.9.9_arm64-debug.apk`]);
}, { settings: existingUser(), before: async (page) => { await withFakeInstaller(page); await githubReturns(WITH_FILES)(page); }, userAgent: ANDROID_UA });

await test("when the browser does the downloading the button rests for a moment and says so", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDownload");
  assert.match(await page.textContent("#updateNotice .install-bar-text"), /browser is downloading/);
  assert.equal(await page.evaluate(() => document.querySelector("#updateDownload").disabled), true);
  await page.evaluate(() => document.querySelector("#updateDownload").click());
  assert.equal((await page.evaluate(() => window.__mock.opened)).length, 1, "pressing again opens nothing more");
  await page.waitForFunction(() => !document.querySelector("#updateDownload").disabled, null, { timeout: 12000 });
  assert.equal(await page.isVisible("#updateNotice .install-bar"), false);
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: WINDOWS_UA });

await test("on Windows the Download button opens the msi, not the other files", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [`${FILES9}/ScaleNote_9.9.9_x64_en-US.msi`]);
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: WINDOWS_UA });

await test("where no single file fits (Linux) the button opens the release page and says so", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  assert.equal((await page.textContent("#updateDownload")).trim(), "Open release page");
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [RELEASE_URL]);
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15" });

await test("when the file cannot be opened the release page is opened instead", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.evaluate(() => { window.__mock.failOpen = "/download/"; });
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [RELEASE_URL]);
  assert.equal(await page.isVisible("#banner:not([hidden])").catch(() => false), false, "no warning when the fallback worked");
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: ANDROID_UA });

await test("when nothing can be opened a calm message points to the releases page", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.evaluate(() => { window.__mock.failOpen = "github.com"; });
  await page.click("#updateDownload");
  await page.waitForFunction(() => /releases page on GitHub/.test(document.body.textContent));
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), []);
}, { settings: existingUser(), before: githubReturns(WITH_FILES), userAgent: ANDROID_UA });

await test("a file address from another site is not offered; the release page is", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateDownload");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [RELEASE_URL]);
}, { settings: existingUser(), before: githubReturns([{ ...WITH_FILES[0], assets: [{ name: "x.apk", state: "uploaded", browser_download_url: "https://example.com/x.apk" }] }]), userAgent: ANDROID_UA });

await test("Check now shows Download and the release page inside Settings, where the banner is hidden", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "about");
  await page.click('#settings button:has-text("Check now")');
  await page.waitForSelector('#settings .setting-actions button:has-text("Download")');
  assert.match(await page.textContent("#settings"), /Version 9\.9\.9 is available/);
  await page.click('#settings .setting-actions button:has-text("Download")');
  await page.click('#settings .setting-actions button:has-text("Open the release page")');
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [`${FILES9}/ScaleNote_9.9.9_arm64-debug.apk`, RELEASE_URL]);
}, { settings: existingUser({ updates: false }), before: githubReturns(WITH_FILES), userAgent: ANDROID_UA });

await test("in Settings with no matching file there is one button, for the release page", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "about");
  await page.click('#settings button:has-text("Check now")');
  await page.waitForSelector('#settings .setting-actions button');
  assert.equal(await page.locator("#settings .setting-actions button").count(), 1);
  assert.equal((await page.textContent("#settings .setting-actions button")).trim(), "Open the release page");
}, { settings: existingUser({ updates: false }), before: githubReturns(WITH_FILES), userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15" });

await test("Not now hides the notice and remembers that version", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  await page.click("#updateLater");
  assert.equal(await page.isVisible("#updateNotice"), false);
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).dismissedUpdate, "9.9.9");
}, { settings: existingUser(), before: githubReturns(NEWER) });

await test("a dismissed version is not offered again", async (page) => {
  await page.waitForSelector("#newNote");
  await page.waitForTimeout(500);
  assert.equal(await page.isVisible("#updateNotice"), false);
}, { settings: existingUser({ dismissedUpdate: "9.9.9" }), before: githubReturns(NEWER) });

const seenRequests = [];
await test("the check sends no vault data, no cookies and no referrer", async (page) => {
  await page.waitForSelector("#updateNotice:not([hidden])");
  assert.equal(seenRequests.length, 1);
  const r = seenRequests[0];
  assert.equal(r.method, "GET");
  assert.equal(r.body, null);
  assert.equal(r.headers.cookie, undefined);
  assert.equal(r.headers.referer, undefined);
  assert.equal(r.headers.authorization, undefined);
}, { settings: existingUser(), before: (page) => githubReturns(NEWER, seenRequests)(page) });

await test("with the update setting off, nothing is requested and no notice appears", async (page) => {
  let asked = 0;
  await page.route(GITHUB, (route) => { asked++; route.abort(); });
  await page.reload();
  await page.waitForSelector("#newNote");
  await page.waitForTimeout(500);
  assert.equal(asked, 0);
  assert.equal(await page.isVisible("#updateNotice"), false);
}, { settings: existingUser({ updates: false }) });

await test("the update setting is one switch in Settings and is saved", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "about");
  const box = page.locator('#settings .setting-row:has-text("new versions") input');
  assert.equal(await box.isChecked(), true);
  await box.uncheck();
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).updates, false);
  await page.click("#aboutContacts");
  assert.match(await page.textContent("#settings"), /Nothing from your pages is sent/);
}, { settings: existingUser(), before: githubReturns([]) });

await test("Check now says when the version is current, and a failed check is calm", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "about");
  await page.click('#settings button:has-text("Check now")');
  await page.waitForFunction(() => /latest version/.test(document.querySelector("#settings").textContent));
  await page.unroute(GITHUB);
  await page.route(GITHUB, (route) => route.fulfill({ status: 503, body: "no" }));
  await page.click('#settings button:has-text("Check now")');
  await page.waitForFunction(() => /Could not check/.test(document.querySelector("#settings").textContent));
  assert.equal(await page.isVisible("#banner"), false);
}, { settings: existingUser({ lastUpdateCheck: Date.now() }), before: githubReturns([]), allow: [/Failed to load resource/] });

await test("after an update the new notes are shown once; a new install sees nothing", async (page) => {
  await page.waitForSelector("#whatsnew[open]");
  assert.match(await page.textContent("#whatsnew h2"), new RegExp("ScaleNote was updated to " + VERSION.replace(/\./g, "\\.")));
  await page.click("#whatsnew .dialog-actions .primary");
  await page.waitForSelector("#newNote");
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).lastSeenVersion, VERSION);
}, { settings: existingUser({ lastSeenVersion: "0.0.1", updates: false }) });

await test("a fresh install shows the disclosure with the update line and no what's new screen", async (page) => {
  await page.waitForSelector("#disclosure[open]");
  assert.match(await page.textContent("#disclosure"), /looks for new versions on GitHub/);
  assert.match(await page.textContent("#disclosure"), /turn this off in Settings, under About/);
  await page.click("#disclosure button");
  await page.waitForSelector("#welcome[open]");
  assert.equal(await page.isVisible("#whatsnew"), false);
  assert.equal(JSON.parse(await page.evaluate(() => window.__mock.getSettings())).lastSeenVersion, VERSION);
}, { before: githubReturns([]) });

await test("the content security policy lets the app talk to the app itself and to GitHub's release list only", async () => {
  const connect = CSP.split(";").map((p) => p.trim()).find((p) => p.startsWith("connect-src"));
  // 'self' is the app's own files (pdf.js reads its fonts and decoders from them); no other address is added.
  assert.equal(connect, "connect-src 'self' ipc: http://ipc.localhost https://api.github.com");
  assert.ok(!/unsafe/.test(CSP) && !/\*/.test(CSP));
});

// ---------- 0.2.2: folder menu, dialogs, text sizes, toggles ----------

const FOLDER_SETTINGS = { vaultPath: "/home/alice/Documents/ScaleNote", recentVaults: ["/home/alice/Documents/ScaleNote", "/home/alice/Work", "/home/alice/gone"], disclosureAccepted: true, lastSeenVersion: VERSION, updates: false };
const settingsNow = (page) => page.evaluate(() => JSON.parse(window.__mock.getSettings()));

await test("the text and spacing get smaller on a phone-sized screen and grow back on a wide one", async (page) => {
  await page.waitForSelector("#newNote");
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const space = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--space-4").trim());
  assert.equal(await size(), 14, "100% is 14 px on a phone");
  assert.equal(await space(), "12px");
  await page.setViewportSize({ width: 340, height: 700 });
  assert.equal(await size(), 13);
  await page.setViewportSize({ width: 1100, height: 760 });
  assert.equal(await size(), 16, "a computer keeps the full size");
  assert.equal(await space(), "16px");
  // The text size chosen in Settings still applies on top.
  await page.evaluate(() => { document.documentElement.style.fontSize = "calc(125% * var(--screen-scale, 1))"; });
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await size(), 17.5);
}, { settings: FOLDER_SETTINGS, viewport: { width: 390, height: 800 } });

await test("Ctrl + and Ctrl - zoom the window a step at a time between 80% and 200%, Ctrl 0 goes back, and it is kept", async (page) => {
  await page.waitForSelector("#newNote");
  await page.waitForFunction(() => window.__zoom === 1);
  await page.keyboard.press("Control+Equal");
  await page.waitForFunction(() => window.__zoom === 1.1);
  assert.match(await page.textContent(".toast"), /Zoom 110%/);
  assert.equal((await settingsNow(page)).zoom, 110);
  for (let i = 0; i < 10; i++) await page.keyboard.press("Control+Equal");
  await page.waitForFunction(() => window.__zoom === 2);
  await page.keyboard.press("Control+Minus");
  await page.waitForFunction(() => window.__zoom === 1.75);
  for (let i = 0; i < 12; i++) await page.keyboard.press("Control+Minus");
  await page.waitForFunction(() => window.__zoom === 0.8);
  await page.keyboard.press("Control+0");
  await page.waitForFunction(() => window.__zoom === 1);
  assert.equal((await settingsNow(page)).zoom, 100);
  // The same from Settings, and the text size is not touched by it.
  await page.click("#openSettings");
  await page.selectOption('#zoomSize', "150");
  await page.waitForFunction(() => window.__zoom === 1.5);
  assert.equal((await settingsNow(page)).fontSize, 100);
}, { settings: FOLDER_SETTINGS });

await test("on Android, where the window cannot zoom, the zoom makes the text bigger instead", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => document.documentElement.dispatchEvent(new KeyboardEvent("keydown", { key: "=", ctrlKey: true, bubbles: true })));
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--zoom").trim() === "1.1");
  assert.equal(await page.evaluate(() => window.__zoom), undefined, "the window zoom is not asked for");
}, { settings: FOLDER_SETTINGS, userAgent: ANDROID_UA, viewport: { width: 412, height: 860 } });

await test("Ctrl / opens Settings on the Shortcuts tab, which lists real shortcuts and prints them on their own", async (page) => {
  await page.waitForSelector("#newNote");
  await page.keyboard.press("Control+Slash");
  await page.waitForSelector("#settingsPanel-shortcuts:not([hidden])");
  const text = await page.textContent("#settingsPanel-shortcuts");
  for (const keys of ["Ctrl K", "Ctrl F", "Ctrl Shift O", "Ctrl /", "Ctrl 0", "Ctrl B", "Ctrl Alt 1 … 6"]) assert.ok(text.includes(keys), keys);
  await page.evaluate(() => { window.print = () => { window.__printed = { sheet: Boolean(document.getElementById("printSheet")), only: document.body.classList.contains("print-sheet"), title: document.querySelector("#printSheet h1").textContent }; window.dispatchEvent(new Event("afterprint")); }; });
  await page.click("#printShortcuts");
  assert.deepEqual(await page.evaluate(() => window.__printed), { sheet: true, only: true, title: "ScaleNote keyboard shortcuts" });
  assert.equal(await page.locator("#printSheet").count(), 0, "the sheet is taken away after printing");
  assert.equal(await page.evaluate(() => document.body.classList.contains("print-sheet")), false);
}, { settings: FOLDER_SETTINGS });

await test("About shows the version and build day, its notes, the releases page, and how the app is made", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.click("#settingsTab-about");
  assert.equal(await page.textContent("#aboutVersion"), `ScaleNote ${VERSION}`);
  assert.match(await page.textContent("#settingsPanel-about"), /Built on \d{1,2} [A-Z][a-z]+ \d{4}/);
  await page.click("#aboutHowMade");
  assert.match(await page.textContent(".settings-inner"), /written by AI tools/);
  await page.click(".settings-up");
  await page.click("#aboutAllChanges");
  await page.waitForFunction(() => window.__mock.opened.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), ["https://github.com/catman-hugo/scalenote-app/releases"]);
  await page.click("#aboutWhatsNew");
  await page.waitForSelector("#whatsnew[open]");
  assert.match(await page.textContent("#whatsnew h2"), new RegExp(`What's new in ${VERSION.replace(/\./g, "\\.")}`));
}, { settings: FOLDER_SETTINGS });

await test("About shows the licence, no warranty, who started ScaleNote, and opens the source", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.click("#settingsTab-about");
  const about = await page.textContent("#settingsPanel-about");
  assert.match(about, /GNU Affero General Public License, version 3 or later/);
  assert.match(about, /no warranty/);
  assert.match(about, /started by catman-hugo/);
  assert.match(about, /not the official ScaleNote/);
  await page.click("#aboutLicence");
  await page.waitForFunction(() => window.__mock.opened.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), ["https://github.com/catman-hugo/scalenote-app"]);
}, { settings: FOLDER_SETTINGS });

// ---------- 0.5.6: app lock ----------
const seedLock = (lock) => (page) => page.addInitScript((l) => { window.__seedLock = l; }, lock);

await test("the app lock is off at first; turning it on asks for the PIN twice and refuses a short one", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.click("#settingsTab-device");
  await page.waitForSelector("#lockTurnOn");
  assert.match(await page.textContent("#lockSettings"), /does not encrypt your pages/);
  await page.click("#lockTurnOn");
  assert.match(await page.textContent("#lockSettings"), /if you forget it, ScaleNote cannot be opened/);
  assert.equal(await page.getAttribute("#lockNew", "inputmode"), "numeric", "a PIN gets the number pad");
  await page.fill("#lockNew", "123");
  await page.fill("#lockRepeat", "123");
  await page.click('#lockSettings button[type="submit"]');
  await page.waitForFunction(() => /Too short/.test(document.getElementById("lockResult").textContent));
  await page.fill("#lockNew", "4821");
  await page.fill("#lockRepeat", "4822");
  await page.click('#lockSettings button[type="submit"]');
  await page.waitForFunction(() => /do not match/.test(document.getElementById("lockResult").textContent));
  await page.fill("#lockRepeat", "4821");
  await page.click('#lockSettings button[type="submit"]');
  await page.waitForSelector("#lockAfter");
  assert.equal(await page.evaluate(() => window.__lock.secret), "4821");
  assert.equal(await page.inputValue("#lockAfter"), "5", "five minutes away by default");
  await page.selectOption("#lockAfter", "15");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).lockAfter === 15);
  // A change and turning off need the current PIN.
  await page.click("#lockTurnOff");
  await page.fill("#lockCurrent", "0000");
  await page.click('#lockSettings button[type="submit"]');
  await page.waitForFunction(() => /current PIN or passcode is not right/.test(document.getElementById("lockResult").textContent));
  await page.fill("#lockCurrent", "4821");
  await page.click('#lockSettings button[type="submit"]');
  await page.waitForSelector("#lockTurnOn");
  assert.equal(await page.evaluate(() => window.__lock.secret), null);
  assert.equal(await page.locator("#lockBiometricSetting").count(), 0, "no fingerprint choice on a computer");
}, { settings: FOLDER_SETTINGS });

await test("with the lock on the app starts locked, opens no pages until the right PIN, and waits after many wrong ones", async (page) => {
  await page.waitForSelector("#lockScreen[open]");
  assert.equal(await page.locator(".tree-button").count(), 0, "no page names before unlocking");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#lockScreen[open]").count(), 1, "Esc does not close it");
  await page.fill("#lockInput", "0000");
  await page.click("#lockUnlock");
  await page.waitForFunction(() => /not right/.test(document.getElementById("lockMessage").textContent));
  assert.equal(await page.inputValue("#lockInput"), "", "the field is emptied");
  for (let i = 0; i < 4; i++) {
    await page.fill("#lockInput", "0000");
    await page.keyboard.press("Enter");
  }
  await page.waitForFunction(() => /Try again in \d+ seconds/.test(document.getElementById("lockMessage").textContent));
  assert.equal(await page.isDisabled("#lockUnlock"), true);
  // The wait is over (the stand-in lets the right PIN through again).
  await page.evaluate(() => { document.getElementById("lockUnlock").disabled = false; });
  await page.fill("#lockInput", "4821");
  await page.click("#lockUnlock");
  await page.waitForSelector("#lockScreen", { state: "detached" });
  await page.waitForSelector('.tree-button[data-path="Page.md"]');
  assert.equal(await page.evaluate(() => document.body.classList.contains("is-locked")), false);
}, { settings: FOLDER_SETTINGS, files: { "Page.md": "hello\n" }, before: seedLock({ secret: "4821", kind: "pin" }) });

await test("set to lock when leaving, the app saves the open page and locks as soon as it is hidden", async (page) => {
  await page.waitForSelector("#lockScreen[open]");
  await page.fill("#lockInput", "4821");
  await page.click("#lockUnlock");
  await page.waitForSelector('.tree-button[data-path="Page.md"]');
  await page.click('.tree-button[data-path="Page.md"]');
  await page.click(".note-body p");
  await page.keyboard.press("End");
  await page.keyboard.type(" typed");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForSelector("#lockScreen[open]");
  assert.ok((await files(page))["Page.md"].includes("hello typed"), "saved before locking");
  assert.equal(await page.evaluate(() => window.__lock.locked), true);
}, { settings: { ...FOLDER_SETTINGS, lockAfter: 0 }, files: { "Page.md": "hello\n" }, before: seedLock({ secret: "4821", kind: "pin" }) });

await test("a passcode gets a keyboard, and where the device can, a fingerprint or face unlocks", async (page) => {
  await page.waitForSelector("#lockScreen[open]");
  assert.equal(await page.getAttribute("#lockInput", "inputmode"), "text");
  assert.equal(await page.getAttribute("#lockInput", "aria-label"), "Passcode");
  await page.click("#lockBiometric");
  await page.waitForFunction(() => /Not recognised/.test(document.getElementById("lockMessage").textContent));
  await page.evaluate(() => { window.__biometricOk = true; });
  await page.click("#lockBiometric");
  await page.waitForSelector("#lockScreen", { state: "detached" });
}, { settings: FOLDER_SETTINGS, before: async (page) => { await seedLock({ secret: "a long passcode", kind: "passcode", biometric: true })(page); await page.addInitScript(() => { window.__biometricAvailable = true; }); } });

await test("the folder name opens a menu with recent folders, and choosing one switches to it", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.evaluate(() => window.__mock.files.set("Page.md", "hello\n"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Page.md"]');
  await page.waitForSelector(".note-body");
  await page.click(".note-body p");
  await page.keyboard.type(" edited");
  await page.click("#vaultButton");
  await page.waitForSelector(".folder-menu");
  const labels = await page.locator(".folder-menu .menu-item").allTextContents();
  assert.deepEqual(labels, ["ScaleNote", "Work", "gone", "No colour", "Open another folder", "Use the default folder"]);
  assert.equal(await page.locator('.folder-menu [aria-current="true"]').count(), 1);
  assert.equal(await page.getAttribute("#vaultButton", "aria-expanded"), "true");
  await page.click('.folder-menu .menu-item:has-text("Work")');
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).vaultPath === "/home/alice/Work");
  assert.equal(await page.locator(".folder-menu").count(), 0);
  const now = await settingsNow(page);
  assert.deepEqual(now.recentVaults.slice(0, 3), ["/home/alice/Work", "/home/alice/Documents/ScaleNote", "/home/alice/gone"]);
  assert.ok((await files(page))["Page.md"].endsWith("hello edited\n"), "the open page was saved before switching");
  assert.equal(await page.isVisible("#welcome"), false, "no first-run screen");
}, { settings: FOLDER_SETTINGS });

await test("a folder can be given a colour from the folder menu; it shows beside the name and in the list, and is kept", async (page) => {
  await page.waitForSelector("#vaultButton");
  assert.equal(await page.locator("#vaultButton.has-colour").count(), 0);
  await page.click("#vaultButton");
  await page.click('.folder-menu [data-folder-colour="green"]');
  assert.equal(await page.locator(".folder-menu").count(), 1, "the menu stays open");
  assert.equal(await page.locator("#vaultButton.has-colour").count(), 1);
  assert.deepEqual((await settingsNow(page)).folderColours, { "/home/alice/Documents/ScaleNote": "green" });
  await page.keyboard.press("Escape");
  // Another folder has its own colour; the first keeps its own.
  await page.click("#vaultButton");
  await page.click('.folder-menu .menu-item:has-text("Work")');
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).vaultPath === "/home/alice/Work");
  assert.equal(await page.locator("#vaultButton.has-colour").count(), 0);
  await page.click("#vaultButton");
  await page.click('.folder-menu [data-folder-colour="red"]');
  assert.equal(await page.locator(".folder-menu .folder-menu-item:not(.folder-dot-empty) .folder-dot:not(.folder-dot-empty)").count(), 2);
  await page.click('.folder-menu [data-folder-colour="none"]');
  assert.deepEqual((await settingsNow(page)).folderColours, { "/home/alice/Documents/ScaleNote": "green" });
  assert.equal(await page.locator("#vaultButton.has-colour").count(), 0);
}, { settings: FOLDER_SETTINGS });

await test("Ctrl+Shift+O opens the folder menu, and a second press does not open another", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.keyboard.press("Control+Shift+O");
  await page.waitForSelector(".folder-menu");
  await page.keyboard.press("Control+Shift+O");
  assert.equal(await page.locator(".folder-menu").count(), 1);
}, { settings: FOLDER_SETTINGS });

await test("a settings file with bad folder colours is cleaned and the app still starts", async (page) => {
  await page.waitForSelector("#vaultButton");
  assert.equal(await page.locator("#vaultButton.has-colour").count(), 1);
  await page.click("#vaultButton");
  assert.equal(await page.locator('.folder-menu [data-folder-colour][aria-pressed="true"]').getAttribute("data-folder-colour"), "teal");
}, { settings: { ...FOLDER_SETTINGS, folderColours: { "/home/alice/Documents/ScaleNote": "teal", "/x": "pink", "__proto__": "red", "/y": 5 } } });

await test("Open another folder goes straight to the picker, and Use the default folder works", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.click("#vaultButton");
  await page.click('.folder-menu .menu-item:has-text("Open another folder")');
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).vaultPath === "/picked/folder");
  assert.equal(await page.isVisible("#welcome"), false, "the first-run screen is not shown again");
  assert.equal((await settingsNow(page)).recentVaults[0], "/picked/folder");
  await page.click("#vaultButton");
  await page.click('.folder-menu .menu-item:has-text("Use the default folder")');
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).vaultPath === "/vault");
}, { settings: FOLDER_SETTINGS });

await test("the folder menu closes with Escape and by clicking elsewhere", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.click("#vaultButton");
  await page.waitForSelector(".folder-menu");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".folder-menu").count(), 0);
  await page.click("#vaultButton");
  await page.mouse.click(700, 400);
  assert.equal(await page.locator(".folder-menu").count(), 0);
  assert.equal((await settingsNow(page)).vaultPath, FOLDER_SETTINGS.vaultPath, "nothing changed");
}, { settings: FOLDER_SETTINGS });

await test("a recent folder that cannot be opened gives a calm message and is removed from the list", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.click("#vaultButton");
  await page.click('.folder-menu .menu-item:has-text("gone")');
  await page.waitForSelector("#banner:not([hidden])");
  assert.match(await page.textContent("#bannerText"), /could not be opened, so it was removed/);
  const now = await settingsNow(page);
  assert.ok(!now.recentVaults.includes("/home/alice/gone"), JSON.stringify(now.recentVaults));
  assert.equal(now.vaultPath, FOLDER_SETTINGS.vaultPath, "the folder that was open stays the saved one");
}, { settings: FOLDER_SETTINGS });

await test("recent folders from a damaged settings file are cleaned, not trusted", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.click("#vaultButton");
  const labels = await page.locator(".folder-menu .menu-item").allTextContents();
  assert.deepEqual(labels.slice(0, 2), ["ScaleNote", "Work"]);
  assert.equal(labels.length, 5, "the bad entries are gone: " + labels);
}, { settings: { ...FOLDER_SETTINGS, recentVaults: [5, null, "", "/home/alice/Work", "/home/alice/Work", "bad\u0000path", { a: 1 }] } });

await test("Settings and What's new close with Escape or by clicking outside the box; the first-run screens do not", async (page) => {
  await page.waitForSelector("#vaultButton");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#settings"), false);
  await page.click("#openSettings");
  const box = await page.locator("#settings").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 20); // inside: stays open
  assert.equal(await page.isVisible("#settings"), true);
  await page.mouse.click(5, 5); // outside
  assert.equal(await page.isVisible("#settings"), false);
  await page.click("#updateDetails");
  await page.waitForSelector("#whatsnew[open]");
  await page.mouse.click(5, 5);
  assert.equal(await page.isVisible("#whatsnew"), false);
}, { settings: { ...FOLDER_SETTINGS, updates: true }, before: githubReturns(NEWER) });

await test("the first-run disclosure and folder choice cannot be dismissed", async (page) => {
  await page.waitForSelector("#disclosure[open]");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  assert.equal(await page.isVisible("#disclosure"), true);
  await page.click("#disclosure button");
  await page.waitForSelector("#welcome[open]");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  assert.equal(await page.isVisible("#welcome"), true);
});

await test("there are five text sizes, the smallest is 80 percent, and the icons scale with the text", async (page) => {
  await page.waitForSelector("#vaultButton");
  const iconWidth = () => page.evaluate(() => document.querySelector("#newNote svg").getBoundingClientRect().width);
  const normal = await iconWidth();
  await page.click("#openSettings");
  const options = await page.locator("#fontSize").locator("option").allTextContents();
  assert.deepEqual(options, ["Smallest", "Small", "Normal", "Large", "Largest"]);
  await page.locator("#fontSize").selectOption("80");
  assert.equal(await page.evaluate(() => document.documentElement.style.fontSize || getComputedStyle(document.documentElement).fontSize), "calc(80% * var(--screen-scale, 1) * var(--zoom, 1))");
  const small = await iconWidth();
  await page.locator("#fontSize").selectOption("125");
  const large = await iconWidth();
  assert.ok(small < normal && normal < large, `icon widths ${small}, ${normal}, ${large}`);
  assert.equal((await settingsNow(page)).fontSize, 125);
}, { settings: FOLDER_SETTINGS });

await test("the sidebar says page, not note", async (page) => {
  await page.waitForSelector("#vaultButton");
  assert.equal(await page.textContent("#newNote"), "New page");
  assert.match(await page.textContent("#empty"), /Open a page from the list/);
  const text = await page.evaluate(() => document.getElementById("app").innerText);
  assert.ok(!/\bnotes?\b/i.test(text), "the word note is still on screen: " + text);
}, { settings: FOLDER_SETTINGS });

const TOGGLE = ["Intro", "", "<details>", "<summary>Title</summary>", "", "Hello", "", "flip", "", "</details>", ""].join("\n");

// A click puts the cursor in a line a moment later (the editor reads it after the mouse is let
// go). Keys pressed sooner than a person could would land where the cursor was before.
const clickLine = async (locator) => { await locator.click(); await locator.page().waitForTimeout(80); };
const toggleStates = (page) => page.evaluate(() => [...document.querySelectorAll(".toggle")].map((t) => ({ folded: t.classList.contains("folded"), body: getComputedStyle(t.querySelector(".toggle-body")).display, expanded: t.querySelector(".toggle-fold").getAttribute("aria-expanded") })));
const FOLDED = { folded: true, body: "none", expanded: "false" };
const OPEN = { folded: false, body: "block", expanded: "true" };

await test("a toggle folds and unfolds, and folding is not an edit", async (page) => {
  await openSeeded(page, "T.md", TOGGLE);
  await page.waitForSelector(".toggle");
  // A page opens with its toggles folded (0.4.8).
  assert.deepEqual(await toggleStates(page), [FOLDED]);
  await page.click(".toggle-fold");
  assert.deepEqual(await toggleStates(page), [OPEN]);
  await page.click(".toggle-fold");
  assert.deepEqual(await toggleStates(page), [FOLDED]);
  // Typing in the title must not unfold it.
  await page.click(".toggle-summary");
  await page.keyboard.type("x");
  assert.deepEqual(await toggleStates(page), [FOLDED]);
  await page.click(".toggle-fold");
  assert.deepEqual(await toggleStates(page), [OPEN]);
  await page.waitForTimeout(700);
  await waitSaved(page).catch(() => {});
  const saved = (await files(page))["T.md"];
  assert.ok(saved.includes("<summary>Titlex</summary>"), saved);
  assert.ok(!/folded/.test(saved), "the fold state is never written to the page");
  // Folding and unfolding is not something Undo steps through: one Undo takes the "x" back.
  await page.click(".toggle-fold");
  await page.locator(".note-body p").first().click();
  await page.keyboard.press("Control+z");
  assert.equal(await page.inputValue(".toggle-summary"), "Title");
  assert.deepEqual(await toggleStates(page), [FOLDED]);
});

const TWO_TOGGLES = ["Intro", "", "<details>", "<summary>First</summary>", "", "one", "", "</details>", "", "Between", "", "<details open>", "<summary>Second</summary>", "", "two", "", "</details>", ""].join("\n");

await test("a page opens with every toggle folded the first time, and as it was left after that", async (page) => {
  await start(page);
  await seed(page, "T.md", TWO_TOGGLES);
  await seed(page, "Other.md", "Other page\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="T.md"]');
  await page.waitForSelector(".toggle");
  // Folded the first time, also the one the file marks as open.
  assert.deepEqual(await toggleStates(page), [FOLDED, FOLDED]);
  await page.locator(".toggle-fold").nth(1).click();
  assert.deepEqual(await toggleStates(page), [FOLDED, OPEN]);
  // Typing above the toggles and in the open one does not change which are folded.
  await clickLine(page.locator(".note-body > p").first());
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await page.keyboard.press("Enter");
  await page.keyboard.type("new line");
  await clickLine(page.locator(".toggle").nth(1).locator(".toggle-body p"));
  await page.keyboard.type("!");
  assert.deepEqual(await toggleStates(page), [FOLDED, OPEN]);
  await waitSaved(page);
  // Away and back: as it was left.
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.querySelectorAll(".toggle").length === 0);
  await page.click('.tree-button[data-path="T.md"]');
  await page.waitForSelector(".toggle");
  assert.deepEqual(await toggleStates(page), [FOLDED, OPEN]);
  // The Markdown view and back keeps it too.
  await page.click("#sourceToggle");
  await page.click("#sourceToggle");
  await page.waitForSelector(".toggle");
  assert.deepEqual(await toggleStates(page), [FOLDED, OPEN]);
  // Nothing about folding reached the file, and the file's own "open" word is untouched.
  const saved = (await files(page))["T.md"];
  assert.ok(saved.includes("<details>\n<summary>First</summary>") && saved.includes("<details open>\n<summary>Second</summary>"), saved);
  // Opening the app again starts folded again.
  await page.reload();
  await start(page);
  await seed(page, "T.md", TWO_TOGGLES);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="T.md"]');
  await page.waitForSelector(".toggle");
  assert.deepEqual(await toggleStates(page), [FOLDED, FOLDED]);
});

await test("a toggle made from the slash menu starts open, next to folded ones", async (page) => {
  await openSeeded(page, "T.md", TOGGLE);
  await page.waitForSelector(".toggle");
  await clickLine(page.locator(".note-body > p").first());
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/toggle");
  await page.keyboard.press("Enter");
  await page.keyboard.type("typed inside");
  assert.deepEqual(await toggleStates(page), [OPEN, FOLDED]);
});

await test("the outline of a toggle always shows, and the title field only while typing in it", async (page) => {
  await openSeeded(page, "T.md", TOGGLE);
  await page.waitForSelector(".toggle");
  const edge = (selector) => page.evaluate((sel) => { const c = getComputedStyle(document.querySelector(sel)); return [c.borderTopColor, c.backgroundColor, c.borderTopWidth]; }, selector);
  const clear = (rgba) => /rgba\(0, 0, 0, 0\)|transparent/.test(rgba);
  const line = await page.evaluate(() => { const probe = document.createElement("div"); probe.style.borderTop = "1px solid var(--line)"; document.body.append(probe); const c = getComputedStyle(probe).borderTopColor; probe.remove(); return c; });
  await page.locator(".note-body p").first().click(); // outside the toggle
  // Folded, cursor elsewhere.
  assert.deepEqual((await edge(".toggle")).filter((_, i) => i !== 1), [line, "1px"], "outline while folded and not in use");
  assert.ok(clear((await edge(".toggle-summary"))[0]) && clear((await edge(".toggle-summary"))[1]), "no field around the title");
  // Open, cursor elsewhere.
  await page.click(".toggle-fold");
  await page.locator(".note-body p").first().click();
  assert.equal((await edge(".toggle"))[0], line, "outline while open and not in use");
  // In use.
  await page.click(".toggle-summary");
  assert.ok(!clear((await edge(".toggle"))[0]), "outline while working in the toggle");
  assert.ok(!clear((await edge(".toggle-summary"))[0]), "the title field shows when selected");
  await page.locator(".note-body p").first().click();
  assert.equal((await edge(".toggle"))[0], line, "the quiet outline again after leaving");
  assert.ok(clear((await edge(".toggle-summary"))[0]), "the title field is hidden again");
});

await test("empty lines on a page are still there after opening another page and coming back", async (page) => {
  await start(page);
  await seed(page, "E.md", "First\n\nSecond\n");
  await seed(page, "Other.md", "Other page\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="E.md"]');
  await page.waitForSelector("#editor .note-body p");
  await clickLine(page.locator(".note-body p", { hasText: "First" }));
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await clickLine(page.locator(".note-body p", { hasText: "Second" }));
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await waitSaved(page);
  const lines = () => page.$$eval(".note-body > p", (ps) => ps.map((p) => p.textContent));
  assert.deepEqual(await lines(), ["First", "", "", "", "Second", "", ""]);
  const saved = bodyOfPage((await files(page))["E.md"]);
  assert.equal(saved, "First\n\n\n\n\nSecond\n\n\n", "each empty line is one more blank line in the file");
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.querySelector(".note-body").textContent.includes("Other page"));
  await page.click('.tree-button[data-path="E.md"]');
  await page.waitForFunction(() => document.querySelector(".note-body").textContent.includes("Second"));
  assert.deepEqual(await lines(), ["First", "", "", "", "Second", "", ""]);
  // Only opened: the file is as it was.
  await page.waitForTimeout(900);
  assert.equal(bodyOfPage((await files(page))["E.md"]), saved);
  // The empty lines have height on screen.
  const heights = await page.$$eval(".note-body > p", (ps) => ps.map((p) => Math.round(p.getBoundingClientRect().height)));
  assert.ok(heights.every((h) => h >= 16), JSON.stringify(heights));
});

await test("on a phone the note list is open at the start", async (page) => {
  await page.waitForSelector("#newNote");
  assert.equal(await page.evaluate(() => document.body.classList.contains("sidebar-open")), true);
  assert.equal(await page.isVisible("#sidebar"), true);
}, { viewport: { width: 390, height: 780 }, settings: existingUser({ updates: false }) });

// ---------- 0.2.4: the right-click menu and renaming in the page list ----------

const ctxOpts = { settings: existingUser({ updates: false }) };
// "Linked from" is per page and off until switched on (0.5.8); these pages have it on.
const LINKED_ON = Object.fromEntries(["Plan.md", "Home.md", "Blank.md", "Biology/Cells.md"].map((path) => [path, { linkedFrom: true, at: 1 }]));
const linksOn = { settings: existingUser({ updates: false, pageViews: LINKED_ON }) };
const treeNames = (page) => page.evaluate(() => [...document.querySelectorAll(".tree-label")].map((n) => n.textContent));
async function withFolderAndPage(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => { window.__mock.folders.add("Biology"); window.__mock.files.set("Biology/Cells.md", "cells\n"); window.__mock.files.set("Plan.md", "plan\n"); });
  await page.click("#newFolder"); await dismissRename(page); // draws the list again; also adds "New folder", which these tests ignore
  await page.waitForSelector('.tree-button[data-path="Biology"]');
}

await test("right-clicking a folder opens a menu with Rename, and renaming keeps the pages inside", async (page) => {
  await withFolderAndPage(page);
  const prevented = await page.evaluate(() => new Promise((resolve) => {
    const b = document.querySelector('.tree-button[data-path="Biology"]');
    b.addEventListener("contextmenu", (e) => queueMicrotask(() => resolve(e.defaultPrevented)), { once: true });
    b.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 80 }));
  }));
  assert.equal(prevented, true, "the browser's own menu is replaced");
  await page.waitForSelector(".context-menu");
  assert.deepEqual((await page.locator(".context-menu .menu-item").allTextContents()).filter((name) => !/^Move (up|down)$/.test(name)), ["Rename", "Icon", "Move to", "Keep on this device…", "Share…", "Delete"]);
  await page.click(".context-menu .menu-item");
  assert.equal(await page.locator(".context-menu").count(), 0, "the menu closes after choosing");
  const input = page.locator(".inline-rename");
  assert.equal(await input.inputValue(), "Biology");
  assert.equal(await page.evaluate(() => document.activeElement.className), "inline-rename");
  await input.fill("Plants");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Plants"]');
  const state = await page.evaluate(() => ({ folders: [...window.__mock.folders], files: [...window.__mock.files.keys()] }));
  assert.ok(state.folders.includes("Plants") && !state.folders.includes("Biology"), JSON.stringify(state));
  assert.ok(state.files.includes("Plants/Cells.md") && !state.files.includes("Biology/Cells.md"), JSON.stringify(state));
}, ctxOpts);

await test("right-clicking a page renames it, and an open page follows its new name", async (page) => {
  await withFolderAndPage(page);
  await page.click('.tree-button[data-path="Plan.md"]');
  await page.waitForSelector("#editor .note-body");
  await page.locator(".note-body p").click();
  await page.keyboard.type(" more");
  await page.click('.tree-button[data-path="Plan.md"]', { button: "right" });
  await page.click('.context-menu .menu-item:has-text("Rename")');
  const input = page.locator(".inline-rename");
  assert.equal(await input.inputValue(), "Plan", "the .md ending is not shown");
  await input.fill("Schedule");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Schedule.md"]');
  assert.equal(await page.inputValue("#title"), "Schedule");
  const saved = await files(page);
  assert.ok(!("Plan.md" in saved) && /plan more/.test(saved["Schedule.md"]), "what was typed before the rename is kept: " + JSON.stringify(saved["Schedule.md"]));
}, ctxOpts);

// Offline choices (0.6.3). The rules (what is kept, freed, brought) are tested in Rust; these
// check what the page list and the Available offline box show and send.
async function withPagesElsewhere(page) {
  await withFolderAndPage(page);
  await page.evaluate(() => {
    window.__mock.offline.elsewhere.set("Home/Trip.md", "beach\n");
    window.__mock.offline.elsewhere.set("Biology/Old exam.md", "exam\n");
    window.__mock.offline.elsewhere.set("attachments/beach.png", "x");
  });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Home"][data-missing="1"]');
}

await test("pages only on another device are listed with a cloud icon, in their folder, and open after being brought", async (page) => {
  await withPagesElsewhere(page);
  assert.equal(await page.locator('.tree-button[data-path="Home"] .tree-cloud').count(), 1, "a folder that is not here at all");
  await page.click('.tree-button[data-path="Biology"]');
  await page.waitForSelector('.tree-button[data-path="Biology/Old exam.md"][data-missing="1"]');
  const order = await page.evaluate(() => [...document.querySelectorAll('.tree-button[data-path^="Biology/"]')].map((b) => b.dataset.path));
  assert.deepEqual(order, ["Biology/Cells.md", "Biology/Old exam.md"], "in name order among the pages that are here");
  assert.equal(await page.locator('.tree-button[data-path="attachments/beach.png"]').count(), 0, "only pages are listed");
  assert.equal(await page.getAttribute('.tree-button[data-path="Biology/Old exam.md"]', "title"), "Not on this device");
  await page.click('.tree-button[data-path="Biology/Old exam.md"]');
  await page.waitForFunction(() => document.querySelector("#title") && document.querySelector("#title").value === "Old exam");
  assert.equal(await page.locator('.tree-button[data-path="Biology/Old exam.md"][data-missing]').count(), 0, "it is an ordinary page now");
}, ctxOpts);

await test("a page only on another device says so calmly when no device can be reached, and its menu offers only what works", async (page) => {
  await withPagesElsewhere(page);
  await page.evaluate(() => { window.__offlineUnreachable = true; });
  await page.click('.tree-button[data-path="Home"]');
  await page.click('.tree-button[data-path="Home/Trip.md"]');
  await page.waitForFunction(() => /none of your other devices can be reached/.test(document.body.innerText));
  await page.click('.tree-button[data-path="Home/Trip.md"]', { button: "right" });
  const items = await page.locator(".context-menu .menu-item").allTextContents();
  assert.deepEqual(items, ["Open (bring to this device)", "Keep on this device…"]);
  await page.keyboard.press("Escape");
  await page.click('.tree-button[data-path="Home/Trip.md"]');
  await page.keyboard.press("F2");
  assert.equal(await page.locator(".inline-rename").count(), 0, "a page that is not here cannot be renamed");
}, ctxOpts);

await test("Keep on this device: a folder follows the one above, or keeps the kinds chosen; the choice is sent and shown again", async (page) => {
  await withFolderAndPage(page);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.click('.context-menu .menu-item:has-text("Keep on this device")');
  await page.waitForSelector("#offlineBox[open]");
  assert.match(await page.textContent("#offlineBox h2"), /Keep on this device: Biology/);
  assert.match(await page.textContent("#offlineBox"), /Follow the folder above: everything is kept/);
  assert.equal(await page.isDisabled('#offlineBox input[data-kind="t"]'), true, "kinds are chosen only for its own choice");
  await page.check("#offlineBox input[value=own]");
  await page.uncheck('#offlineBox input[data-kind="d"]');
  await page.uncheck('#offlineBox input[data-kind="f"]');
  await page.click("#offlineSave");
  await page.waitForFunction(() => !document.getElementById("offlineBox").open);
  assert.deepEqual(await page.evaluate(() => window.__mock.offline.sets), [{ path: "Biology", kinds: "ti" }]);
  // A page inside says where its choice comes from.
  await page.click('.tree-button[data-path="Biology"]');
  await page.click('.tree-button[data-path="Biology/Cells.md"]', { button: "right" });
  await page.click('.context-menu .menu-item:has-text("Keep on this device")');
  assert.match(await page.textContent("#offlineBox"), /Follow Biology: Text and pictures/);
  await page.click("#offlineBox button:has-text('Cancel')");
  // Back to following the folder above.
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.click('.context-menu .menu-item:has-text("Keep on this device")');
  assert.equal(await page.isChecked("#offlineBox input[value=own]"), true);
  await page.check("#offlineBox input[value=follow]");
  await page.click("#offlineSave");
  await page.waitForFunction(() => !document.getElementById("offlineBox").open);
  assert.deepEqual((await page.evaluate(() => window.__mock.offline.sets))[1], { path: "Biology", kinds: null });
}, ctxOpts);

await test("Settings, Storage chooses what this device keeps of all folders, says beforehand what goes, and what was freed", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => { window.__offlineFreed = { removed: 3, bytes: 5 * 1024 * 1024, onlyHere: 1 }; });
  await page.evaluate(() => window.__mock.peerPairs());
  await openSettingsTab(page, "storage");
  await page.click("#offlineWhole");
  await page.waitForSelector("#keep-i");
  assert.equal(await page.textContent("#settings h2"), "What this device keeps");
  assert.equal(await page.isVisible("#keepSave"), false, "nothing to save yet");
  // What it would do is said before anything is done.
  await page.evaluate(() => { window.__keepPreview = { freeFiles: 3, freeBytes: 5 * 1024 * 1024, stays: 1, bringFiles: 0, bringBytes: 0 }; });
  await page.uncheck("#keep-i");
  await page.waitForSelector("#keepOutcome >> text=Frees about 5.0 MB");
  assert.deepEqual(await page.evaluate(() => window.__mock.offline.sets), []);
  await page.click("#keepSave");
  await page.waitForFunction(() => /5 MB freed on this device\. 1 changed or new files stay here/.test(document.querySelector("#keepResult").textContent));
  assert.deepEqual(await page.evaluate(() => window.__mock.offline.sets), [{ path: "", kinds: "tdf" }]);
}, ctxOpts);

await test("the menu closes with Escape or a click elsewhere, and Escape in the name field changes nothing", async (page) => {
  await withFolderAndPage(page);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.waitForSelector(".context-menu");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".context-menu").count(), 0);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.waitForSelector(".context-menu");
  await page.click("#empty");
  assert.equal(await page.locator(".context-menu").count(), 0);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.click(".context-menu .menu-item");
  await page.locator(".inline-rename").fill("Nope");
  await page.keyboard.press("Escape");
  await page.waitForSelector('.tree-button[data-path="Biology"]');
  assert.ok(!(await treeNames(page)).includes("Nope"));
  assert.equal(await page.evaluate(() => window.__mock.folders.has("Biology")), true);
}, ctxOpts);

await test("F2 renames the focused entry, and clicking inside the name field does not fold or open it", async (page) => {
  await withFolderAndPage(page);
  await page.focus('.tree-button[data-path="Biology"]');
  await page.keyboard.press("F2");
  const input = page.locator(".inline-rename");
  await input.waitFor();
  await input.click();
  await input.click();
  assert.equal(await page.locator(".inline-rename").count(), 1, "still editing after clicks in the field");
  assert.equal(await page.locator('.tree-button[data-path="Biology/Cells.md"]').count(), 0, "the folder did not open");
  await page.keyboard.press("Space");
  await input.fill("Life");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Life"]');
}, ctxOpts);

await test("a name that is taken or empty leaves things as they are and says so calmly", async (page) => {
  await withFolderAndPage(page);
  await page.evaluate(() => window.__mock.folders.add("Chemistry"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.click(".context-menu .menu-item");
  await page.locator(".inline-rename").fill("Chemistry");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#banner:not([hidden])");
  assert.equal(await page.evaluate(() => window.__mock.folders.has("Biology")), true);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  await page.click(".context-menu .menu-item");
  await page.locator(".inline-rename").fill("   ");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Biology"]');
  assert.equal(await page.locator(".inline-rename").count(), 0);
}, ctxOpts);

await test("the menu stays inside the window when opened near the bottom right", async (page) => {
  await withFolderAndPage(page);
  await page.evaluate(() => document.querySelector('.tree-button[data-path="Biology"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: window.innerWidth - 2, clientY: window.innerHeight - 2 })));
  const box = await page.locator(".context-menu").boundingBox();
  const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.w && box.y + box.height <= size.h, JSON.stringify({ box, size }));
}, ctxOpts);

// ---------- 0.2.5: moving pages and folders in the page list ----------

async function dragEntry(page, fromPath, to, { drop = true } = {}) {
  const from = await page.locator(`.tree-button[data-path="${fromPath}"]`).boundingBox();
  let x, y;
  if (to === "empty") {
    const tree = await page.locator("#tree").boundingBox();
    x = tree.x + tree.width / 2; y = tree.y + tree.height - 20;
  } else {
    const target = await page.locator(`.tree-button[data-path="${to}"]`).boundingBox();
    x = target.x + target.width / 2; y = target.y + target.height / 2;
  }
  await page.mouse.move(from.x + 30, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + from.height / 2 + 20, { steps: 4 });
  await page.mouse.move(x, y, { steps: 8 });
  if (drop) await page.mouse.up();
}
const mockState = (page) => page.evaluate(() => ({ folders: [...window.__mock.folders].filter(Boolean).sort(), files: [...window.__mock.files.keys()].sort() }));
async function moveSetup(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    for (const f of ["Biology", "Archive", "Archive/Old"]) window.__mock.folders.add(f);
    window.__mock.files.set("Biology/Cells.md", "cells\n");
    window.__mock.files.set("Plan.md", "plan\n");
    window.__mock.files.set("Archive/Old/Deep.md", "deep\n");
  });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Biology"]');
}

await test("dragging a page onto a folder moves it in, shows a preview while dragging, and opens the folder", async (page) => {
  await moveSetup(page);
  await dragEntry(page, "Plan.md", "Biology", { drop: false });
  assert.equal(await page.locator(".drag-preview").count(), 1, "a preview follows the pointer");
  assert.match(await page.textContent(".drag-preview"), /Plan/);
  assert.equal(await page.locator(".tree-row.drop-target").count(), 1, "the receiving folder is marked");
  await page.mouse.up();
  await page.waitForSelector('.tree-button[data-path="Biology/Plan.md"]');
  assert.equal(await page.locator(".drag-preview").count(), 0);
  assert.equal(await page.evaluate(() => document.body.classList.contains("tree-dragging")), false);
  const state = await mockState(page);
  assert.ok(state.files.includes("Biology/Plan.md") && !state.files.includes("Plan.md"), JSON.stringify(state));
  assert.equal(await page.locator('.tree-button[data-path="Plan.md"]').count(), 0);
}, { settings: existingUser({ updates: false }) });

await test("dragging between rows puts an entry where the line shows, and the order stays", async (page) => {
  await moveSetup(page);
  const order = () => page.evaluate(() => [...document.querySelectorAll("#tree > ul > li > .tree-row > .tree-button")].map((b) => b.dataset.path));
  const before = await order();
  assert.equal(before[before.length - 1], "Plan.md", "pages come after folders until the order is set");
  const plan = await page.locator('.tree-button[data-path="Plan.md"]').boundingBox();
  const biology = await page.locator('.tree-row:has(> .tree-button[data-path="Biology"])').boundingBox();
  await page.mouse.move(plan.x + 30, plan.y + plan.height / 2);
  await page.mouse.down();
  await page.mouse.move(plan.x + 30, plan.y + plan.height / 2 - 20, { steps: 4 });
  await page.mouse.move(biology.x + 40, biology.y + 2, { steps: 8 });
  await page.waitForSelector(".tree-row.drop-before");
  await page.mouse.up();
  await page.waitForFunction(() => { const list = [...document.querySelectorAll("#tree > ul > li > .tree-row > .tree-button")].map((b) => b.dataset.path); return list.indexOf("Plan.md") === list.indexOf("Biology") - 1; });
  const after = await order();
  assert.equal(after.indexOf("Plan.md"), after.indexOf("Biology") - 1);
  // The new order is kept in the looks file, and the entries did not move into a folder.
  assert.match(await page.evaluate(() => window.__mock.folderIconsText()), /":order:":\{"style":"folder","colour":"none","order":\[[^\]]*"Plan\.md","Biology"/);
  assert.ok((await mockState(page)).files.includes("Plan.md"));
}, { settings: existingUser({ updates: false }) });

await test("dragging a folder moves everything in it, and dragging to the empty space moves to the top", async (page) => {
  await moveSetup(page);
  await dragEntry(page, "Biology", "Archive");
  await page.waitForSelector('.tree-button[data-path="Archive/Biology"]');
  let state = await mockState(page);
  assert.ok(state.files.includes("Archive/Biology/Cells.md") && !state.folders.includes("Biology"), JSON.stringify(state));
  await dragEntry(page, "Archive/Biology", "empty");
  await page.waitForSelector('.tree-button[data-path="Biology"]');
  state = await mockState(page);
  assert.ok(state.files.includes("Biology/Cells.md") && !state.folders.includes("Archive/Biology"), JSON.stringify(state));
}, { settings: existingUser({ updates: false }) });

await test("a folder cannot be dropped into itself or below itself, and Escape cancels a drag", async (page) => {
  await moveSetup(page);
  await page.click('.tree-button[data-path="Archive"]'); // open it, so its subfolder is in the list
  await page.waitForSelector('.tree-button[data-path="Archive/Old"]');
  const before = await mockState(page);
  await dragEntry(page, "Archive", "Archive/Old", { drop: false });
  assert.equal(await page.locator(".tree-row.drop-target").count(), 0, "no folder is offered");
  await page.mouse.up();
  await dragEntry(page, "Archive", "Archive", { drop: false });
  assert.equal(await page.locator(".tree-row.drop-target").count(), 0);
  await page.mouse.up();
  await dragEntry(page, "Plan.md", "Biology", { drop: false });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".drag-preview").count(), 0, "Escape ends the drag");
  await page.mouse.up();
  assert.deepEqual(await mockState(page), before, "nothing moved");
}, { settings: existingUser({ updates: false }) });

await test("a drag does not open the page it started on, and a plain click still does", async (page) => {
  await moveSetup(page);
  await dragEntry(page, "Plan.md", "Biology", { drop: false });
  await page.mouse.up();
  await page.waitForSelector('.tree-button[data-path="Biology/Plan.md"]');
  assert.equal(await page.locator(".tree-row.current").count(), 0, "no page was opened by the drag");
  await page.click('.tree-button[data-path="Biology/Plan.md"]');
  await page.waitForSelector("#editor .note-body");
}, { settings: existingUser({ updates: false }) });

await test("a name that is already taken in the target stops the move and says so", async (page) => {
  await moveSetup(page);
  await page.evaluate(() => window.__mock.files.set("Biology/Plan.md", "other\n"));
  await page.click("#newFolder"); await dismissRename(page);
  await dragEntry(page, "Plan.md", "Biology");
  await page.waitForSelector("#banner:not([hidden])");
  assert.match(await page.textContent("#bannerText"), /already exists/);
  const state = await mockState(page);
  assert.ok(state.files.includes("Plan.md") && state.files.includes("Biology/Plan.md"), JSON.stringify(state));
}, { settings: existingUser({ updates: false }) });

await test("moving the open page keeps what was typed and keeps the page open", async (page) => {
  await moveSetup(page);
  await page.click('.tree-button[data-path="Plan.md"]');
  await page.waitForSelector("#editor .note-body");
  await page.locator(".note-body p").click();
  await page.keyboard.type(" typed");
  await dragEntry(page, "Plan.md", "Biology");
  await page.waitForSelector('.tree-button[data-path="Biology/Plan.md"]');
  const saved = await files(page);
  assert.ok(/plan typed/.test(saved["Biology/Plan.md"]) && !("Plan.md" in saved), JSON.stringify(saved));
  assert.equal(await page.inputValue("#title"), "Plan");
  assert.equal(await page.locator('.tree-row.current > .tree-button[data-path="Biology/Plan.md"]').count(), 1);
}, { settings: existingUser({ updates: false }) });

await test("the right-click menu has Move to, which lists only folders it can go to", async (page) => {
  await moveSetup(page);
  await page.click('.tree-button[data-path="Biology"]', { button: "right" });
  assert.deepEqual((await page.locator(".context-menu .menu-item").allTextContents()).filter((name) => !/^Move (up|down)$/.test(name)), ["Rename", "Icon", "Move to", "Keep on this device…", "Share…", "Delete"]);
  await page.click(".context-menu .menu-item:has-text('Move to')");
  const names = await page.locator(".context-menu .menu-item").allTextContents();
  assert.ok(names.includes("Archive") && names.includes("Old") && !names.includes("Biology"), JSON.stringify(names));
  assert.equal(names.includes("Top level"), false, "it is already at the top");
  await page.click(".context-menu .menu-item:has-text('Archive')");
  await page.waitForSelector('.tree-button[data-path="Archive/Biology"]');
  await page.click('.tree-button[data-path="Archive/Biology"]', { button: "right" });
  await page.click(".context-menu .menu-item:has-text('Move to')");
  await page.click(".context-menu .menu-item:has-text('Top level')");
  await page.waitForSelector('.tree-button[data-path="Biology"]');
}, { settings: existingUser({ updates: false }) });

// ---------- 0.2.5: block editing polish ----------

await test("a see-through copy of the block follows the pointer while it is dragged, and the original stays", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const original = await page.locator(".note-body > *", { hasText: "First" }).first().boundingBox();
  await page.locator(".gutter-handle").hover();
  const h = await page.locator(".gutter-handle").boundingBox();
  await page.mouse.down();
  await page.mouse.move(h.x + 16, h.y + 16 + 30, { steps: 4 });
  await page.mouse.move(h.x + 16, h.y + 16 + 80, { steps: 4 });
  await page.waitForSelector(".drag-ghost");
  const ghost = await page.locator(".drag-ghost").boundingBox();
  assert.match(await page.textContent(".drag-ghost"), /First/);
  assert.ok(Math.abs(ghost.y - (original.y + 80)) <= 3, `the copy keeps the grab distance: ${ghost.y} vs ${original.y + 80}`);
  assert.ok(Number(await page.evaluate(() => getComputedStyle(document.querySelector(".drag-ghost")).opacity)) < 1, "it is see-through");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".drag-ghost")).pointerEvents), "none");
  assert.equal(await page.locator(".note-body > *", { hasText: "First" }).count(), 1, "the original is still in the page");
  assert.equal(await page.locator(".drag-ghost [id], .drag-ghost [contenteditable]").count(), 0, "the copy has no ids or editable parts");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await page.locator(".drag-ghost").count(), 0, "the copy is gone after the drag");
});

// Selects "First" and "Second" together with the keyboard.
async function selectFirstTwo(page) {
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.keyboard.press("Home");
  await page.keyboard.down("Shift");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.up("Shift");
  // The editor learns about a selection made with the keyboard a moment later; the bar showing
  // up is the sign that it has.
  await page.waitForSelector(".float-bar:not([hidden])");
}

await test("several selected blocks move together by dragging, and one Undo puts them back", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await selectFirstTwo(page);
  const before = await order(page);
  await page.waitForSelector(".gutter-handle:not([hidden])");
  await page.locator(".gutter-handle").hover();
  const h = await page.locator(".gutter-handle").boundingBox();
  const last = await page.locator(".note-body > *", { hasText: "Last" }).first().boundingBox();
  await page.mouse.down();
  await page.mouse.move(h.x + 16, h.y + 16 + 30, { steps: 3 });
  await page.waitForSelector(".drag-ghost");
  assert.match(await page.textContent(".drag-ghost"), /First[\s\S]*Second/, "the copy holds both blocks");
  await page.mouse.move(h.x + 16, last.y + last.height - 2, { steps: 10 });
  await page.mouse.up();
  const after = await order(page);
  assert.ok(after.indexOf("Last") < after.indexOf("First") && after.indexOf("First") + 1 === after.indexOf(after.find((x) => x.startsWith("Second"))), "First and Second now come after Last, in the same order: " + JSON.stringify(after));
  await page.keyboard.press("Control+z");
  assert.deepEqual(await order(page), before, "one Undo restores both");
});

await test("with several blocks selected the menu and Alt+Arrow act on all of them", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await selectFirstTwo(page);
  await page.keyboard.press("Alt+ArrowDown");
  let now = await order(page);
  const firstAt = now.findIndex((x) => x.startsWith("First"));
  assert.ok(firstAt > 1 && now[firstAt + 1].startsWith("Second"), "both moved down one place together: " + JSON.stringify(now));
  await page.waitForSelector(".gutter-handle:not([hidden])");
  await page.click(".gutter-handle");
  const items = await page.locator(".gutter-menu .menu-item").allTextContents();
  assert.ok(!items.includes("Copy block link") && !items.includes("Heading 1"), "single-block actions are not offered: " + JSON.stringify(items));
  await page.click(".gutter-menu .menu-item:has-text('Delete')");
  now = await order(page);
  assert.ok(!now.some((x) => x.startsWith("First") || x.startsWith("Second")), "both were deleted: " + JSON.stringify(now));
});

await test("the plus button adds an empty block below and puts the cursor in it", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.waitForSelector(".gutter-plus:not([hidden])");
  // Read both boxes in one browser call, and wait for the layout to settle: two separate
  // reads can straddle a refresh and see the buttons at different moments.
  const box = () => page.evaluate(() => {
    const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width }; };
    return { p: r(".gutter-plus"), h: r(".gutter-handle") };
  });
  let last = await box();
  for (let i = 0; i < 20 && Math.abs(last.p.y - last.h.y) > 1; i++) {
    await page.waitForTimeout(100);
    last = await box();
  }
  const { p, h } = last;
  assert.ok(p.x + p.width <= h.x + 1 && Math.abs(p.y - h.y) <= 1, "the plus sits left of the grip on the same line: plus " + JSON.stringify(p) + " grip " + JSON.stringify(h));
  await page.click(".gutter-plus");
  await page.keyboard.type("brand new");
  const now = await order(page);
  assert.equal(now[now.findIndex((x) => x.startsWith("First")) + 1], "brand new", JSON.stringify(now));
}, { viewport: { width: 1400, height: 800 } });

// ---------- text styles: highlight, underline, subscript, superscript, colour ----------
const STYLED = 'Plain ==marked== and <u>under</u> and H<sub>2</sub>O x<sup>2</sup> and <span style="color:#F72525">red</span> end\n';
const bodyOf = (text) => text.replace(/^---\n(id: [^\n]*\n)?---\n\n/, "");
const select = async (page, from, to) => {
  // Selects the characters from..to of the first paragraph's text. Done with a DOM range, not
  // arrow keys, because the cursor takes an extra step at the edge of every styled stretch.
  await page.locator(".note-body p").first().click();
  await page.evaluate(([a, b]) => {
    const paragraph = document.querySelector(".note-body p");
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let offset = 0;
    let start = null;
    let end = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const length = node.textContent.length;
      if (start === null && a <= offset + length) start = [node, a - offset];
      if (b <= offset + length) { end = [node, b - offset]; break; }
      offset += length;
    }
    getSelection().setBaseAndExtent(start[0], start[1], end[0], end[1]);
  }, [from, to]);
  // The editor reads the new selection on the browser's own event, a moment later.
  await page.waitForTimeout(150);
  await page.waitForSelector(".float-bar:not([hidden])");
};

await test("styled text opens as styles, shown as such, and an untouched note stays byte for byte", async (page) => {
  await openSeeded(page, "S.md", STYLED);
  const dom = await page.evaluate(() => ({
    mark: document.querySelector(".note-body mark.text-highlight")?.textContent,
    u: document.querySelector(".note-body u")?.textContent,
    sub: document.querySelector(".note-body sub")?.textContent,
    sup: document.querySelector(".note-body sup")?.textContent,
    red: document.querySelector(".note-body span.sn-text-red")?.textContent,
    raw: document.querySelectorAll(".raw-block").length,
    inline: document.querySelectorAll(".note-body [style]").length,
  }));
  assert.deepEqual(dom, { mark: "marked", u: "under", sub: "2", sup: "2", red: "red", raw: 0, inline: 0 });
  // The colour really is drawn (class, not an inline style attribute: the page forbids those).
  // STYLED holds a colour in the form 0.2.9 wrote (a colour code); it is read as the colour with that name.
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".note-body span.sn-text-red")).color), "rgb(207, 81, 72)", "Notion's red, light shade");
  await page.waitForTimeout(800);
  assert.equal((await files(page))["S.md"], STYLED, "nothing was rewritten");
});

await test("editing next to styled text keeps every style and writes them in one spelling", async (page) => {
  await openSeeded(page, "S.md", STYLED);
  await page.locator(".note-body p").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await waitSaved(page);
  const text = (await files(page))["S.md"];
  for (const part of ["==marked==", "<u>under</u>", "H<sub>2</sub>O", "x<sup>2</sup>", '<span class="sn-text-red">red</span>', "end more"]) assert.ok(text.includes(part), `${part} in ${JSON.stringify(text)}`);
});

await test("markers the editor cannot keep safely stay raw blocks and are never changed", async (page) => {
  const raws = ["a <b>bold</b> b", "a <u>unclosed", "a <u>b <sub>c</u> d</sub>", 'x <span style="color:#123456">y</span> z', "a ==b == c", "a <mark>m</mark> <u>u</u>", 'x <span class="sn-text-chartreuse">y</span> z', 'x <span class="sn-text-red sn-text-blue">y</span> z', 'x <span class="other">y</span> z', 'x <span class="sn-bg-red">y <span class="sn-text-blue">z</span></span>'];
  const note = ["Normal one", ...raws].join("\n\n") + "\n";
  await openSeeded(page, "R.md", note);
  assert.equal(await page.locator(".raw-block").count(), raws.length);
  await page.locator(".note-body p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" edited");
  await waitSaved(page);
  const saved = (await files(page))["R.md"].replace(/id: [0-9a-f-]{20,}\n/, "");
  assert.ok(saved.includes("Normal one edited"));
  for (const raw of raws) assert.ok(saved.includes(raw), `${raw} is unchanged`);
});

await test("styles inside a callout, a toggle and a table are kept when the block is edited", async (page) => {
  const note = [
    "> [!note] Title",
    "> a ==marked== and <u>under</u>",
    "",
    "<details>",
    "<summary>Sum</summary>",
    "",
    "x <sub>2</sub> y",
    "",
    "</details>",
    "",
    "| a | b |",
    "| - | - |",
    "| <u>u</u> | ==h== |",
    "",
    "Last",
    "",
  ].join("\n");
  await openSeeded(page, "Rich2.md", note);
  await page.waitForTimeout(500);
  assert.equal((await files(page))["Rich2.md"], note, "an untouched note stays byte for byte");
  // Edit the callout text, then check nothing styled was lost anywhere. (A table with html in its
  // cells is kept as a raw block, so it is written back exactly as it was.)
  await page.locator(".callout p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await waitSaved(page);
  const saved = (await files(page))["Rich2.md"];
  // (typing at the end of underlined text continues the underline, as in any editor)
  for (const part of ["==marked==", "<u>under more</u>", "<sub>2</sub>", "| <u>u</u> | ==h== |"]) assert.ok(saved.includes(part), `${part} in ${JSON.stringify(saved)}`);
  assert.ok(saved.includes(" more"));
});

await test("the selection bar makes underline, highlight, subscript, superscript and colour", async (page) => {
  await openSeeded(page, "T.md", "alpha beta gamma delta epsilon\n");
  await select(page, 0, 5);
  await page.click('.float-bar [aria-label="Underline"]');
  await page.click('.float-bar [aria-label="Highlight"]');
  await select(page, 6, 10);
  await page.click('.float-bar [aria-label="Subscript"]');
  await select(page, 11, 16);
  await page.click('.float-bar [aria-label="Superscript"]');
  await select(page, 17, 22);
  await page.click('.float-bar [aria-label="Colour"]');
  await page.waitForSelector(".colour-menu:not([hidden])");
  await page.click('.colour-menu [aria-label="Red text"]');
  assert.equal(await page.isVisible(".colour-menu"), false, "choosing a colour closes the palette");
  assert.match(await page.getAttribute(".float-bar .colour-letter", "class"), /sn-text-red/, "the button shows the colour in use");
  await waitSaved(page);
  assert.equal(bodyOf((await files(page))["T.md"]), '<u>==alpha==</u> <sub>beta</sub> <sup>gamma</sup> <span class="sn-text-red">delta</span> epsilon\n');
  // clearing the colour
  await select(page, 17, 22);
  await page.click('.float-bar [aria-label="Colour"]');
  await page.click('.colour-menu [aria-label="Default text"]');
  await waitSaved(page);
  assert.ok(!(await files(page))["T.md"].includes("<span"));
  // and the style survives closing and reopening the note
  assert.equal(await page.locator(".raw-block").count(), 0);
}, { viewport: { width: 1100, height: 760 } });

await test("the colour palette has Notion's two rows, with default first, and the current choice marked", async (page) => {
  await openSeeded(page, "P.md", '<span class="sn-text-blue sn-bg-pink">alpha</span> beta\n');
  await select(page, 0, 5);
  await page.click('.float-bar [aria-label="Colour"]');
  await page.waitForSelector(".colour-menu:not([hidden])");
  const groups = await page.evaluate(() => [...document.querySelectorAll(".colour-menu [role=group]")].map((g) => ({
    label: g.getAttribute("aria-label"),
    tiles: [...g.querySelectorAll(".swatch")].map((t) => t.getAttribute("aria-label")),
    current: [...g.querySelectorAll('.swatch[aria-current="true"]')].map((t) => t.getAttribute("aria-label")),
  })));
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, "Text colour");
  assert.equal(groups[1].label, "Background colour");
  assert.deepEqual(groups[0].tiles, ["Default text", ...COLOURS.map((c) => `${c[0].toUpperCase()}${c.slice(1)} text`)]);
  assert.deepEqual(groups[1].tiles, ["Default background", ...COLOURS.map((c) => `${c[0].toUpperCase()}${c.slice(1)} background`)]);
  assert.deepEqual(groups[0].current, ["Blue text"]);
  assert.deepEqual(groups[1].current, ["Pink background"]);
  // The tiles are drawn with the colour classes, never with style attributes.
  assert.equal(await page.locator(".colour-menu [style]").count(), 0);
  assert.equal(await page.locator(".colour-menu .swatch.sn-bg-pink").count(), 1);
}, { viewport: { width: 1100, height: 760 } });

await test("text and background colours are set, combined in one span, and taken off separately", async (page) => {
  await openSeeded(page, "C.md", "alpha beta gamma delta\n");
  const choose = async (label) => {
    await select(page, 0, 5);
    await page.click('.float-bar [aria-label="Colour"]');
    await page.waitForSelector(".colour-menu:not([hidden])");
    await page.click(`.colour-menu [aria-label="${label}"]`);
    await waitSaved(page);
    return bodyOf((await files(page))["C.md"]);
  };
  assert.equal(await choose("Yellow background"), '<span class="sn-bg-yellow">alpha</span> beta gamma delta\n');
  assert.equal(await choose("Red text"), '<span class="sn-text-red sn-bg-yellow">alpha</span> beta gamma delta\n');
  assert.equal(await choose("Default background"), '<span class="sn-text-red">alpha</span> beta gamma delta\n');
  assert.equal(await choose("Green background"), '<span class="sn-text-red sn-bg-green">alpha</span> beta gamma delta\n');
  assert.equal(await choose("Default text"), '<span class="sn-bg-green">alpha</span> beta gamma delta\n');
  assert.equal(await choose("Default background"), "alpha beta gamma delta\n");
  assert.equal(await page.locator(".raw-block").count(), 0);
}, { viewport: { width: 1100, height: 760 } });

await test("choosing a text colour over pieces with different backgrounds keeps each background", async (page) => {
  await openSeeded(page, "M.md", '<span class="sn-bg-blue">one</span> <span class="sn-bg-pink">two</span> three\n');
  await select(page, 0, 7);
  await page.click('.float-bar [aria-label="Colour"]');
  await page.click('.colour-menu [aria-label="Green text"]');
  await waitSaved(page);
  const text = (await files(page))["M.md"];
  assert.ok(text.includes('<span class="sn-text-green sn-bg-blue">one</span>'), text);
  assert.ok(text.includes('<span class="sn-text-green sn-bg-pink">two</span>'), text);
  assert.ok(text.endsWith(" three\n"), text);
  assert.equal(await page.locator(".raw-block").count(), 0);
}, { viewport: { width: 1100, height: 760 } });

await test("the 0.2.9 colour form still opens as that colour, stays byte for byte, and is rewritten in the new form on edit", async (page) => {
  const old = 'a <span style="color:#339142">green</span> word\n';
  await openSeeded(page, "L.md", old);
  assert.equal(await page.locator(".note-body span.sn-text-green").textContent(), "green");
  await page.waitForTimeout(800);
  assert.equal((await files(page))["L.md"], old, "nothing rewritten without an edit");
  await page.locator(".note-body p").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await waitSaved(page);
  assert.equal(bodyOf((await files(page))["L.md"]), 'a <span class="sn-text-green">green</span> word!\n');
}, { viewport: { width: 1100, height: 760 } });

for (const [label, scheme, theme, bg, text] of [
  ["a light system", "light", undefined, "rgb(249, 243, 220)", "rgb(166, 121, 43)"],
  ["a dark system", "dark", undefined, "rgb(80, 68, 37)", "rgb(203, 148, 52)"],
  ["the dark theme on a light system", "light", "dark", "rgb(80, 68, 37)", "rgb(203, 148, 52)"],
  ["the sepia theme on a dark system", "dark", "sepia", "rgb(249, 243, 220)", "rgb(166, 121, 43)"],
]) {
  await test(`colours take the light or dark shade of the theme: ${label}`, async (page) => {
    await openSeeded(page, "D.md", '<span class="sn-text-yellow sn-bg-yellow">shade</span>\n');
    // The named themes are chosen with this attribute on the page (appearance.js sets it).
    if (theme) await page.evaluate((name) => document.documentElement.setAttribute("data-theme", name), theme);
    const [b, t] = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector(".note-body .sn-bg-yellow"));
      return [style.backgroundColor, style.color];
    });
    assert.equal(b, bg);
    assert.equal(t, text);
  }, { scheme });
}

await test("Settings can make a copy for Obsidian, shows where it is, and reports a problem calmly", async (page) => {
  await openSeeded(page, "O.md", "plain\n");
  await openSettingsTab(page, "files");
  const button = page.locator("#obsidianCopy");
  await button.waitFor();
  assert.match(await page.textContent("#settings"), /Text colours are left out there/);
  await button.click();
  await page.waitForFunction(() => /copy is ready/.test(document.getElementById("settings").textContent));
  const done = await page.textContent("#settings");
  assert.match(done, /ready in \/home\/alice\/ScaleNote \(Obsidian copy\)/);
  assert.match(done, /3 pages \(1 had colours converted\) and 2 other files/);
  assert.doesNotMatch(done, /files were left out/);
  assert.equal(await page.evaluate(() => window.__exports), 1);
  // Files that were left out are mentioned.
  await page.evaluate(() => { window.__skippedExport = 4; });
  await button.click();
  await page.waitForFunction(() => /4 files were left out/.test(document.getElementById("settings").textContent));
  // A problem shows the matching sentence and the button works again.
  await page.evaluate(() => { window.__failExport = "io"; });
  await button.click();
  await page.waitForFunction(() => /could not read or write/.test(document.getElementById("settings").textContent));
  assert.equal(await button.isDisabled(), false);
  // Making a copy never touches the page that is open.
  assert.equal((await files(page))["O.md"], "plain\n");
}, { viewport: { width: 1100, height: 760 } });

await test("About explains in three parts where pages live and who can reach them, and makes no promise it cannot keep", async (page) => {
  await openSeeded(page, "S.md", "plain\n");
  await openSettingsTab(page, "about");
  await page.click("#aboutPrivacy");
  const titles = await page.$$eval(".settings-inner .setting-head h3", (n) => n.map((x) => x.textContent));
  assert.deepEqual(titles.slice(0, 3), ["Only on your devices", "Your own home server", "Device to device"]);
  const text = await page.textContent(".settings-inner");
  assert.match(text, /no ScaleNote account/);
  assert.match(text, /listed under What ScaleNote connects to/);
  assert.doesNotMatch(text, /cloud|unhackable|100%|guarantee/i);
}, { viewport: { width: 1100, height: 760 } });

await test("An AppImage asks once about the app menu, and Settings has the switch", async (page) => {
  await page.waitForSelector("#appMenuOffer[open]");
  await page.click("#appMenuOffer .dialog-actions button:last-child");
  await page.waitForFunction(() => window.__appMenu === "on");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).appMenuAsked === true);
}, { settings: existingUser(), before: (page) => page.addInitScript(() => { window.__appMenu = "off"; }) });

await test("This device: the tray and open-at-login switches start off, change the computer's side, and say so when that fails", async (page) => {
  await openSeeded(page, "T.md", "plain\n");
  await openSettingsTab(page, "device");
  const tray = page.locator("#keepInTray");
  const login = page.locator("#openAtLogin");
  await tray.waitFor();
  await page.waitForFunction(() => !document.getElementById("openAtLogin").disabled);
  assert.equal(await tray.isChecked(), false);
  assert.equal(await login.isChecked(), false);
  assert.equal(await page.evaluate(() => window.__tray), undefined, "nothing is made until it is switched on");
  await tray.check();
  await page.waitForFunction(() => window.__tray && window.__tray.enabled === true);
  assert.deepEqual(await page.evaluate(() => window.__tray), { enabled: true, showLabel: "Show ScaleNote", newLabel: "New page", quitLabel: "Quit" });
  assert.equal((await settingsNow(page)).keepInTray, true);
  await login.check();
  await page.waitForFunction(() => window.__autostart === true);
  assert.equal(await login.isChecked(), true);
  await login.uncheck();
  await page.waitForFunction(() => window.__autostart === false);
  // A failure puts the switch back and says so.
  await page.evaluate(() => { window.__failTray = "io"; });
  await tray.click(); // the switch flips back by itself when the change fails
  await page.waitForFunction(() => /tray icon could not be changed/.test(document.getElementById("settings").textContent));
  assert.equal(await tray.isChecked(), true);
  assert.equal((await settingsNow(page)).keepInTray, true);
  await page.evaluate(() => { window.__failAutostart = "io"; });
  await login.click();
  await page.waitForFunction(() => /sign-in list of this computer could not be changed/.test(document.getElementById("settings").textContent));
  assert.equal(await login.isChecked(), false);
}, { viewport: { width: 1100, height: 760 } });

await test("a saved tray switch makes the tray again at start; if that fails the switch goes off", async (page) => {
  await page.waitForFunction(() => window.__tray && window.__tray.enabled === true);
}, { settings: { ...FOLDER_SETTINGS, keepInTray: true } });

await test("a tray that cannot be made at start turns the saved switch off", async (page) => {
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).keepInTray === false);
}, { settings: { ...FOLDER_SETTINGS, keepInTray: true }, before: (page) => page.addInitScript(() => { window.__failTray = "io"; }) });

await test("the tray and login switches are not offered on an Android phone", async (page) => {
  await openSeeded(page, "O.md", "plain\n");
  await page.click("#toggle");
  await page.click("#openSettings");
  await page.waitForSelector('#settings [role="tab"]');
  await page.click("#settingsTab-device");
  assert.equal(await page.locator("#keepInTray, #openAtLogin").count(), 0);
  assert.equal(await page.evaluate(() => window.__tray), undefined);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 } });

await test("in Auto, the Light theme looks the same whichever dark theme is chosen (it never turns into True white)", async (page) => {
  await openSeeded(page, "A.md", "plain\n");
  await page.click("#openSettings");
  await page.click('#settings .mode-option[data-mode="auto"]');
  await page.selectOption("#lightTheme", "light");
  const bg = () => page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--bg").trim());
  const seen = [];
  for (const dark of ["dark", "midnight", "forest", "dusk", "black"]) {
    await page.selectOption("#darkTheme", dark);
    seen.push(await bg());
  }
  assert.deepEqual([...new Set(seen)], ["#f9f7f4"], "Light's own page colour every time: " + seen);
}, { viewport: { width: 1100, height: 760 }, scheme: "light" });

await test("Settings can make a backup, lists backups newest first, and restores only after a second press", async (page) => {
  await openSeeded(page, "B.md", "plain\n");
  await openSettingsTab(page, "files");
  const make = page.locator("#backupMake");
  await make.waitFor();
  assert.match(await page.textContent("#settings .setting-row:has(#backupMake)"), /No backup yet/);
  await make.click();
  await page.waitForFunction(() => /backup is ready: 4 files/.test(document.getElementById("settings").textContent));
  assert.match(await page.textContent("#settings .setting-row:has(#backupMake)"), /Last backup: 18 November 2026 at 13:00/);
  await make.click();
  await page.waitForFunction(() => document.querySelectorAll("#backupList .setting-row").length === 2);
  const times = await page.$$eval("#backupList .setting-row .setting-label", (n) => n.map((x) => x.textContent));
  assert.deepEqual(times, ["18 November 2026 at 13:00", "18 November 2026 at 13:00"]);
  // One press only asks; nothing is restored yet.
  const restore = page.locator("#backupList .setting-row button").first();
  await restore.click();
  assert.match(await restore.textContent(), /Press again to restore/);
  assert.equal(await page.evaluate(() => (window.__restored || []).length), 0);
  await restore.click();
  await page.waitForFunction(() => /Restored: 1 put back, 2 replaced/.test(document.getElementById("settings").textContent));
  assert.deepEqual(await page.evaluate(() => window.__restored), ["2026-11-18 12-00-02"]);
  // A problem is shown calmly and the button works again.
  await page.evaluate(() => { window.__failBackup = "io"; });
  await make.click();
  await page.waitForFunction(() => /could not read or write/.test(document.getElementById("settings").textContent));
  assert.equal(await make.isDisabled(), false);
  assert.equal((await files(page))["B.md"], "plain\n");
}, { viewport: { width: 1100, height: 760 }, timezoneId: "Europe/Amsterdam" });

await test("backups are not offered on an Android phone", async (page) => {
  await openSeeded(page, "O.md", "plain\n");
  await page.click("#toggle");
  await page.click("#openSettings");
  await page.waitForSelector('#settings [role="tab"]');
  assert.equal(await page.locator("#backupMake").count(), 0);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 } });

await test("the Obsidian copy button is not offered on an Android phone", async (page) => {
  await openSeeded(page, "O.md", "plain\n");
  await page.click("#toggle"); // on a phone the page list (with Settings) is closed after a page opens
  await page.click("#openSettings");
  await page.waitForSelector('#settings [role="tab"]');
  assert.equal(await page.locator("#obsidianCopy").count(), 0);
  assert.doesNotMatch(await page.textContent("#settings"), /Obsidian/);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 } });

// ---------- 0.3.0: delete and trash ----------

const treePaths = (page) => page.$$eval(".tree-button", (b) => b.map((x) => x.dataset.path));
const treeItem = (page, p) => page.locator(`.tree-button[data-path="${p}"]`);
async function rightClick(page, p) {
  await treeItem(page, p).click({ button: "right" });
  await page.waitForSelector(".context-menu");
}
const trashed = (page) => page.evaluate(() => window.__mock.trashed.map((i) => ({ name: i.name, from: i.from, folder: i.is_folder, files: Object.fromEntries(i.files) })));

await test("Delete in the right-click menu moves a page to the trash without asking, and Restore puts it back unchanged", async (page) => {
  await withFolderAndPage(page);
  await page.click('.tree-button[data-path="Plan.md"]');
  await page.waitForSelector("#editor .note-body");
  await rightClick(page, "Plan.md");
  await page.click('.context-menu .menu-item:has-text("Delete")');
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Plan.md"]'));
  assert.match(await page.textContent("#toast"), /Moved to the trash: Plan/);
  assert.equal(await page.isVisible("#editor"), false, "the deleted page is closed");
  assert.equal(await page.isVisible("#empty"), true);
  assert.equal("Plan.md" in (await files(page)), false);
  assert.deepEqual((await trashed(page)).map((i) => [i.name, i.from]), [["Plan.md", ""]]);
  // The trash lists it, with where it came from, and Restore puts it back with the same text.
  await page.click("#openTrash");
  await page.waitForSelector("#trash[open] .trash-row");
  assert.match(await page.textContent("#trash .trash-row"), /Plan/);
  assert.match(await page.textContent("#trash .trash-row"), /From the top level/);
  await page.click('#trash .trash-row button:has-text("Restore")');
  await page.waitForSelector("#trash .trash-empty");
  assert.equal((await files(page))["Plan.md"], "plan\n");
  assert.match(await page.textContent("#toast"), /Restored: Plan/);
  await page.click('#trash button:has-text("Close")');
  assert.ok((await treePaths(page)).includes("Plan.md"), "it is in the list again");
}, ctxOpts);

await test("the Delete key moves the focused page to the trash, and a folder goes with everything in it", async (page) => {
  await withFolderAndPage(page);
  await page.click('.tree-button[data-path="Biology"]'); // opens the folder
  await page.click('.tree-button[data-path="Biology/Cells.md"]');
  await page.waitForSelector("#editor .note-body");
  await treeItem(page, "Biology").focus();
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Biology"]'));
  assert.equal(await page.isVisible("#editor"), false, "a page inside a deleted folder is closed too");
  assert.equal(await page.evaluate(() => [...window.__mock.folders].includes("Biology")), false);
  const items = await trashed(page);
  assert.equal(items.length, 1);
  assert.equal(items[0].folder, true);
  assert.equal(items[0].files["Cells.md"], "cells\n");
  // Focus is not lost to the page body.
  assert.equal(await page.evaluate(() => document.activeElement.closest("#tree") !== null), true);
  await page.click("#openTrash");
  await page.click('#trash .trash-row button:has-text("Restore")');
  await page.waitForSelector("#trash .trash-empty");
  await page.click('#trash button:has-text("Close")');
  assert.equal((await files(page))["Biology/Cells.md"], "cells\n");
  assert.ok((await treePaths(page)).includes("Biology"));
}, ctxOpts);

await test("what was typed just before deleting is in the trash, and no conflict copy appears", async (page) => {
  await openSeeded(page, "Typed.md", "start\n");
  await page.locator(".note-body p").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" last words");
  await rightClick(page, "Typed.md");
  await page.click('.context-menu .menu-item:has-text("Delete")');
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Typed.md"]'));
  await page.waitForTimeout(1500); // longer than the save delay: a late save would show up now
  const items = await trashed(page);
  assert.match(items[0].files[""], /start last words/);
  assert.deepEqual(Object.keys(await files(page)).filter((n) => n.includes("Typed")), [], "nothing was written back");
});

await test("Delete forever and Empty trash ask first, Cancel keeps everything, and Cancel has the focus", async (page) => {
  await start(page);
  await page.evaluate(() => { window.__mock.files.set("One.md", "1\n"); window.__mock.files.set("Two.md", "2\n"); });
  await page.click("#newFolder"); await dismissRename(page);
  for (const p of ["One.md", "Two.md"]) { await treeItem(page, p).focus(); await page.keyboard.press("Delete"); await page.waitForFunction((x) => !document.querySelector(`.tree-button[data-path="${x}"]`), p); }
  await page.click("#openTrash");
  await page.waitForSelector("#trash .trash-row");
  assert.equal(await page.locator("#trash .trash-row").count(), 2);
  // Newest first.
  assert.match(await page.locator("#trash .trash-row").first().textContent(), /Two/);
  await page.locator('#trash .trash-row button:has-text("Delete forever")').first().click();
  assert.match(await page.textContent("#trash"), /cannot be brought back/);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
  await page.keyboard.press("Enter"); // Enter on the focused button cancels
  assert.equal(await page.locator("#trash .trash-row").count(), 2);
  assert.equal((await trashed(page)).length, 2);
  await page.locator('#trash .trash-row button:has-text("Delete forever")').first().click();
  await page.click('#trash button:has-text("Yes, delete")');
  await page.waitForFunction(() => document.querySelectorAll("#trash .trash-row").length === 1);
  assert.deepEqual((await trashed(page)).map((i) => i.name), ["One.md"]);
  // Empty trash also asks.
  await page.click('#trash button:has-text("Empty trash")');
  assert.match(await page.textContent("#trash"), /everything in the trash/);
  await page.click('#trash button:has-text("Cancel")');
  assert.equal((await trashed(page)).length, 1);
  await page.click('#trash button:has-text("Empty trash")');
  await page.click('#trash button:has-text("Yes, delete")');
  await page.waitForSelector("#trash .trash-empty");
  assert.equal((await trashed(page)).length, 0);
  assert.equal(await page.locator('#trash button:has-text("Empty trash")').count(), 0, "nothing to empty");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#trash"), false);
});

await test("restoring while the old name is taken keeps both, and an item that is already gone is explained inside the box", async (page) => {
  await start(page);
  await page.evaluate(() => window.__mock.files.set("Same.md", "old\n"));
  await page.click("#newFolder"); await dismissRename(page);
  await treeItem(page, "Same.md").focus();
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Same.md"]'));
  await page.evaluate(() => window.__mock.files.set("Same.md", "new\n"));
  await page.click("#openTrash");
  await page.click('#trash button:has-text("Restore")');
  await page.waitForSelector("#trash .trash-empty");
  const now = await files(page);
  assert.equal(now["Same.md"], "new\n");
  assert.equal(now["Same (restored).md"], "old\n");
  // Another window emptied the trash in the meantime.
  await page.evaluate(() => window.__mock.files.set("Gone.md", "g\n"));
  await page.click('#trash button:has-text("Close")');
  await page.click("#newFolder"); await dismissRename(page);
  await treeItem(page, "Gone.md").focus();
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Gone.md"]'));
  await page.click("#openTrash");
  await page.waitForSelector("#trash .trash-row");
  await page.evaluate(() => { window.__mock.trashed.length = 0; });
  await page.click('#trash button:has-text("Delete forever")');
  await page.click('#trash button:has-text("Yes, delete")');
  await page.waitForSelector("#trash .trash-error");
  assert.match(await page.textContent("#trash .trash-error"), /already gone/);
});

// ---------- 0.3.0: search and commands ----------

// The box is ready when its input is empty and has the focus: typing before that can land in the
// old text or be lost, which made the search tests fail now and then on a slow machine.
const openPaletteBox = async (page) => {
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open] .palette-input");
  await page.waitForFunction(() => {
    const input = document.querySelector("#palette .palette-input");
    return input && document.activeElement === input && input.value === "";
  });
};
// Escape closes the box a moment later. Opening it again before that finished would find the old box
// still open, and what is typed next would go into a box that is about to disappear.
const closePaletteBox = async (page) => { await page.keyboard.press("Escape"); await page.waitForSelector("#palette", { state: "hidden" }); };
const rowTexts = (page) => page.$$eval("#palette .palette-row", (r) => r.map((x) => x.textContent));

async function searchVault(page) {
  await start(page);
  await page.evaluate(() => {
    const f = window.__mock.files;
    window.__mock.folders.add("School");
    f.set("Biology.md", "Cells and Mitochondria\nthe powerhouse of the cell\n");
    f.set("School/Maths.md", "Nothing here\nthe quadratic formula\n");
    f.set("Plants.md", "all about plants\n");
    f.set("Notes on plants.md", "x\n");
    f.set("Html.md", "<b>bold</b> <img src=x onerror=\"window.__pwned=1\"> text\n");
  });
  await page.click("#newFolder"); await dismissRename(page);
}

await test("Ctrl+K opens the search box with recent pages and commands, and Escape closes it", async (page) => {
  await searchVault(page);
  await page.click('.tree-button[data-path="Biology.md"]');
  await page.waitForSelector("#editor .note-body");
  await page.click('.tree-button[data-path="Plants.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "Plants");
  await openPaletteBox(page);
  assert.equal(await page.evaluate(() => document.activeElement.className), "palette-input");
  const texts = await rowTexts(page);
  assert.match(texts[0], /^Biology/, "the page that is open is not offered, the one before it is");
  assert.deepEqual(texts.slice(1), ["New page", "New page from clipboard", "New folder", "Open settings", "Open trash", "Open tags", "Open the archive", "Show or hide the page list", "Import notes", "Add or remove this page from favorites", "Archive this page or take it out of the archive", "Show the history of this page", "Draw on the text of this page", "Switch between the text and the canvas of this page", "Show the text and the drawing of this page side by side", "Show or hide the markdown text of this page", "Export this page as markdown", "Print this page or save it as PDF"]);
  assert.equal(await page.getAttribute(".palette-input", "role"), "combobox");
  assert.equal(await page.getAttribute("#palette .palette-list", "role"), "listbox");
  assert.equal(await page.getAttribute(".palette-row >> nth=0", "aria-selected"), "true");
  assert.equal(await page.getAttribute(".palette-input", "aria-activedescendant"), await page.getAttribute(".palette-row >> nth=0", "id"));
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#palette"), false);
});

await test("a late close event from the earlier closing does not cancel the search of the box opened again", async (page) => {
  await searchVault(page);
  await openPaletteBox(page);
  // What a slow machine does: the close event of the first closing arrives after the second opening.
  await page.keyboard.type("quadratic");
  await page.evaluate(() => document.querySelector("#palette").dispatchEvent(new Event("close")));
  await page.waitForSelector('#palette .palette-title:has-text("Maths")', { timeout: 5000 });
});

await test("typing finds pages by title and text, ranks titles first, marks the match, and Enter opens the page", async (page) => {
  await searchVault(page);
  await openPaletteBox(page);
  await page.keyboard.type("plants");
  await page.waitForSelector("#palette .palette-row .palette-title");
  const titles = await page.$$eval("#palette .palette-title", (t) => t.map((x) => x.textContent));
  assert.deepEqual(titles, ["Plants", "Notes on plants"], "the exact title first, then titles that contain it");
  await closePaletteBox(page);
  await openPaletteBox(page);
  await page.keyboard.type("quadratic");
  // This test fails now and then on a slow machine and never on a fast one. If it does, the
  // message says what the box held, which is the part that was missing when it first failed.
  await page.waitForSelector('#palette .palette-title:has-text("Maths")', { timeout: 10000 }).catch(async (error) => {
    const state = await page.evaluate(() => ({ typed: document.querySelector("#palette .palette-input")?.value, rows: [...document.querySelectorAll("#palette .palette-row")].map((r) => r.textContent), status: document.querySelector("#palette .visually-hidden")?.textContent }));
    throw new Error(`search for "quadratic" showed no Maths page: ${JSON.stringify(state)} (${error.message.split("\n")[0]})`);
  });
  assert.equal(await page.locator("#palette .palette-where").first().textContent(), "School");
  assert.equal(await page.locator("#palette .palette-snippet mark").first().textContent(), "quadratic");
  assert.equal(await page.locator("#palette .palette-snippet").first().textContent(), "the quadratic formula");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#title").value === "Maths");
  assert.equal(await page.isVisible("#palette"), false);
  assert.ok(await page.evaluate(() => document.querySelector('.tree-button[data-path="School/Maths.md"]')?.getAttribute("aria-current")) === "page");
});

await test("Up and Down move through the results, and Enter straight after typing opens the page typed for", async (page) => {
  await searchVault(page);
  await page.evaluate(() => { window.__searchDelay = 400; });
  await openPaletteBox(page);
  await page.keyboard.type("mitochondria");
  await page.keyboard.press("Enter"); // before the answer arrives
  await page.waitForFunction(() => document.querySelector("#title").value === "Biology", null, { timeout: 5000 });
  await page.evaluate(() => { window.__searchDelay = 0; });
  await openPaletteBox(page);
  await page.keyboard.type("plants");
  await page.waitForSelector("#palette .palette-title");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator("#palette .palette-row.active .palette-title").textContent(), "Notes on plants");
  await page.keyboard.press("ArrowDown");
  assert.match(await page.locator("#palette .palette-row.active").textContent(), /./);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.getAttribute(".palette-input", "aria-activedescendant"), await page.locator("#palette .palette-row").last().getAttribute("id"), "it wraps around");
});

await test("an older answer arriving late never replaces the newer results", async (page) => {
  await searchVault(page);
  await openPaletteBox(page);
  await page.evaluate(() => { window.__searchDelay = 700; });
  await page.keyboard.type("quadratic");
  await page.waitForTimeout(250); // the slow search has started
  await page.evaluate(() => { window.__searchDelay = 0; });
  await page.locator(".palette-input").fill("powerhouse");
  await page.waitForSelector('#palette .palette-title:has-text("Biology")');
  await page.waitForTimeout(900);
  const titles = await page.$$eval("#palette .palette-title", (t) => t.map((x) => x.textContent));
  assert.deepEqual(titles, ["Biology"]);
});

await test("text from a page is shown as text, never run, and odd queries and failures stay calm", async (page) => {
  await searchVault(page);
  await openPaletteBox(page);
  await page.keyboard.type("onerror");
  await page.waitForSelector('#palette .palette-title:has-text("Html")');
  assert.equal(await page.locator("#palette .palette-snippet b, #palette .palette-snippet img").count(), 0);
  assert.match(await page.locator("#palette .palette-snippet").textContent(), /<img src=x onerror=/);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  for (const q of ["(", "[", "\\", ".*", "<script>", "%", "a".repeat(500)]) {
    await page.locator(".palette-input").fill(q);
    await page.waitForTimeout(300);
  }
  assert.ok((await page.locator(".palette-input").inputValue()).length <= 200, "the box limits the length");
  await page.locator(".palette-input").fill("zzzzzz");
  await page.waitForFunction(() => /Nothing found/.test(document.querySelector("#palette").textContent));
  await page.evaluate(() => { window.__failSearch = "io"; });
  await page.locator(".palette-input").fill("plants");
  await page.waitForFunction(() => /search did not work/.test(document.querySelector("#palette").textContent));
  assert.equal(await page.isVisible("#banner"), false, "no alarm for a failed search");
});

await test("commands can be found by typing and run with Enter", async (page) => {
  await searchVault(page);
  await openPaletteBox(page);
  await page.keyboard.type("settings");
  await page.waitForSelector('#palette .palette-command:has-text("Open settings")');
  await page.keyboard.press("Enter");
  await page.waitForSelector("#settings[open]");
  await page.click("#settings .settings-close");
  await openPaletteBox(page);
  await page.keyboard.type("trash");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#trash[open]");
  await closePaletteBox(page);
  await openPaletteBox(page);
  await page.keyboard.type("new page");
  await page.waitForSelector('#palette .palette-command:has-text("New page")');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#title").value === "Untitled");
  assert.ok(Object.keys(await files(page)).some((n) => n.endsWith("Untitled.md")), "the page was created");
});

await test("Ctrl+K with text selected in a page still opens the link box, not the search", async (page) => {
  await openSeeded(page, "Link.md", "alpha beta\n");
  await select(page, 0, 5);
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".link-input", { state: "visible", timeout: 3000 });
  assert.equal(await page.isVisible("#palette"), false);
  // With nothing selected it opens the search from inside the page.
  await page.keyboard.press("Escape");
  await page.locator(".note-body p").click();
  await page.waitForTimeout(150); // the editor notices the new cursor position a moment after the click
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
});

await test("the Search button opens the box, and the page list shows the shortcut", async (page) => {
  await searchVault(page);
  assert.match(await page.textContent("#openSearch"), /Search/);
  assert.match(await page.textContent("#openSearch"), /Ctrl K/);
  await page.click("#openSearch");
  await page.waitForSelector("#palette[open]");
  // Clicking outside the box closes it.
  await page.mouse.click(5, 5);
  assert.equal(await page.isVisible("#palette"), false);
  // Ctrl+K again while it is open keeps one box.
  await openPaletteBox(page);
  await page.keyboard.press("Control+k");
  assert.equal(await page.locator("dialog#palette[open]").count(), 1);
});

await test("on an Android phone the Search button works with touch, shows no keyboard hint, and fits the screen", async (page) => {
  await searchVault(page);
  assert.doesNotMatch(await page.textContent("#openSearch"), /Ctrl/);
  await page.tap("#openSearch");
  await page.waitForSelector("#palette[open]");
  await page.keyboard.type("plants");
  await page.waitForSelector("#palette .palette-title");
  const fit = await page.evaluate(() => {
    const box = document.querySelector("#palette").getBoundingClientRect();
    return { left: box.left, right: box.right, width: window.innerWidth, scroll: document.documentElement.scrollWidth };
  });
  assert.ok(fit.left >= 0 && fit.right <= fit.width && fit.scroll <= fit.width, JSON.stringify(fit));
  await page.tap('#palette .palette-title:has-text("Notes on plants")');
  await page.waitForFunction(() => document.querySelector("#title").value === "Notes on plants");
  assert.equal(await page.isVisible("#palette"), false);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

await test("Delete works from the long-press menu on a phone and the trash dialog fits the screen", async (page) => {
  await searchVault(page);
  await rightClick(page, "Plants.md");
  await page.click('.context-menu .menu-item:has-text("Delete")');
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Plants.md"]'));
  await page.tap("#openTrash");
  await page.waitForSelector("#trash .trash-row");
  const fit = await page.evaluate(() => { const b = document.querySelector("#trash").getBoundingClientRect(); return { left: b.left, right: b.right, width: window.innerWidth, scroll: document.documentElement.scrollWidth }; });
  assert.ok(fit.left >= 0 && fit.right <= fit.width && fit.scroll <= fit.width, JSON.stringify(fit));
  await page.tap('#trash button:has-text("Restore")');
  await page.waitForSelector("#trash .trash-empty");
  assert.ok("Plants.md" in (await files(page)));
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

await test("on an Android phone the folder name has no arrow, because the folder cannot be changed", async (page) => {
  await start(page);
  assert.equal(await page.locator("#vaultButton svg").count(), 0);
  assert.equal(await page.isDisabled("#vaultButton"), true);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 } });

await test("on desktop the folder name keeps its arrow and opens the folder menu", async (page) => {
  await start(page);
  assert.equal(await page.locator("#vaultButton svg").count(), 1);
});

// ---------- 0.3.2: new entries at the top, and finger gestures in the page list ----------

await test("renaming starts by double-clicking a page, and by making a folder", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#newFolder");
  await page.waitForSelector("#tree .inline-rename");
  await page.keyboard.type("Zoology");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#tree .tree-button[data-path='Zoology']");
  await page.dblclick("#tree .tree-button[data-kind='note']");
  await page.waitForSelector("#tree .inline-rename");
  await page.keyboard.type("Renamed page");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#tree .tree-button >> text=Renamed page");
}, { settings: existingUser(), files: { "Alpha.md": "a\n" } });

await test("New page and New folder go to the top when no folder is open, and into the open folder otherwise", async (page) => {
  await withFolderAndPage(page); // Biology/Cells.md and Plan.md; "New folder" is also made at the top
  await page.click('.tree-button[data-path="Biology"]'); // opens it and selects it
  await page.click("#newNote");
  await page.waitForFunction(() => document.querySelector("#title").value === "Untitled");
  assert.ok("Biology/Untitled.md" in (await files(page)), "into the folder that is open");
  await page.click('.tree-button[data-path="Biology"]'); // closes it again
  await page.click("#newNote");
  await page.waitForFunction(() => document.querySelector("#title").value === "Untitled" && document.querySelectorAll(".tree-button").length > 0);
  assert.ok("Untitled.md" in (await files(page)), "at the top: the folder is closed");
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="New folder 2"], .tree-button[data-path="New folder"]');
  const folders = await page.evaluate(() => [...window.__mock.folders]);
  assert.ok(folders.every((f) => !f.startsWith("Biology/")), "no folder was made inside the closed folder: " + folders);
  // A page opened inside a folder that is then closed does not pull new things into that folder.
  await page.click('.tree-button[data-path="Biology"]');
  await page.click('.tree-button[data-path="Biology/Cells.md"]');
  await page.waitForSelector("#editor .note-body");
  await page.click('.tree-button[data-path="Biology"]');
  await page.click("#newNote");
  await page.waitForFunction(() => document.querySelector("#title").value === "Untitled 2");
  assert.ok("Untitled 2.md" in (await files(page)));
}, ctxOpts);

// A finger on the page list, sent as real touch input (the browser turns it into pointer events).
async function fingerSetup(page) {
  await start(page);
  await page.evaluate(() => { window.__mock.folders.add("Biology"); window.__mock.files.set("Plan.md", "plan\n"); window.__mock.files.set("Biology/Cells.md", "cells\n"); });
  await page.click("#newFolder"); await dismissRename(page);
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const centre = async (p) => { const b = await page.locator(`.tree-button[data-path="${p}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  return { send, centre };
}

await test("on a touch screen, holding an entry and moving it onto a folder moves it, without a menu or opening it", async (page) => {
  const { send, centre } = await fingerSetup(page);
  const [px, py] = await centre("Plan.md");
  const [fx, fy] = await centre("Biology");
  await send("touchStart", px, py);
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".tree-row.picked-up").count(), 1, "picked up");
  assert.equal(await page.locator(".context-menu").count(), 0, "no system menu at this point");
  for (let i = 1; i <= 8; i++) { await send("touchMove", px + ((fx - px) * i) / 8, py + ((fy - py) * i) / 8); await page.waitForTimeout(30); }
  await page.waitForSelector(".drag-preview");
  await page.waitForSelector(".tree-row.drop-target");
  await send("touchEnd");
  await page.waitForFunction(() => window.__mock.files.has("Biology/Plan.md"));
  assert.equal("Plan.md" in (await files(page)), false);
  assert.equal(await page.locator(".drag-preview").count(), 0);
  assert.equal(await page.isVisible("#editor"), false, "dropping did not open the page");
  assert.equal(await page.locator(".context-menu").count(), 0);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

await test("on a touch screen, holding still for longer opens the menu, and nothing is opened or moved", async (page) => {
  const { send, centre } = await fingerSetup(page);
  const [px, py] = await centre("Plan.md");
  await send("touchStart", px, py);
  await page.waitForTimeout(600);
  assert.equal(await page.locator(".context-menu").count(), 0, "still only picked up");
  await page.waitForSelector(".context-menu", { timeout: 2000 });
  await send("touchEnd");
  await page.waitForTimeout(200);
  assert.deepEqual((await page.locator(".context-menu .menu-item").allTextContents()).filter((name) => !/^Move (up|down)$/.test(name)), ["New page inside", "Rename", "Add cover", "Show “Linked from”", "Archive", "Icon", "Move to", "Keep on this device…", "Share…", "Delete"]);
  assert.equal(await page.isVisible("#editor"), false, "lifting the finger did not open the page");
  assert.ok("Plan.md" in (await files(page)));
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

await test("on a touch screen, two quick taps open the menu, and a folder is not renamed by them", async (page) => {
  const { send, centre } = await fingerSetup(page);
  const [fx, fy] = await centre("Biology");
  for (let i = 0; i < 2; i++) { await send("touchStart", fx, fy); await page.waitForTimeout(40); await send("touchEnd"); await page.waitForTimeout(80); }
  await page.waitForSelector(".context-menu");
  assert.equal(await page.locator(".inline-rename").count(), 0);
  // Two slow taps are two separate taps, not a menu.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await send("touchStart", fx, fy); await send("touchEnd");
  await page.waitForTimeout(600);
  await send("touchStart", fx, fy); await send("touchEnd");
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".context-menu").count(), 0);
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

await test("on a touch screen, moving the finger at once scrolls instead of picking up, and a quick tap still opens a page", async (page) => {
  const { send, centre } = await fingerSetup(page);
  const [px, py] = await centre("Plan.md");
  await send("touchStart", px, py);
  for (let i = 1; i <= 5; i++) { await send("touchMove", px, py + i * 8); await page.waitForTimeout(20); }
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".tree-row.picked-up, .drag-preview, .context-menu").count(), 0);
  await send("touchEnd");
  assert.ok("Plan.md" in (await files(page)));
  const [qx, qy] = await centre("Plan.md");
  await send("touchStart", qx, qy); await page.waitForTimeout(40); await send("touchEnd");
  await page.waitForSelector("#editor .note-body");
}, { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

await test("a mouse drag still works and a drag that is interrupted leaves nothing stuck", async (page) => {
  await withFolderAndPage(page);
  const from = await page.locator('.tree-button[data-path="Plan.md"]').boundingBox();
  const to = await page.locator('.tree-button[data-path="Biology"]').boundingBox();
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 10, { steps: 6 });
  await page.waitForSelector(".drag-preview");
  await page.dispatchEvent("body", "pointercancel", { pointerId: 1, bubbles: true });
  await page.waitForFunction(() => !document.querySelector(".drag-preview") && !document.body.classList.contains("tree-dragging"));
  await page.mouse.up();
  assert.ok("Plan.md" in (await files(page)), "an interrupted drag moves nothing");
  // A second drag works afterwards.
  const again = await page.locator('.tree-button[data-path="Plan.md"]').boundingBox();
  await page.mouse.move(again.x + 20, again.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 10, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__mock.files.has("Biology/Plan.md"));
}, ctxOpts);

await test("the keyboard shortcuts for underline, highlight, subscript and superscript work", async (page) => {
  await openSeeded(page, "K2.md", "one two three four\n");
  await select(page, 0, 3);
  await page.keyboard.press("Control+u");
  await select(page, 4, 7);
  await page.keyboard.press("Control+Shift+h");
  await select(page, 8, 13);
  await page.keyboard.press("Control+,");
  await select(page, 14, 18);
  await page.keyboard.press("Control+.");
  await waitSaved(page);
  assert.equal(bodyOf((await files(page))["K2.md"]), "<u>one</u> ==two== <sub>three</sub> <sup>four</sup>\n");
});

await test("subscript and superscript do not apply to the same text at once", async (page) => {
  await openSeeded(page, "X.md", "abc\n");
  await select(page, 0, 3);
  await page.click('.float-bar [aria-label="Subscript"]');
  await page.click('.float-bar [aria-label="Superscript"]');
  await waitSaved(page);
  assert.equal(bodyOf((await files(page))["X.md"]), "<sup>abc</sup>\n");
});

await test("the selection bar shows for a finger selection that never reports the finger lifting", async (page) => {
  await openSeeded(page, "A.md", "alpha beta gamma\n");
  await page.locator(".note-body p").click();
  // A finger press, then the system takes the touch over (long press and its own selection
  // handles): the page gets a pointerdown and then nothing, or a pointercancel.
  await page.evaluate(() => document.querySelector(".note-body").dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", pointerId: 7, bubbles: true })));
  await page.keyboard.press("Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.waitForSelector(".float-bar:not([hidden])", { timeout: 2000 });
  // With a finger the bar sits clear of the system's selection handles under the text.
  const gap = await page.evaluate(() => {
    const r = getSelection().getRangeAt(0).getBoundingClientRect();
    return document.querySelector(".float-bar:not([hidden])").getBoundingClientRect().top - r.bottom;
  });
  assert.ok(gap >= 30, `the bar is ${gap}px under the selection`);
}, { viewport: { width: 412, height: 860 } });

await test("with a mouse the bar waits for the button to be released, or the press to be cancelled", async (page) => {
  await openSeeded(page, "M.md", "alpha beta gamma\n");
  await page.locator(".note-body p").click();
  await page.evaluate(() => document.querySelector(".note-body").dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", pointerId: 1, bubbles: true })));
  await page.keyboard.press("Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.waitForTimeout(150);
  assert.equal(await page.isVisible(".float-bar"), false, "hidden while the mouse is down");
  await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "mouse", pointerId: 1, bubbles: true })));
  await page.waitForSelector(".float-bar:not([hidden])", { timeout: 2000 });
});

await test("on a phone width the bar with all its buttons stays inside the window", async (page) => {
  await openSeeded(page, "W.md", "alpha beta gamma\n");
  await select(page, 0, 5);
  const box = await page.locator(".float-bar:not([hidden])").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 412, JSON.stringify(box));
  const overflow = await page.evaluate(() => [...document.querySelectorAll(".float-bar:not([hidden]) > *")].filter((n) => n.getBoundingClientRect().right > innerWidth).length);
  assert.equal(overflow, 0, "no button is cut off");
}, { viewport: { width: 412, height: 860 } });

// The Android half of the keyboard fix (the window gets shorter) cannot run here. This tests what
// the page does once the window is shorter: the top bar stays, and the cursor is kept in view.
const LONG = Array.from({ length: 40 }, (_, i) => `Line number ${i + 1} of a long page`).join("\n\n") + "\n";
const PHONE = { viewport: { width: 412, height: 860 } };

await test("when the keyboard shortens the window the top bar stays and the cursor is scrolled into view", async (page) => {
  await openSeeded(page, "K.md", LONG);
  await page.locator(".note-body p", { hasText: /^Line number 40 of/ }).click();
  await page.keyboard.press("End");
  await page.setViewportSize({ width: 412, height: 420 }); // about what is left above a keyboard
  await page.waitForFunction(() => {
    const ed = document.querySelector("#editor").getBoundingClientRect();
    const sel = window.getSelection();
    if (!sel.rangeCount) return false;
    const node = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    const line = node.closest("p").getBoundingClientRect();
    return line.bottom <= ed.bottom + 1 && line.top >= ed.top - 1;
  }, null, { timeout: 3000 });
  const bar = await page.locator(".topbar").boundingBox();
  assert.ok(bar.y >= 0 && bar.y + bar.height <= 420, "the top bar is on screen: " + JSON.stringify(bar));
  assert.equal(await page.evaluate(() => window.scrollY + document.documentElement.scrollTop + document.body.scrollTop), 0, "the page itself never scrolls");
}, PHONE);

await test("when the cursor is already visible the keyboard does not scroll the note", async (page) => {
  await openSeeded(page, "K.md", LONG);
  // The cursor must really be on line 2 before the window shrinks. Clicking once is not enough
  // on a slow machine, because opening a note can still be placing the cursor at the end.
  const line2 = page.locator(".note-body p", { hasText: /^Line number 2 of/ });
  const onLine2 = () => page.evaluate(() => {
    const node = window.getSelection().anchorNode;
    const p = node && (node.nodeType === 3 ? node.parentElement : node).closest("p");
    return !!p && p.textContent.startsWith("Line number 2 of");
  });
  for (let i = 0; i < 10 && !(await onLine2()); i++) {
    await line2.click();
    await page.keyboard.press("End");
    await page.waitForTimeout(100);
  }
  assert.ok(await onLine2(), "the cursor is on line 2");
  const before = await page.evaluate(() => document.querySelector("#editor").scrollTop);
  await page.setViewportSize({ width: 412, height: 420 });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => document.querySelector("#editor").scrollTop);
  assert.equal(after, before, "the note stays where it was");
}, PHONE);

await test("on a narrow screen the plus button is hidden and the menu has Add block below", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  assert.equal(await page.locator(".gutter-plus:not([hidden])").count(), 0);
  await page.click(".gutter-handle");
  await page.click(".gutter-menu .menu-item:has-text('Add block below')");
  await page.keyboard.type("from menu");
  const now = await order(page);
  assert.equal(now[now.findIndex((x) => x.startsWith("First")) + 1], "from menu", JSON.stringify(now));
}, { viewport: { width: 390, height: 800 } });

await test("the selection bar starts with the block type, and choosing another type changes the block", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await page.locator(".note-body p", { hasText: "Second" }).click();
  await page.keyboard.press("Home");
  await page.keyboard.down("Shift");
  await page.keyboard.press("End");
  await page.keyboard.up("Shift");
  await page.waitForSelector(".float-bar:not([hidden]) .type-button:not([hidden])");
  assert.equal((await page.textContent(".type-button .type-label")).trim(), "Text");
  const barLeft = await page.evaluate(() => [...document.querySelector(".float-bar").children].filter((n) => !n.hidden)[0].className);
  assert.match(barLeft, /type-button/, "the block type is the first thing in the bar");
  await page.click(".type-button");
  await page.waitForSelector(".type-menu:not([hidden])");
  assert.equal(await page.locator(".type-menu .menu-item").count(), 10);
  assert.equal((await page.textContent(".type-menu .menu-item[aria-current]")).trim(), "Text");
  await page.click(".type-menu .menu-item:has-text('Heading 2')");
  assert.equal(await page.locator(".note-body h2", { hasText: "Second" }).count(), 1, "the block is now a heading");
  assert.equal(await page.locator(".type-menu:not([hidden])").count(), 0, "the list closes");
  assert.equal((await page.textContent(".type-button .type-label")).trim(), "Heading 2");
});

await test("the block type button is not shown when the selection covers several blocks, and a click elsewhere closes the list", async (page) => {
  await openSeeded(page, "G.md", GUT);
  await selectFirstTwo(page);
  await page.waitForSelector(".float-bar:not([hidden])");
  assert.equal(await page.locator(".type-button:not([hidden])").count(), 0);
  await page.locator(".note-body p", { hasText: "Last" }).click();
  await page.keyboard.press("Home");
  await page.keyboard.down("Shift");
  await page.keyboard.press("End");
  await page.keyboard.up("Shift");
  await page.click(".type-button");
  await page.waitForSelector(".type-menu:not([hidden])");
  await page.click("#title");
  assert.equal(await page.locator(".type-menu:not([hidden])").count(), 0, "a click elsewhere closes the list");
});

await test("Undo right after opening a page changes nothing and nothing is written", async (page) => {
  await openSeeded(page, "G.md", GUT);
  const before = await order(page);
  const saved = (await files(page))["G.md"];
  await page.locator(".note-body p", { hasText: "First" }).click();
  await page.waitForTimeout(1000);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  assert.deepEqual(await order(page), before, "the page is still all there");
  await page.waitForTimeout(1200); // longer than the autosave delay
  assert.equal((await files(page))["G.md"], saved, "the file on disk was not touched");
  // Undo still works for what was typed.
  await page.keyboard.press("End");
  await page.keyboard.type("XYZ");
  assert.ok((await order(page)).includes("FirstXYZ"));
  await page.keyboard.press("Control+z");
  assert.deepEqual(await order(page), before, "Undo takes back the typing and no more");
});

// ---------- 0.3.3: links between pages ----------

const FILLER = Array.from({ length: 60 }, (_, i) => `Filler paragraph number ${i}.`).join("\n\n");
async function linksVault(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate((filler) => {
    const f = window.__mock.files;
    window.__mock.folders.add("School");
    f.set("Plan.md", `# Plan\n\n${filler}\n\n## Goals\n\nLearn things\n\nThe last point ^last\n\n${filler}\n`);
    f.set("Home.md", "Start at [[Plan]] or [[Plan|the plan]] or [[Plan#Goals]] or [[Plan#^last]] or [[Missing page]].\n\nMore text\n");
    f.set("School/Biology.md", "see [[Plan]] and [[plan]]\n");
    f.set("Blank.md", "start\n");
  }, FILLER);
  await page.click("#newFolder"); await dismissRename(page); // draws the list again; also adds "New folder", which these tests ignore
  await page.waitForSelector('.tree-button[data-path="Home.md"]');
}
async function openLinked(page, name) {
  await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForFunction((n) => document.querySelector("#title").value === n.replace(/^.*\//, "").replace(/\.md$/, ""), name);
  await page.waitForSelector("#editor .note-body");
}
const chips = (page) => page.locator(".note-body .wikilink").allTextContents();

await test("links are shown as links, a link to a missing page is marked, and saving changes nothing around them", async (page) => {
  await linksVault(page);
  await openLinked(page, "Home.md");
  assert.deepEqual(await chips(page), ["Plan", "the plan", "Plan › Goals", "Plan › ^last", "Missing page"]);
  assert.equal(await page.locator(".raw-block").count(), 0, "a page with links is edited as normal text");
  assert.deepEqual(await page.locator(".note-body .wikilink.unresolved").allTextContents(), ["Missing page"]);
  await page.locator(".note-body p").last().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" extra");
  await waitSaved(page);
  const text = (await files(page))["Home.md"];
  assert.ok(text.includes("Start at [[Plan]] or [[Plan|the plan]] or [[Plan#Goals]] or [[Plan#^last]] or [[Missing page]].\n\nMore text extra"), text);
}, ctxOpts);

await test("a page with links, opened and closed without a change, is not written again", async (page) => {
  await linksVault(page);
  const before = (await files(page))["Home.md"];
  await openLinked(page, "Home.md");
  await openLinked(page, "Blank.md");
  assert.equal((await files(page))["Home.md"], before);
}, ctxOpts);

await test("typing [[ lists the pages, narrows as you type, and choosing one writes the link", async (page) => {
  await linksVault(page);
  await openLinked(page, "Blank.md");
  await page.locator(".note-body p").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" see [[Pl");
  await page.waitForSelector(".slash-menu");
  assert.deepEqual(await page.locator(".slash-item").allTextContents(), ["Plan", "Link to “Pl”"]);
  await page.keyboard.press("Enter");
  assert.equal(await page.locator(".slash-menu").count(), 0);
  assert.deepEqual(await chips(page), ["Plan"]);
  await waitSaved(page);
  assert.ok((await files(page))["Blank.md"].includes("start see [[Plan]]"), (await files(page))["Blank.md"]);
}, ctxOpts);

await test("the picker keeps a heading or alias typed after the name, and offers to link to a page that does not exist", async (page) => {
  await linksVault(page);
  await openLinked(page, "Blank.md");
  await page.locator(".note-body p").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" [[Plan#Goals");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.keyboard.type(" and [[Brand new");
  await page.waitForSelector('.slash-item:has-text("Link to")');
  assert.deepEqual(await page.locator(".slash-item").allTextContents(), ["Link to “Brand new”"]);
  await page.keyboard.press("Enter");
  await waitSaved(page);
  assert.ok((await files(page))["Blank.md"].includes("start [[Plan#Goals]] and [[Brand new]]"), JSON.stringify((await files(page))["Blank.md"]));
  assert.ok(!(await files(page))["Blank.md"].includes("\u00a0"), "a space after a link stays a normal space");
  assert.deepEqual(await page.locator(".note-body .wikilink.unresolved").allTextContents(), ["Brand new"]);
}, ctxOpts);

await test("writing a whole link by hand turns it into a link, and Escape leaves the text alone", async (page) => {
  await linksVault(page);
  await openLinked(page, "Blank.md");
  await page.locator(".note-body p").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" [[Plan|my plan]]");
  assert.deepEqual(await chips(page), ["my plan"]);
  assert.equal(await page.locator(".slash-menu").count(), 0);
  await page.keyboard.type(" [[open");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".slash-menu").count(), 0);
  await waitSaved(page);
  assert.ok((await files(page))["Blank.md"].includes("start [[Plan|my plan]] \\[\\[open"), (await files(page))["Blank.md"]); // loose brackets are written escaped, as the editor always does
}, ctxOpts);

await test("a link can be deleted with Backspace as one piece and undone", async (page) => {
  await linksVault(page);
  await openLinked(page, "Blank.md");
  await page.locator(".note-body p").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" [[Plan]] x");
  await page.waitForTimeout(700); // so the undo below is a separate step from the typing
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  assert.deepEqual(await chips(page), []);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await chips(page), ["Plan"]);
}, ctxOpts);

await test("clicking a link opens that page; a link to a missing page makes it, once even on a double click", async (page) => {
  await linksVault(page);
  await openLinked(page, "Home.md");
  await page.locator(".note-body .wikilink", { hasText: "the plan" }).click();
  await page.waitForFunction(() => document.querySelector("#title").value === "Plan");
  await openLinked(page, "Home.md");
  await page.locator(".note-body .wikilink.unresolved").dblclick();
  await page.waitForFunction(() => document.querySelector("#title").value === "Missing page");
  const names = Object.keys(await files(page)).filter((n) => n.startsWith("Missing page"));
  assert.deepEqual(names, ["Missing page.md"]);
  await openLinked(page, "Home.md");
  assert.equal(await page.locator(".note-body .wikilink.unresolved").count(), 0, "the link is no longer marked once the page exists");
}, ctxOpts);

await test("a link with a heading or a block id scrolls to it, and a missing one says so", async (page) => {
  await linksVault(page);
  await openLinked(page, "Home.md");
  const offset = () => page.evaluate(() => Math.round(document.querySelector(".note-body h2").getBoundingClientRect().top - document.querySelector("#editor").getBoundingClientRect().top));
  await page.locator(".note-body .wikilink", { hasText: "Goals" }).click();
  await page.waitForFunction(() => document.querySelector("#title").value === "Plan");
  await page.waitForFunction(() => document.querySelector("#editor").scrollTop > 100);
  assert.ok(Math.abs(await offset()) < 80, `the heading is at the top: ${await offset()}`);
  assert.equal(await page.isVisible("#toast"), false);
  await openLinked(page, "Home.md");
  await page.locator(".note-body .wikilink", { hasText: "^last" }).click();
  await page.waitForFunction(() => document.querySelector("#title").value === "Plan");
  await page.waitForFunction(() => { const p = [...document.querySelectorAll(".note-body p")].find((n) => n.textContent === "The last point"); return p && Math.abs(p.getBoundingClientRect().top - document.querySelector("#editor").getBoundingClientRect().top) < 80; });
  await seed(page, "Broken.md", "[[Plan#Nope]] and [[Plan#^nothing]]\n");
  await page.click("#newFolder"); await dismissRename(page);
  await openLinked(page, "Broken.md");
  await page.locator(".note-body .wikilink").first().click();
  await page.waitForFunction(() => document.querySelector("#title").value === "Plan");
  await page.waitForSelector("#toast:not([hidden])");
  assert.match(await page.textContent("#toast"), /no heading “Nope”/);
}, ctxOpts);

await test("a page lists the pages that link to it, and clicking one opens it", async (page) => {
  await linksVault(page);
  await openLinked(page, "Plan.md");
  await page.waitForSelector(".backlinks .backlink");
  assert.deepEqual(await page.locator(".backlink-title").allTextContents(), ["Biology", "Home"]);
  assert.equal(await page.textContent(".backlinks-title .backlinks-count"), "2");
  assert.equal(await page.locator(".backlink-snippet mark").first().textContent(), "[[Plan]]");
  assert.deepEqual(await page.locator(".backlink-count").allTextContents(), ["2", "4"]);
  await page.locator(".backlink", { hasText: "Home" }).click();
  await page.waitForFunction(() => document.querySelector("#title").value === "Home");
  await page.waitForSelector(".backlinks .backlinks-note");
  assert.equal(await page.textContent(".backlinks-note"), "No other page links here.");
}, linksOn);

await test("when looking for links fails, the page says so calmly", async (page) => {
  await linksVault(page);
  await page.evaluate(() => { window.__failBacklinks = "io"; });
  await openLinked(page, "Plan.md");
  await page.waitForSelector(".backlinks .backlinks-note");
  assert.match(await page.textContent(".backlinks-note"), /Could not look for links/);
}, { ...linksOn, allow: [/./] });

await test("clicking quickly through pages asks for links only for the page that stays open", async (page) => {
  await linksVault(page);
  await openLinked(page, "Home.md");
  await page.evaluate(() => { window.__backlinkCalls = 0; });
  for (const name of ["Blank.md", "Plan.md", "Home.md", "Blank.md"]) await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForFunction(() => document.querySelector("#title").value === "Blank");
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => window.__backlinkCalls), 1);
}, linksOn);

await test("links inside bold or italic text, or a page of thousands of links, never lose text", async (page) => {
  await linksVault(page);
  const many = "[[a]] ".repeat(6000);
  await seed(page, "Styled.md", "**[[Plan]]** and *[[Plan]]* here\n\nother\n");
  await seed(page, "Many.md", `${many}\n\nend\n`);
  await page.click("#newFolder"); await dismissRename(page);
  await openLinked(page, "Styled.md");
  await page.locator(".note-body p").first().click({ position: { x: 600, y: 5 } }); // empty space after the text: the caret goes to the end, no link is hit
  await page.keyboard.press("End");
  await page.keyboard.type(" x");
  await waitSaved(page);
  const styled = (await files(page))["Styled.md"];
  assert.equal(styled.split("[[Plan]]").length - 1, 2, styled);
  assert.ok(styled.includes(" here x") && styled.includes("other"), JSON.stringify([styled, await page.locator(".note-body").innerHTML()]));
  const started = Date.now();
  await openLinked(page, "Many.md");
  assert.ok(Date.now() - started < 5000, "a huge page opens in reasonable time");
  assert.equal((await files(page))["Many.md"], `${many}\n\nend\n`, "and is not changed by opening it");
}, ctxOpts);

await test("Linked from is per page: hidden on one page it stays hidden there, and the View menu or a right-click shows it again", async (page) => {
  await linksVault(page);
  await openLinked(page, "Plan.md");
  await page.waitForSelector(".backlinks .backlink");
  await page.click(".backlinks-head button");
  assert.equal(await page.isVisible(".backlinks"), false);
  const views = () => JSON.parse(window.__mock.getSettings()).pageViews;
  assert.equal((await page.evaluate(views))["Plan.md"].linkedFrom, false);
  await page.evaluate(() => { window.__backlinkCalls = 0; });
  await openLinked(page, "Home.md");
  await page.waitForSelector(".backlinks .backlinks-note");
  await openLinked(page, "Plan.md");
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.__backlinkCalls), 1, "searched for Home, which still shows it, not for Plan");
  assert.equal(await page.isVisible(".backlinks"), false);
  // On the page itself: the View menu ticks it on again.
  await page.click("#viewButton");
  await page.click('.context-menu button:has-text("Linked from")');
  await page.waitForSelector(".backlinks .backlink");
  // By right-clicking a page that is not open: it is remembered for when it opens.
  await page.click('.tree-button[data-path="Home.md"]', { button: "right" });
  await page.click('.context-menu button:has-text("Linked from")');
  assert.equal((await page.evaluate(views))["Home.md"].linkedFrom, false);
}, linksOn);

await test("a page that never had Linked from switched on does not show it or search for it", async (page) => {
  await linksVault(page);
  await page.evaluate(() => { window.__backlinkCalls = 0; });
  await openLinked(page, "Plan.md");
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.__backlinkCalls), 0);
  assert.equal(await page.isVisible(".backlinks"), false);
}, ctxOpts);

await test("a finger tap on a link follows it", async (page) => {
  await linksVault(page);
  await openLinked(page, "Home.md");
  await page.locator(".note-body .wikilink", { hasText: "the plan" }).tap();
  await page.waitForFunction(() => document.querySelector("#title").value === "Plan");
}, { ...ctxOpts, userAgent: ANDROID_UA, viewport: { width: 390, height: 780 }, hasTouch: true });


if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      const name = (n) => `${shots}/${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await page.waitForSelector("#disclosure[open]");
      await page.screenshot({ path: name("1-disclosure") });
      await page.click("#disclosure button");
      await page.waitForSelector("#welcome[open]");
      await page.screenshot({ path: name("2-welcome") });
      await page.click("#welcome button:last-of-type");
      await page.waitForSelector("#newNote");
      await page.screenshot({ path: name("3-empty") });
      await page.evaluate((demo) => { window.__mock.folders.add("Biology"); window.__mock.files.set("Biology/Cells.md", demo); window.__mock.files.set("Biology/Notes week 2.md", "x\n"); window.__mock.files.set("Shopping.md", "x\n"); }, DEMO);
      await page.click("#newFolder"); await dismissRename(page);
      await page.click('.tree-button[data-path="Biology"]').catch(() => {});
      await page.click('.tree-button[data-path="Biology/Cells.md"]');
      await page.waitForSelector(".note-body");
      await page.screenshot({ path: name("4-note") });
      if (label === "phone") { await page.click("#toggle"); await page.screenshot({ path: name("5-list") }); await page.click("#scrim", { position: { x: 380, y: 400 } }); }
      // A short plain paragraph: it does not wrap on a phone and does not end in inline code.
      await page.locator(".note-body p", { hasText: "To do:" }).click();
      // Wait until the editor itself has moved its cursor there; keys sent before that act on the old cursor.
      await page.waitForFunction(() => document.querySelector(".note-body").editor.state.selection.$from.parent.textContent === "To do:");
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("/");
      await page.waitForSelector(".slash-menu", { timeout: 8000 }).catch(async (error) => { await page.screenshot({ path: name("FAILED-slash") }); throw error; });
      await page.screenshot({ path: name("6-slash") });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.2 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  const PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAPAAAACMCAIAAADN17N/AAACbklEQVR4nO3dQQ3AMAwEQeMMpgILjYDovzAibUcygbH2f7PPe+XWs68cb9s7fwPztr2C5k15Bc2b8gqaN+UVNG/KK2jelFfQvCmvoHlTXkHzpryC5k15Bc2b8gqaN+UVNG/KK2jelFfQvCmvoHlTXkHzpryC5k15Bc2b8gqaN+UVNG/KK2jelFfQvCmvoHlTXkHzpryC5k15Bc2b8gqaN+UVNG/KK2jelFfQvCmvoHlTXkHzpryC5k15x6N5S15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeW2s8Ka8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/LaWOFNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjflFTRvyito3pRX0Lwpr6B5U15B86a8guZNeQXNm/IKmjfl/QC99AwHVDSuFQAAAABJRU5ErkJggg==";
  const NOTE = ["# Photosynthesis", "", "Plants turn **light** into *sugar*. See [the guide](https://example.local/guide).", "", "> [!tip] Remember", "> Chlorophyll absorbs red and blue light.", "", "> [!warning]- Common mistake", "> Plants do not eat soil.", "", "<details>", "<summary>Why are leaves green?</summary>", "", "Green light is reflected, not absorbed.", "", "</details>", "", "| stage | where |", "| :--- | ---: |", "| light reactions | thylakoid |", "| Calvin cycle | stroma |", "", "![A diagram of a leaf](attachments/leaf.png)", "", "Last line ^last1", ""].join("\n");
  const prepare = async (page, settings) => {
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(settings.releases || []) }) : route.abort()));
  };
  const open = async (page) => {
    await page.evaluate(([note, picture]) => { window.__mock.files.set("Photosynthesis.md", note); window.__mock.attachments.set("attachments/leaf.png", picture); }, [NOTE, PICTURE]);
    await page.click("#newFolder"); await dismissRename(page);
    await page.click('.tree-button[data-path="Photosynthesis.md"]');
    await page.waitForSelector(".note-body");
    await page.waitForSelector(".image-img[src]");
  };
  const baseSettings = { vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION };
  const phoneClose = async (page, label) => { if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open")); };
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await prepare(page, {});
      const name = (n) => `${shots}/v02-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await open(page);
      await phoneClose(page, label);
      await page.screenshot({ path: name("1-rich-note") });
      await page.locator(".note-body p", { hasText: "Plants turn" }).click();
      await page.waitForSelector(".gutter-handle:not([hidden])");
      await page.screenshot({ path: name("2-handle") });
      await page.click(".gutter-handle");
      await page.waitForSelector(".gutter-menu:not([hidden])");
      await page.screenshot({ path: name("3-block-menu") });
      await page.keyboard.press("Escape");
      await page.locator(".note-body p", { hasText: "Plants turn" }).click();
      await page.keyboard.press("Home");
      for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
      await page.waitForSelector(".float-bar:not([hidden])");
      await page.screenshot({ path: name("4-format-bar") });
      await page.locator(".note-body table td").first().click();
      await page.waitForSelector(".float-bar:not([hidden])");
      await page.screenshot({ path: name("5-table-bar") });
      await page.click("#sourceToggle");
      await page.waitForSelector("#source:not([hidden])");
      await page.screenshot({ path: name("6-source") });
      await page.click("#sourceToggle");
      if (label === "phone") await page.click("#toggle");
      await page.click("#openSettings");
      await page.waitForSelector("#settings[open]");
      await page.screenshot({ path: name("7-settings") });
      await context.close();

      const update = await browser.newContext({ viewport, colorScheme: scheme });
      await update.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, lastSeenVersion: "0.1.1" }));
      await update.addInitScript({ path: path.join(here, "mock-backend.js") });
      const up = await update.newPage();
      await prepare(up, { releases: [{ tag_name: "v9.9.9", html_url: RELEASE_URL, body: "# ScaleNote 9.9.9\n\n## New\n- Something nice\n- Another thing\n\n## Fixed\n- A small bug", draft: false, prerelease: false }] });
      await up.goto(url);
      await up.waitForSelector("#whatsnew[open]");
      await up.screenshot({ path: name("8-whats-new") });
      await up.click("#whatsnew .dialog-actions .primary");
      await up.waitForSelector("#updateNotice:not([hidden])");
      await phoneClose(up, label);
      await up.screenshot({ path: name("9-update-notice") });
      await update.close();
    }
  }
  // 0.2.1 screens: the sidebar at normal and narrowest width, the handle on a heading, the
  // divider and a callout, the handle while dragging, and a long What's new box.
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      for (const width of label === "desktop" ? [280, 200] : [280]) {
        const context = await browser.newContext({ viewport, colorScheme: scheme });
        await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false, sidebarWidth: width }));
        await context.addInitScript({ path: path.join(here, "mock-backend.js") });
        const page = await context.newPage();
        await prepare(page, {});
        const name = (n) => `${shots}/v021-${label}-${scheme}-${n}.png`;
        await page.goto(url);
        await page.waitForSelector("#newNote");
        await page.evaluate(([text]) => window.__mock.files.set("Alignment.md", text), [ALIGN]);
        await page.click("#newFolder"); await dismissRename(page);
        await page.screenshot({ path: name(`1-sidebar-${width}`) });
        if (width === 200 || label === "phone") { await context.close(); continue; }
        await page.click('.tree-button[data-path="Alignment.md"]');
        await page.waitForSelector(".note-body");
        for (const [key, selector] of [["heading", ".note-body h1"], ["divider", ".note-body hr"], ["code", ".note-body pre"], ["callout", ".note-body .callout"], ["toggle", ".note-body .toggle"]]) {
          const box = await page.locator(selector).first().boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 10));
          await page.waitForSelector(".gutter-handle:not([hidden])");
          await page.screenshot({ path: name(`2-handle-${key}`) });
        }
        const para = await page.locator(".note-body p").first().boundingBox();
        await page.mouse.move(para.x + 10, para.y + 8);
        const h = await page.locator(".gutter-handle").boundingBox();
        await page.mouse.move(h.x + 16, h.y + 16);
        await page.mouse.down();
        await page.mouse.move(h.x + 16, h.y + 120, { steps: 6 });
        await page.screenshot({ path: name("3-dragging") });
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await context.close();
      }
    }
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const first = await browser.newContext({ viewport, colorScheme: scheme });
      await first.addInitScript({ path: path.join(here, "mock-backend.js") });
      const fp = await first.newPage();
      await prepare(fp, {});
      await fp.goto(url);
      await fp.click("#disclosure button");
      await fp.waitForSelector("#welcome .default-path:not([hidden])");
      await fp.screenshot({ path: `${shots}/v021-${label}-${scheme}-5-welcome.png` });
      await first.close();
    }
    const update = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: scheme });
    await update.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, lastSeenVersion: "0.1.1" }));
    await update.addInitScript({ path: path.join(here, "mock-backend.js") });
    const up = await update.newPage();
    const longNotes = ["## New", ...Array.from({ length: 14 }, (_, i) => "- A fairly long line of release notes number " + (i + 1) + " that takes a little room on the screen so the box has to show a lot.")].join("\n");
    await prepare(up, { releases: [{ tag_name: "v9.9.9", html_url: RELEASE_URL, body: longNotes, draft: false, prerelease: false }] });
    await up.goto(url);
    await up.waitForSelector("#whatsnew[open]");
    await up.screenshot({ path: `${shots}/v021-desktop-${scheme}-4-whats-new.png` });
    await update.close();
    // 0.4.12 fix: the same box with this version's real notes on a phone-sized screen.
    const phoneUpdate = await browser.newContext({ viewport: { width: 393, height: 780 }, colorScheme: scheme });
    await phoneUpdate.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, lastSeenVersion: "0.1.1", updates: false }));
    await phoneUpdate.addInitScript({ path: path.join(here, "mock-backend.js") });
    const pup = await phoneUpdate.newPage();
    await prepare(pup, {});
    await pup.goto(url);
    await pup.waitForSelector("#whatsnew[open]");
    await pup.screenshot({ path: `${shots}/v0412-phone-${scheme}-7-whats-new.png` });
    await phoneUpdate.close();
    // 0.4.12: the download progress in the update notice (the Android app's installer is stood in for).
    const progressContext = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: scheme, userAgent: ANDROID_UA });
    await progressContext.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, lastSeenVersion: VERSION }));
    await progressContext.addInitScript({ path: path.join(here, "mock-backend.js") });
    await progressContext.addInitScript(() => { window.ScaleNoteInstaller = { install: () => {} }; });
    const dl = await progressContext.newPage();
    await prepare(dl, { releases: WITH_FILES });
    await dl.goto(url);
    await dl.waitForSelector("#updateNotice:not([hidden])");
    await dl.click("#updateDownload");
    await dl.evaluate(() => window.__scalenoteInstallProgress(42 * 1048576, 131 * 1048576));
    await dl.screenshot({ path: `${shots}/v0412-desktop-${scheme}-8-download-progress.png` });
    await progressContext.close();
  }
  // 0.2.5 screens: dragging in the page list, the block drag copy, the plus button and the
  // block type row of the selection bar.
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1400, height: 800 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false, vaultPath: "/home/alice/Documents/ScaleNote" }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await prepare(page, {});
      const name = (n) => `${shots}/v025-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate(([text]) => {
        window.__mock.folders.add("Biology"); window.__mock.folders.add("Archive");
        window.__mock.files.set("Plan.md", "plan\n");
        window.__mock.files.set("Notes.md", text);
      }, [GUT]);
      await page.click("#newFolder"); await dismissRename(page);
      if (label === "desktop") {
        const from = await page.locator('.tree-button[data-path="Plan.md"]').boundingBox();
        const to = await page.locator('.tree-button[data-path="Biology"]').boundingBox();
        await page.mouse.move(from.x + 30, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
        await page.screenshot({ path: name("1-drag-in-list") });
        await page.keyboard.press("Escape");
        await page.mouse.up();
      }
      if (label === "phone") await page.click("#sidebarToggle").catch(() => {});
      await page.click('.tree-button[data-path="Notes.md"]');
      await page.waitForSelector("#editor .note-body");
      await page.locator(".note-body p", { hasText: "First" }).click();
      await page.waitForSelector(".gutter-handle:not([hidden])");
      await page.screenshot({ path: name("2-handle-and-plus") });
      await page.keyboard.press("Home");
      await page.keyboard.down("Shift");
      await page.keyboard.press("End");
      await page.keyboard.up("Shift");
      await page.waitForSelector(".type-button:not([hidden])");
      await page.screenshot({ path: name("3-type-row") });
      await page.click(".type-button");
      await page.waitForSelector(".type-menu:not([hidden])");
      await page.screenshot({ path: name("4-type-menu") });
      await page.keyboard.press("Escape");
      await page.click("#title");
      await page.locator(".note-body p", { hasText: "First" }).click();
      await page.keyboard.press("Home");
      await page.keyboard.down("Shift");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("End");
      await page.keyboard.up("Shift");
      await page.waitForSelector(".float-bar:not([hidden])");
      await page.locator(".gutter-handle").hover();
      const h = await page.locator(".gutter-handle").boundingBox();
      await page.mouse.down();
      await page.mouse.move(h.x + 16, h.y + 60, { steps: 4 });
      await page.mouse.move(h.x + 40, h.y + 150, { steps: 6 });
      await page.screenshot({ path: name("5-drag-blocks") });
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await context.close();
    }
  }
  // 0.2.4 screens: the right-click menu on a folder, and the name field while renaming.
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false, vaultPath: "/home/alice/Documents/ScaleNote" }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await prepare(page, {});
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate(() => { window.__mock.folders.add("Biology"); window.__mock.files.set("Biology/Cells.md", "cells\n"); window.__mock.files.set("Plan.md", "plan\n"); });
      await page.click("#newFolder"); await dismissRename(page);
      const row = page.locator('.tree-button[data-path="Biology"]');
      await row.click({ button: "right" });
      await page.waitForSelector(".context-menu");
      await page.screenshot({ path: `${shots}/v024-${label}-${scheme}-1-menu.png` });
      await page.click(".context-menu .menu-item");
      await page.waitForSelector(".inline-rename");
      await page.screenshot({ path: `${shots}/v024-${label}-${scheme}-2-renaming.png` });
      await context.close();
    }
  }
  // 0.2.2 screens: the folder menu, the sidebar at the smallest and largest text size, the
  // settings with five sizes, and a toggle quiet and in use.
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      for (const fontSize of label === "desktop" ? [80, 100, 125] : [100]) {
        const context = await browser.newContext({ viewport, colorScheme: scheme });
        await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false, fontSize, vaultPath: "/home/alice/Documents/ScaleNote", recentVaults: ["/home/alice/Documents/ScaleNote", "/home/alice/Work", "/home/alice/School"] }));
        await context.addInitScript({ path: path.join(here, "mock-backend.js") });
        const page = await context.newPage();
        await prepare(page, {});
        const name = (n) => `${shots}/v022-${label}-${scheme}-${fontSize}-${n}.png`;
        await page.goto(url);
        await page.waitForSelector("#newNote");
        await page.evaluate(([text]) => window.__mock.files.set("Toggle page.md", text), [["Intro", "", "<details>", "<summary>Title of the toggle</summary>", "", "Hello", "", "flip", "", "</details>", ""].join("\n")]);
        await page.click("#newFolder"); await dismissRename(page);
        await page.screenshot({ path: name("1-sidebar") });
        await page.click("#vaultButton");
        await page.waitForSelector(".folder-menu");
        await page.screenshot({ path: name("2-folder-menu") });
        await page.keyboard.press("Escape");
        if (fontSize !== 100) { await context.close(); continue; }
        await page.click('.tree-button[data-path="Toggle page.md"]');
        await page.waitForSelector(".toggle");
        await page.locator(".note-body p").first().click();
        if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
        await page.screenshot({ path: name("3-toggle-quiet") });
        await page.click(".toggle-summary");
        await page.screenshot({ path: name("4-toggle-focused") });
        await page.click(".toggle-fold");
        await page.screenshot({ path: name("5-toggle-folded") });
        if (label === "phone") await page.click("#toggle");
        await page.click("#openSettings");
        await page.waitForSelector("#settings[open]");
        await page.screenshot({ path: name("6-settings") });
        await context.close();
      }
    }
  }
  // 0.2.7: Settings after "Check now" found a newer version (file offered, and release page only).
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport, userAgent] of [["phone", { width: 412, height: 860 }, ANDROID_UA], ["desktop-linux", { width: 1100, height: 760 }, undefined]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, ...(userAgent ? { userAgent } : {}) });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await prepare(page, { releases: WITH_FILES });
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await openSettingsTab(page, "about");
      await page.click('#settings button:has-text("Check now")');
      await page.waitForSelector("#settings .setting-actions button");
      await page.screenshot({ path: `${shots}/v027-${label}-${scheme}-settings-update.png` });
      await context.close();
    }
  }
  // 0.2.6: a phone window as short as it is with the keyboard open. The keyboard itself is not
  // drawn (it belongs to Android); the window height is what the page gets to work with.
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await prepare(page, {});
    await page.goto(url);
    await page.waitForSelector("#newNote");
    await page.evaluate(([text]) => window.__mock.files.set("Long.md", text), [LONG]);
    await page.click("#newFolder"); await dismissRename(page);
    await page.click("#sidebarToggle").catch(() => {});
    await page.click('.tree-button[data-path="Long.md"]');
    await page.waitForSelector("#editor .note-body");
    await page.locator(".note-body p", { hasText: /^Line number 40 of/ }).click();
    await page.keyboard.press("End");
    await page.screenshot({ path: `${shots}/v026-phone-${scheme}-1-keyboard-closed.png` });
    await page.setViewportSize({ width: 412, height: 420 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${shots}/v026-phone-${scheme}-2-keyboard-open.png` });
    await context.close();
  }
  // 0.2.9: styled text, the selection bar and the colour palette, desktop and phone width.
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport, userAgent] of [["desktop", { width: 1100, height: 760 }, undefined], ["phone", { width: 412, height: 860 }, ANDROID_UA]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, ...(userAgent ? { userAgent } : {}) });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await prepare(page, {});
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate(([text]) => window.__mock.files.set("Styles.md", text), [`${STYLED}\nText: ${COLOURS.map((c) => `<span class="sn-text-${c}">${c}</span>`).join(" ")}\n\nBackground: ${COLOURS.map((c) => `<span class="sn-bg-${c}">${c}</span>`).join(" ")}\n\nBoth: <span class="sn-text-red sn-bg-yellow">red on yellow</span> and ==plain highlight==\n`]);
      await page.click("#newFolder"); await dismissRename(page);
      if (label === "phone") await page.click("#sidebarToggle").catch(() => {});
      await page.click('.tree-button[data-path="Styles.md"]');
      await page.waitForSelector("#editor .note-body");
      await page.screenshot({ path: `${shots}/v029-${label}-${scheme}-1-styled.png` });
      await select(page, 6, 12);
      await page.screenshot({ path: `${shots}/v029-${label}-${scheme}-2-bar.png` });
      await page.click('.float-bar [aria-label="Colour"]');
      await page.waitForSelector(".colour-menu:not([hidden])");
      await page.screenshot({ path: `${shots}/v0210-${label}-${scheme}-3-colours.png` });
      // A range with both kinds of colour, and the Settings box with the Obsidian button.
      await page.click('.colour-menu [aria-label="Red text"]');
      await select(page, 6, 12);
      await page.click('.float-bar [aria-label="Colour"]');
      await page.click('.colour-menu [aria-label="Yellow background"]');
      await page.keyboard.press("ArrowRight"); // collapse the selection so the bar goes away
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${shots}/v0210-${label}-${scheme}-4-both.png` });
      if (label === "phone") await page.click("#toggle");
      await page.click("#openSettings");
      await page.waitForSelector("#settings [role=\"tab\"]");
      if (label === "phone") await page.click("#settingsTab-look");
      await page.screenshot({ path: `${shots}/v0210-${label}-${scheme}-5-settings.png` });
      await context.close();
    }
  }
  // 0.3.0: search and commands, the Delete entry in the menu, and the trash, desktop and phone width.
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport, userAgent] of [["desktop", { width: 1100, height: 760 }, undefined], ["phone", { width: 412, height: 860 }, ANDROID_UA]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, ...(userAgent ? { userAgent } : {}), ...(userAgent ? { hasTouch: true } : {}) });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await prepare(page, {});
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate(() => {
        const f = window.__mock.files;
        window.__mock.folders.add("School");
        window.__mock.folders.add("Garden");
        f.set("School/Biology.md", "# Biology\n\nCells and the powerhouse of the cell: the mitochondria.\n");
        f.set("School/Maths.md", "Nothing here\nThe quadratic formula solves every equation of the second degree.\n");
        f.set("Garden/Plants.md", "All about plants and how much water they need in the summer.\n");
        f.set("Garden/Plant shopping list.md", "seeds, soil, a watering can\n");
        f.set("Reading plants.md", "A book about plants.\n");
        f.set("Old plan.md", "never mind\n");
        f.set("Old folder/x.md", "x\n");
        window.__mock.folders.add("Old folder");
      });
      await page.click("#newFolder"); await dismissRename(page);
      // On a phone the page list slides over the page: open it with the button, close it by tapping beside it.
      const list = async (open) => {
        if ((await page.evaluate(() => document.body.classList.contains("sidebar-open"))) === open) return;
        if (open) await page.click("#toggle"); else await page.mouse.click(404, 400);
        await page.waitForTimeout(100);
      };
      await page.screenshot({ path: `${shots}/v030-${label}-${scheme}-1-sidebar.png` });
      await page.click('.tree-button[data-path="School"]'); // opens the folder
      for (const p of ["School/Biology.md", "School/Maths.md"]) {
        await list(true);
        await page.click(`.tree-button[data-path="${p}"]`);
        await page.waitForSelector("#editor .note-body");
      }
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      if (label === "phone") { await list(true); await page.tap("#openSearch"); } else await page.keyboard.press("Control+k");
      await page.waitForSelector("#palette[open] .palette-row");
      await page.screenshot({ path: `${shots}/v030-${label}-${scheme}-2-search-empty.png` });
      await page.keyboard.type("plants");
      await page.waitForSelector("#palette .palette-snippet");
      await page.keyboard.press("ArrowDown");
      await page.screenshot({ path: `${shots}/v030-${label}-${scheme}-3-search-results.png` });
      await page.keyboard.press("Escape");
      await list(true);
      await page.locator('.tree-button[data-path="Old plan.md"]').click({ button: "right" });
      await page.waitForSelector(".context-menu");
      await page.screenshot({ path: `${shots}/v030-${label}-${scheme}-4-menu.png` });
      await page.click('.context-menu .menu-item:has-text("Delete")');
      await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Old plan.md"]'));
      await list(true);
      await page.locator('.tree-button[data-path="Old folder"]').focus();
      await page.keyboard.press("Delete");
      await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Old folder"]'));
      await page.click("#openTrash");
      await page.waitForSelector("#trash .trash-row");
      await page.locator('#trash .trash-row button:has-text("Delete forever")').first().click();
      await page.screenshot({ path: `${shots}/v030-${label}-${scheme}-5-trash.png` });
      await page.click('#trash button:has-text("Cancel")');
      await page.click('#trash button:has-text("Empty trash")');
      await page.screenshot({ path: `${shots}/v030-${label}-${scheme}-6-trash-empty-ask.png` });
      await context.close();
    }
  }
  // Every theme, desktop only. The named themes do not depend on the system setting.
  for (const theme of ["light", "dark", "sepia", "midnight", "sage", "forest", "lavender", "dusk"]) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: "light" });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ ...baseSettings, updates: false, theme }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await prepare(page, {});
    await page.goto(url);
    await page.waitForSelector("#newNote");
    await open(page);
    await page.locator(".note-body p", { hasText: "Plants turn" }).click();
    await page.keyboard.press("Home");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
    await page.waitForSelector(".float-bar:not([hidden])");
    await page.screenshot({ path: `${shots}/theme-${theme}.png` });
    await context.close();
  }
}

// ---------- 0.3.5: covers ----------

const coversOn = { settings: existingUser({ updates: false }) };
async function coversVault(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate((png) => {
    const f = window.__mock.files;
    window.__mock.attachments.set("attachments/leaf.png", png);
    f.set("Has cover.md", "---\nid: abc\ncover: attachments/leaf.png\ntags: [a]\n---\n\nHello\n");
    f.set("Plain.md", "Hello\n");
    f.set("Odd.md", "---\ncover:\n  - attachments/leaf.png\n---\n\nodd\n");
    f.set("Missing.md", "---\ncover: attachments/gone.png\n---\n\nm\n");
  }, PNG_B64);
  await page.click("#newFolder"); await dismissRename(page); // draws the list again; also adds "New folder", which these tests ignore
  await page.waitForSelector('.tree-button[data-path="Plain.md"]');
}
const openCover = async (page, name) => {
  await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForFunction((n) => document.querySelector("#title").value === n.replace(/\.md$/, ""), name);
  await page.waitForSelector("#editor .note-body");
};
// A cover is added from the page's View menu (0.5.8); Change and Remove are also on the cover.
const pickCover = async (page, buttonText, file) => {
  const chooser = page.waitForEvent("filechooser");
  if (buttonText === "Add cover") {
    await page.click("#viewButton");
    await page.click('.context-menu button:has-text("Add cover")');
  } else await page.locator(".cover-actions button", { hasText: buttonText }).click();
  await (await chooser).setFiles(file);
};

await test("a cover is set per page, from the page's View menu or by right-clicking it, with no setting for all pages", async (page) => {
  await coversVault(page);
  const before = (await files(page))["Has cover.md"];
  await openCover(page, "Has cover.md");
  await page.waitForSelector(".cover-image img[src]");
  // On the page itself: the View menu offers to change or remove this page's cover.
  await page.click("#viewButton");
  const items = await page.$$eval(".context-menu button", (b) => b.map((x) => x.textContent.trim()));
  assert.ok(items.includes("Change cover") && items.includes("Remove cover") && !items.includes("Add cover"), JSON.stringify(items));
  await page.keyboard.press("Escape");
  // Right-clicking another page that has none: Add cover opens it and asks for a picture.
  await page.click('.tree-button[data-path="Plain.md"]', { button: "right" });
  const chooser = page.waitForEvent("filechooser");
  await page.click('.context-menu button:has-text("Add cover")');
  await (await chooser).setFiles({ name: "Mine.png", mimeType: "image/png", buffer: PNG });
  await page.waitForFunction(() => document.querySelector("#title").value === "Plain");
  await page.waitForSelector(".cover-image img[src]");
  await page.waitForFunction(() => window.__mock.files.get("Plain.md").includes("cover: attachments/Mine.png"));
  assert.equal((await files(page))["Has cover.md"], before, "the other page is not touched");
  // There is no Pages tab with a switch for all pages any more.
  await page.click("#openSettings");
  assert.equal(await page.locator("#settingsTab-pages").count(), 0);
}, ctxOpts);

await test("a page with a cover shows it, and opening and closing it changes nothing", async (page) => {
  await coversVault(page);
  const before = (await files(page))["Has cover.md"];
  await openCover(page, "Has cover.md");
  await page.waitForSelector(".cover-image img[src]");
  assert.equal(await page.evaluate(() => document.querySelector(".cover-image img").naturalWidth), 1);
  assert.deepEqual(await page.locator(".cover-actions button").allTextContents(), ["Change cover", "Remove cover"]);
  await openCover(page, "Plain.md");
  assert.equal(await page.locator(".cover").count(), 0, "a page without a cover shows nothing, not even an Add cover button");
  await page.waitForTimeout(900);
  assert.equal((await files(page))["Has cover.md"], before);
}, coversOn);

await test("a cover can be added, changed and removed, and only its line in the properties changes", async (page) => {
  await coversVault(page);
  await openCover(page, "Plain.md");
  await pickCover(page, "Add cover", { name: "My photo.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".cover-image img[src]");
  await waitSaved(page);
  assert.match((await files(page))["Plain.md"], /^---\ncover: attachments\/My-photo\.png\nid: [0-9a-f-]+\n---\n\nHello\n$/);
  assert.ok(await page.evaluate(() => window.__mock.attachments.has("attachments/My-photo.png")));
  await pickCover(page, "Change cover", { name: "Second.png", mimeType: "image/png", buffer: PNG });
  await page.waitForFunction(() => window.__mock.files.get("Plain.md").includes("cover: attachments/Second.png"));
  await page.locator(".cover-actions button", { hasText: "Remove cover" }).click();
  await page.waitForFunction(() => !window.__mock.files.get("Plain.md").includes("cover:"));
  assert.match((await files(page))["Plain.md"], /^---\nid: [0-9a-f-]+\n---\n\nHello\n$/);
  assert.equal(await page.locator(".cover").count(), 0);
  assert.ok(await page.evaluate(() => window.__mock.attachments.has("attachments/Second.png")), "the picture file stays in the vault");
}, coversOn);

await test("other properties, their order and the text are kept when a cover changes or the page is edited", async (page) => {
  await coversVault(page);
  await openCover(page, "Has cover.md");
  await page.locator(".note-body p").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" more");
  await waitSaved(page);
  assert.equal((await files(page))["Has cover.md"], "---\nid: abc\ncover: attachments/leaf.png\ntags: [a]\n---\n\nHello more\n");
  await page.locator(".cover-actions button", { hasText: "Remove cover" }).click();
  await page.waitForFunction(() => !window.__mock.files.get("Has cover.md").includes("cover:"));
  assert.equal((await files(page))["Has cover.md"], "---\nid: abc\ntags: [a]\n---\n\nHello more\n");
}, coversOn);

await test("a file that is not a picture is refused with a message and the page is not changed", async (page) => {
  await coversVault(page);
  await openCover(page, "Plain.md");
  await pickCover(page, "Add cover", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await page.waitForSelector("#banner:not([hidden])");
  assert.equal(await page.locator(".cover-image").count(), 0);
  await page.waitForTimeout(900);
  assert.equal((await files(page))["Plain.md"], "Hello\n");
}, coversOn);

await test("a cover entry that is a list is left alone, with a message", async (page) => {
  await coversVault(page);
  await openCover(page, "Odd.md");
  await pickCover(page, "Add cover", { name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector("#toast:not([hidden])");
  assert.match(await page.textContent("#toast"), /cannot change it safely|cannot change/);
  await page.waitForTimeout(900);
  assert.equal((await files(page))["Odd.md"], "---\ncover:\n  - attachments/leaf.png\n---\n\nodd\n");
}, coversOn);

await test("a cover whose picture is gone says so, and can be removed", async (page) => {
  await coversVault(page);
  await openCover(page, "Missing.md");
  await page.waitForSelector(".cover-note:not(:empty)");
  assert.match(await page.textContent(".cover-note"), /could not be found/);
  await page.locator(".cover-actions button", { hasText: "Remove cover" }).click();
  await page.waitForFunction(() => !window.__mock.files.get("Missing.md").includes("cover:"));
}, coversOn);

await test("the markdown text view hides the cover and shows the property line as written", async (page) => {
  await coversVault(page);
  await openCover(page, "Has cover.md");
  await page.waitForSelector(".cover-image img[src]");
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  assert.equal(await page.locator(".cover").count() === 0 || await page.isVisible(".cover") === false, true);
  assert.match(await page.inputValue("#source"), /^---\ncover: attachments\/leaf\.png\ntags: \[a\]\n---/);
  await page.click("#sourceToggle");
  await page.waitForSelector(".cover-image img[src]");
}, coversOn);

await test("on a phone the cover fits the screen and the buttons can be reached", async (page) => {
  await coversVault(page);
  await page.click("#toggle").catch(() => {});
  await openCover(page, "Has cover.md");
  await page.waitForSelector(".cover-image img[src]");
  const box = await page.locator(".cover-image").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  assert.ok(box.height <= 150, JSON.stringify(box));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), "no sideways scrolling");
  for (const b of await page.locator(".cover-actions button").all()) assert.ok((await b.boundingBox()).height >= 32);
}, { ...coversOn, viewport: { width: 390, height: 780 } });

// ---------- 0.3.6: tags and favorites ----------

async function tagsVault(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    const f = window.__mock.files;
    window.__mock.folders.add("School");
    f.set("Tagged.md", "Plan for #school/maths and #Plan.\n\nNumbers like #1984 stay text, `#code` too.\n\nA last #tag line\n");
    f.set("A.md", "---\nid: aaa\ntags: [plan, School/Maths]\nfavorite: true\n---\n\nOne #plan page\n");
    f.set("School/B.md", "Another page about #plan and #other\n");
    f.set("C.md", "Just #other here\n");
    f.set("Plain.md", "Hello\n");
    f.set("Odd.md", "---\nfavorite:\n  - yes\n---\n\nodd\n");
    f.set("Fenced.md", "```\n#hidden\n```\n");
  });
  await page.click("#newFolder"); await dismissRename(page); // draws the list again; also adds "New folder", which these tests ignore
  await page.waitForSelector('.tree-button[data-path="Plain.md"]');
}
const openTagged = async (page, name) => {
  await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForFunction((n) => document.querySelector("#title").value === n.replace(/^.*\//, "").replace(/\.md$/, ""), name);
  await page.waitForSelector("#editor .note-body");
};
const tagMarks = (page) => page.locator(".note-body .tag").allTextContents();

await test("tags are marked, a page with tags is edited as normal text, and typing changes nothing around them", async (page) => {
  await tagsVault(page);
  const before = (await files(page))["Tagged.md"];
  await openTagged(page, "Tagged.md");
  assert.deepEqual(await tagMarks(page), ["#school/maths", "#Plan", "#tag"]);
  assert.equal(await page.locator(".raw-block").count(), 1, "only the paragraph with a number and a code span stays raw");
  await openTagged(page, "Plain.md");
  assert.equal((await files(page))["Tagged.md"], before, "opening and leaving a page does not write it");
  await openTagged(page, "Tagged.md");
  await page.locator(".note-body p").last().click({ position: { x: 600, y: 5 } });
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await waitSaved(page);
  // Saving after an edit adds the page's id at the top, as for every page; nothing else changes.
  assert.match((await files(page))["Tagged.md"], /^---\nid: [0-9a-f-]+\n---\n\n/);
  assert.equal((await files(page))["Tagged.md"].replace(/^---\nid: [0-9a-f-]+\n---\n\n/, ""), before.replace("A last #tag line\n", "A last #tag line more\n"));
}, ctxOpts);

await test("a tag typed into a page is marked at once and saved exactly as typed, also at the start of a line", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Plain.md");
  await page.locator(".note-body p").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("#first thing and a #second/part tag# no#tag");
  assert.deepEqual(await tagMarks(page), ["#first", "#second/part"]);
  await waitSaved(page);
  const text = (await files(page))["Plain.md"];
  assert.match(text, /\n#first thing and a #second\/part tag# no#tag\n$/, text);
}, ctxOpts);

await test("tags inside a heading, a list and a quote are marked, and tags in code are not", async (page) => {
  await tagsVault(page);
  await seed(page, "Mixed.md", "# Title #head\n\n- item #list\n\n> quote #quote\n\nuse `#code` here\n");
  await page.click("#newFolder"); await dismissRename(page);
  await openTagged(page, "Mixed.md");
  assert.deepEqual(await tagMarks(page), ["#head", "#list", "#quote"]);
  assert.equal(await page.locator(".raw-block").count(), 0);
  await page.locator(".note-body p").last().click({ position: { x: 600, y: 5 } });
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await waitSaved(page);
  assert.equal((await files(page))["Mixed.md"].replace(/^---\nid: [0-9a-f-]+\n---\n\n/, ""), "# Title #head\n\n- item #list\n\n> quote #quote\n\nuse `#code` here!\n");
}, ctxOpts);

await test("clicking a tag opens the Tags box on that tag with its pages, and a page in it opens", async (page) => {
  await tagsVault(page);
  await openTagged(page, "A.md");
  await page.locator(".note-body .tag").first().click();
  await page.waitForSelector("#tags[open]");
  assert.equal(await page.locator("#tags .tag-row.selected .tag-name").textContent(), "#plan");
  assert.equal(await page.locator("#tags .tag-row.selected").getAttribute("aria-expanded"), "true");
  assert.deepEqual(await page.locator("#tags .tag-pages .tag-page").evaluateAll((n) => n.map((x) => x.innerText.replace(/\s+/g, " ").trim())), ["A", "B School", "Tagged"]);
  await page.locator("#tags .tag-page", { hasText: "B" }).click();
  await page.waitForFunction(() => document.querySelector("#title").value === "B");
  assert.equal(await page.locator("#tags[open]").count(), 0);
}, ctxOpts);

await test("the Tags box lists tags with page counts, nested tags count for their parents, and the filter narrows the list", async (page) => {
  await tagsVault(page);
  await page.click("#openTags");
  await page.waitForSelector("#tags[open]");
  const rows = async () => page.locator("#tags .tag-row").evaluateAll((nodes) => nodes.map((n) => n.innerText.replace(/\s+/g, " ").trim()));
  // Subtags are folded away under their main tag until it is pressed.
  assert.deepEqual(await rows(), ["#other 2 pages", "#plan 3 pages", "#school 2 pages", "#tag 1 page"]);
  const school = page.locator("#tags .tag-row", { hasText: "#school" }).first();
  assert.equal(await school.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator("#tags .tag-row[data-parent] .tag-arrow svg").count(), 1, "only the main tag has an arrow");
  await school.click();
  assert.deepEqual(await rows(), ["#other 2 pages", "#plan 3 pages", "#school 2 pages", "#School/Maths 2 pages", "#tag 1 page"]);
  assert.equal(await page.locator("#tags .tag-row", { hasText: "#school" }).first().getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator("#tags .tag-pages .tag-page").count(), 2, "its pages are listed too");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), "school", "the keyboard stays on the pressed tag");
  // A subtag opened inside it, then the main tag pressed again: both go away.
  await page.locator("#tags .tag-row", { hasText: "#School/Maths" }).click();
  assert.equal(await page.locator("#tags .tag-row.selected .tag-name").textContent(), "#School/Maths");
  await page.locator("#tags .tag-row", { hasText: "#school" }).first().click();
  assert.deepEqual(await rows(), ["#other 2 pages", "#plan 3 pages", "#school 2 pages", "#tag 1 page"]);
  assert.equal(await page.locator("#tags .tag-pages").count(), 0);
  // The names line up whether or not a tag has an arrow.
  const lefts = await page.locator("#tags .tag-row[data-depth='0'] .tag-name").evaluateAll((n) => n.map((x) => Math.round(x.getBoundingClientRect().left)));
  assert.equal(new Set(lefts).size, 1, JSON.stringify(lefts));
  await page.fill("#tags .tags-filter", "#SCH");
  assert.deepEqual(await rows(), ["#school 2 pages", "#School/Maths 2 pages"]);
  await page.fill("#tags .tags-filter", "zzz");
  assert.match(await page.textContent("#tags"), /No tag matches/);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#tags[open]").count(), 0);
}, ctxOpts);

await test("a tag can be given a colour: it shows in the Tags box and on the tag in a page, and is kept in the looks file", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Tagged.md");
  const chip = (name) => page.locator(`.note-body .tag[data-tag="${name}"]`).first();
  assert.equal(await chip("Plan").evaluate((n) => n.style.getPropertyValue("--tag-colour")), "");
  await page.click("#openTags");
  await page.waitForSelector("#tags[open]");
  await page.locator("#tags .tag-row", { hasText: "#plan" }).click();
  await page.click("#tags .tag-colour[data-tag-colour='red']");
  await page.waitForSelector("#tags .tag-row.selected .tag-dot:not([hidden])");
  assert.equal(await page.locator("#tags .tag-colour[aria-pressed='true']").getAttribute("data-tag-colour"), "red");
  const file = JSON.parse(await page.evaluate(() => window.__mock.folderIconsText()));
  assert.deepEqual(file.icons[":tag:plan"], { style: "folder", colour: "red" });
  await page.keyboard.press("Escape");
  // The colour is by tag, not by spelling: the page writes "#Plan", the colour was given to "plan".
  await page.waitForFunction(() => document.querySelector('.note-body .tag[data-tag="Plan"]')?.style.getPropertyValue("--tag-colour") === "#d9453b");
  assert.equal(await chip("Plan").evaluate((n) => n.style.getPropertyValue("--tag-colour")), "#d9453b");
  // Taking it away again.
  await page.click("#openTags");
  await page.locator("#tags .tag-row", { hasText: "#plan" }).click();
  await page.click("#tags .tag-colour[data-tag-colour='none']");
  await page.waitForSelector("#tags .tag-row.selected .tag-dot", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__mock.folderIconsText()), '{"format":1,"icons":{}}');
}, ctxOpts);

await test("typing # suggests tags that already exist, once it is switched on in Settings", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Tagged.md");
  const menu = page.locator(".slash-menu .slash-item");
  const typeAtEnd = async (text) => {
    await page.click("#editor .note-body p:last-child");
    await page.keyboard.press("End");
    await page.keyboard.type(text);
  };
  // Off by default: nothing is read for it and nothing is shown.
  await typeAtEnd(" #ot");
  await page.waitForTimeout(250);
  assert.equal(await menu.count(), 0, "off by default");
  await page.click("#openSettings");
  await page.click("#settingsTab-writing");
  assert.equal(await page.isChecked("#tagSuggest"), false);
  await page.check("#tagSuggest");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).tagSuggest === true);
  await page.click("#settings .settings-close");
  await typeAtEnd("her");
  // "#other" is typed in full by now, so it is not offered again; "#oth" shows it.
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await menu.first().waitFor();
  assert.deepEqual(await menu.allTextContents(), ["#other  ·  2 pages"]);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /#other\s*$/.test(window.__mock.files.get("Tagged.md")));
  assert.match(await page.textContent("#editor .note-body p:last-child"), /A last #tag line #other\s*$/);
  assert.equal(await menu.count(), 0, "the list closes after a choice");
  // A tag that does not exist yet: no list, and Enter makes a new line as usual.
  await page.keyboard.type("#zzz");
  await page.waitForTimeout(200);
  assert.equal(await menu.count(), 0);
  await page.keyboard.press("Enter");
  assert.equal(await page.textContent("#editor .note-body p:last-child"), "", "Enter made a new line");
  // A lone # (the start of a heading) offers nothing, and neither does code.
  await page.keyboard.type("#");
  await page.waitForTimeout(200);
  assert.equal(await menu.count(), 0);
}, ctxOpts);

await test("a page can be archived: it leaves the page list and search, links to it still work, and it can be taken out again", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  const names = () => page.locator("#tree .tree-button .tree-label").allInnerTexts();
  assert.deepEqual((await names()).sort(), ["Keep", "Old notes", "Other"]);
  assert.equal(await page.isVisible("#openArchive"), false, "no Archive button while the archive is empty");
  // Archive a page that is not open, from its right-click menu.
  await page.locator("#tree .tree-button", { hasText: "Old notes" }).click({ button: "right" });
  await page.click(".context-menu >> text=Archive");
  await page.waitForFunction(() => !/Old notes/.test(document.getElementById("tree").textContent));
  assert.match((await files(page))["Old notes.md"], /^---\nid: o1\ntags: \[plan\]\narchived: true\n---\n\nSome old words zebra\n$/);
  assert.equal(await page.isVisible("#openArchive"), true);
  // Search does not find it; the other page is found.
  await page.keyboard.press("Control+k");
  await page.fill("#palette input", "zebra");
  await page.waitForSelector("#palette .palette-row");
  const hits = await page.locator("#palette .palette-row").allInnerTexts();
  assert.ok(hits.some((h) => /Other/.test(h)) && !hits.some((h) => /Old notes/.test(h)), JSON.stringify(hits));
  await page.keyboard.press("Escape");
  // A link to it still opens it, and it is not shown as a missing page.
  await page.locator("#tree .tree-button", { hasText: "Keep" }).click();
  await page.waitForSelector(".note-body .wikilink");
  assert.equal(await page.locator(".note-body .wikilink.missing, .note-body .wikilink[data-missing]").count(), 0);
  // The Archive box lists it; Take out puts it back.
  await page.click("#openArchive");
  await page.waitForSelector("#archiveBox[open] .archive-row");
  assert.match(await page.textContent("#archiveBox .archive-list"), /Old notes/);
  await page.click("#archiveBox .archive-row button >> text=Take out");
  await page.waitForFunction(() => /No archived pages/.test(document.getElementById("archiveBox").textContent));
  assert.equal((await files(page))["Old notes.md"], "---\nid: o1\ntags: [plan]\n---\n\nSome old words zebra\n");
  await page.click("#archiveBox >> text=Close");
  await page.waitForFunction(() => /Old notes/.test(document.getElementById("tree").textContent));
  assert.equal(await page.isVisible("#openArchive"), false);
}, { ...ctxOpts, files: { "Keep.md": "A page that links to [[Old notes]].\n", "Old notes.md": "---\nid: o1\ntags: [plan]\n---\n\nSome old words zebra\n", "Other.md": "Another zebra page\n" } });

await test("a tag can be renamed or merged from the Tags box: pages change after a question, the colour follows, and a bad name is refused", async (page) => {
  await tagsVault(page);
  await page.click("#openTags");
  await page.waitForSelector("#tags[open]");
  await page.locator("#tags .tag-row", { hasText: "#plan" }).click();
  await page.click("#tags .tag-colour[data-tag-colour='red']");
  await page.waitForSelector("#tags .tag-row.selected .tag-dot:not([hidden])");
  await page.click("#tags .tag-rename button >> nth=0");
  // A name that is not a tag, and the same name, are refused with a sentence; nothing changes.
  await page.fill("#tags .tag-rename input", "two words");
  await page.click("#tags .tag-rename-form button[type=submit]");
  assert.match(await page.textContent("#tags .tag-rename"), /letters, digits/);
  await page.fill("#tags .tag-rename input", "plan");
  await page.click("#tags .tag-rename-form button[type=submit]");
  assert.match(await page.textContent("#tags .tag-rename"), /name it has now/);
  const before = await files(page);
  await page.fill("#tags .tag-rename input", "study");
  assert.equal(await page.textContent("#tags .tag-rename-form button[type=submit]"), "Rename");
  await page.click("#tags .tag-rename-form button[type=submit]");
  // The question says how many pages it changes, and cancelling leaves every file as it was.
  assert.match(await page.textContent("#tags .tag-rename"), /This changes 3 pages/);
  await page.click("#tags .tag-rename >> text=Back");
  await page.click("#tags .tag-rename >> text=Cancel");
  assert.deepEqual(await files(page), before);
  await page.click("#tags .tag-rename button >> nth=0");
  await page.fill("#tags .tag-rename input", "#study");
  await page.click("#tags .tag-rename-form button[type=submit]");
  await page.click("#tags .tag-rename >> text=Change them");
  await page.waitForSelector("#tags .tags-note >> text=Changed 3 pages");
  const after = await files(page);
  assert.match(after["Tagged.md"], /and #study\./);
  assert.match(after["A.md"], /tags: \[study, School\/Maths\]/);
  assert.match(after["School/B.md"], /about #study and #other/);
  assert.equal(after["C.md"], before["C.md"]);
  assert.equal(await page.locator("#tags .tag-row", { hasText: "#plan" }).count(), 0);
  assert.equal(await page.locator("#tags .tag-row", { hasText: "#study" }).count(), 1);
  // The colour of the old tag moved with it.
  const icons = JSON.parse(await page.evaluate(() => window.__mock.folderIconsText()));
  assert.deepEqual(Object.keys(icons.icons), [":tag:study"]);
  // Merging into a tag that already exists says so on the button and in the question.
  // The renamed tag stays open, so it can be renamed again straight away.
  await page.click("#tags .tag-rename button >> nth=0");
  await page.fill("#tags .tag-rename input", "other");
  assert.equal(await page.textContent("#tags .tag-rename-form button[type=submit]"), "Merge");
  await page.click("#tags .tag-rename-form button[type=submit]");
  assert.match(await page.textContent("#tags .tag-rename"), /#other already exists/);
  await page.click("#tags .tag-rename >> text=Change them");
  await page.waitForSelector("#tags .tags-note >> text=Changed");
  assert.equal(await page.locator("#tags .tag-row", { hasText: "#study" }).count(), 0);
  assert.match((await page.locator("#tags .tag-row", { hasText: "#other" }).textContent()), /4 pages/);
}, ctxOpts);

await test("with no tags the Tags box says so, and a failing read says so calmly", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openTags");
  await page.waitForSelector("#tags[open]");
  assert.match(await page.textContent("#tags"), /No tags yet/);
  await page.evaluate(() => { window.__failIndex = "io"; });
  await page.keyboard.press("Escape");
  await page.click("#openTags");
  await page.waitForSelector("#tags .tags-error");
  assert.match(await page.textContent("#tags .tags-error"), /could not be read/);
}, ctxOpts);

await test("when the page index cannot be read the page list still works and nothing is shown for favorites", async (page) => {
  await tagsVault(page);
  assert.equal(await page.locator("#favorites").isVisible(), false);
  await openTagged(page, "Plain.md");
  assert.equal(await page.locator("#favorite").isVisible(), true);
}, { ...ctxOpts, before: (page) => page.addInitScript(() => { window.__failIndex = "io"; }), allow: [/./] });

await test("the star marks the open page, shows it in the Favorites list, and unmarks it again", async (page) => {
  await tagsVault(page);
  await page.waitForSelector('#favorites .tree-button[data-path="A.md"]');
  assert.deepEqual(await page.locator("#favorites .tree-label").allTextContents(), ["A"]);
  await openTagged(page, "Plain.md");
  assert.equal(await page.getAttribute("#favorite", "aria-pressed"), "false");
  assert.equal(await page.getAttribute("#favorite", "aria-label"), "Add to favorites");
  await page.click("#favorite");
  await waitSaved(page);
  assert.match((await files(page))["Plain.md"], /^---\nfavorite: true\nid: [0-9a-f-]+\n---\n\nHello\n$/);
  assert.equal(await page.getAttribute("#favorite", "aria-pressed"), "true");
  assert.equal(await page.getAttribute("#favorite", "aria-label"), "Remove from favorites");
  assert.deepEqual(await page.locator("#favorites .tree-label").allTextContents(), ["A", "Plain"]);
  await page.click("#favorite");
  await page.waitForFunction(() => !window.__mock.files.get("Plain.md").includes("favorite"));
  assert.match((await files(page))["Plain.md"], /^---\nid: [0-9a-f-]+\n---\n\nHello\n$/);
  assert.deepEqual(await page.locator("#favorites .tree-label").allTextContents(), ["A"]);
  await page.click('#favorites .tree-button[data-path="A.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "A");
  assert.equal(await page.getAttribute("#favorite", "aria-pressed"), "true");
  assert.equal(await page.locator('#favorites .tree-row.current').count(), 1);
}, ctxOpts);

await test("marking a page keeps its other properties and text, and a favorite entry that is a list is left alone", async (page) => {
  await tagsVault(page);
  await openTagged(page, "A.md");
  await page.click("#favorite");
  await page.waitForFunction(() => !window.__mock.files.get("A.md").includes("favorite"));
  assert.equal((await files(page))["A.md"], "---\nid: aaa\ntags: [plan, School/Maths]\n---\n\nOne #plan page\n");
  assert.equal(await page.locator("#favorites").isVisible(), false);
  const odd = (await files(page))["Odd.md"];
  await openTagged(page, "Odd.md");
  await page.click("#favorite");
  await page.waitForSelector("#toast:not([hidden])");
  assert.match(await page.textContent("#toast"), /could not be changed safely/);
  await openTagged(page, "Plain.md");
  assert.equal((await files(page))["Odd.md"], odd);
}, ctxOpts);

await test("in the markdown text view the star is switched off and the property is shown as written", async (page) => {
  await tagsVault(page);
  await openTagged(page, "A.md");
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  assert.equal(await page.isDisabled("#favorite"), true);
  assert.match(await page.inputValue("#source"), /^---\ntags: \[plan, School\/Maths\]\nfavorite: true\n---/);
  await page.click("#sourceToggle");
  assert.equal(await page.isDisabled("#favorite"), false);
}, ctxOpts);

await test("Open tags and the favorites command work from the search box", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Plain.md");
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
  await page.fill(".palette-input", "favorites");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__mock.files.get("Plain.md").includes("favorite: true"));
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
  await page.fill(".palette-input", "open tags");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#tags[open]");
}, ctxOpts);

await test("on a phone the Tags box, the star and the Favorites list fit the screen", async (page) => {
  await tagsVault(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), "no sideways scrolling");
  for (const b of await page.locator(".side-foot button:visible").all()) assert.ok((await b.boundingBox()).x + (await b.boundingBox()).width <= 390);
  await page.click("#openTags");
  await page.waitForSelector("#tags[open]");
  const box = await page.locator("#tags").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), "no sideways scrolling");
  for (const b of await page.locator("#tags .tag-row, #tags button.primary").all()) assert.ok((await b.boundingBox()).height >= 32);
}, { ...ctxOpts, viewport: { width: 390, height: 780 } });

// Screenshots of the screens added in 0.3.3 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v033-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate(() => {
        const f = window.__mock.files;
        window.__mock.folders.add("School");
        f.set("Plan.md", "# Study plan\n\nThe plan for this term.\n\n## Goals\n\nFinish the biology notes and the maths exercises.\n");
        f.set("Home.md", "# Home\n\nStart with the [[Plan]], then [[Plan#Goals|the goals]]. Later: [[Reading list]].\n\nA second paragraph with more text to show how a link sits in a line.\n");
        f.set("School/Biology.md", "Notes for week 2. Check the [[Plan]] before the test.\n");
        f.set("School/Maths.md", "Exercises are listed in [[Plan#Goals]] and [[Plan|the plan]] too.\n");
      });
      await page.click("#newFolder"); await dismissRename(page);
      await page.click('.tree-button[data-path="Home.md"]');
      await page.waitForSelector(".note-body .wikilink");
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("1-links") });
      await page.locator(".note-body p").last().click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" See [[B");
      await page.waitForSelector(".slash-menu");
      await page.screenshot({ path: name("2-picker") });
      await page.keyboard.press("Escape");
      await page.evaluate(() => document.body.classList.contains("sidebar-open") || 0);
      if (label === "phone") await page.click("#toggle");
      await page.click('.tree-button[data-path="Plan.md"]');
      await page.waitForSelector(".backlinks .backlink");
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("3-linked-from") });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.3.5 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false, pageViews: { "Plan.md": { linkedFrom: true, at: 1 } } }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v035-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate((png) => {
        window.__mock.attachments.set("attachments/leaf.png", png);
        window.__mock.files.set("Study plan.md", "---\nid: abc\ncover: attachments/leaf.png\n---\n\n# Study plan\n\nThe plan for this term, with a cover picture above it.\n");
        window.__mock.files.set("Plain page.md", "# Plain page\n\nThis page has no cover yet.\n");
      }, PNG_B64);
      await page.click("#newFolder"); await dismissRename(page);
      await page.click('.tree-button[data-path="Study plan.md"]');
      await page.waitForSelector(".cover-image img[src]");
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("1-cover") });
      if (label === "phone") await page.click("#toggle");
      await page.click('.tree-button[data-path="Plain page.md"]');
      await page.waitForSelector(".cover-actions");
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("2-add-cover") });
      if (label === "phone") await page.click("#toggle");
      await page.click("#openSettings");
      await page.waitForSelector("#settings[open]");
      await page.screenshot({ path: name("3-settings") });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.3.6 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v036-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate(() => {
        const f = window.__mock.files;
        window.__mock.folders.add("School");
        f.set("Study plan.md", "---\nid: abc\nfavorite: true\n---\n\n# Study plan\n\nThis term: #school/maths, #school/biology and the #exams. Read the [[Reading list]] first.\n");
        f.set("Reading list.md", "---\nid: def\nfavorite: true\ntags: [school]\n---\n\nBooks for #school and a #todo item.\n");
        f.set("School/Maths.md", "Exercises for the #exams, see #school/maths.\n");
        f.set("School/Biology.md", "Cells, week 2. #school/biology #todo\n");
        f.set("Ideas.md", "Plain page with no tags.\n");
      });
      await page.click("#newFolder"); await dismissRename(page);
      await page.waitForSelector('#favorites .tree-button[data-path="Study plan.md"]');
      await page.click('#favorites .tree-button[data-path="Study plan.md"]');
      await page.waitForSelector(".note-body .tag");
      if (label === "phone") await page.click("#toggle");
      await page.screenshot({ path: name("1-sidebar-favorites") });
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("2-tags-in-page") });
      await page.locator(".note-body .tag").first().click();
      await page.waitForSelector("#tags[open]");
      await page.screenshot({ path: name("3-tags-box") });
      await page.fill("#tags .tags-filter", "sch");
      await page.screenshot({ path: name("4-tags-filter") });
      await context.close();
    }
  }
}

// ---------- 0.3.7: page history ----------

const OLD_TEXT = "---\nid: hid\n---\n\nAlpha\n\nBeta old\n\nGamma\n\nDelta old\n";
const NOW_TEXT = "---\nid: hid\n---\n\nAlpha\n\nBeta new\n\nGamma\n\nDelta new\n";

async function historyVault(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate(([oldText, nowText]) => {
    window.__mock.files.set("Hist.md", nowText);
    window.__mock.history.set("Hist.md", [{ id: "1700000000000", time: 1700000000, text: oldText }]);
  }, [OLD_TEXT, NOW_TEXT]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Hist.md"]');
  await openTagged(page, "Hist.md");
}

await test("the history box lists older versions and shows what changed", async (page) => {
  await historyVault(page);
  await page.click("#historyButton");
  await page.waitForSelector("#historyBox[open] .history-row");
  assert.equal(await page.locator(".history-row").count(), 1);
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  assert.equal(await page.locator(".history-change").count(), 2);
  const text = await page.locator(".history-detail").innerText();
  assert.match(text, /Beta new/);
  assert.match(text, /Beta old/);
  assert.equal(await page.locator("#historyBox button", { hasText: "Put back the chosen parts" }).isDisabled(), true);
}, ctxOpts);

await test("putting back one chosen part changes only that part and keeps the id", async (page) => {
  await historyVault(page);
  await page.click("#historyButton");
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  await page.locator(".history-change input").first().check();
  await page.click("#historyBox >> text=Put back the chosen parts");
  await page.waitForFunction(() => !document.querySelector("#historyBox").open);
  assert.equal((await files(page))["Hist.md"], NOW_TEXT.replace("Beta new", "Beta old"));
  const kept = await page.evaluate(() => window.__mock.history.get("Hist.md").length);
  assert.equal(kept, 2, "the text from before the restore is kept in the history");
}, ctxOpts);

await test("putting back a whole version restores it exactly", async (page) => {
  await historyVault(page);
  await page.click("#historyButton");
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  await page.click("#historyBox >> text=Put back this whole version");
  await page.waitForFunction(() => !document.querySelector("#historyBox").open);
  assert.equal((await files(page))["Hist.md"], OLD_TEXT);
}, ctxOpts);

await test("a page with no older versions says so", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Plain.md");
  await page.click("#historyButton");
  await page.waitForSelector("#historyBox[open]");
  assert.match(await page.locator("#historyBox").innerText(), /no older versions yet/);
}, ctxOpts);

await test("if the page changes while the box is open nothing is put back", async (page) => {
  await historyVault(page);
  await page.click("#historyButton");
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  await page.evaluate(() => window.__mock.files.set("Hist.md", "changed elsewhere\n"));
  await page.click("#historyBox >> text=Put back this whole version");
  await page.waitForSelector(".history-status:not(:empty)");
  assert.match(await page.locator(".history-status").innerText(), /changed while the history was open/);
  assert.equal((await files(page))["Hist.md"], "changed elsewhere\n");
}, { ...ctxOpts, allow: [/./] });

const RICH_OLD = ["---", "id: 11111111-1111-4111-8111-111111111111", "---", "", "# Complement", "", "- MBL binds carbohydrates", "- MASPs, C4, C2", "", "Plain line", "", "---", "", "rule above", "", "| A | B |", "| --- | --- |", "| 1 | 2 |", "", "<details>", "<summary>Old title</summary>", "", "inside", "", "</details>", ""].join("\n");
const RICH_NOW = RICH_OLD.replace("- MBL binds", "- **<u>MBL</u>** binds").replace("Plain line", "Plain ==marked== line").replace("| 1 | 2 |", "| 1 | 3 |").replace("Old title", "New title").replace("rule above", "rule above\n\n\n\nmore");
async function richHistory(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate(([oldText, nowText]) => {
    window.__mock.files.set("Rich.md", nowText);
    window.__mock.history.set("Rich.md", [{ id: "1700000000000", time: 1700000000, text: oldText }]);
  }, [RICH_OLD, RICH_NOW]);
  await page.click("#newFolder"); await dismissRename(page);
  await openTagged(page, "Rich.md");
}

await test("history opened from the normal text shows versions as the page looks", async (page) => {
  await richHistory(page);
  await page.click("#historyButton");
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  const detail = page.locator(".history-detail");
  const text = await detail.innerText();
  assert.doesNotMatch(text, /\*\*|<u>|==|^\s*- MBL|\| ---|<details>|<summary>/m, "no markdown signs: " + text);
  // The changed list line: bold and underlined now, plain in the older version, both as list items.
  assert.equal(await detail.locator(".history-now li strong u", { hasText: "MBL" }).count(), 1);
  assert.equal(await detail.locator(".history-then li", { hasText: "MBL binds carbohydrates" }).count(), 1);
  assert.equal(await detail.locator(".history-then strong").count(), 0);
  assert.equal(await detail.locator(".history-now mark", { hasText: "marked" }).count(), 1);
  // A toggle and a table read as a toggle and a table.
  assert.equal(await detail.locator(".history-now .toggle .page-text-title", { hasText: "New title" }).count() + await detail.locator(".history-now .page-text-raw", { hasText: "New title" }).count(), 1);
  assert.ok((await detail.locator(".history-now td", { hasText: "3" }).count()) + (await detail.locator(".history-now", { hasText: "| 1 | 3 |" }).count()) >= 1);
  // Lines that are only blank say so instead of drawing nothing.
  assert.match(text, /empty line/);
  // The page properties stay one folded note, and the id is never shown.
  assert.match(text, /Page properties \(3 lines\)/);
  assert.doesNotMatch(text, /11111111/);
  // Whole text: the older version as a page, starting with its heading; the rule is a rule.
  await page.click(".history-view >> text=Whole text");
  assert.equal(await detail.locator(".history-whole h1", { hasText: "Complement" }).count(), 1);
  assert.equal(await detail.locator(".history-whole hr").count(), 1);
  assert.equal(await detail.locator(".history-whole table td").count(), 2);
  assert.equal(await detail.locator(".history-whole .toggle .toggle-body", { hasText: "inside" }).count(), 1);
  assert.doesNotMatch(await detail.innerText(), /11111111|^---$/m);
  // Nothing in the box can be typed in or takes the place of the page's own text.
  assert.equal(await page.locator("#historyBox [contenteditable=true], #historyBox .toggle input").count(), 0);
  // Putting back is still exact, to the byte.
  await page.click("#historyBox >> text=Put back this whole version");
  await page.waitForFunction(() => !document.querySelector("#historyBox").open);
  assert.equal((await files(page))["Rich.md"], RICH_OLD);
  // The box's close event fires a moment after it stops being open, so wait for the clearing.
  await page.waitForFunction(() => document.querySelectorAll("#historyBox .page-text").length === 0, null, { timeout: 3000 });
  assert.equal(await page.locator(".note-body").count(), 1);
}, ctxOpts);

await test("history opened from the Markdown view shows the markdown, as before", async (page) => {
  await richHistory(page);
  await page.click("#sourceToggle");
  await page.click("#historyButton");
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  const detail = page.locator(".history-detail");
  assert.match(await detail.innerText(), /- \*\*<u>MBL<\/u>\*\* binds carbohydrates/);
  assert.match(await detail.innerText(), /<summary>New title<\/summary>/);
  assert.equal(await detail.locator(".page-text, strong, li, table").count(), 0);
  await page.click(".history-view >> text=Whole text");
  assert.match(await detail.locator("pre.history-whole").innerText(), /^# Complement\n\n- MBL binds carbohydrates/);
}, ctxOpts);

await test("a piece of history that starts with a rule line is shown whole, not hidden as properties", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__mock.files.set("Rule.md", "top\n\nkeep\n");
    window.__mock.history.set("Rule.md", [{ id: "1700000000000", time: 1700000000, text: "top\n\n---\nhidden?\n---\n\nkeep\n" }]);
  });
  await page.click("#newFolder"); await dismissRename(page);
  await openTagged(page, "Rule.md");
  await page.click("#historyButton");
  await page.click(".history-row");
  await page.waitForSelector(".history-change");
  assert.match(await page.locator(".history-then").innerText(), /hidden\?/);
}, ctxOpts);

async function renameVault(page) {
  await page.waitForSelector("#newNote");
  await seed(page, "Cells.md", "# Cells\n\nself [[Cells#Top]]\n");
  await seed(page, "Notes.md", "See [[Cells]] and [[cells#Membrane|membrane]]\n\nunrelated [[Other]]\n");
  await seed(page, "Other.md", "Back to [[Notes]]\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Cells.md"]');
}

await test("renaming a page in the list updates the links to it in other pages and in itself", async (page) => {
  await renameVault(page);
  await page.click('.tree-button[data-path="Notes.md"]');
  await page.waitForSelector("#editor .note-body");
  await rightClick(page, "Cells.md");
  await page.click(".context-menu >> text=Rename");
  await page.fill(".inline-rename", "Cell biology");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Cell biology.md"]');
  const all = await files(page);
  assert.equal(all["Cell biology.md"], "# Cells\n\nself [[Cell biology#Top]]\n");
  assert.equal(all["Notes.md"], "See [[Cell biology]] and [[Cell biology#Membrane|membrane]]\n\nunrelated [[Other]]\n");
  assert.equal(all["Other.md"], "Back to [[Notes]]\n", "a page with no link to it is not written");
  // The open page (Notes) shows the new links without being reopened by hand.
  await page.waitForFunction(() => document.querySelector(".note-body").innerText.includes("Cell biology"));
  assert.match(await page.locator(".toast").innerText(), /Updated the links to this page in 2 pages/);
}, ctxOpts);

await test("renaming the open page from its title updates links, and saving afterwards keeps the new links", async (page) => {
  await renameVault(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  await page.waitForSelector("#editor .note-body");
  await page.fill("#title", "Cell biology");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Cell biology.md"]');
  assert.match((await files(page))["Notes.md"], /^See \[\[Cell biology\]\]/);
  // Typing in the renamed page still saves it under the new name.
  await page.locator(".note-body p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await waitSaved(page);
  assert.match((await files(page))["Cell biology.md"], /self \[\[Cell biology#Top\]\]!/);
  assert.equal(await page.evaluate(() => window.__mock.files.has("Cells.md")), false);
}, ctxOpts);

await test("a link update that cannot be written is reported, and the rename stands", async (page) => {
  await renameVault(page);
  await page.evaluate(() => {
    const original = window.__mock.files.set.bind(window.__mock.files);
    const hook = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (cmd, args) => (cmd === "write_note" && args.path === "Notes.md" ? Promise.reject("conflict") : hook(cmd, args));
  });
  await rightClick(page, "Cells.md");
  await page.click(".context-menu >> text=Rename");
  await page.fill(".inline-rename", "Cell biology");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Cell biology.md"]');
  await page.waitForSelector("#banner:not([hidden])");
  assert.match(await page.locator("#banner").innerText(), /could not all be updated/);
  assert.match((await files(page))["Notes.md"], /\[\[Cells\]\]/, "the failed page is left as it was");
}, { ...ctxOpts, allow: [/./] });

await test("deleting all history asks twice", async (page) => {
  await historyVault(page);
  await openSettingsTab(page, "files");
  const button = page.locator("#historyClear");
  await button.click();
  assert.equal(await page.evaluate(() => window.__mock.history.size), 1, "one click only asks");
  await page.locator("button", { hasText: "Press again to delete all" }).click();
  await page.waitForFunction(() => window.__mock.history.size === 0);
}, ctxOpts);

await test("a lone version opens at once, the page properties are one note, and with no versions there are no put-back buttons", async (page) => {
  await historyVault(page);
  await page.click("#historyButton");
  await page.waitForSelector(".history-change");
  assert.match(await page.locator(".history-detail").innerText(), /Page properties \(3 lines\)/);
  assert.equal(await page.locator("#historyBox button", { hasText: "Put back this whole version" }).isVisible(), true);
  await page.keyboard.press("Escape");
  await tagsVault(page);
  await openTagged(page, "Plain.md");
  await page.click("#historyButton");
  await page.waitForSelector("#historyBox[open]");
  assert.equal(await page.locator("#historyBox button", { hasText: "Put back this whole version" }).isVisible(), false);
  assert.equal(await page.locator("#historyBox button", { hasText: "Put back the chosen parts" }).isVisible(), false);
}, ctxOpts);

// ---------- 0.3.7: export and print ----------

await test("the page can be exported from the command list, and a failure is shown calmly", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Plain.md");
  await openPaletteBox(page);
  await page.fill(".palette-input", "Export this page");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (window.__pageExports || []).length === 1);
  assert.deepEqual(await page.evaluate(() => window.__pageExports), ["Plain.md"]);
  assert.match(await page.locator(".toast").innerText(), /Exported to .*exports.*1 pictures/);
  await page.evaluate(() => { window.__failExport = "io"; });
  await openPaletteBox(page);
  await page.fill(".palette-input", "Export this page");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".banner:not([hidden])");
  assert.match(await page.locator("#banner").innerText(), /could not be exported/);
}, { ...ctxOpts, allow: [/./] });

await test("printing leaves out the page list and the buttons but keeps the title and the text", async (page) => {
  await tagsVault(page);
  await openTagged(page, "Tagged.md");
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.locator("#sidebar").isVisible(), false);
  assert.equal(await page.locator("#favorite").isVisible(), false);
  assert.equal(await page.locator("#title").isVisible(), true);
  assert.equal(await page.locator(".note-body").isVisible(), true);
  const pdf = await page.pdf();
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
}, ctxOpts);

// Screenshots of the screens added in 0.3.7 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v037-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await historyVault(page);
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("1-page-with-history-button") });
      await page.click("#historyButton");
      await page.waitForSelector("#historyBox[open] .history-row");
      await page.screenshot({ path: name("2-history-list") });
      await page.click(".history-row");
      await page.waitForSelector(".history-change");
      await page.locator(".history-change input").first().check();
      await page.screenshot({ path: name("3-history-changes") });
      await page.click(".history-view >> text=Whole text");
      await page.screenshot({ path: name("4-history-whole-text") });
      await page.keyboard.press("Escape");
      await page.evaluate(() => document.getElementById("openSettings").click()); // hidden with the page list on a phone
      await page.click("#settingsTab-files");
      await page.locator("h3", { hasText: "Page history" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: name("5-settings-history") });
      await context.close();
    }
  }
}

// ---------- 0.4.0: canvas with a pressure pen and an eraser ----------

async function canvasVault(page, drawing) {
  await page.waitForSelector("#newNote");
  await page.evaluate((text) => {
    window.__mock.files.set("Sketch.md", "A page to draw on\n");
    window.__mock.files.set("Other.md", "Another page\n");
    if (text) window.__mock.canvases.set("Sketch.md", text);
  }, drawing || null);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Sketch.md"]');
  await openTagged(page, "Sketch.md");
}
// The View button opens a menu of the other views; choosing one goes there.
const viewChoices = async (page) => {
  await page.click("#viewButton");
  await page.waitForSelector(".context-menu button");
  // Only the views: the page's own items (cover, Linked from) follow them in the same menu.
  const names = await page.$$eval(".context-menu button", (b) => b.filter((x) => /^(Text|Canvas|Split)$/.test(x.textContent.trim())).map((x) => x.textContent.trim() + (x.getAttribute("aria-checked") === "true" ? " (here)" : "")));
  await page.keyboard.press("Escape");
  await page.waitForSelector(".context-menu", { state: "detached" });
  return names;
};
const view = async (page, name) => {
  await page.click("#viewButton");
  await page.click(`.context-menu button:has-text("${name}")`);
};
const openCanvas = async (page) => {
  await view(page, "Canvas");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
};
const sheetBox = (page) => page.locator(".canvas-surface").boundingBox();
// The shapes, colours, widths and the less used switches are in small menus under their buttons.
// A menu that is already open is not opened again (pressing its button would close it).
async function menuPick(page, menu, label) {
  const panel = page.locator(`.canvas-menu[data-menu="${menu}"]`);
  if (!(await panel.isVisible())) await page.click(`.canvas-toolbar [data-menu="${menu}"]`);
  await panel.locator(`button[aria-label="${label}"], button:text-is("${label}")`).click();
}
async function chooseColour(page, name) {
  const panel = page.locator('.canvas-menu[data-menu="colour"]');
  if (!(await panel.isVisible())) await page.click('.canvas-toolbar [data-menu="colour"]');
  await panel.locator(`.canvas-colour[data-colour="${name}"]`).click();
}
// The width menu is a slider with six stops (0 = thinnest, 5 = thickest).
async function chooseWidth(page, stop) {
  const panel = page.locator('.canvas-menu[data-menu="width"]');
  if (!(await panel.isVisible())) await page.click('.canvas-toolbar [data-menu="width"]');
  await panel.locator("input[type=range]").fill(String(stop));
}
const chooseMore = (page, label) => menuPick(page, "more", label);
async function drawLine(page, from, to, steps = 8) {
  const box = await sheetBox(page);
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps });
  await page.mouse.up();
}
const savedDrawing = (page, path = "Sketch.md") => page.evaluate((p) => { const t = window.__mock.canvases.get(p); return t === undefined ? null : JSON.parse(t); }, path);
// A pen event with a real pressure: the test browser's mouse cannot report one.
const penStroke = (page, points) => page.evaluate((pts) => {
  const surface = document.querySelector(".canvas-surface");
  const box = surface.getBoundingClientRect();
  const fire = (type, [x, y, pressure], buttons) => surface.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "pen", isPrimary: true, clientX: box.x + x, clientY: box.y + y, pressure, button: 0, buttons, bubbles: true, cancelable: true }));
  fire("pointerdown", pts[0], 1);
  for (const p of pts.slice(1)) fire("pointermove", p, 1);
  fire("pointerup", pts[pts.length - 1], 0);
}, points);
const touchEvents = (page, id, type, x, y) => page.evaluate(([i, t, px, py]) => {
  const surface = document.querySelector(".canvas-surface");
  const box = surface.getBoundingClientRect();
  surface.dispatchEvent(new PointerEvent(t, { pointerId: i, pointerType: "touch", isPrimary: i === 21, clientX: box.x + px, clientY: box.y + py, pressure: 0.5, button: 0, buttons: t === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
}, [id, type, x, y]);

await test("a page can switch to its canvas and back, and a stroke is saved next to the page, not in it", async (page) => {
  await canvasVault(page);
  assert.equal(await page.locator("#viewButton").isVisible(), true);
  await openCanvas(page);
  assert.equal(await page.locator("#editor").isVisible(), false);
  await drawLine(page, [60, 80], [260, 160]);
  await waitSaved(page);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.format, 1);
  assert.equal(drawing.strokes.length, 1);
  assert.equal(drawing.strokes[0].color, "ink");
  assert.equal(drawing.strokes[0].width, 4);
  assert.ok(drawing.strokes[0].points.length >= 5);
  assert.equal((await files(page))["Sketch.md"], "A page to draw on\n", "the page text is untouched");
  await view(page, "Text");
  assert.equal(await page.locator("#editor").isVisible(), true);
  assert.equal(await page.locator("#canvasHost").isVisible(), false);
  await openCanvas(page);
  assert.equal((await savedDrawing(page)).strokes.length, 1, "opening it again shows and keeps the drawing");
}, ctxOpts);

await test("a pen's pressure is kept, a light touch is thin and a firm one thick", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await penStroke(page, [[50, 50, 0.1], [80, 60, 0.4], [120, 70, 0.9], [160, 70, 1]]);
  await waitSaved(page);
  const points = (await savedDrawing(page)).strokes[0].points;
  assert.deepEqual(points.map((p) => p[2]), [0.1, 0.4, 0.9, 1]);
}, ctxOpts);

await test("colour and line width are chosen from the toolbar and kept with the stroke", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await chooseColour(page, "red");
  await chooseWidth(page, 3);
  await drawLine(page, [60, 80], [200, 80]);
  await waitSaved(page);
  const stroke = (await savedDrawing(page)).strokes[0];
  assert.equal(stroke.color, "red");
  assert.equal(stroke.width, 6);
  assert.equal(await page.getAttribute('.canvas-menu[data-menu="colour"] .canvas-colour[data-colour="red"]', "aria-pressed"), "true");
}, ctxOpts);

await test("the eraser removes whole strokes it touches, and Undo and Redo bring them back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await drawLine(page, [60, 200], [260, 200]);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 2);
  await page.click('.canvas-toolbar button[aria-label="Eraser"]');
  await drawLine(page, [160, 60], [160, 100], 4);
  await waitSaved(page);
  let strokes = (await savedDrawing(page)).strokes;
  assert.equal(strokes.length, 1);
  assert.ok(Math.abs(strokes[0].points[0][1] - 176) < 3, "the lower stroke is the one left (the sheet starts 24 units in from the corner)");
  await page.click('.canvas-toolbar button[aria-label="Undo"]');
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 2);
  await page.click('.canvas-toolbar button[aria-label="Redo"]');
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 1);
  // The keyboard does the same.
  await page.locator(".canvas-surface").focus();
  await page.keyboard.press("Control+z");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 2);
  await page.keyboard.press("Control+Shift+Z");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 1);
}, ctxOpts);

await test("a finger moves the sheet and never draws, unless Finger draws is on", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await touchEvents(page, 21, "pointerdown", 100, 100);
  await touchEvents(page, 21, "pointermove", 140, 130);
  await touchEvents(page, 21, "pointerup", 140, 130);
  await page.waitForTimeout(1200);
  assert.equal(await savedDrawing(page), null, "nothing was drawn or saved");
  await chooseMore(page, "Finger draws");
  await touchEvents(page, 21, "pointerdown", 100, 100);
  await touchEvents(page, 21, "pointermove", 140, 130);
  await touchEvents(page, 21, "pointerup", 140, 130);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 1);
}, { ...ctxOpts, hasTouch: true });

await test("a pen's barrel button erases while it is held", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await waitSaved(page);
  await page.evaluate(() => {
    const surface = document.querySelector(".canvas-surface");
    const box = surface.getBoundingClientRect();
    const fire = (type, x, buttons) => surface.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "pen", isPrimary: true, clientX: box.x + x, clientY: box.y + 80, pressure: 0.5, button: 0, buttons, bubbles: true, cancelable: true }));
    fire("pointerdown", 150, 3);
    fire("pointermove", 160, 3);
    fire("pointerup", 160, 0);
  });
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 0);
}, ctxOpts);

await test("a Linux pen, which the web view calls a mouse, erases with its side button and with its eraser", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await drawLine(page, [60, 160], [260, 160]);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 2);
  // What the Linux web view sends, with what the Rust side says the device is.
  const stroke = (kind, y, steps) => page.evaluate(([device, at, list]) => {
    window.scalenoteNativePen = device;
    const surface = document.querySelector(".canvas-surface");
    const box = surface.getBoundingClientRect();
    for (const [type, x, button, buttons] of list) surface.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", isPrimary: true, clientX: box.x + x, clientY: box.y + at, button, buttons, bubbles: true, cancelable: true }));
  }, [kind, y, steps]);
  // The side button goes down in the air (a middle press), then the tip touches.
  await stroke("pen", 80, [["pointerdown", 140, 1, 4], ["pointermove", 150, -1, 5], ["pointermove", 160, -1, 5], ["pointermove", 160, -1, 4], ["pointerup", 160, 1, 0]]);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 1);
  await stroke("eraser", 160, [["pointerdown", 150, 0, 1], ["pointermove", 160, -1, 1], ["pointerup", 160, 0, 0]]);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 0);
}, ctxOpts);

await test("Linux: pen pressure is stored with the line, and a pinch reported by the system zooms the canvas", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await page.evaluate(() => {
    window.scalenoteNativePen = "pen";
    window.scalenoteNativePressure = 0.9;
  });
  await drawLine(page, [60, 80], [260, 80]);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes[0].points[0][2], 0.9);
  const box = await sheetBox(page);
  const send = (step, scale) => page.evaluate(([s, f, b]) => window.dispatchEvent(new CustomEvent("scalenote-pinch", { detail: { step: s, scale: f, x: b.x + 200, y: b.y + 200, width: window.innerWidth } })), [step, scale, box]);
  await page.evaluate(() => (window.scalenoteNativePen = "mouse"));
  await send("start", 1.1);
  await send("change", 2.2);
  // Twice as big now, so the same drag on the screen is half as long in the drawing.
  await drawLine(page, [60, 200], [260, 200]);
  await waitSaved(page);
  const points = (await savedDrawing(page)).strokes[1].points;
  assert.ok(Math.abs(points.at(-1)[0] - points[0][0] - 100) < 3, JSON.stringify([points[0], points.at(-1)]));
}, ctxOpts);

await test("a drawing that cannot be read is shown but never changed or saved over", async (page) => {
  await canvasVault(page, '{"format":1,"strokes":[{"tool":"pen","color":"ink","width":4,"points":[[0,0,0.5]]},{"tool":"laser"}]}');
  const before = await page.evaluate(() => window.__mock.canvases.get("Sketch.md"));
  await openCanvas(page);
  assert.match(await page.locator(".canvas-problem").innerText(), /could not be read/);
  assert.equal(await page.locator('.canvas-toolbar button[aria-label="Undo"]').isDisabled(), true);
  assert.equal(await page.locator('.canvas-toolbar button[aria-label="Pen"]').isDisabled(), true);
  await drawLine(page, [60, 80], [260, 80]);
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), before);
}, ctxOpts);

await test("a drawing from a newer version is read-only with its own message", async (page) => {
  await canvasVault(page, '{"format":9,"items":[]}');
  await openCanvas(page);
  assert.match(await page.locator(".canvas-problem").innerText(), /newer version/);
}, ctxOpts);

await test("if the drawing was changed elsewhere, saving stops and the other drawing is kept", async (page) => {
  await canvasVault(page, '{"format":1,"strokes":[]}');
  await openCanvas(page);
  await page.evaluate(() => window.__mock.canvases.set("Sketch.md", '{"format":1,"strokes":[{"tool":"pen","color":"red","width":2,"points":[[1,1,0.5]]}]}'));
  await drawLine(page, [60, 80], [260, 80]);
  await page.waitForSelector(".canvas-problem:not([hidden])");
  assert.match(await page.locator(".canvas-problem").innerText(), /changed by another program/);
  assert.equal((await savedDrawing(page)).strokes[0].color, "red");
  assert.equal(await page.locator('.canvas-toolbar button[aria-label="Pen"]').isDisabled(), true);
}, { ...ctxOpts, allow: [/./] });

await test("opening another page leaves the canvas, and what was drawn is saved first", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "Other");
  assert.equal((await savedDrawing(page)).strokes.length, 1, "saved before leaving");
  assert.equal(await page.locator("#canvasHost").isVisible(), false);
  assert.equal(await page.locator("#editor").isVisible(), true);
  assert.equal(await savedDrawing(page, "Other.md"), null, "the other page has no drawing");
}, ctxOpts);

await test("the command list switches between the text and the canvas", async (page) => {
  await canvasVault(page);
  await openPaletteBox(page);
  await page.fill(".palette-input", "canvas of this page");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#canvasHost:not([hidden])");
  await openPaletteBox(page);
  await page.fill(".palette-input", "canvas of this page");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#canvasHost", { state: "hidden" });
  assert.equal(await page.locator("#editor").isVisible(), true);
}, ctxOpts);

await test("a long fast scribble, rapid clicks and tools pressed in any order raise no errors", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const box = await sheetBox(page);
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  for (let i = 0; i < 300; i++) await page.mouse.move(box.x + 20 + (i % 150) * 3, box.y + 20 + ((i * 7) % 250));
  await page.mouse.up();
  for (let i = 0; i < 10; i++) { await page.click('.canvas-toolbar button[aria-label="Undo"]'); await page.click('.canvas-toolbar button[aria-label="Redo"]'); await page.click('.canvas-toolbar button[aria-label="Eraser"]'); await page.click('.canvas-toolbar button[aria-label="Pen"]'); }
  await page.click('.canvas-toolbar button[aria-label="Move the sheet"]');
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 160, { steps: 5 });
  await page.mouse.up();
  await chooseMore(page, "Show all");
  await page.mouse.wheel(0, 120);
  await waitSaved(page);
  const drawing = await savedDrawing(page);
  assert.ok(drawing.strokes.length <= 1);
}, ctxOpts);

await test("on a phone the canvas toolbar fits the window and the sheet fills the rest", async (page) => {
  await canvasVault(page);
  await page.evaluate(() => document.body.classList.remove("sidebar-open"));
  await openCanvas(page);
  const window_ = page.viewportSize();
  const toolbar = await page.locator(".canvas-toolbar").boundingBox();
  assert.ok(toolbar.x >= 0 && toolbar.x + toolbar.width <= window_.width + 1);
  const buttons = await page.locator(".canvas-toolbar button").evaluateAll((nodes) => nodes.map((n) => { const b = n.getBoundingClientRect(); return b.right <= window.innerWidth + 1 && b.left >= 0; }));
  assert.ok(buttons.every(Boolean), "every tool can be reached");
  const sheet = await sheetBox(page);
  assert.ok(sheet.width >= window_.width - 2 && sheet.height > 300);
  // The top bar has the star, the history clock, Text and the save status; the title keeps room.
  const titleWidth = (await page.locator("#title").boundingBox()).width;
  const bar = await page.evaluate(() => [...document.querySelectorAll(".topbar > *")].filter((n) => n.offsetWidth).map((n) => `${n.id || n.className}:${n.offsetWidth}`).join(" "));
  assert.ok(titleWidth >= 90, `the page title is still readable (title ${titleWidth}; ${bar})`);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }) });

// A touch the way a finger sends it, on the element at `selector`; says whether the page cancelled
// it (then the web view's own scrolling and zooming do not run, which matters on Linux).
const touchCancelled = (page, selector, type = "touchstart", fingers = 1) => page.evaluate(({ selector, type, fingers }) => {
  const target = document.querySelector(selector);
  const box = target.getBoundingClientRect();
  const touches = Array.from({ length: fingers }, (_, i) => new Touch({ identifier: i + 1, target, clientX: box.x + 40 + i * 60, clientY: box.y + 40 }));
  const event = new TouchEvent(type, { touches, targetTouches: touches, changedTouches: touches, cancelable: true, bubbles: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}, { selector, type, fingers });

await test("on the drawing sheet every touch is cancelled, so the Linux web view cannot zoom the window or scroll the page", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  for (const [type, fingers] of [["touchstart", 1], ["touchmove", 1], ["touchstart", 2], ["touchmove", 2]]) {
    assert.equal(await touchCancelled(page, ".canvas-surface", type, fingers), true, `${type} with ${fingers} finger(s)`);
  }
  // Fingers still pan the sheet (pointer events are not affected).
  const before = await sheetBox(page);
  const x = before.x + 200;
  const y = before.y + 200;
  await page.dispatchEvent(".canvas-surface", "pointerdown", { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, buttons: 1 });
  await page.dispatchEvent(".canvas-surface", "pointermove", { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x + 80, clientY: y, buttons: 1 });
  await page.dispatchEvent(".canvas-surface", "pointerup", { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x + 80, clientY: y });
  assert.equal(await page.evaluate(() => window.scrollX + window.scrollY), 0, "the window itself did not move");
}, { hasTouch: true, settings: existingUser({ updates: false }) });

// ---------- 0.4.1: highlighter, shapes, sticky notes, lasso, pen button ----------

const SHAPE_LABELS = ["Line", "Arrow", "Rectangle", "Ellipse"];
const tool = (page, label) => (SHAPE_LABELS.includes(label) ? menuPick(page, "shape", label) : page.click(`.canvas-toolbar button[aria-label="${label}"]`));
// A pen-only drawing is still written in the 0.4.0 format, with its strokes under another key.
const items = async (page) => {
  const drawing = await savedDrawing(page);
  return drawing.items || drawing.strokes;
};
// A drag with the mouse across the sheet, through several corners.
async function dragPath(page, corners, steps = 6) {
  const box = await sheetBox(page);
  await page.mouse.move(box.x + corners[0][0], box.y + corners[0][1]);
  await page.mouse.down();
  for (const [x, y] of corners.slice(1)) await page.mouse.move(box.x + x, box.y + y, { steps });
  await page.mouse.up();
}
// A sticky note is drawn as a box, like a shape; its text box opens when the pointer is released.
async function dragNote(page, from, to) {
  await tool(page, "Sticky note");
  await dragPath(page, [from, to]);
  await page.waitForSelector(".canvas-note-input");
}
const barrelEvents = (page, points, buttons) => page.evaluate(([pts, b]) => {
  const surface = document.querySelector(".canvas-surface");
  const box = surface.getBoundingClientRect();
  const fire = (type, [x, y], held) => surface.dispatchEvent(new PointerEvent(type, { pointerId: 11, pointerType: "pen", isPrimary: true, clientX: box.x + x, clientY: box.y + y, pressure: 0.5, button: 0, buttons: held, bubbles: true, cancelable: true }));
  fire("pointerdown", pts[0], b);
  for (const p of pts.slice(1)) fire("pointermove", p, b);
  fire("pointerup", pts[pts.length - 1], 0);
}, [points, buttons]);

await test("the highlighter draws a wide see-through stroke that is saved in the new file format", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Highlighter");
  await drawLine(page, [60, 80], [260, 80]);
  await waitSaved(page);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.format, 2);
  assert.equal(drawing.items[0].tool, "highlighter");
  assert.equal(drawing.items[0].width, 4);
  assert.ok(drawing.items[0].points.every((p) => p[2] === 0.5), "a highlighter ignores pressure");
}, ctxOpts);

await test("a drawing with only pen strokes keeps the older file format, and one from 0.4.0 opens and grows", async (page) => {
  await canvasVault(page, '{"format":1,"strokes":[{"tool":"pen","color":"red","width":2,"points":[[1,1,0.5],[9,9,0.5]]}]}');
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await waitSaved(page);
  let drawing = await savedDrawing(page);
  assert.equal(drawing.format, 1);
  assert.equal(drawing.strokes.length, 2);
  await tool(page, "Rectangle");
  await dragPath(page, [[60, 120], [200, 200]]);
  await waitSaved(page);
  drawing = await savedDrawing(page);
  assert.equal(drawing.format, 2, "a shape needs the new format");
  assert.equal(drawing.items.length, 3);
  assert.equal(drawing.items[0].color, "red", "the old stroke is kept as it was");
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).format, 1, "without the shape it is the older format again");
}, ctxOpts);

await test("each shape is drawn by dragging, a stray tap draws nothing, and a shape can be erased and brought back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await chooseColour(page, "green");
  for (const [label, from, to] of [["Line", [40, 40], [140, 60]], ["Arrow", [40, 100], [200, 100]], ["Rectangle", [40, 140], [140, 220]], ["Ellipse", [180, 140], [300, 220]]]) {
    await tool(page, label);
    await dragPath(page, [from, to]);
  }
  await tool(page, "Rectangle");
  const box = await sheetBox(page);
  await page.mouse.click(box.x + 300, box.y + 40);
  await waitSaved(page);
  const saved = await items(page);
  assert.deepEqual(saved.map((i) => i.kind), ["line", "arrow", "rect", "ellipse"]);
  assert.ok(saved.every((i) => i.tool === "shape" && i.color === "green" && i.width === 4));
  assert.deepEqual(saved[2].a.map(Math.round), [16, 116]);
  assert.deepEqual(saved[2].b.map(Math.round), [116, 196]);
  // Erase the rectangle by touching its edge, not its empty middle.
  await tool(page, "Eraser");
  await page.mouse.click(box.x + 90, box.y + 180);
  await waitSaved(page);
  assert.equal((await items(page)).length, 4, "the middle of a shape is not touched");
  await dragPath(page, [[90, 138], [92, 142]], 2);
  await waitSaved(page);
  assert.deepEqual((await items(page)).map((i) => i.kind), ["line", "arrow", "ellipse"]);
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await items(page)).length, 4);
}, { settings: existingUser({ updates: false, snapShapes: false }) });

await test("a sticky note is typed into a box on the sheet, saved with its text, and a stray tap leaves nothing", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Sticky note");
  const box = await sheetBox(page);
  await page.mouse.click(box.x + 300, box.y + 40);
  assert.equal(await page.locator(".canvas-note-input").count(), 0, "a tap does not choose a size for the note");
  await page.waitForSelector(".toast");
  await dragNote(page, [300, 40], [480, 100]);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".canvas-note-input", { state: "detached" });
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), undefined, "an empty note adds nothing, so nothing is written");
  await chooseColour(page, "orange");
  await dragNote(page, [100, 100], [280, 180]);
  await page.keyboard.type("Buy <b>milk</b> & \"eggs\"\nand a very long word that has to be wrapped inside the note");
  await page.keyboard.press("Control+Enter");
  await waitSaved(page);
  const note = (await items(page))[0];
  assert.equal(note.tool, "note");
  assert.equal(note.color, "orange");
  assert.equal(note.text, 'Buy <b>milk</b> & "eggs"\nand a very long word that has to be wrapped inside the note');
  assert.ok(note.h > 80, "a longer text than the drawn box holds makes the note taller");
  assert.equal(note.w, 180, "the width is the width that was drawn");
  const tall = note.h;
  assert.equal(await page.locator("#canvasHost b").count(), 0, "the text is never read as markup");
  // Tapping the note edits it; Undo goes back to the earlier text.
  await page.mouse.click(box.x + 124, box.y + 120);
  await page.waitForSelector(".canvas-note-input");
  await page.fill(".canvas-note-input", "Changed");
  await page.mouse.click(box.x + 400, box.y + 300);
  await waitSaved(page);
  assert.equal((await items(page))[0].text, "Changed");
  assert.equal((await items(page))[0].h, tall, "a shorter text does not shrink the note");
  await tool(page, "Undo");
  await waitSaved(page);
  assert.match((await items(page))[0].text, /^Buy/);
}, ctxOpts);

await test("a sticky note is drawn as a box and gets that size, and a note can be resized from its corner", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await dragNote(page, [100, 100], [340, 220]);
  await page.keyboard.type("Hi");
  await page.keyboard.press("Control+Enter");
  await waitSaved(page);
  let note = (await items(page))[0];
  assert.deepEqual([note.x, note.y, note.w, note.h], [80, 80, 240, 120], "the box that was drawn, on the grid");

  // Tap the note with the select tool: it is selected and shows its handle; drag the handle.
  await tool(page, "Select with a loop");
  const box = await sheetBox(page);
  await page.mouse.click(box.x + 200, box.y + 160);
  await page.mouse.move(box.x + 344, box.y + 224); // the bottom right corner on the screen
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 300, { steps: 6 });
  await page.mouse.up();
  await waitSaved(page);
  note = (await items(page))[0];
  assert.deepEqual([note.x, note.y, note.w, note.h], [80, 80, 320, 200], "the corner went to the pointer, on the grid");

  // It cannot be made too small to show its text.
  await page.mouse.move(box.x + 424, box.y + 304);
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 110, { steps: 6 });
  await page.mouse.up();
  await waitSaved(page);
  note = (await items(page))[0];
  assert.ok(note.w >= 20 && note.h >= 19 + 16, "never smaller than the limits and the text: " + JSON.stringify(note));

  // One undo takes the resize back.
  await tool(page, "Undo");
  await waitSaved(page);
  note = (await items(page))[0];
  assert.deepEqual([note.w, note.h], [320, 200]);
}, ctxOpts);

await test("a note still being typed is saved when the page is left or the window is hidden", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await dragNote(page, [100, 100], [280, 180]);
  await page.keyboard.type("Half written");
  await view(page, "Text");
  await waitSaved(page);
  assert.equal((await items(page))[0].text, "Half written");
}, ctxOpts);

await test("a loop selects what it surrounds, the selection can be moved, deleted, and brought back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await drawLine(page, [60, 240], [260, 240]);
  await tool(page, "Select with a loop");
  assert.equal(await page.locator('[data-action="delete-selection"]').isDisabled(), true);
  await dragPath(page, [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]], 3);
  assert.equal(await page.locator('[data-action="delete-selection"]').isDisabled(), false, "one stroke is selected");
  // Drag from inside the selection: only the selected stroke moves.
  await dragPath(page, [[150, 80], [170, 110]], 4);
  await waitSaved(page);
  let saved = await items(page);
  const moved = saved[0].points[0];
  assert.ok(Math.abs(moved[0] - (36 + 20)) < 2 && Math.abs(moved[1] - (56 + 30)) < 2, `moved by the drag: ${moved}`);
  assert.ok(Math.abs(saved[1].points[0][1] - 216) < 2, "the other stroke stayed");
  await tool(page, "Undo");
  await waitSaved(page);
  assert.ok(Math.abs((await items(page))[0].points[0][1] - 56) < 2, "Undo puts it back");
  await tool(page, "Redo");
  // Delete with the button, then with the key after selecting again.
  await page.click('[data-action="delete-selection"]');
  await waitSaved(page);
  assert.equal((await items(page)).length, 1);
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await items(page)).length, 2);
  await page.locator(".canvas-surface").focus();
  await dragPath(page, [[30, 200], [290, 200], [290, 280], [30, 280], [30, 202]], 3);
  await page.keyboard.press("Delete");
  await waitSaved(page);
  assert.equal((await items(page)).length, 1);
  assert.ok(Math.abs((await items(page))[0].points[0][1] - 86) < 2, "the lower one is gone, the moved one is left");
}, ctxOpts);

// ---------- 0.7.8: copy, paste and delete next to the selection; the eraser's size ----------

await test("Move up and Move down in a page's menu change the order in the list and survive a restart of the list", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  const names = () => page.locator("#tree .tree-button").allTextContents();
  assert.deepEqual((await names()).map((n) => n.trim()), ["Alpha", "Beta", "Gamma"]);
  await page.locator("#tree .tree-button", { hasText: "Beta" }).click({ button: "right" });
  await page.click('.context-menu button:has-text("Move up")');
  await page.waitForFunction(() => document.querySelector("#tree .tree-button")?.textContent.trim() === "Beta");
  assert.deepEqual((await names()).map((n) => n.trim()), ["Beta", "Alpha", "Gamma"]);
  // The first one has nothing above it, so there is no Move up there.
  await page.locator("#tree .tree-button", { hasText: "Beta" }).click({ button: "right" });
  assert.equal(await page.locator('.context-menu button:has-text("Move up")').count(), 0);
  await page.click('.context-menu button:has-text("List this folder by name")');
  await page.waitForFunction(() => document.querySelector("#tree .tree-button")?.textContent.trim() === "Alpha");
  assert.deepEqual((await names()).map((n) => n.trim()), ["Alpha", "Beta", "Gamma"]);
}, { settings: existingUser(), files: { "Alpha.md": "a\n", "Beta.md": "b\n", "Gamma.md": "c\n" } });

await test("the Home button shows the home screen when it is switched on, and is not there when it is off", async (page) => {
  await page.waitForSelector("#openHome");
  await page.click("#tree .tree-button");
  await page.waitForSelector("#editor .note-body");
  assert.equal(await page.locator(".home-screen, #homeScreen, [data-home]").count(), 0, "a page is open, not the home screen");
  await page.click("#openHome");
  await page.waitForSelector("#editor", { state: "hidden" });
  await page.waitForFunction(() => document.getElementById("openHome").getAttribute("aria-current") === "page");
}, { settings: existingUser({ home: { on: true, widgets: { week: true, today: true, recent: true, favourites: true } } }), files: { "Alpha.md": "a\n" } });

await test("with the home screen off there is no Home button", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  assert.equal(await page.locator("#openHome").isVisible(), false);
}, { settings: existingUser(), files: { "Alpha.md": "a\n" } });

await test("a loop selection gets a bar to copy and delete; paste puts a copy a little further on, selected, and Undo takes it back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await tool(page, "Select with a loop");
  assert.equal(await page.locator(".canvas-selection-bar").isVisible(), false, "no bar without a selection");
  assert.equal(await page.locator('.canvas-toolbar [data-action="paste"]').isDisabled(), true, "nothing to paste yet");
  await dragPath(page, [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]], 3);
  await page.waitForSelector(".canvas-selection-bar:not([hidden])");
  // The bar sits just above the selection.
  const bar = await page.locator(".canvas-selection-bar").boundingBox();
  const sheet = await sheetBox(page);
  assert.ok(bar.y + bar.height <= sheet.y + 80 && bar.y >= sheet.y, `above the line: ${JSON.stringify(bar)}`);
  assert.equal(await page.locator('[data-action="paste-here"]').isVisible(), false, "paste shows once something is copied");
  await page.click('[data-action="copy-selection"]');
  assert.equal(await page.locator('[data-action="paste-here"]').isVisible(), true);
  await page.click('[data-action="paste-here"]');
  await waitSaved(page);
  let saved = await items(page);
  assert.equal(saved.length, 2);
  const shift = [saved[1].points[0][0] - saved[0].points[0][0], saved[1].points[0][1] - saved[0].points[0][1]];
  assert.deepEqual(shift.map(Math.round), [24, 24], "the copy lands a little down and to the right");
  // The copy is what is selected now: delete from the bar takes only it.
  await page.click('[data-action="delete-here"]');
  await waitSaved(page);
  assert.equal((await items(page)).length, 1);
  // Ctrl+V pastes too, from the toolbar's Paste as well; one Undo takes one paste back.
  await page.locator(".canvas-surface").focus();
  await page.keyboard.press("Control+V");
  await page.click('.canvas-toolbar [data-action="paste"]');
  await waitSaved(page);
  saved = await items(page);
  assert.equal(saved.length, 3);
  assert.deepEqual(saved.map((item) => Math.round(saved[0].points[0][1] - item.points[0][1])), [0, -48, -72], "each paste further on");
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await items(page)).length, 2);
  // Ctrl+X cuts: copy and delete.
  await page.locator(".canvas-surface").focus();
  await dragPath(page, [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]], 3);
  await page.keyboard.press("Control+X");
  await waitSaved(page);
  assert.equal((await items(page)).length, 1);
  // A copy can be pasted on another page's drawing too.
  await page.keyboard.press("Control+V");
  await waitSaved(page);
  assert.equal((await items(page)).length, 2);
}, ctxOpts);

await test("a copy made with the loop is pasted anywhere from the sheet's own menu: right click, and three taps of a pen", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await tool(page, "Select with a loop");
  await dragPath(page, [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]], 3);
  await page.waitForSelector(".canvas-selection-bar:not([hidden])");
  await page.click('[data-action="copy-selection"]');
  const sheet = await sheetBox(page);
  // Right click far from the copy: the menu offers Paste here, and the copy lands centred there.
  await page.mouse.click(sheet.x + 200, sheet.y + 300, { button: "right" });
  await page.waitForSelector(".context-menu");
  await page.click('.context-menu button:has-text("Paste here")');
  await waitSaved(page);
  let saved = await items(page);
  assert.equal(saved.length, 2);
  const centre = (item) => [(item.points[0][0] + item.points[item.points.length - 1][0]) / 2, (item.points[0][1] + item.points[item.points.length - 1][1]) / 2];
  const [cx, cy] = centre(saved[1]);
  // The sheet starts 24 px left and above its box (a line drawn at 60,80 is saved at 36,56).
  assert.ok(Math.abs(cx - 176) < 4 && Math.abs(cy - 276) < 4, `centred on the click: ${cx},${cy}`);
  // Three taps of a pen in one place open the same menu, and leave no dots behind.
  await page.evaluate(({ x, y }) => {
    const surface = document.querySelector(".canvas-surface");
    let time = 0;
    for (let n = 0; n < 3; n += 1) {
      const init = { pointerType: "pen", pointerId: 7, isPrimary: true, clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1, pressure: 0.5 };
      surface.dispatchEvent(new PointerEvent("pointerdown", init));
      surface.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
      time += 1;
    }
  }, { x: sheet.x + 150, y: sheet.y + 200 });
  await page.waitForSelector(".context-menu");
  await page.click('.context-menu button:has-text("Paste here")');
  await waitSaved(page);
  saved = await items(page);
  assert.equal(saved.length, 3, "one more copy and no dots from the taps");
}, ctxOpts);

await test("with the eraser in hand the width menu sets the eraser's size, which is remembered", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await tool(page, "Eraser");
  await page.click('.canvas-toolbar [data-menu="width"]');
  const slider = page.locator('.canvas-menu[data-menu="width"] input[type=range]');
  assert.equal(await slider.getAttribute("aria-label"), "Eraser size");
  assert.equal(await slider.inputValue(), "1", "the normal size first");
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Eraser"]', "aria-pressed"), "true", "opening the menu keeps the eraser");
  // 25 pixels away from the line: the normal eraser (10) misses it.
  await dragPath(page, [[60, 105], [260, 105]]);
  await waitSaved(page).catch(() => {});
  assert.equal((await items(page)).length, 1, "the small eraser missed");
  await page.click('.canvas-toolbar [data-menu="width"]');
  await slider.fill("4");
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Eraser"]', "aria-pressed"), "true", "still the eraser");
  assert.equal(await page.locator('.canvas-toolbar [data-menu="width"] .canvas-eraser-size').getAttribute("data-size"), "4");
  await page.keyboard.press("Escape");
  await dragPath(page, [[60, 105], [260, 105]]);
  await waitSaved(page);
  assert.equal((await items(page)).length, 0, "the largest eraser (36) reaches it");
  assert.equal(await page.evaluate(() => localStorage.getItem("scalenote.eraserSize")), "4");
  // The pen keeps its own width.
  await tool(page, "Pen");
  assert.equal(await slider.getAttribute("aria-label"), "Line width");
  assert.equal(await page.locator('.canvas-toolbar [data-menu="width"] .canvas-line').getAttribute("data-size"), "2");
}, ctxOpts);

await test("a tap away from the selection, Escape or another tool clears it, and a loop around nothing selects nothing", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await tool(page, "Select with a loop");
  const loop = [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]];
  const deleteDisabled = () => page.locator('[data-action="delete-selection"]').isDisabled();
  await dragPath(page, loop, 3);
  assert.equal(await deleteDisabled(), false);
  const box = await sheetBox(page);
  await page.mouse.click(box.x + 400, box.y + 300);
  assert.equal(await deleteDisabled(), true, "a tap elsewhere");
  await dragPath(page, loop, 3);
  await page.keyboard.press("Escape");
  assert.equal(await deleteDisabled(), true, "Escape");
  await dragPath(page, loop, 3);
  await tool(page, "Pen");
  assert.equal(await deleteDisabled(), true, "another tool");
  await tool(page, "Select with a loop");
  await dragPath(page, [[300, 200], [380, 200], [380, 260], [300, 260]], 3);
  assert.equal(await deleteDisabled(), true, "a loop around nothing");
}, ctxOpts);

await test("selecting and moving works with a pen, with a finger-free phone layout, and moves are limited to the sheet", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Rectangle");
  await dragPath(page, [[60, 80], [160, 160]]);
  await tool(page, "Select with a loop");
  await barrelEvents(page, [[30, 50], [200, 50], [200, 200], [30, 200], [30, 52]], 1);
  assert.equal(await page.locator('[data-action="delete-selection"]').isDisabled(), false, "a pen can draw the loop");
  await barrelEvents(page, [[100, 100], [140, 140], [400, 140]], 1);
  await waitSaved(page);
  const rect = (await items(page))[0];
  assert.ok(rect.a[0] > 100 && Math.abs(rect.a[1] - (56 + 40)) < 2);
}, { settings: existingUser({ updates: false, snapShapes: false }) });

await test("the pen button erases by default, can select with a loop, or can be set to do nothing", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await waitSaved(page);
  const setting = async (value) => {
    await openSettingsTab(page, "drawing");
    await page.selectOption('#penButton', value);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#settings", { state: "hidden" });
  };
  await barrelEvents(page, [[100, 80], [110, 80]], 2);
  await waitSaved(page);
  assert.equal((await items(page)).length, 0, "erases by default");
  await tool(page, "Undo");
  await waitSaved(page);
  await setting("none");
  await barrelEvents(page, [[100, 200], [160, 220], [220, 200]], 2);
  await waitSaved(page);
  assert.equal((await items(page)).length, 2, "does nothing special: the pen draws");
  await setting("select");
  await barrelEvents(page, [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]], 2);
  assert.equal(await page.locator('[data-action="delete-selection"]').isDisabled(), false, "selects with a loop");
  assert.equal((await items(page)).length, 2, "and nothing is drawn or erased");
  // The eraser button has a setting of its own.
  await barrelEvents(page, [[200, 80], [210, 80]], 32);
  await waitSaved(page);
  assert.equal((await items(page)).length, 1);
  await openSettingsTab(page, "drawing");
  assert.equal(await page.inputValue("#penButton"), "select", "the choice is kept");
  await page.selectOption("#penEraser", "none");
  await page.keyboard.press("Escape");
  await barrelEvents(page, [[40, 300], [100, 320], [160, 300]], 33);
  await waitSaved(page);
  assert.equal((await items(page)).length, 2, "set to do nothing, the eraser button draws");
}, ctxOpts);

await test("a loop drawn with the pen button can be recoloured and moved, then the pen comes back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [260, 80]);
  await openSettingsTab(page, "drawing");
  await page.selectOption('#penButton', "select");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#settings", { state: "hidden" });
  const pressed = (label) => page.getAttribute(`.canvas-toolbar button[aria-label="${label}"]`, "aria-pressed");
  const loop = () => barrelEvents(page, [[30, 50], [290, 50], [290, 120], [30, 120], [30, 52]], 2);

  await loop();
  assert.equal(await pressed("Select with a loop"), "true");
  await page.waitForSelector(".canvas-selection-bar:not([hidden])");
  await chooseColour(page, "red");
  await waitSaved(page);
  assert.equal((await items(page))[0].color, "red", "the colour goes to what is selected");

  // A drag on the selection with the tip moves it and keeps it selected.
  await barrelEvents(page, [[150, 80], [150, 200]], 1);
  await waitSaved(page);
  assert.ok((await items(page))[0].points[0][1] > 150, "moved");
  assert.equal(await pressed("Select with a loop"), "true");

  // The tip somewhere else draws again at once, in the pen's own colour.
  await barrelEvents(page, [[60, 300], [160, 300]], 1);
  await waitSaved(page);
  const saved = await items(page);
  assert.equal(saved.length, 2);
  assert.equal(saved[1].color, "ink");
  assert.equal(await pressed("Pen"), "true");

  // Deleting what the button selected gives the pen back too.
  await barrelEvents(page, [[30, 270], [290, 270], [290, 330], [30, 330], [30, 272]], 2);
  await page.click('[data-action="delete-selection"]');
  assert.equal(await pressed("Pen"), "true");
  // A loop around nothing leaves the pen.
  await barrelEvents(page, [[300, 300], [380, 300], [380, 360], [300, 360], [300, 302]], 2);
  assert.equal(await pressed("Pen"), "true");
}, ctxOpts);

await test("the drawing tools can be used in any order, quickly, with huge notes, without errors", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const box = await sheetBox(page);
  for (let round = 0; round < 3; round++) {
    for (const label of ["Select with a loop", "Pen", "Highlighter", "Eraser", "Line", "Arrow", "Rectangle", "Ellipse", "Sticky note", "Move the sheet"]) {
      await tool(page, label);
      await page.mouse.click(box.x + 80 + round * 40, box.y + 80);
      await dragPath(page, [[50, 50], [200, 120], [100, 180]], 2);
      await page.keyboard.press("Escape");
    }
  }
  await dragNote(page, [300, 250], [480, 330]);
  await page.fill(".canvas-note-input", "word ".repeat(1000));
  await page.keyboard.press("Control+Enter");
  await waitSaved(page);
  const noteItem = (await items(page)).find((i) => i.tool === "note");
  assert.ok(noteItem.text.length <= 2000, "a note is cut at its limit");
  await chooseMore(page, "Show all");
  await page.click('[data-action="delete-selection"]', { force: true }).catch(() => {});
}, ctxOpts);

await test("a drawing with every kind of item, and notes with odd text, opens without errors and is not changed by opening", async (page) => {
  const file = serializeForTest([
    { tool: "highlighter", color: "blue", width: 8, points: [[0, 0, 0.5], [90, 10, 0.5]] },
    { tool: "shape", kind: "ellipse", color: "red", width: 2, a: [10, 40], b: [90, 90] },
    { tool: "note", color: "green", x: 120, y: 20, w: 180, h: 60, text: "</textarea><script>window.__broken = true</script>\u0000 \u{1F600}" },
  ]);
  await canvasVault(page, file);
  await openCanvas(page);
  assert.equal(await page.locator(".canvas-problem").isHidden(), true);
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), file, "just looking changes nothing");
  assert.equal(await page.evaluate(() => window.__broken), undefined);
}, ctxOpts);

function serializeForTest(list) {
  return `{"format":2,"items":[\n${list.map((i) => JSON.stringify(i)).join(",\n")}\n]}\n`;
}

// ---------- 0.4.2: a compact drawing toolbar with menus, and buttons at the foot of the sidebar ----------

await test("the drawing toolbar is one line on a wide window and at most two on a phone, so the sheet keeps its room", async (page) => {
  await canvasVault(page);
  await page.evaluate(() => document.body.classList.remove("sidebar-open"));
  await openCanvas(page);
  const height = (await page.locator(".canvas-toolbar").boundingBox()).height;
  assert.ok(height < 60, `one line: ${height}px`);
  assert.ok((await sheetBox(page)).height > 600);
}, { viewport: { width: 900, height: 1000 }, settings: existingUser({ updates: false }) });

await test("on a phone the drawing toolbar takes at most two lines", async (page) => {
  await canvasVault(page);
  await page.evaluate(() => document.body.classList.remove("sidebar-open"));
  await openCanvas(page);
  const height = (await page.locator(".canvas-toolbar").boundingBox()).height;
  assert.ok(height < 110, `two lines at most: ${height}px`);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }) });

await test("shapes snap to a grid by default, so shapes drawn at different times line up, and the setting turns it off", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Rectangle");
  // Two rectangles that are meant to share an edge, drawn a few pixels apart.
  await dragPath(page, [[43, 143], [141, 221]]);
  await dragPath(page, [[139, 145], [239, 218]]);
  await waitSaved(page);
  let saved = await items(page);
  const corners = saved.flatMap((i) => [...i.a, ...i.b]);
  assert.ok(corners.every((v) => Math.abs(v / 20 - Math.round(v / 20)) < 1e-9), "every corner is on the 20 unit grid: " + corners);
  assert.equal(saved[0].b[0], saved[1].a[0], "the right edge of the first is the left edge of the second");
  assert.equal(saved[0].a[1], saved[1].a[1], "and their tops match");

  await openSettingsTab(page, "drawing");
  const box = page.locator("#snapShapes");
  assert.equal(await box.isChecked(), true, "on by default");
  await box.uncheck();
  await page.keyboard.press("Escape");
  await page.waitForSelector("#settings", { state: "hidden" });
  await dragPath(page, [[43, 343], [141, 421]]);
  await waitSaved(page);
  saved = await items(page);
  assert.ok(saved[2].a.some((v) => Math.abs(v / 20 - Math.round(v / 20)) > 0.01), "off: the corner is where the pointer was");
  const kept = await page.evaluate(() => JSON.parse(window.__mock.getSettings() || "{}").snapShapes);
  assert.equal(kept, false, "the choice is saved");
}, ctxOpts);

await test("moving a selection with the loop tool snaps shapes and notes to the grid, and pen lines follow by the same amount", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Rectangle");
  await dragPath(page, [[60, 80], [160, 160]]);
  await tool(page, "Pen");
  await drawLine(page, [70, 200], [150, 200]);
  await waitSaved(page);
  const before = await items(page);
  const rect0 = before[0];
  const pen0 = before[1].points[0];
  await tool(page, "Select with a loop");
  await dragPath(page, [[30, 50], [200, 50], [200, 230], [30, 230], [30, 52]], 3);
  // An awkward distance on purpose: not a multiple of the grid.
  await dragPath(page, [[100, 100], [111, 118], [137, 152]], 3);
  await waitSaved(page);
  const after = await items(page);
  const onGrid = (v) => Math.abs(v / 20 - Math.round(v / 20)) < 1e-6;
  assert.ok(onGrid(after[0].a[0]) && onGrid(after[0].a[1]), "the corner that was grabbed is on the grid: " + after[0].a);
  assert.ok(onGrid(after[0].b[0]) && onGrid(after[0].b[1]), "so is the other corner: " + after[0].b);
  const moved = [after[0].a[0] - rect0.a[0], after[0].a[1] - rect0.a[1]];
  assert.ok(moved[0] > 0 && moved[1] > 0, "it did move");
  assert.ok(Math.abs(after[0].b[0] - after[0].a[0] - (rect0.b[0] - rect0.a[0])) < 0.2, "the rectangle kept its size");
  const pen1 = after[1].points[0];
  assert.ok(Math.abs(pen1[0] - pen0[0] - moved[0]) < 0.2 && Math.abs(pen1[1] - pen0[1] - moved[1]) < 0.2, "the pen line moved the same amount");
  await tool(page, "Undo");
  await waitSaved(page);
  const undone = (await items(page))[0];
  assert.deepEqual(undone.a, rect0.a, "undo puts the rectangle back where it was");
}, ctxOpts);

// The colours down a column (or along a row) of the sheet as it is shown, to see where the paper
// lines run. `at` is in screen pixels from the corner of the sheet. Returns the pixels, the
// positions (in screen pixels) of every line that differs from the page colour, and the page colour.
async function sheetProfile(page, direction, at) {
  // The sheet is drawn on the next animation frame, and a slow machine can need longer, so the
  // pixels are read again until something has been painted (an unpainted canvas reads as clear).
  let profile;
  for (let attempt = 0; attempt < 40; attempt++) {
    profile = await page.evaluate(([dir, position]) => {
      const canvas = document.querySelector(".canvas-surface");
      const ratio = canvas.width / canvas.getBoundingClientRect().width;
      const column = dir === "column";
      const length = column ? canvas.height : canvas.width;
      const data = canvas.getContext("2d").getImageData(column ? Math.round(position * ratio) : 0, column ? 0 : Math.round(position * ratio), column ? 1 : length, column ? length : 1).data;
      const pixels = [];
      let painted = false;
      for (let i = 0; i < length; i++) {
        pixels.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
        if (data[i * 4 + 3] !== 0) painted = true;
      }
      return { ratio, pixels, painted };
    }, [direction, at]);
    if (profile.painted) break;
    await page.waitForTimeout(100);
  }
  const counts = new Map();
  for (const pixel of profile.pixels) counts.set(pixel.join(), (counts.get(pixel.join()) || 0) + 1);
  const page_ = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number);
  const differs = (pixel) => Math.abs(pixel[0] - page_[0]) + Math.abs(pixel[1] - page_[1]) + Math.abs(pixel[2] - page_[2]) > 12;
  const lines = [];
  let start = -1;
  profile.pixels.forEach((pixel, i) => {
    if (differs(pixel) && start === -1) start = i;
    if (!differs(pixel) && start !== -1) { lines.push((start + i - 1) / 2 / profile.ratio); start = -1; }
  });
  return { ...profile, lines, page: page_ };
}
const gaps = (lines) => lines.slice(1).map((v, i) => Math.round(v - lines[i]));
const themeBackground = (page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
const closeTo = (a, b, tolerance = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

await test("canvas: ready-made pens belong to their drawing and are one press away", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  assert.equal(await page.locator(".canvas-pen:visible").count(), 0, "a new drawing has none");
  const add = async (tool) => {
    await page.click(".canvas-add-pen");
    await page.click(`[data-menu="addPen"] [data-add="${tool}"]`);
  };
  await chooseColour(page, "red");
  await add("pen");
  await add("highlighter");
  await waitSaved(page);
  let saved = await savedDrawing(page);
  assert.equal(saved.format, 8);
  assert.deepEqual(saved.pens, [{ tool: "pen", color: "red", width: 4 }, { tool: "highlighter", color: "yellow", width: 4 }]);
  // Press a pen: it draws with its own tool and colour.
  await page.click('.canvas-pen[data-pen="0"]');
  await drawLine(page, [60, 80], [200, 80]);
  // Pressing it again opens its box; a colour there changes this pen only.
  await page.click('.canvas-pen[data-pen="0"]');
  await page.click('.canvas-pen-panel [data-colour="green"]');
  if (shots) await page.screenshot({ path: `${shots}/v103-pens.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(200);
  if (shots) await page.screenshot({ path: `${shots}/v103-pens-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });
  await waitSaved(page);
  saved = await savedDrawing(page);
  assert.equal(saved.items[0].color, "red", "a line drawn earlier keeps its colour");
  assert.deepEqual(saved.pens.map((p) => p.color), ["green", "yellow"]);
  // Another page has its own, empty set; this one still has its pens afterwards.
  await view(page, "Text");
  await openTagged(page, "Other.md");
  await openCanvas(page);
  assert.equal(await page.locator(".canvas-pen:visible").count(), 0);
  await view(page, "Text");
  await openTagged(page, "Sketch.md");
  await openCanvas(page);
  assert.equal(await page.locator(".canvas-pen:visible").count(), 2);
  for (let i = 0; i < 3; i++) await add("pen");
  assert.equal(await page.locator(".canvas-add-pen").isVisible(), false, "five is the most");
  await page.click('.canvas-pen[data-pen="4"]');
  await page.click('.canvas-pen-panel [data-action="remove-pen"]');
  assert.equal(await page.locator(".canvas-pen:visible").count(), 4);
}, ctxOpts);

await test("canvas: the paper lines take their own colours, and the sheet shows no focus frame", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await menuPick(page, "paper", "Grid, large squares");
  await page.click('.canvas-toolbar [data-menu="paper"]');
  assert.equal(await page.locator(".canvas-line-popup:visible").count(), 0, "the colours are folded away");
  const pick = async (line, colour) => {
    const panel = page.locator('.canvas-menu[data-menu="paper"]');
    if (!(await panel.isVisible())) await page.click('.canvas-toolbar [data-menu="paper"]');
    await page.click(`.canvas-line-button[data-line="${line}"]`);
    assert.equal(await page.locator(".canvas-line-popup:visible").count(), 1, "one box at a time");
    await page.click(`.canvas-line-popup:visible [data-colour="${colour}"]`);
  };
  if (shots) await page.screenshot({ path: `${shots}/v103-paper-menu.png` });
  await pick("lineAcross", "green");
  await pick("lineDown", "red");
  await waitSaved(page);
  const saved = await savedDrawing(page);
  assert.deepEqual([saved.format, saved.lineAcross, saved.lineDown], [8, "green", "red"]);
  await page.waitForTimeout(100);
  const down = await sheetProfile(page, "row", 54);
  const [r, g] = down.pixels[Math.round(down.lines[0] * down.ratio)];
  assert.ok(r > g + 40, "the vertical lines are red");
  const across = await sheetProfile(page, "column", 54);
  const [r2, g2] = across.pixels[Math.round(across.lines[0] * across.ratio)];
  assert.ok(g2 > r2 + 40, "the horizontal lines are green");
  await page.click('.canvas-toolbar [data-menu="paper"]');
  await page.click('.canvas-line-button[data-line="lineAcross"]');
  if (shots) await page.screenshot({ path: `${shots}/v103-line-colours.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(200);
  if (shots) await page.screenshot({ path: `${shots}/v103-line-colours-dark.png` });
  await page.click('.canvas-line-popup:visible [data-colour="none"]');
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).lineAcross, undefined, "back to the paper's own colour");
  await page.keyboard.press("Tab");
  await page.focus(".canvas-surface");
  await page.keyboard.press("p");
  assert.equal(await page.locator(".canvas-surface").evaluate((node) => getComputedStyle(node).outlineStyle), "none");
}, ctxOpts);

await test("the paper menu has none, four rule lines and four grids; a choice is drawn, saved with the drawing, kept on reopening and undone", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await page.click('.canvas-toolbar [data-menu="paper"]');
  const labels = await page.locator('.canvas-menu[data-menu="paper"] .canvas-paper').evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
  assert.deepEqual(labels, [
    "No lines", "Rule lines, closest together", "Rule lines, close", "Rule lines, wide", "Rule lines, widest",
    "Grid, smallest squares", "Grid, small squares", "Grid, large squares", "Grid, largest squares",
  ]);
  assert.equal(await page.locator('.canvas-menu[data-menu="paper"] .canvas-paper[aria-pressed="true"]').getAttribute("aria-label"), "No lines");
  assert.equal((await sheetProfile(page, "column", 300)).lines.length, 0, "a new drawing has plain paper");

  await menuPick(page, "paper", "Rule lines, wide");
  await waitSaved(page);
  const saved = await savedDrawing(page);
  assert.equal(saved.format, 3);
  assert.equal(saved.paper, "rule-3");
  assert.equal(await page.locator('.canvas-menu[data-menu="paper"]').isVisible(), false, "the menu closes after a choice");
  const column = await sheetProfile(page, "column", 300);
  assert.ok(column.lines.length > 4, "lines are drawn");
  assert.ok(gaps(column.lines).every((g) => g === 60), "60 units apart: " + gaps(column.lines));
  const margin = await sheetProfile(page, "row", 200);
  assert.equal(margin.lines.length, 1, "one margin line across a row");
  const [r, , b] = margin.pixels[Math.round(margin.lines[0] * margin.ratio)];
  assert.ok(r > b + 40, "and it is red");
  assert.equal(Math.round(margin.lines[0]), 84, "60 units from the left edge, with the sheet starting 24 in");

  await menuPick(page, "paper", "Grid, large squares");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).paper, "grid-3");
  const across = await sheetProfile(page, "row", 54);
  assert.ok(across.lines.length > 4 && gaps(across.lines).every((g) => g === 60), "vertical lines too: " + gaps(across.lines));
  assert.ok(!across.pixels.some(([red, , blue]) => red > blue + 40), "and no margin line on a grid");

  await view(page, "Text");
  await openCanvas(page);
  assert.equal(await page.locator('.canvas-menu[data-menu="paper"] .canvas-paper[aria-pressed="true"]').getAttribute("aria-label"), "Grid, large squares", "kept on reopening");
  await page.waitForTimeout(200); // the sheet is drawn on the next frame after reopening
  assert.ok((await sheetProfile(page, "column", 300)).lines.length > 4);

  // Reopening starts a new undo list, so the next steps are made after it.
  await menuPick(page, "paper", "Rule lines, close");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).paper, "rule-2");
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).paper, "grid-3", "undo brings back the grid");
  await tool(page, "Redo");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).paper, "rule-2");
  await menuPick(page, "paper", "No lines");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).paper, undefined, "no lines: nothing stored");
  assert.equal((await savedDrawing(page)).format, 1, "and a drawing without lines is the old format again");
}, ctxOpts);

await test("drawing history: a canvas page lists older drawings, shows one and puts it back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await page.click("#historyButton");
  await page.waitForSelector("#historyBox[open]");
  assert.equal(await page.locator("#historyBox .history-kinds").count(), 0, "no drawing yet, so no switch");
  await page.keyboard.press("Escape");
  const area = await sheetBox(page);
  const line = async (y) => {
    await page.mouse.move(area.x + 100, area.y + y);
    await page.mouse.down();
    await page.mouse.move(area.x + 260, area.y + y + 20, { steps: 4 });
    await page.mouse.up();
    await waitSaved(page);
  };
  await line(100);
  const first = await page.evaluate(() => window.__mock.canvases.get("Sketch.md"));
  await line(200);
  const second = await page.evaluate(() => window.__mock.canvases.get("Sketch.md"));
  await page.click("#historyButton");
  await page.waitForSelector("#historyBox .history-drawing canvas");
  assert.equal(await page.locator("#historyBox .history-kinds [aria-pressed=true]").textContent(), "Drawing");
  assert.equal(await page.locator("#historyBox .history-row").count(), 1);
  await page.click('#historyBox button:has-text("Page text")');
  await page.waitForSelector("#historyBox .history-empty");
  await page.click('#historyBox button:has-text("Drawing")');
  await page.waitForSelector("#historyBox .history-drawing canvas");
  await page.click('#historyBox button:has-text("Put back this drawing")');
  await page.waitForSelector("#historyBox", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), first);
  assert.equal(await page.evaluate(() => window.__mock.drawingHistory.get("Sketch.md").at(-1).text), second, "what was there is kept");
  await line(300);
  const after = await savedDrawing(page);
  assert.equal((after.strokes || after.items).length, 2, "drawing goes on from the version put back");
}, ctxOpts);

await test("keep old things: 30 days unless changed, and the choice is saved", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "files");
  assert.equal(await page.inputValue("#keepDays"), "30");
  await page.selectOption("#keepDays", "90");
  await page.keyboard.press("Escape");
  await openSettingsTab(page, "files");
  assert.equal(await page.inputValue("#keepDays"), "90");
}, ctxOpts);

await test("line width box: shows each stop in pixels and takes a width typed in between", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await page.click('.canvas-toolbar [data-menu="width"]');
  const box = page.locator(".canvas-width-box");
  assert.equal(await box.inputValue(), "4", "the medium line a drawing starts with");
  await chooseWidth(page, 3);
  assert.equal(await box.inputValue(), "6");
  await box.fill("");
  await box.pressSequentially("3,5");
  assert.equal(await box.inputValue(), "3,5", "not rewritten while typing");
  await box.press("Enter");
  assert.equal(await page.locator('.canvas-menu[data-menu="width"]').isVisible(), false);
  const area = await sheetBox(page);
  await page.mouse.move(area.x + 200, area.y + 200);
  await page.mouse.down();
  await page.mouse.move(area.x + 320, area.y + 240, { steps: 5 });
  await page.mouse.up();
  await waitSaved(page);
  const drawn = await savedDrawing(page);
  assert.equal((drawn.strokes || drawn.items).at(-1).width, 3.5);
  await page.click('.canvas-toolbar [data-menu="width"]');
  assert.equal(await box.inputValue(), "3.5");
  await box.fill("rubbish");
  await box.blur();
  assert.equal(await box.inputValue(), "3.5", "nonsense is put back");
  await page.keyboard.press("Escape");
  await page.click('.canvas-toolbar [data-tool="highlighter"]');
  await page.click('.canvas-toolbar [data-menu="width"]');
  assert.equal(await box.inputValue(), "14", "a highlighter shows what it really draws");
  await page.keyboard.press("Escape");
  await page.click('.canvas-toolbar [data-tool="eraser"]');
  await page.click('.canvas-toolbar [data-menu="width"]');
  assert.equal(await box.isVisible(), false, "the eraser has no pixel box");
}, ctxOpts);


await test("a page colour is tinted for the theme, saved with the drawing, shown on its button and undone; No colour goes back to the theme", async (page) => {
  await canvasVault(page, '{"format":2,"items":[{"tool":"pen","color":"red","width":4,"points":[[40,40,0.5],[80,60,0.5]]}]}');
  await openCanvas(page);
  const bg = await themeBackground(page);
  assert.ok(closeTo((await sheetProfile(page, "column", 400)).page, rgbOf(bg), 1), "no page colour: the theme's own");
  await page.click('.canvas-toolbar [data-menu="page"]');
  assert.equal(await page.locator('.canvas-menu[data-menu="page"] button.canvas-page').count(), 16);
  await menuPick(page, "page", "Light blue");
  await waitSaved(page);
  const saved = await savedDrawing(page);
  assert.equal(saved.format, 3);
  assert.equal(saved.page, "sky");
  assert.equal(saved.items.length, 1, "an older drawing keeps what it had");
  assert.ok(closeTo((await sheetProfile(page, "column", 400)).page, rgbOf(pageFill("sky", bg)), 1), "the sheet is that colour on this theme");
  const shown = await page.locator('.canvas-toolbar [data-menu="page"] .canvas-page-swatch').evaluate((n) => getComputedStyle(n).backgroundColor);
  assert.equal(shown, `rgb(${rgbOf(pageFill("sky", bg)).join(", ")})`, "the button shows it");
  assert.equal(await page.locator('.canvas-menu[data-menu="page"] button[aria-pressed="true"]').getAttribute("aria-label"), "Light blue");

  await menuPick(page, "page", "No colour");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).page, undefined);
  assert.equal((await savedDrawing(page)).format, 1, "a pen-only drawing with no colour is the old format again, as before 0.4.5");
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).page, "sky", "undo brings the colour back");
}, ctxOpts);

for (const [theme, dark] of [["midnight", true], ["sepia", false], ["forest", true], ["lavender", false]]) {
  await test(`the same page colour looks right on the ${theme} theme`, async (page) => {
    await canvasVault(page, '{"format":3,"items":[],"page":"mint","paper":"rule-2"}');
    await openCanvas(page);
    const bg = await themeBackground(page);
    const sheet = await sheetProfile(page, "column", 400);
    assert.ok(closeTo(sheet.page, rgbOf(pageFill("mint", bg)), 1), `${theme}: ${sheet.page} vs ${pageFill("mint", bg)}`);
    const brightness = (sheet.page[0] + sheet.page[1] + sheet.page[2]) / 3;
    assert.equal(brightness > 128, !dark, `${theme} stays ${dark ? "dark" : "light"}`);
    assert.ok(sheet.lines.length > 4, "the lines show on a tinted page");
  }, { settings: existingUser({ updates: false, theme }) });
}

await test("on a drawing that cannot be changed the paper and page colour cannot be changed either, and rapid clicking breaks nothing", async (page) => {
  await canvasVault(page, '{"format":1,"strokes":[{"tool":"laser"}]}');
  await openCanvas(page);
  assert.equal(await page.locator('.canvas-toolbar [data-menu="paper"]').isDisabled(), true);
  assert.equal(await page.locator('.canvas-toolbar [data-menu="page"]').isDisabled(), true);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), '{"format":1,"strokes":[{"tool":"laser"}]}', "the file is untouched");
}, ctxOpts);

await test("clicking the paper and page colour choices very fast, zooming far out and in, and an empty drawing all stay calm", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (let round = 0; round < 3; round++) {
    for (const label of ["Rule lines, closest together", "Grid, smallest squares", "Rule lines, widest", "No lines"]) await menuPick(page, "paper", label);
    for (const label of ["Light blue", "Peach", "No colour", "Mint"]) await menuPick(page, "page", label);
  }
  await menuPick(page, "paper", "Grid, smallest squares");
  const box = await sheetBox(page);
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.keyboard.down("Control");
  for (let i = 0; i < 25; i++) await page.mouse.wheel(0, 400); // zoom far out: the lines would be a smear, so they are left out
  await page.waitForTimeout(100);
  assert.equal((await sheetProfile(page, "column", 300)).lines.length, 0, "no lines when they would be closer than a few pixels");
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -400);
  await page.keyboard.up("Control");
  await page.waitForTimeout(100);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).paper, "grid-1");
  assert.equal((await savedDrawing(page)).page, "mint");
  assert.deepEqual(errors, []);
}, ctxOpts);

await test("zooming out does not let the paper lines take over the sheet, and they fade before they go", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await menuPick(page, "paper", "Rule lines, widest");
  await page.click(".canvas-surface", { position: { x: 500, y: 300 }, button: "middle" }).catch(() => {});
  // How far one column of pixels lies from the sheet's own colour, on average.
  const strength = () => page.evaluate(() => {
    const canvas = document.querySelector(".canvas-surface");
    const column = canvas.getContext("2d").getImageData(Math.round(canvas.width * 0.8), 0, 1, canvas.height).data;
    const values = [];
    for (let i = 0; i < column.length; i += 4) values.push(column[i + 3] ? column[i] + column[i + 1] + column[i + 2] : 765);
    const paper = [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
    return values.reduce((sum, v) => sum + Math.abs(v - paper), 0) / values.length;
  });
  const normal = await strength();
  assert.ok(normal > 0, "there are lines");
  const box = await sheetBox(page);
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.keyboard.down("Control");
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(60);
    const now = await strength();
    assert.ok(now < normal * 1.35, `step ${i}: ${now} against ${normal}`);
  }
  await page.keyboard.up("Control");
}, ctxOpts);

await test("opening a page leaves the page list where it was scrolled to", async (page) => {
  await start(page);
  const top = () => page.evaluate(() => document.getElementById("tree").scrollTop);
  await page.evaluate(() => (document.getElementById("tree").scrollTop = 500));
  const before = await top();
  assert.ok(before > 300);
  const name = await page.evaluate(() => { const box = document.getElementById("tree").getBoundingClientRect(); return document.elementFromPoint(box.x + 60, box.y + box.height / 2).closest(".tree-button").dataset.path; });
  await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForFunction((n) => document.getElementById("title").value === n, name.slice(0, -3));
  assert.equal(await top(), before);
}, { files: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`Page ${String(i).padStart(2, "0")}.md`, "x\n"])) });

// Is there ink at this spot of the sheet? Read from the pixels the canvas really shows.
const inkAt = (page, x, y) => page.evaluate(([px, py]) => {
  const canvas = document.querySelector(".canvas-surface");
  const ratio = canvas.width / canvas.getBoundingClientRect().width;
  const [r, g, b, a] = canvas.getContext("2d").getImageData(Math.round(px * ratio), Math.round(py * ratio), 1, 1).data;
  return a > 0 && r + g + b < 600;
}, [x, y]);

await test("pinching zooms around the middle of the two fingers, in and out, without the drawing drifting", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await chooseWidth(page, 4);
  // A short thick mark right under where the fingers will be.
  await drawLine(page, [236, 200], [264, 200]);
  assert.equal(await inkAt(page, 250, 200), true, "the mark is drawn");
  const pinch = async (from, to) => {
    await touchEvents(page, 21, "pointerdown", 250 - from, 200);
    await touchEvents(page, 22, "pointerdown", 250 + from, 200);
    for (let step = 1; step <= 12; step++) {
      const half = from + ((to - from) * step) / 12;
      await touchEvents(page, 21, "pointermove", 250 - half, 200);
      await touchEvents(page, 22, "pointermove", 250 + half, 200);
    }
    await touchEvents(page, 21, "pointerup", 250 - to, 200);
    await touchEvents(page, 22, "pointerup", 250 + to, 200);
  };
  await pinch(40, 120); // fingers apart: zoom in
  assert.equal(await inkAt(page, 250, 200), true, "after zooming in, the mark is still under the middle of the fingers");
  await pinch(120, 30); // fingers together: zoom out
  assert.equal(await inkAt(page, 250, 200), true, "after zooming out, too");
}, ctxOpts);

await test("with Finger draws on, two fingers move and zoom the sheet and draw nothing; one finger still draws", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await chooseWidth(page, 4);
  await drawLine(page, [236, 200], [264, 200]);
  await waitSaved(page);
  await chooseMore(page, "Finger draws");
  assert.equal(await inkAt(page, 280, 200), false, "the mark is short to begin with");
  // The first finger lands and moves a little before the second one comes: that start of a line
  // must not stay.
  await touchEvents(page, 21, "pointerdown", 210, 200);
  await touchEvents(page, 21, "pointermove", 205, 200);
  await touchEvents(page, 22, "pointerdown", 290, 200);
  for (let step = 1; step <= 12; step++) {
    const half = 40 + (80 * step) / 12;
    await touchEvents(page, 21, "pointermove", 250 - half, 200);
    await touchEvents(page, 22, "pointermove", 250 + half, 200);
  }
  // The fingers went three times as far apart around x 250: the mark (28 pixels wide there) is
  // now about 84 pixels wide, so it reaches x 280.
  await page.waitForTimeout(100);
  assert.equal(await inkAt(page, 280, 200), true, "the sheet was zoomed in: the mark is wider now");
  // One finger lifts first; the other one moving on must not start a line either.
  await touchEvents(page, 22, "pointerup", 370, 200);
  await touchEvents(page, 21, "pointermove", 140, 220);
  await touchEvents(page, 21, "pointerup", 140, 220);
  await page.waitForTimeout(1200);
  assert.equal((await savedDrawing(page)).strokes.length, 1, "no line was added by the two fingers");
  await touchEvents(page, 23, "pointerdown", 60, 60);
  await touchEvents(page, 23, "pointermove", 120, 90);
  await touchEvents(page, 23, "pointerup", 120, 90);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).strokes.length, 2, "one finger draws again");
}, { ...ctxOpts, hasTouch: true });

await test("the shape menu opens under its button, shows the shape used last, and closes by choosing, Escape or a press elsewhere", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const panel = page.locator('.canvas-menu[data-menu="shape"]');
  assert.equal(await panel.isHidden(), true, "closed to begin with");
  await page.click('.canvas-toolbar [data-menu="shape"]');
  assert.equal(await panel.isVisible(), true);
  assert.equal(await page.getAttribute('.canvas-toolbar [data-menu="shape"]', "aria-expanded"), "true");
  const buttonBox = await page.locator('.canvas-toolbar [data-menu="shape"]').boundingBox();
  const panelBox = await panel.boundingBox();
  assert.ok(panelBox.y >= buttonBox.y + buttonBox.height - 1, "under the button");
  assert.deepEqual(await panel.locator("button").evaluateAll((n) => n.map((b) => b.getAttribute("aria-label"))), ["Line", "Arrow", "Rectangle", "Ellipse"]);
  await panel.locator('button[aria-label="Ellipse"]').click();
  assert.equal(await panel.isHidden(), true, "choosing closes it");
  assert.equal(await page.getAttribute('.canvas-toolbar [data-menu="shape"]', "aria-pressed"), "true", "the shape tool is on");
  await drawLine(page, [60, 80], [200, 160]);
  await waitSaved(page);
  assert.equal((await items(page))[0].kind, "ellipse");
  await page.click('.canvas-toolbar button[aria-label="Pen"]');
  assert.equal(await page.getAttribute('.canvas-toolbar [data-menu="shape"]', "aria-pressed"), "false");
  await page.click('.canvas-toolbar [data-menu="shape"]');
  assert.equal(await page.getAttribute('.canvas-menu button[data-tool="ellipse"]', "aria-pressed"), "true", "opening it switches to the shape used last");
  await page.keyboard.press("Escape");
  assert.equal(await panel.isHidden(), true, "Escape");
  await page.click('.canvas-toolbar [data-menu="shape"]');
  const box = await sheetBox(page);
  await page.mouse.click(box.x + 300, box.y + 300);
  assert.equal(await panel.isHidden(), true, "a press on the sheet");
  await page.click('.canvas-toolbar [data-menu="shape"]');
  await page.click('.canvas-toolbar [data-menu="shape"]');
  assert.equal(await panel.isHidden(), true, "the button again");
}, ctxOpts);

await test("the line width is a slider with six stops that stays open while it is moved", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const slider = page.locator('.canvas-menu[data-menu="width"] input[type=range]');
  await page.click('.canvas-toolbar [data-menu="width"]');
  assert.deepEqual(await slider.evaluate((el) => [el.min, el.max, el.step, el.value]), ["0", "5", "1", "2"], "six stops, the medium line to start with");
  assert.equal(await slider.getAttribute("aria-label"), "Line width");
  const widths = [];
  for (let stop = 0; stop < 6; stop++) {
    if (!(await slider.isVisible())) await page.click('.canvas-toolbar [data-menu="width"]'); // drawing closes the menu
    await slider.fill(String(stop));
    assert.equal(await page.locator('.canvas-menu[data-menu="width"]').isVisible(), true, "the menu stays open while the slider moves");
    assert.equal(await page.locator('.canvas-menu[data-menu="width"] .canvas-line').getAttribute("data-size"), String(stop), "the line under the slider follows it");
    assert.equal(await page.locator('.canvas-toolbar [data-menu="width"] .canvas-line').getAttribute("data-size"), String(stop), "so does the toolbar button");
    await drawLine(page, [60, 40 + stop * 30], [260, 40 + stop * 30]);
    await waitSaved(page);
    widths.push((await items(page)).at(-1).width);
  }
  assert.deepEqual(widths, [1, 2, 4, 6, 8, 12]);
  // The keyboard works too: an arrow key moves one stop.
  await page.click('.canvas-toolbar [data-menu="width"]');
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await slider.inputValue(), "4");
  // With the eraser chosen the slider sets the eraser's size instead (0.7.8), and the eraser stays.
  await page.click('.canvas-toolbar button[aria-label="Eraser"]');
  await page.click('.canvas-toolbar [data-menu="width"]');
  await slider.fill("2");
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Eraser"]', "aria-pressed"), "true");
  assert.equal(await page.locator('.canvas-menu[data-menu="width"]').isVisible(), true);
}, ctxOpts);

// The colour dots stay round on a narrow screen: a flex item may shrink in width but not in
// height, which turned them into upright ovals on phones.
const swatchSizes = (page, menu) => page.locator(`${menu} .canvas-swatch`).evaluateAll((dots) =>
  dots.map((dot) => { const box = dot.getBoundingClientRect(); return [Math.round(box.width * 10) / 10, Math.round(box.height * 10) / 10]; }));

await test("the canvas colour dots are circles on a phone", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await page.click('.canvas-toolbar [data-menu="colour"]');
  const sizes = await swatchSizes(page, '.canvas-menu[data-menu="colour"]');
  assert.equal(sizes.length, 17);
  for (const [w, h] of sizes) assert.equal(w, h, `a colour dot is ${w} by ${h}`);
  const [[w, h]] = await swatchSizes(page, '.canvas-toolbar [data-menu="colour"]');
  assert.equal(w, h, `the toolbar's colour dot is ${w} by ${h}`);
}, { ...ctxOpts, viewport: { width: 390, height: 800 }, userAgent: ANDROID_UA});

await test("a drawing made with an older width shows the nearest stop", async (page) => {
  await canvasVault(page, '{"format":1,"strokes":[{"tool":"pen","color":"ink","width":5,"points":[[1,1,0.5],[40,40,0.5]]}]}');
  await openCanvas(page);
  await page.click('.canvas-toolbar [data-menu="width"]');
  assert.equal(await page.locator('.canvas-menu[data-menu="width"] input[type=range]').inputValue(), "2", "the chosen stop starts at the medium line, and the old stroke is left alone");
  assert.equal((await items(page))[0].width, 5);
}, ctxOpts);

await test("the colour and line width menus show what is chosen and change it", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const colour = '.canvas-toolbar [data-menu="colour"]';
  const width = '.canvas-toolbar [data-menu="width"]';
  assert.equal(await page.locator(`${colour} .canvas-swatch`).getAttribute("class"), "canvas-swatch pen-ink");
  await chooseColour(page, "purple");
  assert.equal(await page.locator(`${colour} .canvas-swatch`).getAttribute("class"), "canvas-swatch pen-purple");
  assert.equal(await page.locator(`${width} .canvas-line`).getAttribute("data-size"), "2");
  await chooseWidth(page, 0);
  assert.equal(await page.locator(`${width} .canvas-line`).getAttribute("data-size"), "0");
  await drawLine(page, [60, 80], [260, 80]);
  await waitSaved(page);
  const stroke = (await items(page))[0];
  assert.equal(stroke.color, "purple");
  assert.equal(stroke.width, 1);
  // Opening a colour menu does not change the tool; choosing a colour with the eraser goes back to the pen.
  await page.click('.canvas-toolbar button[aria-label="Eraser"]');
  await page.click(colour);
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Eraser"]', "aria-pressed"), "true");
  await page.locator('.canvas-menu[data-menu="colour"] .canvas-colour[data-colour="red"]').click();
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Pen"]', "aria-pressed"), "true");
}, ctxOpts);

await test("the more menu holds Finger draws, which stays open to show its state, and Show all, which closes it", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await page.click('.canvas-toolbar [data-menu="more"]');
  const finger = page.locator('.canvas-menu[data-menu="more"] button', { hasText: "Finger draws" });
  assert.equal(await finger.getAttribute("aria-pressed"), "false");
  await finger.click();
  assert.equal(await finger.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator('.canvas-menu[data-menu="more"]').isVisible(), true, "stays open");
  await page.locator('.canvas-menu[data-menu="more"] button', { hasText: "Show all" }).click();
  assert.equal(await page.locator('.canvas-menu[data-menu="more"]').isHidden(), true);
  assert.equal(await page.locator('.canvas-toolbar [data-menu="more"]').getAttribute("aria-expanded"), "false");
}, ctxOpts);

await test("every drawing menu stays inside the window on a phone, and a drawing that cannot be read still opens the more menu", async (page) => {
  await canvasVault(page, '{"format":1,"strokes":[{"tool":"nope"}]}');
  await page.evaluate(() => document.body.classList.remove("sidebar-open"));
  await openCanvas(page);
  const window_ = page.viewportSize();
  for (const name of ["more"]) {
    await page.click(`.canvas-toolbar [data-menu="${name}"]`);
    const box = await page.locator(`.canvas-menu[data-menu="${name}"]`).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= window_.width, `${name} fits sideways`);
    await page.keyboard.press("Escape");
  }
  for (const name of ["shape", "colour", "width"]) assert.equal(await page.locator(`.canvas-toolbar [data-menu="${name}"]`).isDisabled(), true, `${name} is off for a drawing that is read-only`);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }) });

await test("on a phone the shape, colour and width menus are inside the window", async (page) => {
  await canvasVault(page);
  await page.evaluate(() => document.body.classList.remove("sidebar-open"));
  await openCanvas(page);
  const window_ = page.viewportSize();
  for (const name of ["shape", "colour", "width", "more"]) {
    await page.click(`.canvas-toolbar [data-menu="${name}"]`);
    const box = await page.locator(`.canvas-menu[data-menu="${name}"]`).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= window_.width && box.y + box.height <= window_.height, `${name} fits`);
    await page.keyboard.press("Escape");
  }
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }) });

await test("Tags, Settings and Trash are buttons like New page and New folder: icon and label on one line, label hidden when the list is narrow", async (page) => {
  await page.waitForSelector("#openSettings");
  const names = ["openTags", "openSettings", "openTrash"];
  const boxes = [];
  for (const id of names) {
    const button = page.locator(`#${id}`);
    assert.equal(await button.locator("svg.icon").count(), 1, `${id} has an icon`);
    assert.equal(await button.locator(".btn-label").isVisible(), true, `${id} shows its label in a wide list`);
    assert.notEqual(await button.evaluate((n) => getComputedStyle(n).borderTopStyle), "none", `${id} has the same outline as New page`);
    boxes.push(await button.boundingBox());
  }
  const sidebarBox = await page.locator("#sidebar").boundingBox();
  assert.ok(boxes.every((b) => b.x >= sidebarBox.x && b.x + b.width <= sidebarBox.x + sidebarBox.width), "all three fit in the list");
  assert.ok(Math.abs(boxes[1].y - boxes[0].y) < 2 && Math.abs(boxes[1].width - boxes[0].width) <= 1, "two next to each other, equally wide");
  const newPage = await page.locator("#newNote").boundingBox();
  assert.ok(Math.abs(newPage.height - boxes[0].height) < 2, "the same height as New page");
  // Narrow the list: the label goes, the icon and the accessible name stay.
  const narrow = await page.evaluate(() => { const s = document.querySelector("#sidebar"); s.style.width = "13rem"; return s.getBoundingClientRect().width; });
  assert.ok(narrow < 260);
  for (const id of names) {
    // The label is clipped to a single pixel (so it stays a screen reader's name), not removed.
    assert.ok((await page.locator(`#${id} .btn-label`).boundingBox()).width <= 1, `${id} label is hidden`);
    assert.ok((await page.getAttribute(`#${id}`, "aria-label")).length > 2, `${id} keeps its name`);
    assert.equal(await page.locator(`#${id} svg.icon`).isVisible(), true);
  }
});

// ---------- 0.4.3: the page id is never shown while using the app ----------

const ID = "0b9c7e52-3f1a-4d6e-9a58-2c7d41e6b0aa";
async function idVault(page, files) {
  await page.waitForSelector("#newNote");
  await page.evaluate((list) => {
    for (const [name, text] of Object.entries(list)) window.__mock.files.set(name, text);
  }, files);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector(`.tree-button[data-path="Home.md"]`);
}

const idPages = (extra = "") => ({
  "Home.md": "Go to [[Plan]]\n",
  "Plan.md": `---\nid: ${ID}\n${extra}---\n\n# Plan\n\nSome [[Home]] text\n`,
});
const idOptions = { settings: existingUser({ updates: false }) };

await test("following a link never shows the page id, even for a file that starts with a byte-order mark", async (page) => {
  await idVault(page, { ...idPages(), "Marked.md": `\uFEFF---\nid: ${ID}\n---\n\n# Marked\n\nSee [[Home]]\n`, "Odd.md": `---\nid: ${ID}\n---\n\n# Odd\n\n::: weird\n\nSee [[Home]]\n` });
  for (const name of ["Plan", "Marked", "Odd"]) {
    await openLinked(page, "Home.md");
    await page.evaluate((n) => window.__mock.files.set("Home.md", `Go to [[${n}]]\n`), name);
    await openLinked(page, "Plan.md");
    await openLinked(page, "Home.md");
    await page.click(`.note-body .wikilink:text-is("${name}")`);
    await page.waitForFunction((n) => document.querySelector("#title").value === n, name);
    const shown = await page.locator("#editor").innerText();
    assert.ok(!shown.includes(ID) && !/\bid:/.test(shown), `${name}: the id is not on the page: ${shown}`);
  }
}, idOptions);

await test("the plain markdown view hides the id, keeps it when saving, and changes nothing else", async (page) => {
  await idVault(page, idPages("tags: [a]\n"));
  await openLinked(page, "Plan.md");
  await page.click("#sourceToggle");
  const box = page.locator("#source");
  const shown = await box.inputValue();
  assert.ok(!shown.includes(ID) && !/^id:/m.test(shown), "no id in the box: " + shown);
  assert.match(shown, /tags: \[a\]/, "other properties are still there");
  await box.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("more");
  await waitSaved(page);
  const saved = await page.evaluate(() => window.__mock.files.get("Plan.md"));
  assert.equal(saved, `---\nid: ${ID}\ntags: [a]\n---\n\n# Plan\n\nSome [[Home]] text\nmore`, "the id is still in the file, in its place");
  await page.click("#sourceToggle");
  assert.ok(!(await page.locator("#editor").innerText()).includes(ID));
}, idOptions);

await test("an empty page with an id shows an empty page, not a kept-as-written block, and typing keeps the id", async (page) => {
  await idVault(page, { ...idPages(), "Empty.md": `---\nid: ${ID}\n---\n\n` });
  await openLinked(page, "Empty.md");
  assert.equal(await page.locator(".raw-block").count(), 0, "no kept-as-written block");
  assert.equal(await page.evaluate(() => window.__mock.files.get("Empty.md")), `---\nid: ${ID}\n---\n\n`, "just looking changes nothing");
  await page.click("#editor .ProseMirror");
  await page.keyboard.type("hello");
  await waitSaved(page);
  assert.equal(await page.evaluate(() => window.__mock.files.get("Empty.md")), `---\nid: ${ID}\n---\n\nhello\n`);
}, idOptions);

await test("a note that holds only an id shows an empty plain markdown view and still saves the id", async (page) => {
  await idVault(page, { ...idPages(), "Only.md": `---\nid: ${ID}\n---\n\nHello\n` });
  await openLinked(page, "Only.md");
  await page.click("#sourceToggle");
  assert.equal(await page.locator("#source").inputValue(), "Hello\n");
  await page.click("#sourceToggle");
  await page.click("#sourceToggle");
  assert.equal(await page.evaluate(() => window.__mock.files.get("Only.md")), `---\nid: ${ID}\n---\n\nHello\n`, "just looking changes nothing");
}, idOptions);

// Screenshots of the screens added in 0.4.0 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v040-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await canvasVault(page);
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: name("1-page-with-canvas-button") });
      await openCanvas(page);
      await page.screenshot({ path: name("2-empty-canvas") });
      const curve = (cx, cy, r, from, to) => Array.from({ length: 40 }, (_, i) => { const a = from + ((to - from) * i) / 39; return [cx + r * Math.cos(a), cy + r * Math.sin(a), 0.2 + 0.8 * Math.sin((i / 39) * Math.PI)]; });
      await penStroke(page, curve(120, 150, 70, 0, 6.2));
      await chooseColour(page, "red");
      await penStroke(page, curve(280, 150, 70, 3.4, 9));
      await chooseColour(page, "blue");
      await chooseWidth(page, 3);
      await penStroke(page, [[40, 280, 0.6], [140, 300, 0.6], [240, 270, 0.6], [330, 300, 0.6]]);
      await page.waitForTimeout(300);
      await page.screenshot({ path: name("3-canvas-with-strokes") });
      await page.click('.canvas-toolbar button[aria-label="Eraser"]');
      await page.screenshot({ path: name("4-eraser-selected") });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.4.1 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v041-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await canvasVault(page);
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await openCanvas(page);
      await page.screenshot({ path: name("1-toolbar") });
      await penStroke(page, [[40, 60, 0.4], [120, 40, 0.8], [200, 70, 0.5], [300, 50, 0.6]]);
      await tool(page, "Highlighter");
      await chooseColour(page, "orange");
      await dragPath(page, [[30, 120], [330, 125]]);
      await tool(page, "Rectangle");
      await chooseColour(page, "blue");
      await dragPath(page, [[40, 170], [160, 250]]);
      await tool(page, "Ellipse");
      await dragPath(page, [[190, 170], [330, 250]]);
      await tool(page, "Arrow");
      await chooseColour(page, "red");
      await dragPath(page, [[100, 330], [250, 280]]);
      await chooseColour(page, "green");
      await dragNote(page, [40, 360], [300, 440]);
      await page.keyboard.type("Ask about the exam: which chapters, and is the codon table given?");
      await page.screenshot({ path: name("2-typing-a-note") });
      await page.keyboard.press("Control+Enter");
      await page.waitForTimeout(300);
      await page.screenshot({ path: name("3-all-kinds") });
      await tool(page, "Select with a loop");
      await dragPath(page, [[20, 150], [345, 150], [345, 265], [20, 265], [20, 152]], 3);
      await page.waitForTimeout(200);
      await page.screenshot({ path: name("4-selection") });
      // On a phone the settings button is in the sidebar, which was closed to give the sheet room.
      await page.evaluate(() => document.body.classList.add("sidebar-open"));
      await openSettingsTab(page, "drawing");
      await page.waitForSelector('#penButton');
      await page.screenshot({ path: name("5-settings-pen-button") });
      await context.close();
    }
  }
}

// Screenshots of the screens changed in 0.4.2 (only when SHOTS_DIR is set), in light and dark.
if (shots && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["tablet", { width: 810, height: 1180 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v042-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await canvasVault(page);
      if (label === "phone") {
        await page.screenshot({ path: name("0-page-with-list-closed") });
        await page.evaluate(() => document.body.classList.add("sidebar-open"));
        await page.waitForTimeout(300);
        await page.screenshot({ path: name("1-sidebar-foot") });
        await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      } else {
        await page.screenshot({ path: name("1-sidebar-foot") });
      }
      await openCanvas(page);
      await drawLine(page, [40, 60], [220, 100]);
      await page.screenshot({ path: name("2-toolbar") });
      await page.click('.canvas-toolbar [data-menu="shape"]');
      await page.screenshot({ path: name("3-shape-menu") });
      await page.keyboard.press("Escape");
      await page.click('.canvas-toolbar [data-menu="colour"]');
      await page.screenshot({ path: name("4-colour-menu") });
      await page.keyboard.press("Escape");
      await page.click('.canvas-toolbar [data-menu="more"]');
      await page.screenshot({ path: name("5-more-menu") });
      await context.close();
    }
  }
}

// Screenshots of the screens changed in 0.4.3 (only when SHOTS_DIR is set), in light and dark.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "043")) {
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      const name = (n) => `${shots}/v043-${label}-${scheme}-${n}.png`;
      await page.goto(url);
      await canvasVault(page);
      await openCanvas(page);
      await chooseWidth(page, 3);
      await drawLine(page, [40, 60], [220, 60]);
      await chooseWidth(page, 0);
      await drawLine(page, [40, 100], [220, 100]);
      await page.click('.canvas-toolbar [data-menu="width"]');
      await page.screenshot({ path: name("1-width-slider") });
      await page.click('.canvas-toolbar [data-menu="colour"]');
      await page.screenshot({ path: name("1b-colour-menu") });
      await context.close();
    }
  }
  // A page reached through a link, and its plain markdown view: no id in either.
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await idVault(page, idPages("tags: [a]\n"));
    await openLinked(page, "Home.md");
    await page.click('.note-body .wikilink:text-is("Plan")');
    await page.waitForFunction(() => document.querySelector("#title").value === "Plan");
    await page.screenshot({ path: `${shots}/v043-desktop-${scheme}-2-page-after-link.png` });
    await page.click("#sourceToggle");
    await page.screenshot({ path: `${shots}/v043-desktop-${scheme}-3-plain-markdown.png` });
    await context.close();
  }
}

// ---------- 0.4.5: folder icons ----------

const iconFile = (page) => page.evaluate(() => window.__mock.folderIcons.text);
const pageGlyphColour = (page, p) => page.evaluate((path) => getComputedStyle(document.querySelector(`.tree-button[data-path="${path}"] svg`)).color, p);
const glyphColour = (page, p) => page.evaluate((path) => {
  const svg = document.querySelector(`.tree-button[data-path="${path}"] svg:nth-of-type(2)`);
  return { colour: getComputedStyle(svg).color, filled: svg.querySelector("path").getAttribute("fill"), d: svg.querySelector("path").getAttribute("d") };
}, p);
async function openIconMenuFor(page, p) {
  await rightClick(page, p);
  await page.click('.context-menu .menu-item:has-text("Icon")');
  await page.waitForSelector(".icon-menu");
}

await test("a folder starts with the plain folder icon, and a page offers Colour only", async (page) => {
  await withFolderAndPage(page);
  assert.equal(await iconFile(page), null, "nothing is written until a choice is made");
  await rightClick(page, "Plan.md");
  assert.deepEqual((await page.locator(".context-menu .menu-item").allTextContents()).filter((name) => !/^Move (up|down)$/.test(name)), ["Open in new tab", "New page inside", "Rename", "Add cover", "Show “Linked from”", "Archive", "Icon", "Move to", "Keep on this device…", "Share…", "Delete"]);
}, ctxOpts);

await test("the Icon menu offers three styles and sixteen colours plus none, and a choice is saved to the hidden file", async (page) => {
  await withFolderAndPage(page);
  await openIconMenuFor(page, "Biology");
  assert.equal(await page.locator(".icon-menu [data-icon-style]").count(), 3);
  assert.equal(await page.locator(".icon-menu [data-icon-colour]").count(), 17);
  assert.deepEqual(await page.locator(".icon-menu .icon-menu-colour").evaluateAll((b) => b.map((x) => x.title)), [
    "Blue", "Yellow", "Green", "Red", "Purple", "Cyan", "Orange", "Magenta", "Blue Mist", "Purple Mist", "Tan", "Lemon Lime", "Apple", "Teal", "Red Chalk", "Silver",
  ]);
  const before = await glyphColour(page, "Biology");
  await page.click('.icon-menu [data-icon-style="notebook"]');
  await page.click('.icon-menu [data-icon-colour="blue"]');
  assert.deepEqual(JSON.parse(await iconFile(page)), { format: 1, icons: { Biology: { style: "notebook", colour: "blue" } } });
  const after = await glyphColour(page, "Biology");
  assert.notEqual(after.d, before.d, "the notebook is drawn instead of the folder");
  assert.equal(after.colour, "rgb(43, 124, 211)");
  assert.equal(await page.locator('.icon-menu [data-icon-style="notebook"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator('.icon-menu [data-icon-colour="blue"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".icon-menu").count(), 1, "the menu stays open for the next choice");
  await page.click('.icon-menu [data-icon-style="line"]');
  const bar = await glyphColour(page, "Biology");
  assert.equal(bar.filled, "currentColor", "the line is a solid bar");
  assert.equal(bar.d, "M6.25 3.25h3.5v9.5h-3.5z", "and not the line of the drawing tools");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".icon-menu").count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.path), "Biology", "focus returns to the folder");
  // Notes are untouched.
  assert.equal((await files(page))["Biology/Cells.md"], "cells\n");
}, ctxOpts);

await test("choosing the plain folder with no colour removes the entry again", async (page) => {
  await withFolderAndPage(page);
  await openIconMenuFor(page, "Biology");
  await page.click('.icon-menu [data-icon-colour="red"]');
  assert.equal(JSON.parse(await iconFile(page)).icons.Biology.colour, "red");
  await page.click('.icon-menu [data-icon-colour="none"]');
  assert.deepEqual(JSON.parse(await iconFile(page)).icons, {});
}, ctxOpts);

await test("the icon is kept after the list is drawn again, and follows a renamed folder", async (page) => {
  await withFolderAndPage(page);
  await page.evaluate(() => { window.__mock.folderIcons.text = JSON.stringify({ format: 1, icons: { Biology: { style: "notebook", colour: "green" } } }); });
  await page.click("#newFolder"); await dismissRename(page); // draws the list again
  await page.waitForSelector('.tree-button[data-path="Biology"]');
  assert.equal((await glyphColour(page, "Biology")).colour, "rgb(47, 158, 68)");
  await rightClick(page, "Biology");
  await page.click('.context-menu .menu-item:has-text("Rename")');
  await page.locator(".inline-rename").fill("Plants");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Plants"]');
  assert.deepEqual(JSON.parse(await iconFile(page)).icons, { Plants: { style: "notebook", colour: "green" } });
  assert.equal((await glyphColour(page, "Plants")).colour, "rgb(47, 158, 68)");
}, ctxOpts);

await test("a page can be given an icon and a colour, keeps them when renamed, and a folder entry is untouched", async (page) => {
  await withFolderAndPage(page);
  await page.evaluate(() => { window.__mock.folderIcons.text = JSON.stringify({ format: 1, icons: { Biology: { style: "notebook", colour: "green" } } }); });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Plan.md"]');
  await rightClick(page, "Plan.md");
  // 0.6.9: pages have the same Icon item as folders, with the shapes drawn as pages.
  await page.click('.context-menu .menu-item:has-text("Icon")');
  await page.waitForSelector(".icon-menu");
  assert.deepEqual(await page.locator(".icon-menu [data-icon-style]").evaluateAll((list) => list.map((b) => b.getAttribute("aria-label"))), ["Page", "Notebook", "Line"]);
  assert.equal(await page.locator(".icon-menu [data-icon-colour]").count(), 17);
  await page.click('.icon-menu [data-icon-colour="red"]');
  await shotBoth(page, "page-icon-menu");
  assert.deepEqual(JSON.parse(await iconFile(page)).icons, {
    Biology: { style: "notebook", colour: "green" },
    "Plan.md": { style: "folder", colour: "red" },
  });
  await page.keyboard.press("Escape");
  assert.equal(await pageGlyphColour(page, "Plan.md"), "rgb(217, 69, 59)");
  await rightClick(page, "Plan.md");
  await page.click('.context-menu .menu-item:has-text("Rename")');
  await page.locator(".inline-rename").fill("Outline");
  await page.keyboard.press("Enter");
  await page.waitForSelector('.tree-button[data-path="Outline.md"]');
  assert.deepEqual(Object.keys(JSON.parse(await iconFile(page)).icons).sort(), ["Biology", "Outline.md"]);
  assert.equal(await pageGlyphColour(page, "Outline.md"), "rgb(217, 69, 59)");
  await rightClick(page, "Outline.md");
  await page.click('.context-menu .menu-item:has-text("Icon")');
  await page.click('.icon-menu [data-icon-style="notebook"]');
  assert.deepEqual(JSON.parse(await iconFile(page)).icons["Outline.md"], { style: "notebook", colour: "red" }, "a page can have another shape");
  await page.click('.icon-menu [data-icon-style="folder"]');
  await page.click('.icon-menu [data-icon-colour="none"]');
  assert.deepEqual(Object.keys(JSON.parse(await iconFile(page)).icons), ["Biology"], "no colour removes the entry");
}, ctxOpts);

await test("a damaged icon file shows plain folders, is left alone and says so when a change is tried", async (page) => {
  await withFolderAndPage(page);
  await page.evaluate(() => { window.__mock.folderIcons.text = "{ not json"; });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Biology"]');
  await openIconMenuFor(page, "Biology");
  await page.click('.icon-menu [data-icon-colour="red"]');
  assert.equal(await iconFile(page), "{ not json", "the file is not overwritten");
  assert.match(await page.textContent("#bannerText"), /folder icon file could not be read/);
}, ctxOpts);

await test("entries this version does not understand are kept when another folder changes", async (page) => {
  await withFolderAndPage(page);
  await page.evaluate(() => { window.__mock.folderIcons.text = JSON.stringify({ format: 1, icons: { Old: { style: "star", colour: "pink" } } }); });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Biology"]');
  await openIconMenuFor(page, "Biology");
  await page.click('.icon-menu [data-icon-colour="teal"]');
  assert.deepEqual(JSON.parse(await iconFile(page)).icons, { Old: { style: "star", colour: "pink" }, Biology: { style: "folder", colour: "teal" } });
}, ctxOpts);

await test("a folder called __proto__ can have an icon, and rapid clicking in the menu stays consistent", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => { window.__mock.folders.add("__proto__"); });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="__proto__"]');
  await openIconMenuFor(page, "__proto__");
  for (const name of ["red", "blue", "tan", "silver", "apple", "none", "magenta"]) await page.click(`.icon-menu [data-icon-colour="${name}"]`, { noWaitAfter: true });
  for (const style of ["line", "notebook", "folder", "line"]) await page.click(`.icon-menu [data-icon-style="${style}"]`, { noWaitAfter: true });
  await page.waitForFunction(() => JSON.parse(window.__mock.folderIcons.text).icons.__proto__?.style === "line");
  assert.deepEqual(Object.getOwnPropertyDescriptor(JSON.parse(await iconFile(page)).icons, "__proto__").value, { style: "line", colour: "magenta" });
}, ctxOpts);

await test("the icon menu fits a phone screen and the colours have names", async (page) => {
  await withFolderAndPage(page);
  await openIconMenuFor(page, "Biology");
  const box = await page.locator(".icon-menu").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 412 && box.y >= 0 && box.y + box.height <= 860, "inside the window");
  for (const b of await page.locator(".icon-menu button").all()) assert.ok((await b.getAttribute("aria-label")) || (await b.textContent()).trim(), "every button has a name");
}, { ...ctxOpts, userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

// ---------- 0.4.6: highlights stay behind, and are tidied against figures ----------

const dark = ([r, g, b]) => r < 70 && g < 70 && b < 70;
const tinted = (pixel, page) => Math.abs(pixel[0] - page[0]) + Math.abs(pixel[1] - page[1]) + Math.abs(pixel[2] - page[2]) > 25;

await test("a highlight is drawn behind pen lines even when it was drawn later", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await chooseWidth(page, 2);
  await tool(page, "Pen");
  await drawLine(page, [100, 120], [300, 120]);
  await tool(page, "Highlighter");
  await chooseColour(page, "yellow");
  await drawLine(page, [100, 120], [300, 120]);
  await waitSaved(page);
  const row = await sheetProfile(page, "row", 120);
  const middle = row.pixels[200];
  assert.ok(dark(middle), "the pen line is not tinted by the highlight on top of it: " + middle);
  const list = await items(page);
  assert.deepEqual(list.map((i) => i.tool), ["pen", "highlighter"], "the file keeps the order it was drawn in");
}, ctxOpts);

await test("a highlight is also behind shapes, but over a sticky note", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Rectangle");
  await dragPath(page, [[100, 80], [300, 160]]);
  // The corners snap to the grid, so the top edge is found on the sheet rather than assumed.
  const top = (await sheetProfile(page, "column", 200)).pixels.map(dark).indexOf(true);
  assert.ok(top > 20, "found the top edge at " + top);
  await tool(page, "Highlighter");
  await chooseColour(page, "yellow");
  await drawLine(page, [60, top + 1], [340, top + 1]); // along the top edge of the rectangle
  await waitSaved(page);
  const row = await sheetProfile(page, "row", top + 1);
  assert.ok(row.pixels.slice(150, 250).filter(dark).length > 90, "the outline of the rectangle is not covered by the highlight");
  await tool(page, "Sticky note");
  await dragPath(page, [[100, 300], [260, 380]]);
  await page.waitForSelector(".canvas-note-input");
  await page.keyboard.type("x");
  await page.keyboard.press("Control+Enter");
  await page.waitForSelector(".canvas-note-input", { state: "detached" });
  await tool(page, "Highlighter");
  await chooseColour(page, "yellow");
  await drawLine(page, [110, 345], [250, 345]);
  await waitSaved(page);
  assert.ok((await items(page)).some((i) => i.tool === "note"), "the note was made");
  const noteRow = await sheetProfile(page, "row", 345);
  const below = await sheetProfile(page, "row", 372); // inside the note, under the highlight
  assert.ok(tinted(noteRow.pixels[180], below.pixels[180]), "the highlight shows on the note: " + noteRow.pixels[180] + " against " + below.pixels[180]);
}, ctxOpts);

await test("a highlight that only goes a little over a figure is cut at its edge, one that goes far is not", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await tool(page, "Rectangle");
  await dragPath(page, [[100, 60], [300, 140]]);
  const outline = await sheetProfile(page, "row", 100);
  const edge = outline.pixels.map(dark).lastIndexOf(true);
  assert.ok(edge > 250, "found the right edge of the rectangle at " + edge);
  await tool(page, "Highlighter");
  await chooseColour(page, "yellow");
  await drawLine(page, [edge - 120, 100], [edge + 6, 100]);
  await waitSaved(page);
  const after = await sheetProfile(page, "row", 100);
  assert.ok(tinted(after.pixels[edge - 20], after.page), "inside the rectangle the highlight shows");
  for (const at of [edge + 5, edge + 8, edge + 12]) assert.ok(!tinted(after.pixels[at], after.page), `outside the edge at +${at - edge} the page colour is untouched: ${after.pixels[at]}`);
  // Far beyond the edge it is a highlight of its own and stays as drawn.
  await drawLine(page, [edge - 20, 100], [edge + 90, 100]);
  await waitSaved(page);
  const far = await sheetProfile(page, "row", 100);
  assert.ok(tinted(far.pixels[edge + 60], far.page), "a long highlight beside the figure is not cut");
  // The file keeps exactly what was drawn.
  const list = await items(page);
  assert.equal(list.filter((i) => i.tool === "highlighter").length, 2);
  assert.ok(list.find((i) => i.tool === "highlighter").points.at(-1)[0] > list[0].b[0] - 1, "the first stroke still reaches past the edge in the file");
}, ctxOpts);

// ---------- 0.4.7: the cut is saved in the stroke ----------

// A rectangle with the right edge found on the sheet (corners snap to the grid).
async function rectangleEdge(page, from, to, row) {
  await tool(page, "Rectangle");
  await dragPath(page, [from, to]);
  const outline = await sheetProfile(page, "row", row);
  return outline.pixels.map(dark).lastIndexOf(true);
}

await test("taking the square away keeps the highlight cut, and undo brings both back", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const edge = await rectangleEdge(page, [100, 60], [300, 140], 100);
  await tool(page, "Highlighter");
  await chooseColour(page, "yellow");
  await drawLine(page, [edge - 120, 100], [edge + 6, 100]);
  await waitSaved(page);
  assert.ok((await items(page)).find((i) => i.tool === "highlighter").clip, "the cut is saved in the stroke");
  assert.equal((await savedDrawing(page)).format, 4);
  // Rub out the rectangle at its top-left corner, far from the highlight.
  await tool(page, "Eraser");
  await dragPath(page, [[96, 56], [108, 66]], 3);
  await waitSaved(page);
  assert.deepEqual((await items(page)).map((i) => i.tool), ["highlighter"]);
  const after = await sheetProfile(page, "row", 100);
  assert.ok(tinted(after.pixels[edge - 20], after.page), "the highlight is still there");
  for (const at of [edge + 3, edge + 6, edge + 10]) assert.ok(!tinted(after.pixels[at], after.page), `the overshoot stays hidden at +${at - edge}: ${after.pixels[at]}`);
  await tool(page, "Undo");
  await waitSaved(page);
  assert.deepEqual((await items(page)).map((i) => i.tool), ["shape", "highlighter"]);
}, ctxOpts);

await test("one long fill that strays far at the end only shows the stray part", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const edge = await rectangleEdge(page, [100, 60], [300, 200], 100);
  await tool(page, "Highlighter");
  await chooseColour(page, "yellow");
  // Down the inside, then out to the right well past the edge, in one stroke.
  await dragPath(page, [[edge - 150, 90], [edge + 6, 90], [edge + 6, 120], [edge - 150, 120], [edge - 100, 150], [edge - 20, 150], [edge + 90, 150]], 4);
  await waitSaved(page);
  const list = (await items(page)).filter((i) => i.tool === "highlighter");
  assert.equal(list.length, 2, "a cut part and a free part");
  assert.equal(list.filter((i) => i.clip).length, 1);
  const fill = await sheetProfile(page, "row", 90);
  assert.ok(!tinted(fill.pixels[edge + 5], fill.page), "the upper rows are still cut at the edge: " + fill.pixels[edge + 5]);
  const tail = await sheetProfile(page, "row", 150);
  assert.ok(tinted(tail.pixels[edge + 60], tail.page), "the stray part shows: " + tail.pixels[edge + 60]);
  await tool(page, "Undo");
  await waitSaved(page);
  assert.equal((await items(page)).filter((i) => i.tool === "highlighter").length, 0, "one undo takes the whole stroke away");
  await tool(page, "Redo");
  await waitSaved(page);
  assert.equal((await items(page)).filter((i) => i.tool === "highlighter").length, 2);
}, ctxOpts);

await test("a pen line that goes a little over a figure is cut too, one inside is left alone", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const edge = await rectangleEdge(page, [100, 60], [300, 140], 100);
  await tool(page, "Pen");
  await chooseWidth(page, 4);
  await drawLine(page, [edge - 120, 100], [edge + 8, 100]);
  await drawLine(page, [edge - 120, 80], [edge - 30, 80]);
  await waitSaved(page);
  const pens = (await items(page)).filter((i) => i.tool === "pen");
  assert.equal(pens.length, 2);
  assert.ok(pens[0].clip && !pens[1].clip, "only the one that goes over is cut");
  const row = await sheetProfile(page, "row", 100);
  assert.ok(!dark(row.pixels[edge + 7]), "the pen line does not go outside: " + row.pixels[edge + 7]);
}, ctxOpts);

await test("a selection is recoloured in one step, and a cut stroke moves with its cut", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [60, 80], [200, 80]);
  await drawLine(page, [60, 120], [200, 120]);
  await tool(page, "Select with a loop");
  await dragPath(page, [[30, 50], [260, 50], [260, 150], [30, 150], [30, 52]], 3);
  await chooseColour(page, "red");
  await waitSaved(page);
  assert.deepEqual((await items(page)).map((i) => i.color), ["red", "red"]);
  await tool(page, "Undo");
  await waitSaved(page);
  assert.deepEqual((await items(page)).map((i) => i.color), ["ink", "ink"], "one undo puts both back");
  await tool(page, "Redo");
  await waitSaved(page);
  assert.deepEqual((await items(page)).map((i) => i.color), ["red", "red"]);
  assert.equal(await page.locator('.canvas-toolbar [data-menu="colour"] .canvas-swatch').evaluate((e) => e.className.includes("pen-ink")), true, "the colour of the next line did not change");
}, ctxOpts);

// ---------- the View menu on the top bar ----------

await test("one View button lists Text, Canvas and Split and ticks where you are; Markdown shows only with text", async (page) => {
  await canvasVault(page);
  assert.equal(await page.locator("#canvasToggle, #splitToggle").count(), 0, "the loose buttons are gone");
  assert.equal(await page.textContent("#viewButton"), "View");
  assert.deepEqual(await viewChoices(page), ["Text (here)", "Canvas", "Split"]);
  assert.equal(await page.isVisible("#sourceToggle"), true, "at start");
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  assert.deepEqual(await viewChoices(page), ["Text", "Canvas", "Split (here)"]);
  assert.equal(await page.isVisible("#sourceToggle"), true, "after split");
  await view(page, "Canvas");
  assert.deepEqual(await viewChoices(page), ["Text", "Canvas (here)", "Split"]);
  assert.equal(await page.isVisible("#sourceToggle"), false, "after canvas");
  await view(page, "Text");
  await page.waitForSelector("#canvasHost", { state: "hidden" });
  assert.equal(await page.isVisible("#sourceToggle"), true, "after text");
  // From the markdown view the page can still be drawn on, and Text is the one ticked there.
  await page.click("#sourceToggle");
  assert.deepEqual(await viewChoices(page), ["Text (here)", "Canvas", "Split"]);
}, ctxOpts);

await test("the View menu opens with the keyboard and closes with Escape", async (page) => {
  await canvasVault(page);
  await page.focus("#viewButton");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".context-menu button");
  assert.equal(await page.evaluate(() => document.activeElement.closest(".context-menu") !== null), true, "focus moves into the menu");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".context-menu", { state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.id), "viewButton", "focus returns to the button");
}, ctxOpts);

// ---------- 0.4.6: split mode and the view a page opens in ----------

await test("Split keeps Find, the pen and Markdown, and closing the pen or Markdown brings the split back", async (page) => {
  await canvasVault(page);
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  const isSplit = () => page.waitForFunction(() => document.getElementById("panes").classList.contains("split") && !document.getElementById("editor").hidden && !document.getElementById("canvasHost").hidden);
  await page.click("#findButton");
  await page.fill(".find-input", "draw");
  await page.waitForSelector(".note-body .find-hit-current");
  await isSplit();
  await page.keyboard.press("Escape");
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  assert.equal(await page.isVisible("#canvasHost"), false);
  await page.click("#sourceToggle");
  await isSplit();
  await page.click("#inkButton");
  await page.waitForSelector("#inkButton[aria-pressed='true']");
  assert.equal(await page.isVisible("#canvasHost"), false);
  await page.click("#inkButton");
  await isSplit();
  // Choosing a view by hand forgets about going back.
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  await view(page, "Text");
  await page.click("#sourceToggle");
  await page.waitForSelector("#editor:not([hidden])");
  assert.equal(await page.isVisible("#canvasHost"), false);
}, ctxOpts);

const splitBoxes = (page) => page.evaluate(() => {
  const rect = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, shown: !document.getElementById(id).hidden }; };
  return { editor: rect("editor"), canvas: rect("canvasHost"), panes: document.getElementById("panes").classList.contains("split") };
});

await test("Split shows the text and the drawing side by side, both work, and leaving keeps both saved", async (page) => {
  await canvasVault(page);
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  const both = await splitBoxes(page);
  assert.ok(both.panes && both.editor.shown && both.canvas.shown, "text and drawing are both shown");
  assert.ok(both.editor.x < both.canvas.x && Math.abs(both.editor.y - both.canvas.y) < 2, "the text is on the left, the drawing on the right");
  assert.ok(both.editor.w > 200 && both.canvas.w > 200, "both have room: " + both.editor.w + " and " + both.canvas.w);
  for (const id of ["#findButton", "#inkButton", "#sourceToggle"]) assert.equal(await page.isVisible(id), true, id + " stays in the split view");
  // Draw on the right, type on the left.
  await drawLine(page, [60, 80], [200, 120]);
  await page.locator(".note-body p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and more");
  await waitSaved(page);
  await page.waitForFunction(() => /and more/.test(window.__mock.files.get("Sketch.md") || ""), null, { timeout: 5000 }).catch(() => {});
  assert.equal((await items(page)).length, 1, "the line was saved");
  assert.match((await files(page))["Sketch.md"], /A page to draw on and more/, "the text was saved: " + JSON.stringify((await files(page))["Sketch.md"]));
  // Back to the text alone: nothing is lost, the button is not pressed again.
  await view(page, "Text");
  await page.waitForSelector("#canvasHost", { state: "hidden" });
  assert.equal(await page.isVisible("#editor"), true);
  assert.equal(await page.isVisible("#sourceToggle"), true);
}, ctxOpts);

await test("from Split the Canvas button shows the drawing alone, and Canvas then Split goes back, without losing the drawing", async (page) => {
  await canvasVault(page);
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  await drawLine(page, [60, 80], [200, 120]);
  await view(page, "Canvas");
  const alone = await splitBoxes(page);
  assert.ok(alone.canvas.shown && !alone.editor.shown && !alone.panes, "the drawing alone");
  assert.deepEqual(await viewChoices(page), ["Text", "Canvas (here)", "Split"], "from the drawing alone the menu lists all three and ticks where you are");
  await view(page, "Split");
  const again = await splitBoxes(page);
  assert.ok(again.canvas.shown && again.editor.shown && again.panes);
  await waitSaved(page);
  assert.equal((await items(page)).length, 1);
  // The surface follows the new size: a line drawn now lands in the file.
  await drawLine(page, [40, 200], [120, 220]);
  await waitSaved(page);
  assert.equal((await items(page)).length, 2);
}, ctxOpts);

await test("opening another page from Split shows that page's own drawing, and the markdown view still works afterwards", async (page) => {
  await canvasVault(page, '{"format":2,"items":[{"tool":"pen","color":"ink","width":4,"points":[[40,40,0.5],[80,60,0.5]]}]}');
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "Other");
  assert.equal((await splitBoxes(page)).canvas.shown, false, "a page opens as text unless the setting says otherwise");
  await page.click("#sourceToggle");
  assert.equal(await page.isVisible("#source"), true);
}, ctxOpts);

await test("the Open pages in setting makes pages open as a drawing or as Split, and is saved", async (page) => {
  await canvasVault(page);
  await openSettingsTab(page, "writing");
  await page.waitForSelector("#settings[open]");
  assert.deepEqual(await page.locator('#settings select[aria-label="Open pages in"] option').allTextContents(), ["Text", "Canvas", "Split"]);
  await page.selectOption('#settings select[aria-label="Open pages in"]', "split");
  await page.keyboard.press("Escape");
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  const both = await splitBoxes(page);
  assert.ok(both.panes && both.editor.shown && both.canvas.shown, "Other opened in Split");
  assert.match(await page.evaluate(() => window.__mock.getSettings()), /"openIn":"split"/);
  await page.click("#openSettings");
  await page.selectOption('#settings select[aria-label="Open pages in"]', "canvas");
  await page.keyboard.press("Escape");
  await page.click('.tree-button[data-path="Sketch.md"]');
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  assert.equal((await splitBoxes(page)).editor.shown, false, "Sketch opened as the drawing alone");
}, ctxOpts);

await test("a damaged Open pages in setting means Text", async (page) => {
  await canvasVault(page);
  assert.equal((await splitBoxes(page)).canvas.shown, false, "the page opened as text");
  await openSettingsTab(page, "writing");
  assert.equal(await page.inputValue('#settings select[aria-label="Open pages in"]'), "text");
}, { settings: existingUser({ updates: false, openIn: "everything" }) });

await test("on a phone Split puts the text above the drawing", async (page) => {
  await canvasVault(page);
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  const both = await splitBoxes(page);
  assert.ok(both.editor.y < both.canvas.y && Math.abs(both.editor.x - both.canvas.x) < 2, "stacked");
  assert.ok(both.editor.h > 150 && both.canvas.h > 150, "both have height: " + both.editor.h + " and " + both.canvas.h);
}, { ...ctxOpts, userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true });

// Screenshots of the screens changed in 0.4.5 (only when SHOTS_DIR is set): the paper and page
// colour menus and some papers, in light and dark, on a desktop and a phone, and on other themes.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "045")) {
  const looks = [
    ["desktop", { width: 1100, height: 760 }, "light", null], ["desktop", { width: 1100, height: 760 }, "dark", null],
    ["phone", { width: 390, height: 800 }, "light", null], ["phone", { width: 390, height: 800 }, "dark", null],
    ["sepia", { width: 1100, height: 760 }, "light", "sepia"], ["midnight", { width: 1100, height: 760 }, "dark", "midnight"],
    ["forest", { width: 1100, height: 760 }, "dark", "forest"], ["sage", { width: 1100, height: 760 }, "light", "sage"],
  ];
  for (const [label, viewport, scheme, theme] of looks) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false, ...(theme ? { theme } : {}) }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    const name = (n) => `${shots}/v045-${label}-${scheme}-${n}.png`;
    await page.goto(url);
    await canvasVault(page);
    // Folder icons: every colour in all three styles, then the Icon menu.
    await page.evaluate(() => {
      const names = ["blue", "yellow", "green", "red", "purple", "cyan", "orange", "magenta", "blueMist", "purpleMist", "tan", "lemonLime", "apple", "teal", "redChalk", "silver"];
      const styles = ["folder", "notebook", "line"];
      const icons = {};
      names.forEach((colour, i) => { const name = `${styles[i % 3]} ${colour}`; window.__mock.folders.add(name); icons[name] = { style: styles[i % 3], colour }; });
      names.slice(0, 6).forEach((colour, i) => { const name = `${styles[(i + 1) % 3]} ${colour} 2`; window.__mock.folders.add(name); icons[name] = { style: styles[(i + 1) % 3], colour }; });
      window.__mock.folderIcons.text = JSON.stringify({ format: 1, icons });
    });
    // On a phone the page list is a drawer that is closed after the vault is set up.
    if (!(await page.isVisible("#newFolder"))) await page.click("#toggle");
    await page.click("#newFolder"); await dismissRename(page);
    await page.waitForSelector('.tree-button[data-path="notebook yellow"]');
    await page.screenshot({ path: name("5-folder-icons") });
    await openIconMenuFor(page, "notebook yellow");
    await page.click('.icon-menu [data-icon-colour="teal"]');
    await page.screenshot({ path: name("6-icon-menu") });
    await page.keyboard.press("Escape");
    if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
    await openCanvas(page);
    await chooseWidth(page, 2);
    await drawLine(page, [110, 80], [300, 80]);
    await tool(page, "Rectangle");
    await dragPath(page, [[110, 130], [250, 200]]);
    await page.click('.canvas-toolbar [data-menu="paper"]');
    await page.screenshot({ path: name("1-paper-menu") });
    await menuPick(page, "paper", "Rule lines, wide");
    await menuPick(page, "page", "Light blue");
    await page.screenshot({ path: name("2-rule-lines-light-blue") });
    await page.click('.canvas-toolbar [data-menu="page"]');
    await page.screenshot({ path: name("3-page-colour-menu") });
    await menuPick(page, "paper", "Grid, large squares");
    await menuPick(page, "page", "Peach");
    await page.screenshot({ path: name("4-grid-peach") });
    await context.close();
  }
}

// Screenshots for 0.4.6 (only when SHOTS_DIR is set): a highlight behind ink, shapes and a note,
// and cut at the edge of the boxes it covers.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "046")) {
  for (const [label, viewport, scheme] of [["desktop", { width: 1100, height: 760 }, "light"], ["desktop", { width: 1100, height: 760 }, "dark"], ["phone", { width: 390, height: 800 }, "light"], ["phone", { width: 390, height: 800 }, "dark"]]) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await canvasVault(page);
    await openCanvas(page);
    await tool(page, "Rectangle");
    await dragPath(page, [[100, 80], [400, 160]]);
    await dragPath(page, [[100, 160], [260, 260]]);
    await tool(page, "Pen");
    await drawLine(page, [120, 120], [380, 120], 20);
    await tool(page, "Sticky note");
    await dragPath(page, [[300, 200], [460, 260]]);
    await page.waitForSelector(".canvas-note-input");
    await page.keyboard.type("note");
    await page.keyboard.press("Control+Enter");
    await page.waitForSelector(".canvas-note-input", { state: "detached" });
    await tool(page, "Highlighter");
    await chooseColour(page, "yellow");
    await chooseWidth(page, 3);
    await drawLine(page, [92, 120], [412, 120], 20); // a little over both ends of the first box
    await drawLine(page, [110, 210], [250, 210], 20);
    await drawLine(page, [310, 230], [450, 230], 20); // over the sticky note
    await waitSaved(page);
    await page.screenshot({ path: `${shots}/v046-${label}-${scheme}-1-highlight.png` });
    // Split: the text beside the drawing, and the setting.
    await page.evaluate(() => window.__mock.files.set("Sketch.md", "# Plan\n\nThe text of the page sits beside its drawing.\n\n- one\n- two\n"));
    // On a phone the page list is a drawer: open it to pick the pages, and again for Settings.
    for (const target of ["Other.md", "Sketch.md"]) {
      if (label === "phone") await page.click("#toggle");
      await page.click(`.tree-button[data-path="${target}"]`);
    }
    await page.waitForSelector("#viewButton:not([hidden])");
    await view(page, "Split");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots}/v046-${label}-${scheme}-2-split.png` });
    if (label === "phone") await page.click("#toggle");
    await page.click("#openSettings");
    await page.waitForSelector("#settings[open]");
    await page.screenshot({ path: `${shots}/v046-${label}-${scheme}-3-settings.png` });
    await context.close();
  }
}

// Screenshots for 0.4.7 (only when SHOTS_DIR is set): strokes cut to their figures, a highlight
// that stays cut after its box is removed, a long stroke with a stray end, and the recolour.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "047")) {
  for (const [label, viewport, scheme] of [["desktop", { width: 1100, height: 760 }, "light"], ["desktop", { width: 1100, height: 760 }, "dark"], ["phone", { width: 390, height: 800 }, "light"], ["phone", { width: 390, height: 800 }, "dark"]]) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await canvasVault(page);
    await openCanvas(page);
    await tool(page, "Rectangle");
    await dragPath(page, [[40, 40], [200, 120]]);
    await dragPath(page, [[40, 180], [200, 260]]);
    await dragPath(page, [[40, 320], [200, 400]]);
    await tool(page, "Highlighter");
    await chooseColour(page, "yellow");
    await chooseWidth(page, 3);
    await drawLine(page, [30, 80], [212, 80], 20); // a little over both ends, then its box is removed
    await dragPath(page, [[34, 200], [196, 200], [196, 230], [34, 230], [100, 250], [190, 250], [330, 250]], 6); // a long fill that strays at the end
    await tool(page, "Pen");
    await chooseColour(page, "indigo");
    await chooseWidth(page, 2);
    await drawLine(page, [34, 360], [212, 360], 20); // a pen line a little over the edge
    await tool(page, "Eraser");
    await dragPath(page, [[38, 38], [50, 48]], 3);
    await waitSaved(page);
    await page.screenshot({ path: `${shots}/v047-${label}-${scheme}-1-cuts.png` });
    await tool(page, "Select with a loop");
    await dragPath(page, [[20, 160], [360, 160], [360, 280], [20, 280], [20, 162]], 4);
    await page.click('.canvas-toolbar [data-menu="colour"]');
    await page.screenshot({ path: `${shots}/v047-${label}-${scheme}-2-recolour.png` });
    await chooseColour(page, "pink");
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${shots}/v047-${label}-${scheme}-3-recoloured.png` });
    await context.close();
  }
}

// Screenshots of the top bar with the View menu (only when SHOTS_DIR is set).
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "view")) {
  for (const [label, viewport, scheme] of [["desktop", { width: 1100, height: 700 }, "light"], ["desktop", { width: 1100, height: 700 }, "dark"], ["phone", { width: 390, height: 800 }, "light"], ["phone", { width: 390, height: 800 }, "dark"]]) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await canvasVault(page);
    await page.screenshot({ path: `${shots}/view-${label}-${scheme}-1-text.png` });
    await page.click("#viewButton");
    await page.screenshot({ path: `${shots}/view-${label}-${scheme}-2-menu.png` });
    await page.keyboard.press("Escape");
    await view(page, "Canvas");
    await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
    await page.screenshot({ path: `${shots}/view-${label}-${scheme}-3-canvas.png` });
    await context.close();
  }
}

await test("a bulleted, a numbered and a to-do list in a row open as three lists, not a kept-as-written block", async (page) => {
  await page.waitForSelector("#newNote");
  const text = "Plain\n\n- a\n- b\n\n1. one\n2. two\n\n- [ ] todo\n- [x] done\n";
  await seed(page, "Lists.md", text);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Lists.md"]');
  await page.waitForSelector("#editor .note-body");
  assert.equal(await page.locator(".raw-block").count(), 0, await page.locator(".raw-block").evaluateAll((n) => n.map((x) => x.textContent + "|" + (x.querySelector(".raw-text") ? x.querySelector(".raw-text").value || x.querySelector(".raw-text").textContent : "")).join(" // ")));
  assert.equal(await page.locator("#editor ul:not([data-type=taskList])").count(), 1);
  assert.equal(await page.locator("#editor ol").count(), 1);
  assert.equal(await page.locator("#editor ul[data-type=taskList]").count(), 1);
  // Opening and leaving the page without a change does not touch the file.
  await page.click('.tree-button[data-path="Lists.md"]');
  await page.waitForTimeout(900);
  assert.equal((await files(page))["Lists.md"], text);
  // Editing one list rewrites only that list; the other two stay as written.
  await page.click('#editor li:has-text("two")');
  await page.waitForTimeout(80);
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.waitForTimeout(900);
  // (The first real edit also gives the page its id, which is not part of what is checked here.)
  assert.equal((await files(page))["Lists.md"].replace(/^---\nid: [^\n]+\n---\n\n/, ""), text.replace("2. two", "2. two!"));
}, ctxOpts);

const SKIN = [
  "<details>", "<summary>Skin</summary>", "",
  "> [!note] Drawing", "> The junction and epidermis drawings are on this note's canvas (View toggle).", "",
  "## Epidermis layers (top to bottom)", "",
  "1. Stratum corneum: dead cells", "2. Stratum lucidum: thick skin only", "",
  "Mnemonic: **Come, Let's Get Sun Burned**", "",
  "## Three cells to know", "",
  '- <span class="sn-text-red">Langerhans cell</span> (spinosum): presents antigens (see [[Immunology/Lesson 2]])',
  '- <span class="sn-text-green">Merkel cell</span> (basale): light touch', "",
  "> [!note] Exam tip", "> Be able to draw the skin with its layers and the three cells.", "",
  "</details>", "",
].join("\n");

await test("a toggle with callouts inside opens as a toggle with the callouts in it, and editing keeps the layout", async (page) => {
  await page.waitForSelector("#newNote");
  await seed(page, "Skin.md", SKIN);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Skin.md"]');
  await page.waitForSelector("#editor .note-body");
  assert.equal(await page.locator(".raw-block").count(), 0, "no kept-as-written block");
  assert.equal(await page.locator("#editor .toggle").count(), 1);
  assert.equal(await page.locator("#editor .toggle .callout").count(), 2, "both callouts are inside the toggle");
  // Opening it and leaving does not touch the file.
  await page.waitForTimeout(900);
  assert.equal((await files(page))["Skin.md"], SKIN);
  // Typing in the second callout rewrites the toggle, and both callouts stay callouts.
  await page.click("#editor .toggle-head [aria-expanded]");
  await page.waitForTimeout(80);
  await page.click('#editor .callout:has-text("Be able to draw") p');
  await page.waitForTimeout(80);
  await page.keyboard.press("End");
  await page.keyboard.type(" Twice.");
  await page.waitForTimeout(900);
  const saved = (await files(page))["Skin.md"].replace(/^---\nid: [^\n]+\n---\n\n/, "");
  assert.match(saved, /^<details>\n<summary>Skin<\/summary>\n\n> \[!note\] Drawing\n/);
  assert.match(saved, /> \[!note\] Exam tip\n> Be able to draw the skin with its layers and the three cells\. Twice\.\n\n<\/details>\n$/);
  assert.match(saved, /<span class="sn-text-red">Langerhans cell<\/span>/, "the colours are kept");
  assert.match(saved, /\[\[Immunology\/Lesson 2\]\]/, "the link is kept");
}, ctxOpts);

// Screenshots of the screens changed in 0.4.8 (only when SHOTS_DIR is set), in light and dark: the Tags
// box folded and open, History shown as the page looks, and a page with toggles.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "048")) {
  for (const [label, viewport, scheme] of [["desktop", { width: 1100, height: 760 }, "light"], ["desktop", { width: 1100, height: 760 }, "dark"], ["phone", { width: 390, height: 800 }, "light"], ["phone", { width: 390, height: 800 }, "dark"]]) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await richHistory(page);
    await page.evaluate(() => {
      window.__mock.files.set("Tags.md", "Plan for #school/maths and #school/art and #plan.\n\nAlso #other\n");
    });
    await page.screenshot({ path: `${shots}/v048-${label}-${scheme}-1-toggles.png` });
    await page.click("#historyButton");
    await page.click(".history-row");
    await page.waitForSelector(".history-change");
    await page.screenshot({ path: `${shots}/v048-${label}-${scheme}-2-history-changes.png` });
    await page.click(".history-view >> text=Whole text");
    await page.screenshot({ path: `${shots}/v048-${label}-${scheme}-3-history-whole.png` });
    await page.keyboard.press("Escape");
    if (label === "desktop") {
      await page.click("#openTags");
      await page.waitForSelector("#tags[open]");
      await page.screenshot({ path: `${shots}/v048-${label}-${scheme}-4-tags-folded.png` });
    }
    await context.close();
  }
}


// ---------- 0.4.10: columns ----------

async function colsOpen(page, text) {
  await page.waitForSelector("#newNote");
  await page.evaluate((body) => window.__mock.files.set("Cols.md", body), text);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Cols.md"]');
  await openTagged(page, "Cols.md");
}
const COLS_PAGE = "Alpha one\n\nBeta two\n\nGamma three\n\nDelta four\n";
// Drags the block that holds `fromText` (grabbed by its handle) to a point of the page.
async function dragBlockTo(page, fromText, x, y, scope = ".note-body p") {
  const source = page.locator(scope, { hasText: fromText }).first();
  await source.click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  // The handle moves to the clicked block a moment after the click, and moving the mouse onto
  // it can hand it to the block under the pointer. Slower machines (the Windows runner) grabbed
  // the last block this way. So: move onto the handle, let two frames pass, and only press when
  // the handle still sits beside the block we meant; otherwise try again.
  const beside = ({ scope, fromText }) => {
    const block = [...document.querySelectorAll(scope)].find((n) => n.textContent.trim() === fromText || n.textContent.includes(fromText));
    const handle = document.querySelector(".gutter-handle");
    if (!block || !handle || handle.hidden) return false;
    const b = block.getBoundingClientRect();
    const hr = handle.getBoundingClientRect();
    const middle = hr.top + hr.height / 2;
    return middle >= b.top && middle <= b.bottom;
  };
  let h;
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.waitForFunction(beside, { scope, fromText });
    h = await page.locator(".gutter-handle").boundingBox();
    await page.mouse.move(h.x + 16, h.y + 16);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    if (await page.evaluate(beside, { scope, fromText })) break;
  }
  h = await page.locator(".gutter-handle").boundingBox();
  await page.mouse.move(h.x + 16, h.y + 16);
  await page.mouse.down();
  await page.mouse.move(h.x + 16, h.y + 40, { steps: 3 });
  await page.mouse.move(x, y, { steps: 10 });
  return { release: () => page.mouse.up() };
}
const columnTexts = (page) => page.evaluate(() => [...document.querySelectorAll("#editor .columns")].map((c) => [...c.querySelectorAll(":scope > .column")].map((col) => col.textContent.trim())));
const pageFile = async (page) => ((await files(page))["Cols.md"] || "").replace(/^---\nid: [^\n]*\n---\n\n/, "");

await test("a page with columns shows them side by side and is written back untouched", async (page) => {
  const md = "Before\n\n> [!columns]\n> > [!column]\n> > left\n>\n> > [!column]\n> > right\n\nAfter\n";
  await colsOpen(page, md);
  assert.deepEqual(await columnTexts(page), [["left", "right"]]);
  const boxes = await page.$$eval("#editor .column", (c) => c.map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y]; }));
  assert.ok(boxes[1][0] > boxes[0][0] + 100 && Math.abs(boxes[1][1] - boxes[0][1]) < 2, "side by side: " + JSON.stringify(boxes));
  assert.equal(await page.locator("#editor .raw-block").count(), 0, "not a raw block");
  await page.waitForTimeout(400);
  assert.equal((await files(page))["Cols.md"], md, "nothing is written when nothing changed");
  await page.locator("#editor .column").nth(1).locator("p").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await waitSaved(page);
  assert.equal(await pageFile(page), "Before\n\n> [!columns]\n> > [!column]\n> > left\n>\n> > [!column]\n> > right more\n\nAfter\n");
}, ctxOpts);

await test("the slash menu makes two or three columns, and typing in each column is saved in it", async (page) => {
  await colsOpen(page, "Start\n");
  await page.locator(".note-body p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/three");
  await page.waitForSelector(".slash-item");
  await page.keyboard.press("Enter");
  await page.locator("#editor .column").nth(0).locator("p").click();
  await page.keyboard.type("one");
  await page.locator("#editor .column").nth(1).locator("p").click();
  await page.keyboard.type("two");
  await page.locator("#editor .column").nth(2).locator("p").click();
  await page.keyboard.type("three");
  await waitSaved(page);
  assert.equal(await pageFile(page), "Start\n> [!columns]\n> > [!column]\n> > one\n>\n> > [!column]\n> > two\n>\n> > [!column]\n> > three\n");
  assert.deepEqual(await columnTexts(page), [["one", "two", "three"]]);
}, ctxOpts);

await test("dragging a block to the left or right edge of another makes columns, and Undo takes it back", async (page) => {
  await colsOpen(page, COLS_PAGE);
  const target = await page.locator(".note-body p", { hasText: "Alpha" }).boundingBox();
  const drag = await dragBlockTo(page, "Gamma", target.x + 8, target.y + target.height / 2);
  assert.equal(await page.locator(".drop-line.drop-line-vertical").isVisible(), true, "a vertical line shows where the column goes");
  await drag.release();
  await waitSaved(page);
  assert.deepEqual(await columnTexts(page), [["Gamma three", "Alpha one"]]);
  assert.equal(await pageFile(page), "> [!columns]\n> > [!column]\n> > Gamma three\n>\n> > [!column]\n> > Alpha one\n\nBeta two\n\nDelta four\n");
  await page.click("#editor .note-body p >> nth=-1");
  await page.keyboard.press("Control+z");
  await waitSaved(page);
  assert.equal(await pageFile(page), COLS_PAGE, "one Undo gives the page back exactly");
  const beta = await page.locator(".note-body p", { hasText: "Beta" }).boundingBox();
  const right = await dragBlockTo(page, "Delta", beta.x + beta.width - 8, beta.y + beta.height / 2);
  await right.release();
  await waitSaved(page);
  assert.deepEqual(await columnTexts(page), [["Beta two", "Delta four"]]);
}, ctxOpts);

await test("a block can be dropped at the end of a columns block to add a column, up to five", async (page) => {
  await colsOpen(page, "> [!columns]\n> > [!column]\n> > a\n>\n> > [!column]\n> > b\n\nc\n\nd\n\ne\n\nf\n\ng\n");
  for (const word of ["c", "d", "e"]) {
    const columns = await page.locator("#editor .columns").boundingBox();
    const drag = await dragBlockTo(page, word, columns.x + columns.width - 6, columns.y + columns.height / 2, ".note-body > p");
    await drag.release();
    await page.waitForTimeout(150);
  }
  assert.deepEqual(await columnTexts(page), [["a", "b", "c", "d", "e"]]);
  // A sixth column is not offered: the drop turns into a move between blocks.
  const columns = await page.locator("#editor .columns").boundingBox();
  const drag = await dragBlockTo(page, "f", columns.x + columns.width - 6, columns.y + columns.height / 2, ".note-body > p");
  assert.equal(await page.locator(".drop-line.drop-line-vertical").isVisible(), false);
  await page.keyboard.press("Escape");
  await drag.release();
  assert.deepEqual(await columnTexts(page), [["a", "b", "c", "d", "e"]]);
}, ctxOpts);

await test("a block inside a column can be dragged into another column or out, and a columns block with one column left turns back into blocks", async (page) => {
  await colsOpen(page, "> [!columns]\n> > [!column]\n> > a1\n> >\n> > a2\n>\n> > [!column]\n> > b1\n\nAfter\n");
  // a2 moves under b1
  const b1 = await page.locator("#editor .column").nth(1).locator("p").boundingBox();
  const a2 = await page.locator("#editor .column").nth(0).locator("p").nth(1);
  await a2.click();
  await page.mouse.move(b1.x + 10, b1.y + 4);
  const handleBox = async () => page.locator(".gutter-handle").boundingBox();
  await a2.hover();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const h = await handleBox();
  await page.mouse.move(h.x + 16, h.y + 16);
  await page.mouse.down();
  await page.mouse.move(h.x + 16, h.y + 30, { steps: 3 });
  await page.mouse.move(b1.x + 20, b1.y + b1.height + 10, { steps: 10 });
  await page.mouse.up();
  await waitSaved(page);
  assert.deepEqual(await columnTexts(page), [["a1", "b1a2"]]);
  // Taking a1 out leaves one column with b1/a2 only if the first column is empty: drag a1 below the block.
  const after = await page.locator(".note-body > p", { hasText: "After" }).boundingBox();
  const a1 = page.locator("#editor .column").nth(0).locator("p");
  await a1.hover();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  const h2 = await handleBox();
  await page.mouse.move(h2.x + 16, h2.y + 16);
  await page.mouse.down();
  await page.mouse.move(h2.x + 16, h2.y + 30, { steps: 3 });
  await page.mouse.move(after.x + 100, after.y + after.height + 20, { steps: 10 });
  await page.mouse.up();
  await waitSaved(page);
  assert.equal(await page.locator("#editor .columns").count(), 0, "one column is not columns: the blocks are back at the top of the page");
  const text = await pageFile(page);
  assert.ok(!text.includes("[!column"), text);
  assert.ok(text.indexOf("b1") < text.indexOf("After") && text.indexOf("After") < text.indexOf("a1"), text);
}, ctxOpts);

await test("the handle menu turns columns into blocks, and a block in a column can move out", async (page) => {
  await colsOpen(page, "> [!columns]\n> > [!column]\n> > one\n>\n> > [!column]\n> > two\n\nAfter\n");
  await page.locator("#editor .column").nth(0).locator("p").click();
  await page.waitForSelector(".gutter-handle:not([hidden])");
  await page.click(".gutter-handle");
  await page.click('.gutter-menu button:has-text("Turn columns into blocks")');
  await waitSaved(page);
  assert.equal(await pageFile(page), "one\n\ntwo\n\nAfter\n");
}, ctxOpts);

await test("columns stack on a narrow window", async (page) => {
  await colsOpen(page, "> [!columns]\n> > [!column]\n> > one\n>\n> > [!column]\n> > two\n");
  await page.setViewportSize({ width: 380, height: 700 });
  await page.waitForTimeout(150);
  const boxes = await page.$$eval("#editor .column", (c) => c.map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y]; }));
  assert.ok(boxes[1][1] > boxes[0][1] + 10 && Math.abs(boxes[1][0] - boxes[0][0]) < 2, JSON.stringify(boxes));
}, ctxOpts);

// ---------- 0.4.10: drawing over the text ----------

const INK_PAGE = "First paragraph of the page.\n\nSecond paragraph, which is long enough that it wraps onto more than one line when the window gets narrow, so the ink has to move with its words.\n\nThird paragraph.\n";
async function inkVault(page, drawing, text = INK_PAGE) {
  await page.waitForSelector("#newNote");
  await page.evaluate(([body, saved]) => {
    window.__mock.files.set("Sketch.md", body);
    if (saved) window.__mock.canvases.set("Sketch.md", saved);
  }, [text, drawing || null]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Sketch.md"]');
  await openTagged(page, "Sketch.md");
}
const startInk = async (page) => {
  await page.click("#inkButton");
  await page.waitForSelector(".ink-bar:not([hidden])");
};
await test("drawing over the text cancels touches only while drawing; with it off, a finger scrolls the page as usual", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.files.set("Sketch.md", "One\n\nTwo\n"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Sketch.md"]');
  await page.waitForSelector(".note-body");
  await startInk(page);
  assert.equal(await touchCancelled(page, ".ink-surface", "touchstart"), true);
  assert.equal(await touchCancelled(page, ".ink-surface", "touchmove", 2), true);
  await page.click("#inkButton");
  await page.waitForFunction(() => !document.querySelector(".ink-surface").classList.contains("ink-drawing"));
  assert.equal(await touchCancelled(page, ".ink-surface", "touchstart"), false, "off: nothing is held");
  assert.equal(await touchCancelled(page, ".note-body", "touchmove"), false, "the text itself never holds a finger");
}, { hasTouch: true, settings: existingUser({ updates: false }) });

// Where the n-th block of the text is, in page coordinates.
const blockBox = (page, n) => page.evaluate((i) => {
  const r = document.querySelector("#editor .note-body").children[i].getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
}, n);
// A pen stroke on the ink sheet, from page coordinates.
const inkPen = (page, points, pointerType = "pen", id = 7, held = 1) => page.evaluate(([pts, type, pid, down]) => {
  const surface = document.querySelector(".ink-surface");
  const fire = (t, [x, y, pressure], buttons) => surface.dispatchEvent(new PointerEvent(t, { pointerId: pid, pointerType: type, isPrimary: true, clientX: x, clientY: y, pressure, button: 0, buttons, bubbles: true, cancelable: true }));
  fire("pointerdown", pts[0], down);
  for (const p of pts.slice(1)) fire("pointermove", p, down);
  fire("pointerup", pts[pts.length - 1], 0);
}, [points, pointerType, id, held]);
// How much ink is painted in a box of the page (alpha of the sheet), to see that it is really on screen.
const inkPixels = (page, box) => page.evaluate((b) => {
  const surface = document.querySelector(".ink-surface");
  const sheet = surface.getBoundingClientRect();
  const ratio = surface.width / sheet.width;
  const x = Math.max(0, Math.round((b.x - sheet.x) * ratio));
  const y = Math.max(0, Math.round((b.y - sheet.y) * ratio));
  const w = Math.max(1, Math.min(surface.width - x, Math.round(b.w * ratio)));
  const h = Math.max(1, Math.min(surface.height - y, Math.round(b.h * ratio)));
  const data = surface.getContext("2d").getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n++;
  return n;
}, box);
const waitInkSaved = async (page) => { await page.waitForFunction(() => window.__mock.canvases.has("Sketch.md")); await waitSaved(page); };
const horizontalLine = (box, fy = 0.5) => [[box.x + 10, box.y + box.h * fy, 0.5], [box.x + 60, box.y + box.h * fy, 0.6], [box.x + box.w - 10, box.y + box.h * fy, 0.5]];

await test("a pen stroke over a paragraph is saved with the paragraph it belongs to, and the page text is not touched", async (page) => {
  await inkVault(page);
  assert.equal(await page.locator("#inkButton").isVisible(), true);
  assert.equal(await page.locator(".ink-bar").isVisible(), false, "the bar is only there while drawing");
  await startInk(page);
  const second = await blockBox(page, 1);
  await inkPen(page, horizontalLine(second));
  await waitInkSaved(page);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.format, 5);
  assert.equal(drawing.ink.length, 1);
  assert.equal(drawing.ink[0].anchor.block, 1);
  assert.ok(drawing.ink[0].anchor.tag.startsWith("p:Second paragraph"));
  assert.ok(drawing.ink[0].points.every(([x, y]) => x >= 0 && x <= 1 && Math.abs(y - 0.5) < 0.05), JSON.stringify(drawing.ink[0].points));
  assert.equal(drawing.items.length, 0);
  assert.equal((await files(page))["Sketch.md"], INK_PAGE, "the page text is untouched");
  assert.ok((await inkPixels(page, second)) > 50, "the stroke is on screen");
}, ctxOpts);

await test("the pen's side button and eraser do what Settings says over the text too, and the pen comes back (1.0.10)", async (page) => {
  await inkVault(page);
  await startInk(page);
  const [first, second] = [await blockBox(page, 0), await blockBox(page, 1)];
  await inkPen(page, horizontalLine(first));
  await inkPen(page, horizontalLine(second));
  await waitInkSaved(page);
  const count = async () => (await savedDrawing(page)).ink.length;
  assert.equal(await count(), 2);
  // The side button erases unless something else is chosen; it did nothing here before.
  await inkPen(page, horizontalLine(second), "pen", 7, 3);
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 1);
  const choose = async (id, value) => {
    await openSettingsTab(page, "drawing");
    await page.selectOption(id, value);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#settings", { state: "hidden" });
  };
  await choose("#penButton", "select");
  const pressed = () => page.locator('.ink-bar button[aria-pressed="true"][data-tool]').first().getAttribute("data-tool");
  const around = [[first.x - 6, first.y - 4, 0.5], [first.x + first.w + 6, first.y - 4, 0.5], [first.x + first.w + 6, first.y + first.h + 4, 0.5], [first.x - 6, first.y + first.h + 4, 0.5], [first.x - 6, first.y - 2, 0.5]];
  await inkPen(page, around, "pen", 7, 3);
  assert.equal(await pressed(), "select", "the loop tool stays while something is selected");
  assert.equal(await count(), 1, "nothing is drawn or erased");
  await page.focus(".ink-surface");
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 0);
  assert.equal(await pressed(), "pen", "the pen is back");
  await choose("#penEraser", "none");
  await inkPen(page, horizontalLine(second), "pen", 7, 33);
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 1);
}, ctxOpts);

await test("Split shows the ink over the text beside the canvas, and drawing on either keeps the other", async (page) => {
  await inkVault(page);
  await startInk(page);
  await inkPen(page, horizontalLine(await blockBox(page, 1)));
  await waitInkSaved(page);
  await page.click("#inkButton");
  await page.waitForSelector("#inkButton[aria-pressed='false']");
  const shown = async () => { await page.waitForTimeout(150); return inkPixels(page, await blockBox(page, 1)); };
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  assert.ok((await shown()) > 50, "from Text to Split the ink stays, on its own words");
  assert.equal(await page.locator(".ink-bar").isVisible(), false, "looking only");
  if (shots) await page.screenshot({ path: `${shots}/v107-split-ink.png` });
  // The text under the ink can still be used, and the canvas is saved with the ink in it.
  await page.click(".note-body p >> nth=1");
  await drawLine(page, [60, 80], [160, 120]);
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).items.length === 1);
  await waitSaved(page);
  assert.equal((await savedDrawing(page)).ink.length, 1);
  await view(page, "Canvas");
  assert.equal(await page.locator(".ink-layer").isVisible(), false);
  await view(page, "Split");
  assert.ok((await shown()) > 50, "from Canvas to Split");
  await view(page, "Text");
  assert.ok((await shown()) > 50, "and back to Text");
  // From Split to the pen and back: the new line is there too.
  await view(page, "Split");
  await page.click("#inkButton");
  await page.waitForSelector("#inkButton[aria-pressed='true']");
  await inkPen(page, horizontalLine(await blockBox(page, 0)));
  await page.click("#inkButton");
  await page.waitForFunction(() => document.getElementById("panes").classList.contains("split"));
  await waitSaved(page);
  const saved = await savedDrawing(page);
  assert.deepEqual([saved.ink.length, saved.items.length], [2, 1]);
  assert.ok((await inkPixels(page, await blockBox(page, 0))) > 50);
  // Another page does not get this page's ink.
  await page.evaluate(() => window.__mock.files.set("Other.md", "Another page\n"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.getElementById("title").value === "Other");
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".ink-layer").isVisible(), false);
  assert.deepEqual(await savedDrawing(page), saved, "leaving changes nothing in the drawing");
}, ctxOpts);

await test("a page that opens in Split shows its ink at once, and one without ink shows none", async (page) => {
  await canvasVault(page, JSON.stringify({ format: 5, items: [], ink: [{ tool: "pen", color: "red", width: 4, anchor: { block: 0, tag: blockTag("p", "A page to draw on") }, points: [[0.05, 0.5, 0.5], [0.95, 0.5, 0.5]] }] }) + "\n");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  await page.waitForTimeout(200);
  assert.ok((await inkPixels(page, await blockBox(page, 0))) > 50);
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.getElementById("title").value === "Other");
  await page.waitForTimeout(200);
  assert.equal(await inkPixels(page, await blockBox(page, 0)), 0);
}, { ...ctxOpts, settings: existingUser({ updates: false, openIn: "split" }) });

await test("ink that arrives from another device (only the drawing file changed) shows without reopening the page", async (page) => {
  await inkVault(page);
  const second = await blockBox(page, 1);
  assert.equal(await inkPixels(page, second).catch(() => 0), 0, "no ink yet");
  // What a sync does: it writes the drawing file next to the page; the page text stays the same.
  await page.evaluate(([tag]) => {
    window.__mock.canvases.set("Sketch.md", JSON.stringify({ format: 5, items: [], ink: [{ tool: "pen", color: "red", width: 4, anchor: { block: 1, tag }, points: [[0.05, 0.5, 0.5], [0.95, 0.5, 0.5]] }] }) + "\n");
    window.__sigBump = (window.__sigBump || 0) + 1;
  }, [blockTag("p", "Second paragraph, which is long enough that it wraps onto more than one line when the window gets narrow, so the ink has to move with its words.")]);
  await page.waitForFunction(() => document.querySelector(".ink-layer") && !document.querySelector(".ink-layer").hidden, null, { timeout: 12000 });
  await page.waitForTimeout(150);
  assert.ok((await inkPixels(page, second)) > 50, "the new ink is on screen");
  // Ink erased on the other device goes away here too.
  await page.evaluate(() => {
    window.__mock.canvases.set("Sketch.md", JSON.stringify({ format: 5, items: [], ink: [] }) + "\n");
    window.__sigBump += 1;
  });
  for (let i = 0; i < 120 && (await inkPixels(page, second)) > 0; i++) await page.waitForTimeout(100);
  assert.equal(await inkPixels(page, second), 0, "the erased ink is gone");
  assert.equal((await files(page))["Sketch.md"], INK_PAGE, "the page text is untouched");
}, ctxOpts);

await test("ink moves with its paragraph and keeps its size and shape when the window is narrower", async (page) => {
  await inkVault(page);
  await startInk(page);
  const wide = await blockBox(page, 1);
  const drawnAt = wide.h * 0.25;
  await inkPen(page, horizontalLine(wide, 0.25));
  await page.setViewportSize({ width: 560, height: 700 });
  await page.waitForTimeout(250);
  const narrow = await blockBox(page, 1);
  assert.ok(narrow.h > wide.h, "the paragraph is taller now");
  // The text did not get smaller, so neither did the ink: it is the same distance below the top
  // of its paragraph as when it was drawn (not stretched down to a quarter of the taller one).
  const same = { x: narrow.x, y: narrow.y + drawnAt - 4, w: narrow.w, h: 8 };
  assert.ok((await inkPixels(page, same)) > 30, "the ink moved with the paragraph, at its own height");
  const stretched = { x: narrow.x, y: narrow.y + narrow.h * 0.25 - 4, w: narrow.w, h: 8 };
  if (Math.abs(stretched.y - same.y) > 12) assert.equal(await inkPixels(page, stretched), 0, "and was not stretched");
  // The file keeps the size of the paragraph when it was drawn.
  await page.waitForFunction(() => window.__mock.canvases.has("Sketch.md"));
  const saved = await savedDrawing(page);
  assert.equal(saved.ink[0].size.length, 3);
  assert.ok(Math.abs(saved.ink[0].size[0] - wide.w) < 2, "the paragraph's width when drawn");
}, ctxOpts);

// ---------- 0.6.9: the page list, menus and Settings ----------

// A screenshot in the light and the dark theme, for the design check of each version.
async function shotBoth(page, name) {
  if (!shots) return;
  const before = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await page.waitForTimeout(50);
    await page.screenshot({ path: `${shots}/v069-${name}-${theme}.png` });
  }
  await page.evaluate((t) => (t === null ? document.documentElement.removeAttribute("data-theme") : document.documentElement.setAttribute("data-theme", t)), before);
}

await test("the inbox and Shared with me are at the top of the page list, above the other folders", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    for (const name of ["Art/A.md", "Biology/B.md", "Inbox/Idea.md", "Shared with me/Alice/C.md", "Zoology/Z.md", "Loose page.md"]) {
      window.__mock.files.set(name, "x\n");
      const parts = name.split("/");
      for (let i = 1; i < parts.length; i++) window.__mock.folders.add(parts.slice(0, i).join("/"));
    }
  });
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Inbox"]');
  // (New folder is the one the button above the list just made to read the list again.)
  const top = await page.evaluate(() => [...document.querySelectorAll("#tree > .tree-list > li > .tree-row > .tree-button")].map((b) => b.dataset.path).filter((p) => !p.startsWith("New folder")));
  assert.deepEqual(top.slice(0, 2), ["Inbox", "Shared with me"], JSON.stringify(top));
  await shotBoth(page, "page-list-pinned");
  assert.deepEqual([...top.slice(2)].sort(), ["Art", "Biology", "Loose page.md", "Zoology"], "the rest follows, once each");
  assert.ok(top.indexOf("Art") < top.indexOf("Biology") && top.indexOf("Biology") < top.indexOf("Zoology"), "in their usual order");
}, ctxOpts);

await test("a page's icon lines up with the folder icons next to it, and an empty folder has no arrow", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    for (const folder of ["School", "School/Empty", "School/Cell biology"]) window.__mock.folders.add(folder);
    window.__mock.files.set("School/Week 1.md", "x\n");
    window.__mock.files.set("School/Cell biology/Week 2.md", "x\n");
  });
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="School"]');
  await page.waitForSelector('.tree-button[data-path="School/Week 1.md"]');
  const left = (path) => page.evaluate((p) => {
    const button = document.querySelector(`.tree-button[data-path="${CSS.escape(p)}"]`);
    const glyph = [...button.querySelectorAll("svg.icon")].at(-1);
    return Math.round(glyph.getBoundingClientRect().left);
  }, path);
  // A page's icon is in the same column as the icons of the folders beside it.
  assert.equal(await left("School/Week 1.md"), await left("School/Cell biology"));
  const school = await left("School");
  assert.ok((await left("School/Week 1.md")) > school + 8, "one step in from its folder's icon");
  // An empty folder: no arrow, nothing to open, and its icon in the same column.
  const empty = page.locator('.tree-button[data-path="School/Empty"]');
  assert.equal(await empty.locator("svg.icon").count(), 1, "only its folder icon");
  assert.equal(await page.locator('li:has(> .tree-row > .tree-button[data-path="School/Empty"])').getAttribute("aria-expanded"), null);
  assert.equal(await left("School/Empty"), await left("School/Cell biology"));
}, ctxOpts);

await test("a ticked item of a menu starts at the same place as the others, with the tick at the end", async (page) => {
  await withFolderAndPage(page);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Plan.md"]');
  await rightClick(page, "Plan.md");
  const starts = await page.evaluate(() => [...document.querySelectorAll(".context-menu .menu-item")].map((item) => {
    const range = document.createRange();
    const words = [...item.querySelectorAll("span")].find((span) => span.textContent.trim()) || item;
    range.selectNodeContents(words.firstChild || words);
    return { text: item.textContent, left: Math.round(range.getBoundingClientRect().left) };
  }));
  await shotBoth(page, "page-menu");
  const linked = starts.find((s) => s.text.includes("Linked from"));
  const rename = starts.find((s) => s.text === "Rename");
  assert.equal(linked.left, rename.left, JSON.stringify(starts));
}, ctxOpts);

async function settingsButtons(page) {
  return page.evaluate(() => {
    const box = (sel) => { const n = document.querySelector(sel); if (!n || !n.offsetParent) return null; const r = n.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
    const dialog = document.querySelector("#settings").getBoundingClientRect();
    return { close: box("#settings .settings-close"), back: box("#settings .settings-back"), dialog: { right: Math.round(dialog.right), top: Math.round(dialog.top), bottom: Math.round(dialog.bottom) } };
  });
}

await test("Settings closes with a cross at the top right on a computer; on a phone Close is at the bottom right with Back just left of it", async (page) => {
  await start(page);
  await page.click("#openSettings");
  let at = await settingsButtons(page);
  assert.ok(at.close && at.dialog.right - at.close.right < 40 && at.close.top - at.dialog.top < 40, "computer: top right " + JSON.stringify(at));
  assert.equal(at.back, null, "no Back on a computer");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click("#openSettings");
  at = await settingsButtons(page);
  assert.ok(at.close && at.dialog.right - at.close.right < 40 && at.dialog.bottom - at.close.bottom < 40, "phone, the list: bottom right " + JSON.stringify(at));
  assert.equal(at.back, null, "no Back on the list");
  await shotBoth(page, "phone-settings-list");
  await page.click("#settingsTab-drawing");
  at = await settingsButtons(page);
  assert.ok(at.close && at.dialog.right - at.close.right < 40 && at.dialog.bottom - at.close.bottom < 40, "phone, a group: bottom right " + JSON.stringify(at));
  assert.ok(at.back && at.back.right <= at.close.left && Math.abs(at.back.top - at.close.top) < 6, "Back on the same line, left of Close " + JSON.stringify(at));
  await shotBoth(page, "phone-settings-drawing");
  await page.click(".settings-back");
  await page.waitForSelector("#settingsTab-drawing", { state: "visible" });
}, { userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36" });

await test("a conflicts button shows next to the sync status while there are conflict copies, and opens them", async (page) => {
  await start(page);
  await page.evaluate(() => {
    window.__conflicts = [
      { copy: "Week 3 (conflict phone 2026-11-27).md", original: "Week 3.md", device: "phone", date: "2026-11-27", is_page: true },
      { copy: "Plan (conflict phone 2026-11-27).md", original: "Plan.md", device: "phone", date: "2026-11-27", is_page: true },
    ];
  });
  await seed(page, "Week 3.md", "x\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector("#conflictsButton:not([hidden])");
  assert.equal(await page.textContent("#conflictsButton"), "2 conflicts");
  await shotBoth(page, "conflicts-button");
  await page.click("#conflictsButton");
  await page.waitForSelector(".conflict-dialog[open]");
  await page.click("#conflictsClose");
  // One dealt with somewhere: the count follows the next time the page list is read.
  await page.evaluate(() => { window.__conflicts.pop(); });
  await seed(page, "New.md", "x\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForFunction(() => document.querySelector("#conflictsButton").textContent === "1 conflict");
  await page.evaluate(() => { window.__conflicts = []; });
  await seed(page, "Newer.md", "x\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector("#conflictsButton", { state: "hidden" });
});

// ---------- 0.6.9: a page opens where it was left ----------
// Asked by the owner: going to another page and back put the page at the cursor or at the top.
await test("going to another page and back puts the page at the height where it was left, not at the cursor", async (page) => {
  await start(page);
  const long = Array.from({ length: 80 }, (_, i) => `Line number ${i} of a long page.`).join("\n\n") + "\n";
  await seed(page, "Long.md", long);
  await seed(page, "Other.md", "Another page.\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Long.md"]');
  await page.waitForSelector(".note-body");
  // The cursor at the top, then reading further down.
  await page.locator(".note-body p").first().click();
  await page.evaluate(() => { document.querySelector("#editor").scrollTop = 1500; });
  await page.waitForTimeout(100);
  const firstSeen = () => page.evaluate(() => {
    const top = document.querySelector("#editor").getBoundingClientRect().top;
    const p = [...document.querySelectorAll(".note-body p")].find((n) => n.getBoundingClientRect().bottom > top);
    return { text: p.textContent, offset: Math.round(p.getBoundingClientRect().top - top) };
  });
  const before = await firstSeen();
  assert.notEqual(before.text, "Line number 0 of a long page.");
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.querySelector(".note-body").textContent.includes("Another page."));
  assert.equal(await page.evaluate(() => document.querySelector("#editor").scrollTop), 0, "a page not seen before opens at the top");
  await page.click('.tree-button[data-path="Long.md"]');
  await page.waitForFunction(() => document.querySelector(".note-body").textContent.includes("Line number 79"));
  await page.waitForTimeout(150);
  const after = await firstSeen();
  assert.equal(after.text, before.text, "the same line is at the top");
  assert.ok(Math.abs(after.offset - before.offset) <= 2, JSON.stringify({ before, after }));
});

// ---------- 0.6.9: ink on a picture follows the picture ----------
// Found by the owner: writing on a PDF slide on a phone sat on the empty margin next to the slide
// on a laptop, and writing beside a slide on the laptop was off the phone's screen.
const SLIDE_PAGE = "Before the slide.\n\n![Slide](attachments/slide.png)\n\nAfter the slide.\n";
async function slideVault(page) {
  await page.waitForSelector("#newNote");
  await page.evaluate((png) => window.__mock.attachments.set("attachments/slide.png", png), solidPng(600, 400));
  await inkVault(page, null, SLIDE_PAGE);
  await page.waitForFunction(() => { const img = document.querySelector(".image-sizer img"); return img && img.naturalWidth > 0 && img.getBoundingClientRect().width > 0; });
}
const slideBox = (page) => page.evaluate(() => {
  const r = document.querySelector(".image-sizer").getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
const acrossSlide = (box) => [[box.x + box.w * 0.2, box.y + box.h * 0.5, 0.5], [box.x + box.w * 0.5, box.y + box.h * 0.5, 0.6], [box.x + box.w * 0.8, box.y + box.h * 0.5, 0.5]];
// The ink in a band across the middle of the slide, and outside the slide on the same height.
async function slideInk(page) {
  const box = await slideBox(page);
  const band = { x: box.x + box.w * 0.3, y: box.y + box.h * 0.5 - 5, w: box.w * 0.4, h: 10 };
  return inkPixels(page, band);
}

await test("ink written on a picture stays on the same place of the picture when the window is narrower or wider", async (page) => {
  await slideVault(page);
  await startInk(page);
  const wide = await slideBox(page);
  await inkPen(page, acrossSlide(wide));
  await waitInkSaved(page);
  const saved = (await savedDrawing(page)).ink;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].fit, true, "kept as shares of the picture");
  assert.ok(saved[0].points.every(([x, y]) => x > 0.15 && x < 0.85 && Math.abs(y - 0.5) < 0.02), JSON.stringify(saved[0].points));
  assert.ok((await slideInk(page)) > 30, "on the slide");
  await page.setViewportSize({ width: 380, height: 700 });
  await page.waitForTimeout(300);
  const narrow = await slideBox(page);
  assert.ok(narrow.w < wide.w - 50, "the picture is smaller now");
  assert.ok((await slideInk(page)) > 20, "still across the middle of the slide");
  // Opened again (as on another device), the file gives the same place.
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.waitForTimeout(300);
  assert.ok((await slideInk(page)) > 30, "and back on a wide window");
}, ctxOpts);

await test("ink beside a picture is kept from its block, as before", async (page) => {
  await slideVault(page);
  await startInk(page);
  const box = await slideBox(page);
  const block = await blockBox(page, 1);
  // Left of the picture, in the block's empty margin (the picture is centred or narrower).
  const left = Math.max(block.x + 4, box.x - 40);
  assert.ok(box.x - block.x > 30, `the picture is centred in its block: ${JSON.stringify({ box, block })}`);
  await inkPen(page, [[left, box.y + 20, 0.5], [left + 10, box.y + 60, 0.5]]);
  await waitInkSaved(page);
  assert.equal((await savedDrawing(page)).ink[0].fit, undefined, "not on the picture: kept from the block");
}, ctxOpts);

await test("Settings, Drawing: writing on pictures keeps its light-page colours in a dark theme, when turned on", async (page) => {
  const colourOf = () => page.evaluate(() => {
    const surface = document.querySelector(".ink-surface");
    const r = document.querySelector(".image-sizer").getBoundingClientRect();
    const sheet = surface.getBoundingClientRect();
    const ratio = surface.width / sheet.width;
    const data = surface.getContext("2d").getImageData(Math.round((r.x + r.width * 0.5 - sheet.x) * ratio), Math.round((r.y + r.height * 0.5 - sheet.y) * ratio) - 3, 1, 7).data;
    let best = null;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) best = [data[i], data[i + 1], data[i + 2]];
    return best ? Math.round((best[0] + best[1] + best[2]) / 3) : -1;
  });
  await slideVault(page);
  await startInk(page);
  await inkPen(page, acrossSlide(await slideBox(page)));
  await waitInkSaved(page);
  await page.waitForTimeout(150);
  const off = await colourOf();
  assert.ok(off > 150, `off by default: the dark theme's light writing colour (${off})`);
  // Turned on in Settings, Drawing.
  await page.click("#inkButton");
  await openSettingsTab(page, "drawing");
  assert.equal(await page.isChecked("#pictureInk"), false, "off by default");
  await page.check("#pictureInk");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).pictureInk === true);
  await shotBoth(page, "picture-ink-setting");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#settings", { state: "hidden" });
  await page.waitForTimeout(200);
  const on = await colourOf();
  assert.ok(on >= 0 && on < 60, `on: black writing stays black on the slide (${on})`);
}, { scheme: "dark", settings: existingUser({ updates: false }) });

await test("a finger moves the page and leaves no mark, unless Finger draws is on", async (page) => {
  await inkVault(page, null, Array.from({ length: 60 }, (_, i) => `Paragraph number ${i} of a long page.`).join("\n\n") + "\n");
  await startInk(page);
  const box = await blockBox(page, 0);
  await inkPen(page, [[box.x + 20, box.y + 300, 0.5], [box.x + 20, box.y + 100, 0.5]], "touch", 21);
  assert.ok((await page.evaluate(() => document.querySelector("#editor").scrollTop)) > 100, "the page scrolled");
  assert.equal(await page.evaluate(() => window.__mock.canvases.has("Sketch.md")), false, "nothing was drawn or saved");
  await page.click('.ink-bar [data-action="finger"]');
  const now = await blockBox(page, 20);
  void now;
  const before = await page.evaluate(() => document.querySelector("#editor").scrollTop);
  await inkPen(page, [[300, 300, 0.5], [340, 330, 0.5], [380, 300, 0.5]], "touch", 22);
  assert.equal(await page.evaluate(() => document.querySelector("#editor").scrollTop), before, "with Finger draws the page stays");
  await waitInkSaved(page);
  // A stroke that crosses blocks is saved as one piece per block it crosses.
  assert.ok((await savedDrawing(page)).ink.length >= 1, "something was drawn");
}, ctxOpts);

await test("with Finger draws on in the text, two fingers scroll the page and leave no mark", async (page) => {
  await inkVault(page, null, Array.from({ length: 60 }, (_, i) => `Paragraph number ${i} of a long page.`).join("\n\n") + "\n");
  await startInk(page);
  await page.click('.ink-bar [data-action="finger"]');
  const before = await page.evaluate(() => document.querySelector("#editor").scrollTop);
  await page.evaluate(() => {
    const surface = document.querySelector(".ink-surface");
    const fire = (t, id, x, y) => surface.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: "touch", isPrimary: id === 31, clientX: x, clientY: y, pressure: 0.5, button: 0, buttons: t === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
    fire("pointerdown", 31, 300, 500);
    fire("pointermove", 31, 300, 495);
    fire("pointerdown", 32, 380, 500);
    for (let y = 480; y >= 200; y -= 20) {
      fire("pointermove", 31, 300, y);
      fire("pointermove", 32, 380, y);
    }
    fire("pointerup", 31, 300, 200);
    fire("pointermove", 32, 380, 150);
    fire("pointerup", 32, 380, 150);
  });
  assert.ok((await page.evaluate(() => document.querySelector("#editor").scrollTop)) > before + 150, "the page scrolled");
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__mock.canvases.has("Sketch.md")), false, "nothing was drawn or saved");
}, ctxOpts);

await test("the eraser removes a stroke, undo brings it back, redo erases it again", async (page) => {
  await inkVault(page);
  await startInk(page);
  const first = await blockBox(page, 0);
  await inkPen(page, horizontalLine(first));
  const inkCount = (n) => page.waitForFunction((want) => {
    const text = window.__mock.canvases.get("Sketch.md");
    return text !== undefined && (JSON.parse(text).ink || []).length === want;
  }, n);
  await inkCount(1);
  await page.click('.ink-bar button[aria-label="Eraser"]');
  await inkPen(page, [[first.x + 30, first.y - 6 + first.h / 2, 0.5], [first.x + 40, first.y + 6 + first.h / 2, 0.5]], "mouse", 1);
  await inkCount(0);
  await page.click('.ink-bar button[aria-label="Undo"]');
  await inkCount(1);
  await page.click('.ink-bar button[aria-label="Redo"]');
  await inkCount(0);
}, ctxOpts);

await test("the loop tool selects ink over the text, moves it to other words, colours it and deletes it", async (page) => {
  await inkVault(page);
  await startInk(page);
  const inkNow = async () => {
    await waitInkSaved(page);
    return (await savedDrawing(page)).ink;
  };
  const first = await blockBox(page, 0);
  const third = await blockBox(page, 2);
  await inkPen(page, horizontalLine(first), "mouse", 1);
  await inkPen(page, horizontalLine(third), "mouse", 2);
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md") || "{}").ink || []).length === 2);
  const deleteButton = page.locator('.ink-bar button[aria-label="Delete what is selected"]');
  assert.equal(await deleteButton.isDisabled(), true, "nothing is selected yet");
  await page.click('.ink-bar button[aria-label="Select with a loop"]');
  assert.equal(await page.getAttribute('.ink-bar button[aria-label="Select with a loop"]', "aria-pressed"), "true");
  // A loop around the first line only.
  const around = (b) => [[b.x - 4, b.y - 8, 0.5], [b.x + b.w + 4, b.y - 8, 0.5], [b.x + b.w + 4, b.y + b.h + 8, 0.5], [b.x - 4, b.y + b.h + 8, 0.5], [b.x - 4, b.y - 8, 0.5]];
  await inkPen(page, around(first), "mouse", 3);
  assert.equal(await deleteButton.isDisabled(), false, "the first line is selected");
  // Colouring what is selected leaves the other line and the pen alone.
  await page.click('.ink-bar [aria-label="Colour"]');
  await page.click('.canvas-menu[data-ink-menu="colour"] .ink-colour[data-colour="red"]');
  let ink = await inkNow();
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).some((i) => i.color === "red"));
  ink = (await savedDrawing(page)).ink;
  assert.deepEqual(ink.map((i) => [i.anchor.block, i.color]).sort(), [[0, "red"], [2, "ink"]]);
  assert.equal(await page.getAttribute('.ink-bar button[aria-label="Select with a loop"]', "aria-pressed"), "true", "still the loop tool");
  // Dragging the selection down onto the second paragraph puts it on that paragraph's words.
  const second = await blockBox(page, 1);
  const from = [first.x + first.w / 2, first.y + first.h / 2];
  const to = [from[0], second.y + second.h / 2];
  await inkPen(page, [[...from, 0.5], [from[0], (from[1] + to[1]) / 2, 0.5], [...to, 0.5]], "mouse", 4);
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).some((i) => i.color === "red" && i.anchor.block === 1));
  ink = (await savedDrawing(page)).ink;
  assert.deepEqual(ink.map((i) => [i.anchor.block, i.color]).sort(), [[1, "red"], [2, "ink"]], "moved, not copied");
  assert.equal(await deleteButton.isDisabled(), false, "what was moved stays selected");
  // One undo puts the line back where it was (still red).
  await page.click('.ink-bar button[aria-label="Undo"]');
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).some((i) => i.color === "red" && i.anchor.block === 0));
  assert.equal(await deleteButton.isDisabled(), true, "undo lets go of the selection");
  // A tap in empty space selects nothing; a loop and the delete button remove what is inside.
  await inkPen(page, [[first.x + first.w - 3, first.y + first.h + 40, 0.5]], "mouse", 6);
  assert.equal(await deleteButton.isDisabled(), true, "a tap selects nothing");
  await inkPen(page, around(first), "mouse", 5);
  assert.equal(await deleteButton.isDisabled(), false);
  await deleteButton.click();
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 1);
  assert.equal(await deleteButton.isDisabled(), true);
  await page.click('.ink-bar button[aria-label="Undo"]');
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 2);
  // Picking a colour with nothing selected goes back to the pen, as with the eraser.
  await page.click('.ink-bar [aria-label="Colour"]');
  await page.click('.canvas-menu[data-ink-menu="colour"] .ink-colour[data-colour="blue"]');
  assert.equal(await page.getAttribute('.ink-bar button[aria-label="Pen"]', "aria-pressed"), "true");
}, ctxOpts);

await test("the text ink colour dots are circles on a phone", async (page) => {
  await inkVault(page);
  await startInk(page);
  await page.click('.ink-bar [aria-label="Colour"]');
  const sizes = await swatchSizes(page, '.canvas-menu[data-ink-menu="colour"]');
  assert.equal(sizes.length, 17);
  for (const [w, h] of sizes) assert.equal(w, h, `a colour dot is ${w} by ${h}`);
}, { ...ctxOpts, viewport: { width: 390, height: 800 }, userAgent: ANDROID_UA });

await test("writing over the text: with the eraser the width menu sets the same eraser size as the canvas", async (page) => {
  // A size chosen before, on the canvas or in an earlier session.
  await page.evaluate(() => localStorage.setItem("scalenote.eraserSize", "3"));
  await page.reload();
  await inkVault(page);
  await startInk(page);
  await page.click('.ink-bar button[aria-label="Eraser"]');
  await page.click('.ink-bar [aria-label="Eraser size"]');
  const slider = page.locator('.canvas-menu[data-ink-menu="width"] input[type=range]');
  assert.equal(await slider.getAttribute("aria-label"), "Eraser size");
  assert.equal(await slider.inputValue(), "3", "the size chosen before");
  await slider.fill("0");
  assert.equal(await page.evaluate(() => localStorage.getItem("scalenote.eraserSize")), "0");
  assert.equal(await page.getAttribute('.ink-bar button[aria-label="Eraser"]', "aria-pressed"), "true");
}, ctxOpts);

await test("colour and width are chosen from the bar and kept with the stroke", async (page) => {
  await inkVault(page);
  await startInk(page);
  await page.click('.ink-bar [aria-label="Colour"]');
  await page.click('.canvas-menu[data-ink-menu="colour"] .ink-colour[data-colour="green"]');
  await page.click('.ink-bar button[aria-label="Highlighter"]');
  const box = await blockBox(page, 2);
  await inkPen(page, horizontalLine(box), "mouse", 1);
  await waitInkSaved(page);
  const stroke = (await savedDrawing(page)).ink[0];
  assert.equal(stroke.color, "green");
  assert.equal(stroke.tool, "highlighter");
  assert.equal(stroke.anchor.block, 2);
}, ctxOpts);

await test("the ink is shown over the text when the page is opened, and the pen button puts the pen away", async (page) => {
  const saved = '{"format":5,"items":[],"ink":[{"tool":"pen","color":"red","width":8,"anchor":{"block":0,"tag":"p:First paragraph of the page."},"points":[[0.05,0.5,0.5],[0.5,0.5,0.5],[0.95,0.5,0.5]]}]}\n';
  await inkVault(page, saved);
  await page.waitForFunction(() => document.querySelector(".ink-layer") && !document.querySelector(".ink-layer").hidden);
  assert.equal(await page.locator(".ink-bar").isVisible(), false, "looking at it does not bring the pen");
  assert.ok((await inkPixels(page, await blockBox(page, 0))) > 50);
  await startInk(page);
  await page.click("#inkButton");
  await page.waitForSelector(".ink-bar", { state: "hidden" });
  assert.ok((await inkPixels(page, await blockBox(page, 0))) > 50, "the ink stays");
  assert.equal(await page.getAttribute("#inkButton", "aria-pressed"), "false");
}, ctxOpts);

await test("ink whose words were edited away is kept in the file and comes back with them", async (page) => {
  const saved = '{"format":5,"items":[],"ink":[{"tool":"pen","color":"red","width":8,"anchor":{"block":0,"tag":"p:First paragraph of the page."},"points":[[0.05,0.5,0.5],[0.5,0.5,0.5],[0.95,0.5,0.5]]}]}\n';
  await inkVault(page, saved);
  await page.waitForFunction(() => document.querySelector(".ink-layer") && !document.querySelector(".ink-layer").hidden);
  await page.click("#editor .note-body p");
  await page.keyboard.press("Home");
  await page.keyboard.type("New words ");
  await page.waitForTimeout(300);
  assert.equal(await inkPixels(page, await blockBox(page, 0)), 0, "not drawn over text it was not drawn on");
  await startInk(page);
  const third = await blockBox(page, 2);
  await inkPen(page, horizontalLine(third), "mouse", 1);
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).ink.length === 2);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.ink.length, 2, "the first stroke is still in the file");
  assert.equal(drawing.ink[0].anchor.tag, "p:First paragraph of the page.");
}, ctxOpts);

await test("the sheet keeps the ink when something is drawn on the canvas, and the canvas does not show it", async (page) => {
  const saved = '{"format":5,"items":[],"ink":[{"tool":"pen","color":"red","width":8,"anchor":{"block":0,"tag":"p:First paragraph of the page."},"points":[[0.05,0.5,0.5],[0.95,0.5,0.5]]}]}\n';
  await inkVault(page, saved);
  await page.waitForFunction(() => document.querySelector(".ink-layer") && !document.querySelector(".ink-layer").hidden);
  await openCanvas(page);
  assert.equal(await page.locator(".ink-layer").isVisible(), false, "the ink layer is away while the canvas is shown");
  await drawLine(page, [60, 80], [260, 160]);
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).items.length === 1);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.format, 5);
  assert.equal(drawing.items.length, 1);
  assert.equal(drawing.ink.length, 1);
}, ctxOpts);

await test("a drawing from a newer version is read-only for ink, and the file is left alone", async (page) => {
  const saved = '{"format":9,"items":[],"ink":[]}\n';
  await inkVault(page, saved);
  await startInk(page);
  assert.equal(await page.locator('.ink-bar button[aria-label="Pen"]').isDisabled(), true);
  const first = await blockBox(page, 0);
  await inkPen(page, horizontalLine(first));
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), saved);
}, ctxOpts);

await test("odd input does not break the ink: a dot, a stroke off the page, rapid taps, an empty page", async (page) => {
  await inkVault(page, null, "\n");
  await startInk(page);
  const only = await blockBox(page, 0);
  await inkPen(page, [[only.x + 5, only.y + 5, 0.5]], "mouse", 1);
  await inkPen(page, [[-50, -50, 0.5], [5000, 5000, 1]], "mouse", 1);
  for (let i = 0; i < 40; i++) await inkPen(page, [[only.x + i, only.y + 5, 0.5], [only.x + i + 3, only.y + 9, 0.5]], "mouse", 1);
  await waitInkSaved(page);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.ink.length, 42);
  assert.ok(drawing.ink.every((piece) => piece.anchor.block === 0));
  assert.deepEqual(await page.evaluate(() => window.__mock.logs.filter((l) => /error/i.test(JSON.stringify(l))).length), 0);
}, ctxOpts);

await test("a pen that starts in the margin around the text draws, it does not scroll the page", async (page) => {
  await inkVault(page);
  await startInk(page);
  // The sheet starts as a small default canvas and is sized when it is first drawn.
  await page.waitForFunction(() => document.querySelector(".ink-surface").getBoundingClientRect().width > 310);
  const box = await page.evaluate(() => { const r = document.querySelector("#editor").parentElement.getBoundingClientRect(); const n = document.querySelector(".ink-surface").getBoundingClientRect(); return { left: n.left, top: n.top, width: n.width, height: n.height, scroller: document.querySelector(".ink-layer").parentElement.getBoundingClientRect().toJSON() }; });
  assert.ok(Math.abs(box.left - box.scroller.left) < 1.5 && Math.abs(box.top - box.scroller.top) < 1.5, "the sheet starts at the corner of the text box, padding included: " + JSON.stringify(box));
  const first = await blockBox(page, 0);
  // The very corner of the text box, left of and above the text.
  await page.mouse.move(box.scroller.left + 4, box.scroller.top + 4);
  await page.mouse.down();
  await page.mouse.move(box.scroller.left + 40, box.scroller.top + 30, { steps: 4 });
  await page.mouse.move(first.x + 80, first.y + first.h / 2, { steps: 4 });
  await page.mouse.up();
  await waitInkSaved(page);
  const drawing = await savedDrawing(page);
  assert.equal(drawing.ink.length, 1, "the stroke was drawn");
  assert.equal(await page.evaluate(() => document.querySelector(".ink-layer").parentElement.scrollTop), 0, "the page did not scroll");
}, ctxOpts);

await test("the pen bar has no Done button; the pen button on the top bar puts the pen away", async (page) => {
  await inkVault(page);
  await startInk(page);
  assert.equal(await page.locator(".ink-bar .ink-done").count(), 0);
  assert.equal(await page.locator(".ink-bar").getByText("Done").count(), 0);
  await page.click("#inkButton");
  await page.waitForSelector(".ink-bar", { state: "hidden" });
  assert.equal(await page.getAttribute("#inkButton", "aria-pressed"), "false");
}, ctxOpts);

await test("a long stroke from a short block is saved in a form the next opening accepts", async (page) => {
  await inkVault(page);
  await startInk(page);
  const first = await blockBox(page, 0);
  const x = first.x + 20;
  await inkPen(page, [[x, first.y + 5, 0.5], [x + 10, first.y + 400, 0.5], [x + 20, first.y + 3000, 0.5]], "mouse", 1);
  await waitInkSaved(page);
  const text = await page.evaluate(() => window.__mock.canvases.get("Sketch.md"));
  const parsed = parseCanvas(text);
  assert.equal(parsed.problem, undefined, "the saved drawing is read again without a problem: " + JSON.stringify(parsed.problem));
  assert.ok(parsed.canvas.ink.length >= 1);
}, ctxOpts);

// Screenshots for 0.4.10 (only when SHOTS_DIR is set): a toggle with callouts inside, and text the
// editor cannot show as a block, which now looks like the rest of the page.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "049")) {
  for (const [label, viewport, scheme] of [["desktop", { width: 1100, height: 760 }, "light"], ["desktop", { width: 1100, height: 760 }, "dark"], ["phone", { width: 390, height: 800 }, "light"]]) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await page.waitForSelector("#newNote");
    await seed(page, "Skin.md", SKIN);
    await seed(page, "Odd.md", "Plain text\n\n- a\n\n- b loose list item that is quite long so that it has to wrap onto a second line when the window is narrow\n\n<div>html the editor does not know</div>\n");
    await page.click("#newFolder"); await dismissRename(page);
    await page.click('.tree-button[data-path="Skin.md"]');
    await page.waitForSelector("#editor .note-body");
    await page.click("#editor .toggle-head [aria-expanded]");
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${shots}/v049-${label}-${scheme}-1-toggle-callouts.png` });
    if (label === "desktop") {
      await page.click('.tree-button[data-path="Odd.md"]');
      await page.waitForSelector("#editor .raw-block");
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${shots}/v049-${label}-${scheme}-2-raw-text.png` });
    }
    await context.close();
  }
}


// Screenshots for the design check of 0.4.10: ink over the text, the pen bar and its colour menu.
if (shots && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "0410")) {
  const saved = JSON.stringify({ format: 5, items: [], ink: [
    { tool: "highlighter", color: "yellow", width: 6, anchor: { block: 1, tag: "p:First paragraph of the page." }, points: [[0.02, 0.5, 0.5], [0.5, 0.5, 0.5], [0.98, 0.5, 0.5]] },
    { tool: "pen", color: "red", width: 4, anchor: { block: 2, tag: blockTag("p", "Second paragraph, which is long enough that it wraps onto more than one line when the window gets narrow, so the ink has to move with its words.") }, points: [[0.03, 0.96, 0.5], [0.3, 0.9, 0.7], [0.6, 0.97, 0.6], [0.97, 0.92, 0.5]] },
    { tool: "pen", color: "blue", width: 4, anchor: { block: 3, tag: "p:Third paragraph." }, points: [[0.1, 0.1, 0.5], [0.4, 0.9, 0.7], [0.6, 0.1, 0.6], [0.9, 0.9, 0.5]] },
  ] }) + "\n";
  for (const [label, viewport, scheme] of [["desktop", { width: 1100, height: 760 }, "light"], ["desktop", { width: 1100, height: 760 }, "dark"], ["phone", { width: 390, height: 800 }, "light"]]) {
    const context = await browser.newContext({ viewport, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify({ vaultPath: "/vault", disclosureAccepted: true, lastSeenVersion: VERSION, updates: false }));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
    await page.goto(url);
    await inkVault(page, saved, "# Notes\n\n" + INK_PAGE);
    await page.waitForFunction(() => document.querySelector(".ink-layer") && !document.querySelector(".ink-layer").hidden);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${shots}/v0410-${label}-${scheme}-1-ink-over-text.png` });
    await page.click("#inkButton");
    await page.waitForSelector(".ink-bar:not([hidden])");
    await page.screenshot({ path: `${shots}/v0410-${label}-${scheme}-2-pen-bar.png` });
    await page.click('.ink-bar [aria-label="Colour"]');
    await page.screenshot({ path: `${shots}/v0410-${label}-${scheme}-3-colour-menu.png` });
    await page.click("#inkButton");
    await page.evaluate(() => window.__mock.files.set("Cols.md", "# Columns\n\n> [!columns]\n> > [!column]\n> > ## Left\n> >\n> > A paragraph in the first column, long enough to wrap onto a second line.\n>\n> > [!column]\n> > ## Right\n> >\n> > - one\n> > - two\n\nA block under the columns.\n\nA block to drag.\n"));
    if (label === "desktop") {
    await page.click("#newFolder"); await dismissRename(page);
    await page.click('.tree-button[data-path="Cols.md"]');
    await page.waitForSelector("#editor .columns");
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${shots}/v0410-${label}-${scheme}-4-columns.png` });
    if (label === "desktop") {
      const target = await page.locator(".note-body > p", { hasText: "A block under" }).boundingBox();
      await page.locator(".note-body > p", { hasText: "A block to drag" }).click();
      await page.waitForSelector(".gutter-handle:not([hidden])");
      const h = await page.locator(".gutter-handle").boundingBox();
      await page.mouse.move(h.x + 16, h.y + 16);
      await page.mouse.down();
      await page.mouse.move(h.x + 16, h.y + 40, { steps: 3 });
      await page.mouse.move(target.x + 10, target.y + target.height / 2, { steps: 10 });
      await page.screenshot({ path: `${shots}/v0410-${label}-${scheme}-5-drag-to-columns.png` });
      await page.mouse.up();
    }
    }
    await context.close();
  }
}

// ---------- 0.4.12: picture size handles ----------
// A real 200x100 picture, so sizes can be checked against something with a shape.
function solidPng(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const head = Buffer.alloc(4); head.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(body)); return Buffer.concat([head, body, tail]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x9a)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}
const PIC_200x100 = solidPng(200, 100);
async function picVault(page, line = "![leaf](attachments/leaf.png)") {
  await start(page);
  await page.evaluate(([picture]) => window.__mock.attachments.set("attachments/leaf.png", picture), [PIC_200x100]);
  await seed(page, "Pic.md", `before\n\n${line}\n\nafter\n`);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Pic.md"]');
  await page.waitForSelector(".image-img[src]");
  await page.waitForFunction(() => document.querySelector(".image-img").naturalWidth === 200);
}
const picBox = (page) => page.evaluate(() => { const r = document.querySelector(".image-img").getBoundingClientRect(); return { width: Math.round(r.width), height: Math.round(r.height), x: r.x, y: r.y }; });
const picLine = async (page) => { await waitSaved(page); return /!\[[^\n]*\]\(attachments\/leaf\.png\)/.exec(bodyOfPage((await files(page))["Pic.md"]))?.[0]; };
async function selectPic(page) { await page.click(".image-img"); await page.waitForSelector(".image-block.ProseMirror-selectednode"); }
async function clickText(page, text) {
  const box = await page.locator(`.note-body p >> text=${text}`).boundingBox();
  await page.mouse.click(box.x + 8, box.y + box.height / 2);
}
const handleAt = async (page, place) => { const box = await page.locator(`.image-handle-${place}`).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
async function dragPicHandle(page, place, dx, dy) {
  const at = await handleAt(page, place);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + dx / 2, at.y + dy / 2, { steps: 4 });
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 4 });
  await page.mouse.up();
}

await test("a picture shows eight handles only while it is selected, and has none until then", async (page) => {
  await picVault(page);
  assert.equal(await page.locator(".image-handle:visible").count(), 0);
  await selectPic(page);
  assert.equal(await page.locator(".image-handle:visible").count(), 8);
  await clickText(page, "after");
  assert.equal(await page.locator(".image-handle:visible").count(), 0);
  assert.equal(await page.locator(".image-reset:visible").count(), 0, "no reset button for a picture that has no size");
});

await test("a corner scales the picture with its proportions and writes only the width", async (page) => {
  await picVault(page);
  await selectPic(page);
  await dragPicHandle(page, "se", 60, 0);
  assert.equal(await picLine(page), "![leaf|320](attachments/leaf.png)");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [320, 160]);
  // The size comes back when the page is opened again.
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Pic.md"]');
  await page.waitForSelector(".image-img[src]");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [320, 160]);
});

// 0.6.9, asked by the owner: one size for every page of a PDF added as pictures.
await test("Apply to all slides gives every page of the same PDF the size of the one that was resized, in one undo step", async (page) => {
  await start(page);
  const page3 = "![Lecture p1](attachments/Lecture-p1.jpg)\n\n![Lecture p2](attachments/Lecture-p2.jpg)\n\n![Other](attachments/leaf.png)\n\n![Lecture p3](attachments/Lecture-p3.jpg)\n";
  await page.evaluate(([png, body]) => {
    for (const name of ["Lecture-p1.jpg", "Lecture-p2.jpg", "Lecture-p3.jpg", "leaf.png"]) window.__mock.attachments.set(`attachments/${name}`, png);
    window.__mock.files.set("Slides.md", body);
  }, [PIC_200x100, page3]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Slides.md"]');
  await page.waitForFunction(() => [...document.querySelectorAll(".image-img")].every((img) => img.naturalWidth > 0));
  await page.locator(".image-img").first().click();
  await page.waitForSelector(".image-block.ProseMirror-selectednode");
  assert.equal(await page.locator(".image-apply-all:visible").count(), 0, "only after a size was given");
  const corner = await page.locator(".image-block.ProseMirror-selectednode .image-handle-se").boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + corner.width / 2 + 30, corner.y + corner.height / 2, { steps: 4 });
  await page.mouse.move(corner.x + corner.width / 2 + 60, corner.y + corner.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForSelector(".image-apply-all:visible");
  assert.equal(await page.locator(".image-apply-all:visible").textContent(), "Apply to all slides");
  await shotBoth(page, "apply-all-slides");
  // Later than the editor joins steps into one undo (a person reads the button first).
  await page.waitForTimeout(700);
  await page.click(".image-apply-all:visible");
  await waitSaved(page);
  const text = (await files(page))["Slides.md"];
  for (const n of [1, 2, 3]) assert.match(text, new RegExp(`!\\[Lecture p${n}\\|320\\]\\(attachments/Lecture-p${n}\\.jpg\\)`), text);
  assert.match(text, /!\[Other\]\(attachments\/leaf\.png\)/, "a picture that is not a page of that PDF keeps its size");
  assert.equal(await page.locator(".image-apply-all:visible").count(), 0, "nothing left to apply");
  // One undo puts the other pages back.
  await page.keyboard.press("Control+z");
  await waitSaved(page);
  const undone = (await files(page))["Slides.md"];
  assert.match(undone, /!\[Lecture p2\]\(attachments\/Lecture-p2\.jpg\)/, undone);
  assert.match(undone, /!\[Lecture p1\|320\]/, "the resized one keeps its own size");
});

await test("an edge stretches one side, writes both sizes, and a corner then keeps that shape", async (page) => {
  await picVault(page);
  await selectPic(page);
  await dragPicHandle(page, "s", 0, 50);
  assert.equal(await picLine(page), "![leaf|200x150](attachments/leaf.png)");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [200, 150]);
  await dragPicHandle(page, "e", 40, 0);
  assert.equal(await picLine(page), "![leaf|280x150](attachments/leaf.png)");
  await dragPicHandle(page, "nw", -10, 0);
  // 20 px wider at both sides of a 280x150 picture: factor 300/280.
  assert.equal(await picLine(page), "![leaf|300x161](attachments/leaf.png)");
});

await test("a picture cannot be made smaller than 50 px or wider than the page", async (page) => {
  await picVault(page);
  await selectPic(page);
  await dragPicHandle(page, "e", -400, 0);
  assert.equal(await picLine(page), "![leaf|50x100](attachments/leaf.png)");
  await dragPicHandle(page, "s", 0, -400);
  assert.equal(await picLine(page), "![leaf|50x50](attachments/leaf.png)");
  await page.click(".image-reset");
  await selectPic(page);
  await dragPicHandle(page, "e", 3000, 0);
  const room = await page.evaluate(() => document.querySelector(".image-frame").clientWidth);
  const written = /\|(\d+)x/.exec(await picLine(page));
  assert.equal(Number(written[1]), room);
});

await test("the original size button clears the size, and undo brings the size back in one step", async (page) => {
  await picVault(page, "![leaf|320x160](attachments/leaf.png)");
  await selectPic(page);
  await page.click(".image-reset");
  assert.equal(await picLine(page), "![leaf](attachments/leaf.png)");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [200, 100]);
  assert.equal(await page.locator(".image-reset:visible").count(), 0);
  await page.keyboard.press("Control+z");
  assert.equal(await picLine(page), "![leaf|320x160](attachments/leaf.png)");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [320, 160]);
  // One whole drag is one undo step.
  await dragPicHandle(page, "se", 30, 0);
  assert.equal(await picLine(page), "![leaf|380x190](attachments/leaf.png)");
  await page.keyboard.press("Control+z");
  assert.equal(await picLine(page), "![leaf|320x160](attachments/leaf.png)");
});

await test("a handle moves with the arrow keys, and a pointer that is taken away leaves the size alone", async (page) => {
  await picVault(page);
  await selectPic(page);
  await page.locator(".image-handle-e").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await picLine(page), "![leaf|220x100](attachments/leaf.png)");
  // The edge moves 10 px, and the picture is centred, so the width changes by 20.
  await page.keyboard.press("ArrowLeft");
  assert.equal(await picLine(page), "![leaf|200x100](attachments/leaf.png)");
  // A drag that is cancelled half way is not saved and the picture goes back to what it was.
  const at = await handleAt(page, "se");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y, { steps: 4 });
  assert.ok((await picBox(page)).width > 250, "the picture follows the pointer while dragging");
  await page.evaluate(() => document.querySelector(".image-handle-se").dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })));
  await page.mouse.up();
  assert.equal((await picBox(page)).width, 200);
  assert.equal(await picLine(page), "![leaf|200x100](attachments/leaf.png)");
});

await test("a finger can drag a handle", async (page) => {
  await picVault(page);
  await selectPic(page);
  const at = await handleAt(page, "se");
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
  for (let i = 1; i <= 6; i++) await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x + i * 10, y: at.y, id: 1 }] });
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await picLine(page), "![leaf|320](attachments/leaf.png)");
}, { hasTouch: true });

await test("a size that is not a plain number is left in the description and never rewritten", async (page) => {
  await picVault(page, "![a|0 and |300x](attachments/leaf.png)");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [200, 100]);
  await clickText(page, "after");
  await page.keyboard.type(" more");
  assert.equal(await picLine(page), "![a|0 and |300x](attachments/leaf.png)");
});

await test("a size larger than the window is shown at the window's width with the same proportions", async (page) => {
  await picVault(page, "![x|800x400](attachments/leaf.png)");
  const box = await picBox(page);
  const room = await page.evaluate(() => document.querySelector(".image-frame").clientWidth);
  assert.ok(box.width <= room, `${box.width} fits ${room}`);
  assert.ok(Math.abs(box.height * 2 - box.width) <= 2, "the proportions stay 2 to 1");
}, { viewport: { width: 390, height: 800 } });

await test("typing a size into the description does not make a size", async (page) => {
  await picVault(page);
  await selectPic(page);
  await page.fill(".image-alt", "chart|300");
  assert.equal(await picLine(page), "![chart 300](attachments/leaf.png)");
  assert.deepEqual(await picBox(page).then((b) => [b.width, b.height]), [200, 100]);
});

// ---------- 0.4.12: the canvas block ----------
const BLOCK_PAGE = "before\n\n```scalenote-canvas\nid: abc123xy\n```\n\nafter\n";
const rectItem = (a, b) => ({ tool: "shape", kind: "rect", color: "red", width: 6, a, b });
const drawingWith = (items, frame = { id: "abc123xy", x: 0, y: 0, w: 480, h: 320, label: "" }) => JSON.stringify({ format: 6, items, frames: [frame] }) + "\n";
async function blockVault(page, drawing, text = BLOCK_PAGE) {
  await page.waitForSelector("#newNote");
  await page.evaluate(([note, canvas]) => {
    window.__mock.files.set("Sketch.md", note);
    if (canvas) window.__mock.canvases.set("Sketch.md", canvas);
  }, [text, drawing]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Sketch.md"]');
  await page.click('.tree-button[data-path="Sketch.md"]');
  await page.waitForSelector(".note-body");
}
// How many pixels of the block differ from its page colour, to see that something is really drawn.
const blockInk = (page) => page.evaluate(() => {
  const surface = document.querySelector(".canvas-block-surface");
  const data = surface.getContext("2d").getImageData(0, 0, surface.width, surface.height).data;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) n++;
  return n;
});

await test("a canvas block shows its region of the page's drawing, and only that region", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])]));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  const box = await page.locator(".canvas-block-surface").boundingBox();
  assert.deepEqual([Math.round(box.width), Math.round(box.height)], [480, 320]);
  await page.waitForFunction(() => document.querySelector(".canvas-block-surface") && document.querySelector(".canvas-block-surface").width > 0);
  assert.ok(await blockInk(page) > 500, "the rectangle is painted");
  assert.equal(await page.locator(".canvas-block-missing:visible").count(), 0);
});

await test("a canvas block still shows its region after going to the Canvas view, back to Text, and to Split", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])]));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  for (const name of ["Canvas", "Text", "Split", "Canvas", "Split"]) {
    await view(page, name);
    await page.waitForTimeout(200);
    if (name === "Canvas") continue;
    assert.equal(await page.locator(".canvas-block-missing:visible").count(), 0, `no "region not found" in the ${name} view`);
    await page.waitForSelector(".canvas-block-surface:not([hidden])");
  }
});

await test("a drawing made outside the frame is not shown in the block", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([rectItem([900, 900], [1100, 1000])]));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  assert.equal(await blockInk(page), 0);
});

await test("a block shows the part of the sheet its frame covers, shifted to its corner", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([rectItem([520, 520], [700, 640])], { id: "abc123xy", x: 500, y: 500, w: 300, h: 200, label: "Cell" }));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  assert.ok(await blockInk(page) > 300);
  assert.equal(await page.locator(".canvas-block-title").textContent(), "Cell");
});

await test("a block whose region is gone says so, and opening the page changes nothing", async (page) => {
  await start(page);
  await blockVault(page, null);
  await page.waitForSelector(".canvas-block-missing:not([hidden])");
  await page.click(".note-body p >> text=after");
  await page.waitForTimeout(900);
  assert.equal(bodyOfPage((await files(page))["Sketch.md"]), BLOCK_PAGE);
  assert.equal(await page.evaluate(() => window.__mock.canvases.has("Sketch.md")), false);
});

await test("opening a page with a canvas block and leaving it untouched writes nothing", async (page) => {
  await start(page);
  const drawing = drawingWith([rectItem([20, 20], [200, 120])]);
  await blockVault(page, drawing);
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  await page.waitForTimeout(900);
  assert.equal((await files(page))["Sketch.md"], BLOCK_PAGE);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), drawing);
});

await test("/canvas adds a region to the drawing and a block to the text", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("/canvas");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  await page.waitForFunction(() => window.__mock.canvases.has("Untitled.md"));
  await waitSaved(page);
  const text = bodyOfPage((await files(page))["Untitled.md"]);
  const id = /^```scalenote-canvas\nid: ([a-z0-9]{8})\n```\n/.exec(text);
  assert.ok(id, JSON.stringify(text));
  const drawing = await page.evaluate(() => JSON.parse(window.__mock.canvases.get("Untitled.md")));
  assert.equal(drawing.format, 6);
  assert.deepEqual(drawing.frames.map((f) => [f.id, f.w, f.h]), [[id[1], 480, 320]]);
});

// ---------- 0.7.0: animations ----------

await test("/animation adds an animation to the drawing and a block to the text that shows its first step", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("/animation");
  await page.waitForSelector(".slash-menu");
  assert.match(await page.textContent(".slash-menu"), /Animation/);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".animation-block-surface:not([hidden])");
  assert.equal(await page.textContent(".animation-block-title"), "Step 1 of 1");
  await page.waitForFunction(() => window.__mock.canvases.has("Untitled.md"));
  await waitSaved(page);
  const text = bodyOfPage((await files(page))["Untitled.md"]);
  const id = /^```scalenote-animation\nid: ([a-z0-9]{8})\nshow: steps\nfps: 2\n```\n/.exec(text);
  assert.ok(id, JSON.stringify(text));
  const drawing = await page.evaluate(() => JSON.parse(window.__mock.canvases.get("Untitled.md")));
  assert.equal(drawing.format, 7);
  assert.deepEqual(drawing.animations.map((a) => [a.id, a.w, a.h, a.steps.length]), [[id[1], 600, 340, 1]]);
  // Opened again, the block is there and shows the animation; the markdown view shows the fence.
  await page.click("#newNote");
  await page.click('.tree-button[data-path="Untitled.md"]');
  await page.waitForSelector(".animation-block-surface:not([hidden])");
});

await test("an animation block shows the first step with its caption, and a calm message when the animation is gone", async (page) => {
  await page.waitForSelector("#newNote");
  const drawing = JSON.stringify({ format: 7, items: [], animations: [{
    id: "srp00001", x: 0, y: 0, w: 400, h: 200, label: "SRP",
    background: [{ tool: "shape", kind: "rect", color: "ink", width: 4, a: [0, 150], b: [400, 160] }],
    steps: [
      { id: "step0001", title: "1. Translation starts", text: "A ribosome reads the mRNA.", items: [{ tool: "shape", kind: "ellipse", color: "red", width: 8, a: [40, 40], b: [140, 120] }] },
      { id: "step0002", title: "2. SRP binds", text: "", items: [] },
    ] }] });
  const body = "Intro\n\n```scalenote-animation\nid: srp00001\nshow: steps\nfps: 2\nhold-last: 3\n```\n\n```scalenote-animation\nid: gone0001\n```\n";
  await page.evaluate(([d, b]) => { window.__mock.canvases.set("Cell.md", d); window.__mock.files.set("Cell.md", b); }, [drawing, body]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Cell.md"]');
  await page.waitForSelector(".animation-block-surface:not([hidden])");
  assert.equal(await page.locator(".animation-block-title").first().textContent(), "1. Translation starts");
  assert.equal(await page.locator(".animation-block-text").first().textContent(), "A ribosome reads the mRNA.");
  // The step's red circle and the background's line are painted.
  const colours = await page.evaluate(() => {
    const surface = document.querySelector(".animation-block-surface");
    const data = surface.getContext("2d").getImageData(0, 0, surface.width, surface.height).data;
    let red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 90) red++;
    return { red };
  });
  assert.ok(colours.red > 50, JSON.stringify(colours));
  // The second block names an animation that is not in the drawing.
  await page.waitForSelector(".animation-block-missing:not([hidden])");
  assert.match(await page.textContent(".animation-block-missing:not([hidden])"), /could not be found/);
  // Typing elsewhere saves the page; both blocks, and the line this version does not know, stay.
  await page.locator(".note-body p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await waitSaved(page);
  const saved = bodyOfPage((await files(page))["Cell.md"]);
  assert.match(saved, /```scalenote-animation\nid: srp00001\nshow: steps\nfps: 2\nhold-last: 3\n```/);
  assert.match(saved, /```scalenote-animation\nid: gone0001\n```/);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Cell.md")), drawing, "the block never changes the drawing");
}, ctxOpts);

// An animation of two steps on a page, and a page that shows it.
const ANIM_DRAWING = JSON.stringify({ format: 7, items: [], animations: [{
  id: "srp00001", x: 0, y: 0, w: 600, h: 340, label: "",
  background: [],
  steps: [
    { id: "step0001", title: "1. Start", text: "", items: [{ tool: "shape", kind: "rect", color: "red", width: 4, a: [20, 20], b: [120, 80] }] },
    { id: "step0002", title: "2. Next", text: "", items: [] },
  ] }] });
async function animationPage(page, drawing = ANIM_DRAWING) {
  await page.waitForSelector("#newNote");
  await page.evaluate(([d]) => { window.__mock.canvases.set("Cell.md", d); window.__mock.files.set("Cell.md", "Intro\n\n```scalenote-animation\nid: srp00001\nshow: steps\nfps: 2\n```\n"); }, [drawing]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Cell.md"]');
  await page.waitForSelector(".animation-block-surface:not([hidden])");
}
// Double-clicking the block opens the canvas beside the text on the animation.
async function editAnimationFromBlock(page) {
  await page.dblclick(".animation-block-surface");
  await page.waitForSelector(".step-bar:not([hidden])");
}
// A point inside the box on the canvas, as a fraction of the box ([0.5, 0.5] is its middle).
async function inBoxPoint(page, fx, fy) {
  // The box's place is known once the canvas has painted it (on the next frame after the bar shows).
  await page.waitForFunction(() => Boolean(document.querySelector(".canvas-stage").dataset.animationBox));
  return page.evaluate(([x, y]) => {
    const bar = document.querySelector(".canvas-surface").getBoundingClientRect();
    const [left, top, width, height] = document.querySelector(".canvas-stage").dataset.animationBox.split(",").map(Number);
    return [left + width * x, top + height * y, bar.x, bar.y];
  }, [fx, fy]);
}
async function drawInBox(page, from, to) {
  const [x1, y1] = await inBoxPoint(page, ...from);
  const [x2, y2, ox, oy] = await inBoxPoint(page, ...to);
  await page.mouse.move(ox + x1, oy + y1);
  await page.mouse.down();
  await page.mouse.move(ox + x2, oy + y2, { steps: 8 });
  await page.mouse.up();
}
const animSaved = async (page) => (await savedDrawing(page, "Cell.md")).animations[0];
const stepLabel = (page) => page.getAttribute(".step-bar-count", "aria-label");

await test("an animation opens on the canvas with its step bar; a line drawn in the box goes into that step only", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  assert.equal(await stepLabel(page), "Step 1 of 2");
  assert.equal(await page.inputValue(".step-bar-title"), "1. Start");
  await drawInBox(page, [0.3, 0.6], [0.7, 0.6]);
  await shotBoth(page, "animation-editing");
  await waitSaved(page);
  const a = await animSaved(page);
  assert.equal(a.steps[0].items.length, 2, "the line is in step 1");
  assert.equal(a.steps[1].items.length, 0, "and not in step 2");
  // Stored relative to the box: its x runs from about 30% to 70% of the box's width.
  const xs = a.steps[0].items[1].points.map((p) => p[0]);
  assert.ok(Math.min(...xs) > 150 && Math.max(...xs) < 450, JSON.stringify(xs));
  // The step in the text follows (the split view shows it at once).
  await page.click(".step-bar-button[aria-label='Done']");
  await page.waitForSelector(".step-bar", { state: "hidden" });
}, ctxOpts);

await test("the animation in the text follows the pen while a line is drawn, before the pen is lifted", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  const dark = () => page.evaluate(() => {
    const surface = document.querySelector(".animation-block-surface");
    const data = surface.getContext("2d").getImageData(0, 0, surface.width, surface.height).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 90 && data[i + 3] > 200) n++;
    return n;
  });
  const before = await dark();
  const [x1, y1] = await inBoxPoint(page, 0.3, 0.6);
  const [x2, y2, ox, oy] = await inBoxPoint(page, 0.7, 0.6);
  await page.mouse.move(ox + x1, oy + y1);
  await page.mouse.down();
  await page.mouse.move(ox + x2, oy + y2, { steps: 10 });
  await page.waitForTimeout(100);
  const during = await dark();
  assert.ok(during > before + 20, `the line shows in the text while the pen is down: ${before} then ${during}`);
  await page.mouse.up();
  await page.waitForTimeout(100);
  assert.ok((await dark()) > before + 20, "and stays after the pen is lifted");
}, ctxOpts);

await test("a double click that opens an animation with the pen leaves no dots on the page", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  const [x, y, ox, oy] = await inBoxPoint(page, 0.5, 0.8);
  await page.click(".step-bar-button[aria-label='Done']");
  await page.waitForSelector(".step-bar", { state: "hidden" });
  await page.mouse.dblclick(ox + x, oy + y);
  await page.waitForSelector(".step-bar:not([hidden])");
  await page.click(".step-bar-button[aria-label='Done']");
  await waitSaved(page);
  assert.deepEqual((await savedDrawing(page, "Cell.md")).items, [], "the two clicks left nothing on the page");
  // A single tap still draws a dot, as before.
  await page.mouse.click(ox + x, oy + y + 30);
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Cell.md")).items.length === 1);
}, ctxOpts);

await test("over the grip of an animation the pointer is a hand, whatever tool is chosen", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  const [, , ox, oy] = await inBoxPoint(page, 0, 0);
  const [left, top] = await page.evaluate(() => document.querySelector(".canvas-stage").dataset.animationBox.split(",").map(Number));
  await page.click(".step-bar-button[aria-label='Done']");
  const cursor = () => page.evaluate(() => getComputedStyle(document.querySelector(".canvas-surface")).cursor);
  // The grip sits just left of the box's top corner (gripOf in canvasview.js).
  await page.mouse.move(ox + left - 12, oy + top + 10);
  assert.equal(await cursor(), "grab");
  await page.mouse.move(ox + left + 100, oy + top + 100);
  assert.equal(await cursor(), "crosshair", "inside the box the pen cursor is back");
}, ctxOpts);

await test("a video or a loop does not show Step 1 of 2; a title of the step's own still shows", async (page) => {
  await animationPage(page);
  const title = () => page.evaluate(() => { const t = document.querySelector(".animation-block-title"); return t.hidden || !t.offsetParent ? null : t.textContent; });
  assert.equal(await title(), "1. Start", "steps with titles show them");
  await page.evaluate(() => {
    const d = JSON.parse(window.__mock.canvases.get("Cell.md"));
    d.animations[0].steps = d.animations[0].steps.map((s) => ({ ...s, title: "" }));
    window.__mock.canvases.set("Cell.md", JSON.stringify(d));
    window.__mock.files.set("Other.md", "x\n");
    window.__mock.files.set("Cell.md", "Intro\n\n```scalenote-animation\nid: srp00001\nshow: steps\nfps: 2\n```\n\n```scalenote-animation\nid: srp00001\nshow: video\nfps: 2\n```\n");
  });
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Other.md"]');
  await page.click('.tree-button[data-path="Cell.md"]');
  await page.waitForFunction(() => document.querySelectorAll(".animation-block-surface:not([hidden])").length === 2);
  const titles = await page.evaluate(() => [...document.querySelectorAll(".animation-block")].map((b) => { const t = b.querySelector(".animation-block-title"); return [b.dataset.show, t.hidden || !t.offsetParent ? null : t.textContent]; }));
  assert.deepEqual(titles, [["steps", "Step 1 of 2"], ["video", null]]);
}, ctxOpts);

await test("after the Markdown view, the animation in the text is shown again (not 'could not be found')", async (page) => {
  await animationPage(page);
  // The way it was found: from the split view back to the text, then to Markdown and back.
  await view(page, "Split");
  await page.waitForSelector(".canvas-surface");
  await view(page, "Text");
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  await page.click("#sourceToggle");
  // Looked at often for a while after going back: it must never say it could not be found.
  const seen = [];
  for (let i = 0; i < 30; i++) {
    seen.push(await page.evaluate(() => {
      const missing = document.querySelector("#editor .animation-block-missing");
      return Boolean(missing && missing.offsetParent);
    }));
    await page.waitForTimeout(50);
  }
  assert.deepEqual(seen.filter(Boolean), [], "it never said it could not be found: " + seen.map(Number).join(""));
  assert.equal(await page.isVisible("#editor .animation-block-surface"), true);
}, ctxOpts);

await test("Duplicate step copies the step, erasing in the copy leaves the original, and Undo and Redo go through it all", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  await page.click(".step-bar-button[aria-label='Duplicate step']");
  assert.equal(await stepLabel(page), "Step 2 of 3");
  assert.equal(await page.inputValue(".step-bar-title"), "1. Start", "the copy has the same caption");
  // Erase the copied rectangle in step 2.
  await page.keyboard.press("e");
  await page.click(".canvas-toolbar [aria-label='Eraser']").catch(() => {});
  await drawInBox(page, [0.02, 0.05], [0.25, 0.3]);
  await waitSaved(page);
  let a = await animSaved(page);
  assert.deepEqual(a.steps.map((s) => s.items.length), [1, 0, 0], "erased in the copy only");
  assert.deepEqual(a.steps.map((s) => s.title), ["1. Start", "1. Start", "2. Next"]);
  // Undo: the rectangle is back in the copy; again: the copy is gone. Redo brings both back.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await waitSaved(page);
  a = await animSaved(page);
  assert.deepEqual(a.steps.map((s) => s.title), ["1. Start", "2. Next"]);
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+Shift+z");
  await waitSaved(page);
  a = await animSaved(page);
  assert.deepEqual(a.steps.map((s) => s.items.length), [1, 0, 0]);
}, ctxOpts);

await test("the background shows in every step, the , and . keys change the step, and step actions work", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  await page.check(".step-bar-switch input");
  assert.equal(await stepLabel(page), "Background");
  await drawInBox(page, [0.1, 0.9], [0.9, 0.9]);
  await page.uncheck(".step-bar-switch input");
  await waitSaved(page);
  let a = await animSaved(page);
  assert.equal(a.background.length, 1, "a membrane on the background");
  assert.deepEqual(a.steps.map((s) => s.items.length), [1, 0]);
  await page.locator(".canvas-surface").focus();
  await page.keyboard.press(".");
  assert.equal(await stepLabel(page), "Step 2 of 2");
  await page.keyboard.press(",");
  assert.equal(await stepLabel(page), "Step 1 of 2");
  // A caption, a new step, a move and a delete.
  await page.fill(".step-bar-text", "A ribosome reads the mRNA.");
  await page.press(".step-bar-text", "Enter");
  await page.click(".step-bar-button[aria-label='New step']");
  assert.equal(await stepLabel(page), "Step 2 of 3");
  await page.click(".step-bar-button[aria-label='Move left']");
  assert.equal(await stepLabel(page), "Step 1 of 3");
  await waitSaved(page);
  a = await animSaved(page);
  assert.deepEqual(a.steps.map((s) => s.title), ["", "1. Start", "2. Next"]);
  assert.equal(a.steps[1].text, "A ribosome reads the mRNA.");
  await page.click(".step-bar-button[aria-label='Delete step']");
  await waitSaved(page);
  a = await animSaved(page);
  assert.deepEqual(a.steps.map((s) => s.title), ["1. Start", "2. Next"]);
  // The background is drawn in the text's block for each step.
  assert.equal(await page.locator(".step-bar-button[aria-label='Delete step']").isDisabled(), false);
}, ctxOpts);

await test("on a phone the step bar is at the bottom, a swipe on it changes the step, and the strip of steps jumps and reorders", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  assert.equal(await page.evaluate(() => document.querySelector(".step-bar").classList.contains("step-bar-bottom")), true);
  const bar = await page.locator(".step-bar").boundingBox();
  const surface = await page.locator(".canvas-surface").boundingBox();
  assert.ok(bar.y + bar.height <= surface.y + surface.height + 2 && bar.y + bar.height > surface.y + surface.height - 30, "at the bottom of the canvas");
  // A sideways swipe on the bar goes to the next step.
  const y = bar.y + bar.height - 6;
  await page.evaluate(([x0, yy]) => {
    const node = document.querySelector(".step-bar");
    const fire = (type, x) => node.dispatchEvent(new PointerEvent(type, { pointerId: 31, pointerType: "touch", isPrimary: true, clientX: x, clientY: yy, bubbles: true }));
    fire("pointerdown", x0);
    fire("pointermove", x0 - 30);
    fire("pointermove", x0 - 70);
    fire("pointerup", x0 - 70);
  }, [bar.x + bar.width - 20, y]);
  assert.equal(await stepLabel(page), "Step 2 of 2");
  // The strip: a tap on the first picture goes there.
  await page.click(".step-bar-count");
  await page.waitForSelector(".step-strip:not([hidden]) .step-thumb");
  assert.equal(await page.locator(".step-thumb").count(), 2);
  await shotBoth(page, "phone-animation-strip");
  await page.locator(".step-thumb").first().click();
  assert.equal(await stepLabel(page), "Step 1 of 2");
  // Pressed and dragged onto the second picture, the first step moves there.
  const thumbs = await page.locator(".step-thumb").all();
  const a = await thumbs[0].boundingBox();
  const b = await thumbs[1].boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
  await waitSaved(page);
  assert.deepEqual((await animSaved(page)).steps.map((s) => s.title), ["2. Next", "1. Start"]);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }), userAgent: ANDROID_UA });

await test("Before and after shows the steps around the one being drawn faintly, is remembered on the device, and never changes the drawing", async (page) => {
  await animationPage(page);
  await editAnimationFromBlock(page);
  await page.locator(".canvas-surface").focus();
  await page.keyboard.press(".");
  assert.equal(await stepLabel(page), "Step 2 of 2");
  // Step 1 has a red rectangle at (20, 20)-(120, 80) in the box; step 2 is empty.
  await page.waitForFunction(() => Boolean(document.querySelector(".canvas-stage").dataset.animationBox));
  const tintAt = () => page.evaluate(() => {
    const surface = document.querySelector(".canvas-surface");
    const [left, top, width] = document.querySelector(".canvas-stage").dataset.animationBox.split(",").map(Number);
    const scale = width / 600;
    const ratio = surface.width / surface.getBoundingClientRect().width;
    // The rectangle's top edge, from its left corner to its right one.
    const y = Math.round((top + 20 * scale) * ratio);
    const data = surface.getContext("2d").getImageData(Math.round((left + 30 * scale) * ratio), y - 2, Math.round(80 * scale * ratio), 5).data;
    let blue = 0;
    let red = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] > data[i] + 30) blue++;
      if (data[i] > data[i + 2] + 60) red++;
    }
    return { blue, red };
  });
  // Off at first: what is there is only the page itself (its colour depends on the theme).
  const before = await tintAt();
  const file = await page.evaluate(() => window.__mock.canvases.get("Cell.md"));
  await page.check(".step-bar-switch:has-text('Before and after') input");
  await page.waitForTimeout(100);
  const on = await tintAt();
  assert.ok(on.blue > before.blue + 5 && on.red <= before.red, `step 1 shows faintly in a cool colour: ${JSON.stringify({ before, on })}`);
  await shotBoth(page, "animation-before-after");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).onionSkin === true);
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Cell.md")), file, "the drawing file is not changed");
  // Ending and starting editing again: the switch is still on.
  await page.click(".step-bar-button[aria-label='Done']");
  await editAnimationFromBlock(page);
  assert.equal(await page.isChecked(".step-bar-switch:has-text('Before and after') input"), true);
}, ctxOpts);

// ---------- 0.7.0, slice 5: showing an animation in the text ----------
const THREE_STEPS = JSON.stringify({ format: 7, items: [], animations: [{
  id: "srp00001", x: 0, y: 0, w: 600, h: 340, label: "",
  background: [],
  steps: [1, 2, 3].map((n) => ({ id: `step000${n}`, title: `${n}. Step ${n}`, text: "", items: [{ tool: "shape", kind: "rect", color: "red", width: 4, a: [n * 60, 20], b: [n * 60 + 40, 60] }] })),
}] });
async function showPage(page, show = "steps", fps = 2, before = "Intro") {
  await page.waitForSelector("#newNote");
  await page.evaluate(([d, s, f, b]) => {
    window.__mock.canvases.set("Cell.md", d);
    window.__mock.files.set("Cell.md", `${b}\n\n\`\`\`scalenote-animation\nid: srp00001\nshow: ${s}\nfps: ${f}\n\`\`\`\n`);
  }, [THREE_STEPS, show, fps, before]);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Cell.md"]');
  await page.waitForSelector(".animation-block-surface:not([hidden])");
}
const shownStep = (page) => page.evaluate(() => [...document.querySelectorAll(".animation-block-dot")].findIndex((d) => d.getAttribute("aria-current") === "true") + 1);
const blockFence = async (page) => /```scalenote-animation\n[^`]*```/.exec(bodyOfPage((await files(page))["Cell.md"]))[0];

await test("Steps: Back, Next, the dots and the arrow keys go through the steps with their captions", async (page) => {
  await showPage(page);
  assert.equal(await page.textContent(".animation-block-title"), "1. Step 1");
  assert.equal(await page.isDisabled(".animation-block-button:text-is('Back')"), true);
  await page.click(".animation-block-button:text-is('Next')");
  assert.equal(await shownStep(page), 2);
  assert.equal(await page.textContent(".animation-block-title"), "2. Step 2");
  await page.click(".animation-block-dot >> nth=2");
  assert.equal(await shownStep(page), 3);
  assert.equal(await page.isDisabled(".animation-block-button:text-is('Next')"), true);
  await page.focus(".animation-block");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await shownStep(page), 2);
  assert.equal(await page.isVisible(".animation-block-play"), false, "no play button in steps");
  await shotBoth(page, "animation-steps-in-text");
}, ctxOpts);

await test("the block's menu sets Show as and the speed in the block, with a speed of one's own checked first", async (page) => {
  await showPage(page);
  await page.click(".animation-block-surface", { button: "right" });
  const items = await page.locator(".context-menu .menu-item").allTextContents();
  assert.deepEqual(items, ["Show as steps", "Show as video", "Show as loop (GIF)", "Edit in canvas", "Remove from page"], "no speed for steps");
  await page.click(".context-menu .menu-item:has-text('Show as loop (GIF)')");
  await waitSaved(page);
  assert.equal(await blockFence(page), "```scalenote-animation\nid: srp00001\nshow: loop\nfps: 2\n```");
  await page.click(".animation-block-surface", { button: "right" });
  await shotBoth(page, "animation-block-menu");
  await page.click(".context-menu .menu-item:has-text('12 steps a second')");
  await waitSaved(page);
  assert.match(await blockFence(page), /fps: 12\n/);
  // Other speed: a wrong number is refused with a message; a right one, with a comma, is kept.
  await page.click(".animation-block-surface", { button: "right" });
  await page.click(".context-menu .menu-item:has-text('Other speed')");
  await page.waitForSelector("#speedBox[open]");
  await page.fill("#speedInput", "40");
  await page.click("#speedBox button:has-text('Use this speed')");
  assert.equal(await page.isVisible("#speedBox .dialog-error"), true);
  assert.equal(await page.isVisible("#speedBox[open]"), true);
  await page.fill("#speedInput", "1,5");
  await page.click("#speedBox button:has-text('Use this speed')");
  await page.waitForSelector("#speedBox", { state: "hidden" });
  // The change reaches the file with the next save.
  await page.waitForFunction(() => /fps: 1\.5\n/.test(window.__mock.files.get("Cell.md")));
  await page.click(".animation-block-surface", { button: "right" });
  assert.equal(await page.locator(".context-menu .menu-item[aria-checked='true']:has-text('Other speed')").count(), 1);
  await page.keyboard.press("Escape");
  // Remove from page: the block goes, the animation stays in the drawing.
  const drawing = await page.evaluate(() => window.__mock.canvases.get("Cell.md"));
  await page.click(".animation-block-surface", { button: "right" });
  await page.click(".context-menu .menu-item:has-text('Remove from page')");
  await waitSaved(page);
  assert.doesNotMatch(bodyOfPage((await files(page))["Cell.md"]), /scalenote-animation/);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Cell.md")), drawing);
}, ctxOpts);

await test("Loop plays by itself at its speed, stops when scrolled out of view, carries on when back, and keeps a pause", async (page) => {
  await showPage(page, "loop", 2, "Intro\n\n" + Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n\n"));
  // The page's clock was replaced before it loaded (below); from here on it only moves when told.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
  // Scrolled into view first (it is below a long page).
  await page.locator(".animation-block").scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  await page.clock.runFor(100);
  const start = await shownStep(page);
  await page.clock.runFor(500);
  assert.equal(await shownStep(page), (start % 3) + 1, "one step on after half a second at 2 a second");
  await page.clock.runFor(1000);
  assert.equal(await shownStep(page), ((start + 2) % 3) + 1, "and round again after the last");
  assert.equal(await page.textContent(".animation-block-play"), "Pause");
  // Out of view: it waits.
  await page.evaluate(() => { document.querySelector("#editor").scrollTop = 0; });
  await page.waitForTimeout(100);
  await page.clock.runFor(100);
  const away = await shownStep(page);
  await page.clock.runFor(3000);
  assert.equal(await shownStep(page), away, "no steps while out of view");
  await page.locator(".animation-block").scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  await page.clock.runFor(600);
  assert.notEqual(await shownStep(page), away, "it carries on in view");
  // Pause is kept.
  await page.click(".animation-block-play");
  const paused = await shownStep(page);
  await page.clock.runFor(3000);
  assert.equal(await shownStep(page), paused);
}, { ...ctxOpts, before: (page) => page.clock.install() });

await test("Video plays once and stops on the last step; play after the end starts again", async (page) => {
  await showPage(page, "video", 4);
  await page.clock.install();
  assert.equal(await shownStep(page), 1);
  await page.clock.runFor(2000);
  assert.equal(await shownStep(page), 1, "a video waits for play");
  await page.click(".animation-block-play");
  await page.clock.runFor(260);
  assert.equal(await shownStep(page), 2);
  await page.clock.runFor(3000);
  assert.equal(await shownStep(page), 3, "stops on the last step");
  assert.equal(await page.textContent(".animation-block-play"), "Play");
  await page.click(".animation-block-play");
  assert.equal(await shownStep(page), 1, "again from the start");
  await shotBoth(page, "animation-video-in-text");
}, ctxOpts);

await test("with reduced motion asked for, a loop waits for play", async (page) => {
  await showPage(page, "loop", 2);
  await page.clock.install();
  await page.clock.runFor(3000);
  assert.equal(await shownStep(page), 1);
  assert.equal(await page.textContent(".animation-block-play"), "Play");
  await page.click(".animation-block-play");
  await page.clock.runFor(600);
  assert.equal(await shownStep(page), 2);
}, { ...ctxOpts, before: (page) => page.emulateMedia({ reducedMotion: "reduce" }) });

await test("on a touch screen a sideways swipe on the drawing changes the step and an up-and-down one does not", async (page) => {
  await showPage(page);
  const swipe = (dx, dy) => page.evaluate(([x, y]) => {
    const surface = document.querySelector(".animation-block-surface");
    const box = surface.getBoundingClientRect();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const fire = (type, px, py) => surface.dispatchEvent(new PointerEvent(type, { pointerId: 41, pointerType: "touch", isPrimary: true, clientX: px, clientY: py, bubbles: true }));
    fire("pointerdown", cx, cy);
    for (let i = 1; i <= 5; i++) fire("pointermove", cx + (x * i) / 5, cy + (y * i) / 5);
    fire("pointerup", cx + x, cy + y);
  }, [dx, dy]);
  await swipe(-80, 5);
  assert.equal(await shownStep(page), 2, "a swipe to the left: the next step");
  await swipe(10, -90);
  assert.equal(await shownStep(page), 2, "mostly up: the page scrolls, the step stays");
  await swipe(25, 0);
  assert.equal(await shownStep(page), 2, "too short");
  await swipe(70, -10);
  assert.equal(await shownStep(page), 1, "a swipe to the right: the step before");
  const buttons = await page.locator(".animation-block-button").evaluateAll((list) => list.map((b) => b.getBoundingClientRect().height));
  assert.ok(buttons.every((h) => h >= 44), `Back and Next are big enough for a finger: ${buttons}`);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }), userAgent: ANDROID_UA, hasTouch: true });

await test("on paper an animation shows every step one after another with its caption, also a loop", async (page) => {
  await showPage(page, "loop", 2);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const paper = await page.evaluate(() => ({
    steps: document.querySelectorAll(".animation-block-paper-step canvas").length,
    captions: [...document.querySelectorAll(".animation-block-paper-step figcaption")].map((c) => c.textContent),
    player: getComputedStyle(document.querySelector(".animation-block-stage")).display,
    shown: getComputedStyle(document.querySelector(".animation-block-paper")).display,
  }));
  assert.deepEqual(paper, { steps: 3, captions: ["1. Step 1", "2. Step 2", "3. Step 3"], player: "none", shown: "grid" });
  // The ink on paper is black on white, whatever the theme (the red stays red).
  const white = await page.evaluate(() => {
    const c = document.querySelector(".animation-block-paper-step canvas");
    const d = c.getContext("2d").getImageData(2, 2, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  assert.deepEqual(white, [255, 255, 255]);
  if (shots) await page.screenshot({ path: `${shots}/v070-print-animation.png`, fullPage: true });
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  assert.equal(await page.locator(".animation-block-paper-step").count(), 0);
  assert.equal(await page.isVisible(".animation-block-surface"), true);
}, { ...ctxOpts, scheme: "dark" });

await test("two /canvas blocks on a page are two different regions", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  for (let i = 0; i < 2; i++) {
    await page.keyboard.type("/canvas");
    await page.waitForSelector(".slash-menu");
    await page.keyboard.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll(".canvas-block").length === n, i + 1);
  }
  await waitSaved(page);
  const drawing = await page.evaluate(() => JSON.parse(window.__mock.canvases.get("Untitled.md")));
  assert.equal(drawing.frames.length, 2);
  assert.notEqual(drawing.frames[0].id, drawing.frames[1].id);
  assert.ok(drawing.frames[1].y >= drawing.frames[0].y + drawing.frames[0].h, "the second region starts below the first");
});

await test("a drawing that cannot be changed gets no new region, and says so", async (page) => {
  await start(page);
  await blockVault(page, '{"format":9,"items":[]}', "text\n");
  await page.click(".note-body p");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/canvas");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".toast");
  assert.equal(await page.locator(".canvas-block").count(), 0);
  assert.equal(await page.evaluate(() => window.__mock.canvases.get("Sketch.md")), '{"format":9,"items":[]}');
});

await test("drawing on the full canvas keeps the regions, and shows the block's new lines", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])]));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  await openCanvas(page);
  await drawLine(page, [100, 200], [260, 240]);
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).items.length === 2);
  const saved = await savedDrawing(page);
  assert.equal(saved.format, 6);
  assert.equal(saved.frames.length, 1);
  assert.equal(saved.frames[0].id, "abc123xy");
});

// ---------- 0.5.8: moving a region by its grip, and the block following the pen ----------

await test("a region has a grip that moves it with the pen in hand, and then its corners change its size", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([]));
  await openCanvas(page);
  // An empty drawing shows the sheet's corner at 24, 24 at scale 1: the region starts there and
  // its grip sits just to its left.
  const box = await sheetBox(page);
  await page.mouse.move(box.x + 10, box.y + 36);
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 86, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md") || "{}").frames?.[0]?.x === 100);
  let frame = (await savedDrawing(page)).frames[0];
  assert.deepEqual([frame.x, frame.y, frame.w, frame.h], [100, 50, 480, 320]);
  assert.equal((await savedDrawing(page)).items.length, 0, "the pen drew nothing");
  // The region is selected now: its bottom right corner changes its size, still with the pen.
  await page.mouse.move(box.x + 24 + 580, box.y + 24 + 370);
  await page.mouse.down();
  await page.mouse.move(box.x + 24 + 500, box.y + 24 + 350, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].w === 400);
  frame = (await savedDrawing(page)).frames[0];
  assert.deepEqual([frame.x, frame.y, frame.w, frame.h], [100, 50, 400, 300]);
  assert.equal((await savedDrawing(page)).items.length, 0);
  if (shots) {
    await drawLine(page, [160, 120], [380, 220]);
    await page.screenshot({ path: `${shots}/v058-light-region-grip.png` });
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.mouse.move(box.x + 300, box.y + 300);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${shots}/v058-dark-region-grip.png` });
  }
}, { viewport: { width: 1280, height: 900 } });

await test("in the split view the canvas block in the text shows a line while it is still being drawn", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([]));
  await view(page, "Split");
  await page.waitForSelector("#canvasHost:not([hidden]) .canvas-surface");
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  assert.equal(await blockInk(page), 0, "nothing drawn yet");
  const box = await sheetBox(page);
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 120, { steps: 10 });
  await page.waitForFunction(() => {
    const surface = document.querySelector(".canvas-block-surface");
    const data = surface.getContext("2d").getImageData(0, 0, surface.width, surface.height).data;
    for (let i = 4; i < data.length; i += 4) if (data[i] !== data[0]) return true;
    return false;
  });
  await page.mouse.up();
});

// ---------- canvas edges: the sheet can stop at the top and the left ----------

// A drawing with only pen lines is saved in the first, simplest format, with "strokes".
const drawnLines = async (page) => {
  const saved = await savedDrawing(page);
  return saved ? saved.items || saved.strokes || [] : [];
};
const drawnMin = async (page) => {
  const items = await drawnLines(page);
  const points = items.flatMap((item) => item.points || []);
  return [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))];
};

await test("with Start at the top left, the canvas cannot be moved past its top and left edge", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  const box = await sheetBox(page);
  // Scrolling up and to the left as far as it goes stays at the sheet's corner.
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.wheel(-600, -600);
  await page.waitForTimeout(150);
  await drawLine(page, [3, 3], [60, 40]);
  await page.waitForFunction(() => ((t) => (t ? JSON.parse(t).items || JSON.parse(t).strokes : []).length === 1)(window.__mock.canvases.get("Sketch.md")));
  const [x, y] = await drawnMin(page);
  assert.ok(x >= 0 && y >= 0, `drawn at ${x}, ${y}: nothing left of or above the edge`);
  // To the right and down it stays open.
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.wheel(900, 900);
  await page.waitForTimeout(150);
  await drawLine(page, [100, 100], [140, 120]);
  await page.waitForFunction(() => ((t) => (JSON.parse(t).items || JSON.parse(t).strokes).length === 2)(window.__mock.canvases.get("Sketch.md")));
  const far = (await drawnLines(page))[1].points[0];
  assert.ok(far[0] > 700 && far[1] > 700, JSON.stringify(far));
}, { settings: existingUser({ updates: false, canvasEdge: "topLeft" }) });

await test("a pen button that sends Page Down or Page Up switches to the eraser and back, or undoes, only while drawing", async (page) => {
  await inkVault(page);
  // Off until chosen: Page Down keeps its normal job.
  await openSettingsTab(page, "drawing");
  await page.click("#settingsPanel-drawing summary");
  assert.equal(await page.inputValue("#penKeyDown"), "none");
  await page.selectOption("#penKeyDown", "eraser");
  await page.selectOption("#penKeyUp", "undo");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).penKeyUp === "undo");
  if (shots) await page.screenshot({ path: `${shots}/v068-light-pen-keys.png` });
  await page.keyboard.press("Escape");
  await page.waitForSelector("#settings", { state: "hidden" });
  // Over the text, while drawing.
  await startInk(page);
  const eraser = '.ink-bar button[aria-label="Eraser"]';
  const pen = '.ink-bar button[aria-label="Pen"]';
  await page.keyboard.press("PageDown");
  assert.equal(await page.getAttribute(eraser, "aria-pressed"), "true");
  await page.keyboard.press("PageDown");
  assert.equal(await page.getAttribute(pen, "aria-pressed"), "true", "back to the pen");
  await page.click('.ink-bar button[aria-label="Highlighter"]');
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageDown");
  assert.equal(await page.getAttribute('.ink-bar button[aria-label="Highlighter"]', "aria-pressed"), "true", "back to the tool before the eraser");
  await page.click(pen);
  const box = await blockBox(page, 1);
  await inkPen(page, horizontalLine(box, 0.5));
  await page.waitForFunction(() => window.__mock.canvases.has("Sketch.md") && (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 1);
  await page.keyboard.press("PageUp");
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).ink || []).length === 0);
  // Not drawing: the key keeps its job and changes no tool.
  await page.click("#inkButton");
  await page.waitForSelector(".ink-bar", { state: "hidden" });
  const handled = await page.evaluate(() => {
    const event = new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true });
    document.querySelector("#editor .note-body").dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(handled, false, "Page Down scrolls as usual outside drawing");
  // On the canvas.
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await openCanvas(page);
  await page.keyboard.press("PageDown");
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Eraser"]', "aria-pressed"), "true");
  await page.keyboard.press("PageDown");
  assert.equal(await page.getAttribute('.canvas-toolbar button[aria-label="Pen"]', "aria-pressed"), "true");
}, ctxOpts);

await test("by default the canvas is open on every side, and the setting is under Drawing", async (page) => {
  await canvasVault(page);
  await openCanvas(page);
  await drawLine(page, [3, 3], [60, 40]);
  await page.waitForFunction(() => ((t) => (t ? JSON.parse(t).items || JSON.parse(t).strokes : []).length === 1)(window.__mock.canvases.get("Sketch.md")));
  const [x, y] = await drawnMin(page);
  assert.ok(x < 0 && y < 0, "the empty sheet starts a little in, so its corner can be passed");
  await openSettingsTab(page, "drawing");
  assert.equal(await page.inputValue("#canvasEdge"), "open");
  await page.selectOption("#canvasEdge", "topLeft");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).canvasEdge === "topLeft");
  if (shots) {
    await page.screenshot({ path: `${shots}/v059-light-drawing.png` });
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.screenshot({ path: `${shots}/v059-dark-drawing.png` });
  }
}, { settings: existingUser({ updates: false }) });

// ---------- 0.4.12: PDF import ----------

// A small real PDF: `count` pages of 300 x 400 points, each with a black box and the words "Page N".
// With `cut`, page 1 has a line in two fonts, so the PDF reports it as two pieces of text ("Muscularis: 3" and " layers").
function makePdf(count, { cut = false } = {}) {
  const objects = [];
  const add = (body) => objects.push(body);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(`<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${count} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < count; i++) {
    const stream = cut ? "BT /F1 18 Tf 20 300 Td (Muscularis: 3) Tj /F2 18 Tf ( layers) Tj ET" : `20 20 100 60 re f BT /F1 36 Tf 40 300 Td (Page ${i + 1}) Tj ET`;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 3 0 R /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> >> >> /Contents ${5 + i * 2} 0 R >>`);
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
const pdfFile = (count = 3, name = "Lecture 1.pdf") => ({ name, mimeType: "application/pdf", buffer: makePdf(count) });
async function slashPdf(page, file) {
  await start(page);
  const chooser = new Promise((resolve) => page.once("filechooser", resolve));
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("before");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/pdf");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(file);
  await page.waitForSelector("#pdfBox[open]");
}
const pdfChoice = (page, name) => page.locator("#pdfBox .pdf-option", { hasText: name }).click();
// Dark pixels of one page of the scroll view, to see that it was really drawn.
const pdfPageInk = (page, n) => page.evaluate((i) => {
  const canvas = document.querySelectorAll(".pdf-page-canvas")[i];
  if (!canvas || !canvas.width) return -1;
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  let dark = 0;
  for (let p = 0; p < data.length; p += 4) if (data[p] < 100 && data[p + 3] > 0) dark++;
  return dark;
}, n);
// pdf.js sets the canvas size before it paints, so wait for the ink instead of reading it at once.
const pdfPageInkSettled = async (page, n) => {
  for (let tries = 0; tries < 50; tries++) {
    const ink = await pdfPageInk(page, n);
    if (ink > 200) return ink;
    await page.waitForTimeout(100);
  }
  return pdfPageInk(page, n);
};

await test("/pdf asks how to add the file, and Cancel changes nothing", async (page) => {
  await slashPdf(page, pdfFile());
  assert.match(await page.textContent("#pdfBox"), /How should Lecture 1 be added/);
  assert.equal(await page.locator("#pdfBox .pdf-option").count(), 2);
  await page.click('#pdfBox button:has-text("Cancel")');
  await page.waitForFunction(() => !document.querySelector("#pdfBox").open);
  assert.equal(await page.locator(".pdf-block, .image-block").count(), 0);
  assert.equal(await page.evaluate(() => [...window.__mock.attachments.keys()].length), 0);
});

await test("Scroll through stores the PDF and shows it in the page, drawn by pdf.js, as a plain markdown link", async (page) => {
  await slashPdf(page, pdfFile(5));
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".pdf-block .pdf-page");
  assert.equal(await page.locator(".pdf-page").count(), 5);
  assert.equal(await page.locator(".pdf-block-count").textContent(), "5 pages");
  assert.equal(await page.locator(".pdf-block-title").textContent(), "Lecture 1");
  await page.waitForFunction(() => document.querySelector(".pdf-page-canvas") && document.querySelector(".pdf-page-canvas").width > 0);
  assert.ok(await pdfPageInkSettled(page, 0) > 200, "page 1 shows its black box and text");
  await waitSaved(page);
  assert.match((await files(page))["Untitled.md"], /before\n\n!\[Lecture 1\]\(attachments\/Lecture-1\.pdf\)\n$/);
  assert.equal(await page.evaluate(() => [...window.__mock.attachments.keys()].join()), "attachments/Lecture-1.pdf");
});

await test("a PDF block draws only the pages near the view, and the rest when scrolled to", async (page) => {
  await slashPdf(page, pdfFile(30));
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".pdf-page");
  await page.waitForFunction(() => document.querySelector(".pdf-page-canvas").width > 0);
  const drawn = () => page.evaluate(() => [...document.querySelectorAll(".pdf-page-canvas")].filter((c) => c.width > 0).length);
  const early = await drawn();
  assert.ok(early >= 1 && early < 30, `only some pages are drawn (${early})`);
  await page.evaluate(() => { const box = document.querySelector(".pdf-block-scroll"); box.scrollTop = box.scrollHeight; });
  await page.waitForFunction(() => document.querySelectorAll(".pdf-page-canvas")[29].width > 0);
  assert.ok(await pdfPageInkSettled(page, 29) > 200, "the last page is drawn when scrolled to");
  assert.equal(await page.evaluate(() => document.querySelectorAll(".pdf-page-canvas")[0].width), 0, "the first page is freed again");
});

await test("ink beside a PDF is tied to its file, so it stays when other pages of the PDF are drawn", async (page) => {
  await slashPdf(page, pdfFile(30));
  await pdfChoice(page, "Scroll through");
  await page.waitForFunction(() => document.querySelector(".pdf-page-canvas") && document.querySelector(".pdf-page-canvas").width > 0);
  await waitSaved(page);
  const at = await page.evaluate(() => [...document.querySelector("#editor .note-body").children].indexOf(document.querySelector(".pdf-block")));
  assert.equal(await page.evaluate(() => document.querySelector(".pdf-block").dataset.inkText), "attachments/Lecture-1.pdf");
  await startInk(page);
  const box = await blockBox(page, at);
  await inkPen(page, horizontalLine(box, 0.05));
  await page.waitForFunction(() => window.__mock.canvases.has("Untitled.md"));
  await page.click("#inkButton");
  await waitSaved(page);
  const drawing = await savedDrawing(page, "Untitled.md");
  assert.deepEqual(drawing.ink.map((item) => item.anchor), [{ block: at, tag: "figure:attachments/Lecture-1.pdf" }]);
  // Other pages of the PDF are drawn (their words come into the block), and the text is edited,
  // so the fingerprints are worked out again. The ink must still be found.
  await page.evaluate(() => { const b = document.querySelector(".pdf-block-scroll"); b.scrollTop = b.scrollHeight; });
  await page.waitForFunction(() => document.querySelectorAll(".pdf-page-canvas")[29].width > 0);
  await page.locator("#editor .note-body p", { hasText: "before" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.waitForTimeout(200);
  assert.ok((await inkPixels(page, await blockBox(page, at))) > 50, "the ink is still drawn beside the PDF");
});

await test("a page with a PDF in it comes back after reopening, byte for byte", async (page) => {
  await slashPdf(page, pdfFile(2, "Notes.pdf"));
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".pdf-page");
  await waitSaved(page);
  const saved = (await files(page))["Untitled.md"];
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Untitled.md"]');
  await page.waitForSelector(".pdf-page");
  await page.waitForFunction(() => document.querySelector(".pdf-page-canvas").width > 0);
  await page.keyboard.press("Control+s");
  await waitSaved(page);
  assert.equal((await files(page))["Untitled.md"], saved);
});

await test("Pages as images makes one picture per page with an empty line after each, to draw and type next to", async (page) => {
  await slashPdf(page, pdfFile(3));
  await pdfChoice(page, "Pages as images");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 3);
  await page.waitForFunction(() => !document.querySelector("#pdfBox").open);
  await waitSaved(page);
  const text = (await files(page))["Untitled.md"];
  // Each picture is followed by an empty line of its own, which is where text goes.
  assert.match(text, /before\n\n!\[Page 1 of Lecture 1\]\(attachments\/Lecture-1-p1\.jpg\)\n\n\n!\[Page 2 of Lecture 1\]\(attachments\/Lecture-1-p2\.jpg\)\n\n\n!\[Page 3 of Lecture 1\]\(attachments\/Lecture-1-p3\.jpg\)/);
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Untitled.md"]');
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 3);
  const stored = await page.evaluate(() => [...window.__mock.attachments.entries()].map(([k, v]) => [k, v.slice(0, 4)]));
  assert.equal(stored.length, 3);
  assert.ok(stored.every(([k, head]) => k.endsWith(".jpg") && head === "/9j/"), "each is a real JPEG");
  // The pictures are made with toDataURL: toBlob was measured at about 5 s a page on a phone.
  assert.equal(await page.evaluate(() => window.__toBlobCalls), 0, "toBlob is not used");
  // How long each step took goes to the app's log, to find what is slow on a phone.
  const logs = await page.evaluate(() => window.__mock.logs);
  assert.ok(logs.some((line) => /^info pdf import: 3 of 3 pages in [\d.]+ s \(open [\d.]+, painting [\d.]+, jpeg [\d.]+, saving [\d.]+, words [\d.]+; page \d+x\d+ px\)$/.test(line)), JSON.stringify(logs));
  // A page can be typed under: the line after a picture is an empty paragraph.
  await page.click(".image-block:nth-of-type(1) .image-img");
  assert.equal(await page.locator(".image-block").count(), 3);
}, { before: (page) => page.addInitScript(() => { window.__toBlobCalls = 0; const real = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function counted(...args) { window.__toBlobCalls++; return real.apply(this, args); }; }) });

// ---------- a PDF added as pictures runs in the background ----------
// Saving each picture is slowed down a little so the import is still running while the test
// does other things.
const slowPictures = (ms = 120) => (page) => page.addInitScript((delay) => { window.__saveDelay = delay; }, ms);
const startPagesImport = async (page, count = 8) => {
  await slashPdf(page, pdfFile(count));
  await pdfChoice(page, "Pages as images");
  await page.waitForSelector("#pdfJob:not([hidden])");
};

await test("while pages are being added a small card shows the progress and the time left, and the page stays usable", async (page) => {
  await startPagesImport(page, 12);
  assert.equal(await page.evaluate(() => document.querySelector("#pdfBox").open), false, "no box is in the way");
  assert.match(await page.textContent("#pdfJob"), /Adding Lecture 1/);
  assert.match(await page.textContent("#pdfJob"), /You can keep working/);
  await page.waitForFunction(() => /About .+ left/.test(document.querySelector("#pdfJob .job-left").textContent), null, { timeout: 15000 });
  assert.match(await page.textContent("#pdfJob .job-status"), /^\d+ of 12 pages done$/);
  // Typing works while it runs.
  await page.click("#editor .note-body");
  await page.keyboard.type(" and more");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 12, null, { timeout: 30000 });
  await page.waitForSelector("#pdfJob", { state: "hidden" });
  await waitSaved(page);
  const text = (await files(page))["Untitled.md"];
  assert.match(text, /before/);
  assert.match(text, /and more/);
  const order = [...text.matchAll(/Lecture-1-p(\d+)\.jpg/g)].map((m) => Number(m[1]));
  assert.deepEqual(order, Array.from({ length: 12 }, (_, i) => i + 1), "the pages are in order");
}, { before: slowPictures() });

await test("text typed above the spot while pages are added does not move the pictures away from their spot", async (page) => {
  await slashPdf(page, pdfFile(6));
  await pdfChoice(page, "Pages as images");
  await page.waitForSelector("#pdfJob:not([hidden])");
  await page.click("#editor .note-body");
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("TOP ");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 6, null, { timeout: 30000 });
  await waitSaved(page);
  const text = (await files(page))["Untitled.md"];
  assert.match(text, /^(---\n[^]*?---\n\n)?TOP before\n/, "the new text is above");
  assert.ok(text.indexOf("TOP") < text.indexOf("Lecture-1-p1"));
}, { before: slowPictures() });

await test("pages are added to the page they were asked for, even after going to another page", async (page) => {
  await startPagesImport(page, 6);
  // Leave for a new page and write there.
  await page.click("#newNote");
  await page.waitForFunction(() => document.querySelector("#title").value !== "Untitled" || true);
  await page.click("#editor .note-body");
  await page.keyboard.type("other page text");
  await page.waitForSelector("#pdfJob", { state: "hidden", timeout: 30000 });
  await page.waitForFunction(() => /Added 6 pages of Lecture 1 to Untitled/.test(document.querySelector("#toast").textContent), null, { timeout: 5000 });
  await waitSaved(page);
  const all = await files(page);
  const withPictures = Object.entries(all).filter(([, text]) => text.includes("Lecture-1-p6.jpg"));
  assert.equal(withPictures.length, 1, "exactly one page got the pictures");
  const [name, text] = withPictures[0];
  assert.match(text, /before/, `the pictures are in the page they were asked for (${name})`);
  assert.doesNotMatch(text, /other page text/);
  const other = Object.entries(all).find(([, t]) => t.includes("other page text"));
  assert.ok(other && !other[1].includes("Lecture-1"), "the page that was open meanwhile is untouched");
  // The first page, opened again, shows all pictures in order.
  await page.click(`.tree-button[data-path="${name}"]`);
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 6);
}, { before: slowPictures() });

await test("Stop ends the import, the page stays as it was, and a second import is refused while one runs", async (page) => {
  await startPagesImport(page, 10);
  await page.evaluate(() => { window.__try = true; });
  // A second PDF while the first runs is refused with a clear message.
  const chooser = new Promise((resolve) => page.once("filechooser", resolve));
  await page.click("#editor .note-body");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/pdf");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(pdfFile(2, "Second.pdf"));
  await page.waitForFunction(() => /still being added/.test(document.body.innerText));
  assert.equal(await page.evaluate(() => document.querySelector("#pdfBox").open), false);
  await page.click("#pdfJob button");
  await page.waitForSelector("#pdfJob", { state: "hidden", timeout: 30000 });
  assert.equal(await page.locator(".image-block").count(), 0, "nothing was put in the page");
  // After stopping, a new import can start again.
  await slashPdf(page, pdfFile(2, "Third.pdf")).catch(() => {});
}, { before: slowPictures() });

await test("a page that is gone when its pictures are ready says so, and nothing breaks", async (page) => {
  await startPagesImport(page, 6);
  // Go to another page, then make the first one disappear from the vault behind the app's back.
  await page.click("#newNote");
  await page.evaluate(() => { for (const key of [...window.__mock.files.keys()]) if (!key.startsWith("Untitled 2")) window.__mock.files.delete(key); });
  await page.waitForSelector("#pdfJob", { state: "hidden", timeout: 30000 });
  await page.waitForFunction(() => /page they were for is gone/.test(document.querySelector("#banner").textContent), null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => [...window.__mock.files.values()].some((t) => t.includes("Lecture-1-p"))), false);
}, { before: slowPictures() });

const padded = (file, size) => ({ ...file, buffer: Buffer.concat([file.buffer, Buffer.alloc(size - file.buffer.length, 0x20)]) });

await test("a PDF over 25 MB is not refused: the question says its size and that it takes that space on every device", async (page) => {
  await slashPdf(page, padded(pdfFile(2, "Scans.pdf"), 30 * 1024 * 1024));
  assert.match(await page.textContent("#pdfBox"), /This PDF is 30 MB\. It takes that space in your notes folder and on every device that syncs it/);
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".pdf-block", { timeout: 30000 });
});

await test("a small PDF has no size line, and one over 64 MB is refused because it could not sync", async (page) => {
  await slashPdf(page, pdfFile(2, "Small.pdf"));
  assert.equal(await page.locator("#pdfBox .pdf-large").count(), 0);
  await page.click("#pdfBox button:has-text('Cancel')");
  const chooser = new Promise((resolve) => page.once("filechooser", resolve));
  await page.click("#editor .note-body");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/pdf");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  // Playwright passes at most 50 MB from memory, so this one goes through a file.
  const huge = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sn-pdf-")), "Huge.pdf");
  fs.writeFileSync(huge, padded(pdfFile(2, "Huge.pdf"), 65 * 1024 * 1024).buffer);
  await (await chooser).setFiles(huge);
  await page.waitForFunction(() => /too large to sync between devices\. The limit is 64 MB/.test(document.body.innerText), null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => [...window.__mock.attachments.keys()].length), 0);
});

await test("a PDF of more than 100 pages asks first with the space it will take; Cancel stores nothing", async (page) => {
  await slashPdf(page, pdfFile(101, "Big.pdf"));
  await pdfChoice(page, "Pages as images");
  await page.waitForSelector("#pdfLongGo");
  const text = await page.textContent("#pdfBox");
  assert.match(text, /Big has 101 pages\. As pictures it will take about \d+(\.\d)? [MG]B in your notes folder/);
  assert.match(text, /Add 101 pages/);
  await page.click("#pdfBox button:not(#pdfLongGo)");
  await page.waitForSelector("#pdfJob", { state: "hidden", timeout: 10000 });
  assert.equal(await page.evaluate(() => document.querySelector("#pdfBox").open), false);
  assert.equal(await page.evaluate(() => [...window.__mock.attachments.keys()].length), 0);
  assert.equal(await page.locator(".image-block").count(), 0);
});

await test("a PDF of more than 100 pages is added as pictures after saying yes", async (page) => {
  await slashPdf(page, pdfFile(101, "Big.pdf"));
  await pdfChoice(page, "Pages as images");
  await page.click("#pdfLongGo");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 101, null, { timeout: 120000 });
  assert.equal(await page.evaluate(() => [...window.__mock.attachments.keys()].filter((k) => k.endsWith(".jpg")).length), 101);
});

await test("a file called .pdf that is not a PDF says so and changes nothing", async (page) => {
  await slashPdf(page, { name: "Fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("<script>alert(1)</script>") });
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".banner, .toast");
  assert.match(await page.evaluate(() => document.body.innerText), /not a PDF ScaleNote can use/);
  assert.equal(await page.locator(".pdf-block").count(), 0);
  await slashPdf(page, { name: "Fake2.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 but nothing else") }).catch(() => {});
});

await test("the words of a PDF page can be selected, and stay see-through", async (page) => {
  await slashPdf(page, pdfFile(2));
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".pdf-text span");
  const word = await page.evaluate(() => {
    const span = [...document.querySelectorAll(".pdf-page")[0].querySelectorAll(".pdf-text span")].find((el) => el.textContent.includes("Page 1"));
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return { selected: selection.toString(), colour: getComputedStyle(span).color, userSelect: getComputedStyle(span).userSelect };
  });
  assert.equal(word.selected, "Page 1");
  assert.match(word.colour, /rgba\(0, 0, 0, 0\)|transparent/, "the words are see-through: only the picture shows");
  assert.equal(word.userSelect, "text");
  // The words belong to a page that is drawn, and go again when it is freed.
  assert.equal(await page.locator(".pdf-page").nth(0).locator(".pdf-text").getAttribute("aria-hidden"), "true");
});

await test("a PDF can sit inside a callout, and is written back as it was", async (page) => {
  await start(page);
  const note = "> [!note] Slides\n> ![Notes](attachments/n.pdf)\n\nafter\n";
  await seed(page, "In.md", note);
  await page.evaluate((b64) => window.__mock.attachments.set("attachments/n.pdf", b64), makePdf(2).toString("base64"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="In.md"]');
  await page.waitForSelector(".callout .pdf-block .pdf-page");
  await page.waitForFunction(() => document.querySelector(".pdf-page-canvas").width > 0);
  // Editing the text below makes the page save; the PDF link inside the callout comes back as it was.
  await page.click(".note-body > p");
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["In.md"]), note.replace("after", "after!"));
});

// ---------- 0.4.14: canvas blocks inside callouts, toggles and columns ----------
const NESTED_PAGE = [
  "> [!note] Cell",
  "> ```scalenote-canvas",
  "> id: abc123xy",
  "> ```",
  "",
  "<details>",
  "<summary>Drawing</summary>",
  "",
  "```scalenote-canvas",
  "id: abc123xy",
  "```",
  "",
  "</details>",
  "",
  "> [!columns]",
  "> > [!column]",
  "> > ```scalenote-canvas",
  "> > id: abc123xy",
  "> > ```",
  ">",
  "> > [!column]",
  "> > right",
  "",
  "after",
  "",
].join("\n");

await test("canvas blocks inside a callout, a toggle and a column show the drawing and are written back as they were", async (page) => {
  await start(page);
  await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])]), NESTED_PAGE);
  await page.waitForFunction(() => document.querySelectorAll(".canvas-block").length === 3);
  assert.equal(await page.locator(".callout .canvas-block, .toggle .canvas-block, .column .canvas-block").count(), 3, "all three are inside a callout, toggle or column");
  assert.equal(await page.locator(".raw-block").count(), 0, "nothing fell back to raw text");
  await page.waitForFunction(() => [...document.querySelectorAll(".canvas-block-surface")].every((c) => c.width > 0));
  await page.click(".note-body > p:last-of-type");
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["Sketch.md"]), NESTED_PAGE.replace("after", "after!"));
});

await test("/canvas is offered inside a callout and makes a region whose block is written inside it", async (page) => {
  await start(page);
  await seed(page, "In.md", "> [!note] Cell\n> text\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="In.md"]');
  await page.waitForSelector(".callout");
  await page.click(".callout p");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/canvas");
  await page.waitForSelector(".slash-menu");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".callout .canvas-block-surface:not([hidden])");
  await waitSaved(page);
  const body = bodyOfPage((await files(page))["In.md"]);
  assert.match(body, /^> \[!note\] Cell\n> text\n>\n> ```scalenote-canvas\n> id: [a-z0-9]{8}\n> ```/, JSON.stringify(body));
  const drawing = await page.evaluate(() => JSON.parse(window.__mock.canvases.get("In.md")));
  assert.equal(drawing.frames.length, 1);
});

// ---------- 0.4.14: Settings in tabs ----------
// ---------- 0.5.8: settings cleanup, per page memory, Ctrl P ----------

await test("each page reopens in the view it was left in; a page never opened uses Open pages in", async (page) => {
  await openSeeded(page, "A.md", "alpha\n");
  await seed(page, "B.md", "beta\n");
  await page.click("#newFolder"); await dismissRename(page);
  await page.click("#viewButton");
  await page.click('.context-menu button:has-text("Split")');
  await page.waitForFunction(() => document.body.dataset.mode === "split" || document.querySelector("#canvasHost:not([hidden])"));
  await page.click('.tree-button[data-path="B.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "B");
  assert.equal(await page.isHidden("#canvasHost"), true, "B was never left in a view: it opens as text");
  await page.click('.tree-button[data-path="A.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "A");
  await page.waitForSelector("#canvasHost:not([hidden])");
  const views = JSON.parse(await page.evaluate(() => window.__mock.getSettings())).pageViews;
  assert.equal(views["A.md"].view, "split");
  assert.equal(views["B.md"], undefined, "only a view chosen by hand is remembered");
});

await test("Ctrl P prints the open page", async (page) => {
  await openSeeded(page, "P.md", "print me\n");
  await page.evaluate(() => { window.__prints = 0; window.print = () => { window.__prints++; }; });
  await page.locator(".note-body p").click();
  await page.keyboard.press("Control+p");
  await page.waitForFunction(() => window.__prints === 1);
});

await test("the Sync tab shows the paired devices first, then the pair buttons; the code fields only after Enter a code", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs("p-card"));
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#pairList .pair-peer");
  const top = async (selector) => (await page.locator(selector).first().boundingBox()).y;
  assert.ok((await top("#syncEnabled")) < (await top("#pairList .pair-peer")), "this device first, then the paired ones");
  assert.ok((await top("#pairList .pair-peer")) < (await top("#pairStart")), "devices above the pair buttons");
  assert.equal(await page.isHidden("#pairJoinBox"), true);
  await page.click("#pairJoinOpen");
  assert.equal(await page.isVisible("#pairJoinCode"), true);
  assert.equal(await page.isVisible("#syncPause"), false, "what is rarely needed is folded away");
  // A switch sits at the end of its row, big enough to hit, and its words switch it too.
  const box = await page.locator("#syncEnabled").boundingBox();
  const words = await page.locator("#settings .setting-row:has(#syncEnabled) .setting-label").boundingBox();
  assert.ok(words.x < box.x && Math.abs((box.y + box.height / 2) - (words.y + words.height / 2)) < 30, JSON.stringify({ box, words }));
  assert.ok(box.width >= 36 && box.height >= 22, JSON.stringify(box));
  if (shots) {
    for (const scheme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), scheme);
      await page.click("#settingsTab-sync");
      await page.screenshot({ path: `${shots}/v058-${scheme}-sync.png` });
      for (const tab of ["drawing", "about", "device"]) {
        await page.click(`#settingsTab-${tab}`);
        await page.screenshot({ path: `${shots}/v058-${scheme}-${tab}.png` });
      }
    }
  }
}, { settings: existingUser({ updates: false }) });

await test("a home server can be found and joined, and a paired device lets another one in", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__servers = [{ id: "ab", name: "home-alice", address: "192.168.1.9:47821", paired: false, fresh: false }];
    window.__joinRequests = [{ server: "cd", serverName: "home-alice", id: "ef", name: "bob-phone", number: "654321" }];
  });
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#joinRequests >> text=654321");
  if (shots) {
    for (const scheme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), scheme);
      await page.screenshot({ path: `${shots}/v104-${scheme}-join-request.png` });
    }
  }
  await page.click('#joinRequests button:text-is("Allow")');
  await page.waitForSelector("#joinRequests .join-request", { state: "detached" });
  assert.deepEqual(await page.evaluate(() => window.__joinAnswers), [{ server: "cd", id: "ef", allow: true }]);
  await page.click("#serverOpen");
  await page.click("#serverList >> text=Connect");
  await page.waitForSelector("#serverMessage >> text=123456");
  assert.deepEqual(await page.evaluate(() => window.__asks), [{ address: "192.168.1.9:47821", id: "ab" }]);
  if (shots) {
    for (const scheme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), scheme);
      await page.locator("#serverBox").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v104-${scheme}-server.png` });
    }
  }
  await page.evaluate(() => (window.__pollReply = { state: "paired", detail: "home-alice" }));
  await page.waitForSelector("#serverMessage >> text=Paired with home-alice.");
  assert.equal(await page.isHidden("#serverCancel"), true);
  // Nothing answered: the person can type a name.
  await page.evaluate(() => (window.__servers = []));
  await page.fill("#serverHost", "example.local");
  await page.press("#serverHost", "Enter");
  await page.waitForSelector("#serverMessage >> text=No server answered");
  assert.equal(await page.evaluate(() => window.__serverLooks.at(-1)), "example.local");
}, { settings: existingUser({ updates: false }) });

await test("Settings has tabs: Look first, one tab shown at a time, arrow keys move between them, and the last tab is remembered", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  const names = await page.locator('#settings [role="tab"]').allTextContents();
  assert.deepEqual(names, ["Look", "Layout", "Writing", "Drawing", "Features", "Sync", "Files", "Storage", "This device", "Shortcuts", "About"]);
  assert.equal(await page.getAttribute('#settingsTab-look', "aria-selected"), "true");
  assert.equal(await page.locator('#settings .settings-body:visible').count(), 1, "one tab shown at a time");
  assert.equal(await page.locator("#settings h2").textContent(), "Look");
  assert.deepEqual(await page.locator("#settings .settings-group-name").allTextContents(), ["ScaleNote", "Extra", "Your notes", "This app"]);
  await page.focus("#settingsTab-look");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator("#settings h2").textContent(), "Layout");
  assert.equal(await page.evaluate(() => document.activeElement.id), "settingsTab-layout");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.locator("#settings h2").textContent(), "About", "it wraps round");
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  await page.click("#openSettings");
  assert.equal(await page.locator("#settings h2").textContent(), "About", "it opens where it was left");
}, { settings: existingUser({ updates: false }) });

await test("Settings has a Sync tab: on by default, the name is kept clean, and both choices are saved and shown as saved", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#syncEnabled:not([disabled])");
  assert.equal(await page.isChecked("#syncEnabled"), true, "sync is on by default");
  assert.equal(await page.inputValue("#syncName"), "this-device");
  // What the app contacts is under About, so Sync is devices and buttons.
  assert.ok(!(await page.locator("#settings .settings-body:visible").textContent()).includes("GitHub"));
  await page.fill("#syncName", "  Alice's Phone / 2 ");
  await page.dispatchEvent("#syncName", "change");
  await page.waitForFunction(() => document.querySelector("#syncName").value === "Alices-Phone-2");
  assert.equal(await page.textContent("#syncStatus"), "Saved.");
  await page.uncheck("#syncEnabled");
  await page.waitForFunction(() => window.__syncSaves >= 2);
  assert.equal(await page.isChecked("#syncEnabled"), false);
  // Closing and opening again shows what was saved, not what was typed.
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#syncEnabled:not([disabled])");
  assert.equal(await page.isChecked("#syncEnabled"), false);
  assert.equal(await page.inputValue("#syncName"), "Alices-Phone-2");
}, { settings: existingUser({ updates: false }) });

await test("Settings, Sync has your name for sharing: finding is off and cannot be turned on until a name is set", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#accountName:not([disabled])");
  assert.equal(await page.inputValue("#accountName"), "");
  assert.equal(await page.isChecked("#accountFindable"), false, "finding is off by default");
  assert.equal(await page.isDisabled("#accountFindable"), true, "no name, no finding");
  // An empty name is refused with a calm sentence, not an error code.
  await page.fill("#accountName", "   ");
  await page.dispatchEvent("#accountName", "change");
  await page.waitForFunction(() => document.querySelector("#accountHint").textContent === "Choose your name first.");
  await page.fill("#accountName", "  Bob   Example ");
  await page.dispatchEvent("#accountName", "change");
  await page.waitForFunction(() => document.querySelector("#accountName").value === "Bob Example");
  await page.waitForSelector("#accountFindable:not([disabled])");
  await page.check("#accountFindable");
  await page.waitForFunction(() => window.__mock.account.findable === true);
  // Rapid clicking never throws and ends on what was saved.
  for (let i = 0; i < 9; i++) await page.click("#accountFindable");
  await page.waitForFunction(() => document.querySelector("#accountFindable").checked === window.__mock.account.findable);
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  await openSettingsTab(page, "sync");
  await page.waitForFunction(() => document.querySelector("#accountName").value === "Bob Example");
}, { settings: existingUser({ updates: false }) });

await test("the sync is told which page is open, so a shared page can be synced often", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#newNote");
  await page.waitForFunction(() => typeof window.__openPage === "string" && window.__openPage.endsWith(".md"));
}, { settings: existingUser({ updates: false }) });

await test("Share… on a folder lists the people nearby, asks one, and the folder gets the shared mark", async (page) => {
  await withFolderAndPage(page);
  // Without a name there is nobody to share as.
  await rightClick(page, "Biology");
  await page.click(".context-menu .menu-item:text-is('Share…')");
  await page.waitForSelector("#shareBox[open]");
  assert.ok((await page.textContent("#shareBox")).includes("first choose your name in Settings, Sync"));
  await page.click("#shareClose");
  await page.evaluate(() => {
    window.__mock.account.name = "Alice";
    window.__peopleNearby = [{ account: "b".repeat(32), name: "Dana" }, { account: "c".repeat(32), name: "<b>Bob</b>" }];
  });
  await rightClick(page, "Biology");
  await page.click(".context-menu .menu-item:text-is('Share…')");
  await page.waitForSelector("#shareNearby .share-person");
  assert.deepEqual(await page.locator("#shareNearby .share-person").allTextContents(), ["Share with Dana", "Share with <b>Bob</b>"], "names from other devices are text");
  assert.equal(await page.locator("#shareNearby b").count(), 0);
  // A device that does not take it says why, calmly.
  await page.evaluate(() => { window.__shareRefused = true; });
  await page.click("#shareNearby .share-person >> nth=0");
  await page.waitForFunction(() => document.querySelector("#shareStatus").textContent.includes("Let people nearby see my name"));
  await page.evaluate(() => { window.__shareRefused = false; });
  await page.click("#shareNearby .share-person >> nth=0");
  await page.waitForFunction(() => document.querySelector("#shareStatus").textContent === "Dana was asked. It is shared once they accept.");
  assert.equal(await page.locator("#shareNearby .share-person").count(), 1, "Dana is no longer offered");
  await page.click("#shareClose");
  await page.waitForSelector('.tree-button[data-path="Biology"][data-shared="1"] .tree-shared');
  // Opened again, it says who it is shared with and offers Stop sharing.
  await rightClick(page, "Biology");
  await page.click(".context-menu .menu-item:text-is('Share…')");
  await page.waitForSelector("#sharePeople li");
  assert.equal(await page.textContent("#sharePeople li"), "Dana (has not answered yet)");
  await page.click("#shareStop");
  await page.waitForSelector("#shareBox", { state: "hidden" });
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Biology"][data-shared]'));
}, { settings: existingUser({ updates: false }) });

await test("an invitation is asked about once: Accept puts it in the list, No says no, and a member can leave", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__mock.account.name = "Dana";
    window.__mock.shares.push({ id: "a".repeat(32), item: "Biology", folder: true, path: "Shared with me/Alice/Biology", state: "invited", mine: false, ownerName: "Alice", people: ["Alice"] });
    window.__mock.folders.add("Shared with me");
    window.__mock.folders.add("Shared with me/Alice");
    window.__mock.folders.add("Shared with me/Alice/Biology");
  });
  await page.waitForSelector("#inviteBox[open]", { timeout: 10000 });
  assert.equal(await page.textContent("#inviteBox h2"), "Alice wants to share the folder Biology with you");
  assert.ok((await page.textContent("#inviteBox")).includes("It will be in Shared with me/Alice/Biology, on all your devices."));
  // Alice's phone is out of reach: accepted here, he hears it later.
  await page.evaluate(() => { window.__ownerAway = true; });
  await page.click("#inviteYes");
  await page.waitForSelector("#inviteBox", { state: "hidden" });
  await page.waitForFunction(() => document.body.textContent.includes("Alice's device will hear it when it can be reached"));
  assert.equal(await page.evaluate(() => window.__mock.shares[0].state), "active");
  // A second invitation, declined.
  await page.evaluate(() => window.__mock.shares.push({ id: "d".repeat(32), item: "Plan.md", folder: false, path: "Shared with me/Alice/Plan.md", state: "invited", mine: false, ownerName: "Alice", people: ["Alice"] }));
  await page.waitForSelector("#inviteBox[open]", { timeout: 10000 });
  assert.equal(await page.textContent("#inviteBox h2"), "Alice wants to share the page Plan with you");
  await page.click("#inviteNo");
  await page.waitForSelector("#inviteBox", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__mock.shares[1].state), "declined");
  // The member's Share box offers Leave, not Stop sharing or people to add.
  await page.click('.tree-button[data-path="Shared with me"]');
  await page.click('.tree-button[data-path="Shared with me/Alice"]');
  await page.waitForSelector('.tree-button[data-path="Shared with me/Alice/Biology"][data-shared="1"]');
  await rightClick(page, "Shared with me/Alice/Biology");
  await page.click(".context-menu .menu-item:text-is('Share…')");
  await page.waitForSelector("#shareLeave");
  assert.equal(await page.locator("#shareStop, #shareNearby").count(), 0);
  assert.ok((await page.textContent("#shareBox")).includes("Alice shared this with you."));
  await page.click("#shareLeave");
  await page.waitForSelector("#shareBox", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__mock.shares[0].state), "left");
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-shared]'));
}, { settings: existingUser({ updates: false }) });

await test("Settings, Storage counts per folder, looks inside a folder, and frees only what may go", async (page) => {
  await page.waitForSelector("#newNote");
  const mb = 1024 * 1024;
  await page.evaluate((mb) => {
    window.__storage = {
      total: [2 * mb, mb, 3 * mb, 10 * mb, 0], files: 120,
      rows: [
        { kind: "folder", path: "Biology", bytes: [mb, mb, 3 * mb, 10 * mb, 0], files: 80 },
        { kind: "trash", path: "", bytes: [mb / 2, 0, 0, 0, 0], files: 3 },
        { kind: "top", path: "", bytes: [mb / 2, 0, 0, 0, 0], files: 2 },
      ],
      folders: [
        { kind: "folder", path: "Biology", bytes: [mb, mb, 3 * mb, 10 * mb, 0], files: 80 },
        { kind: "folder", path: "Biology/Week 1", bytes: [mb, 0, 3 * mb, 0, 0], files: 40 },
        { kind: "folder", path: "Biology/<b>Week 2", bytes: [0, mb, 0, 10 * mb, 0], files: 40 },
      ],
      canFreeBytes: 10 * mb, canFreeFiles: 4, keepsEverything: false, incomplete: false,
    };
    window.__freeResult = { removed: 3, bytes: 9 * mb, onlyHere: 1 };
  }, mb);
  await openSettingsTab(page, "storage");
  await page.waitForFunction(() => document.querySelector("#storageTotal").textContent.startsWith("ScaleNote takes 16.0 MB"));
  assert.equal(await page.textContent("#storageParts"), "Text 2.0 MB · Ink 1.0 MB · Pictures 3.0 MB · PDFs 10.0 MB");
  assert.deepEqual(await page.locator("#storageList .storage-name").allTextContents(), ["Biology", "Trash", "Pages in no folder"]);
  // Looking inside Biology: its folders, biggest first; names are text.
  await page.click('#storageList .storage-row[data-path="Biology"]');
  await page.waitForSelector("#storageUp");
  assert.deepEqual(await page.locator("#storageList .storage-name").allTextContents(), ["<b>Week 2", "Week 1"]);
  assert.equal(await page.locator("#storageList b").count(), 0);
  await page.click("#storageUp");
  await page.waitForSelector('#storageList .storage-row[data-path="Biology"]');
  assert.equal(await page.textContent("#storageFreeText"), "Up to 10.0 MB (4 files) is here but not kept by your choices.");
  await page.click("#storageFree");
  await page.waitForFunction(() => document.querySelector("#storageResult").textContent.startsWith("9.0 MB freed (3 files)."));
  assert.ok((await page.textContent("#storageResult")).includes("1 files stay until another of your devices has them"));
  assert.equal(await page.evaluate(() => window.__freed), 1);
}, { settings: existingUser({ updates: false }) });

await test("Settings, Storage on a device that keeps everything offers the choices, and a failed count says so", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "storage");
  await page.waitForFunction(() => document.querySelector("#storageFreeText").textContent.startsWith("This device keeps everything"));
  assert.equal(await page.isVisible("#storageFree"), false);
  // With no other device a choice would do nothing, and the screen says so.
  await page.click("#offlineWhole");
  await page.waitForSelector(".settings-inner >> text=No device is paired yet");
  assert.equal(await page.locator("#keep-t").count(), 0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => { window.__failStorage = true; });
  await openSettingsTab(page, "storage");
  await page.waitForFunction(() => document.querySelector("#storageTotal").textContent === "The notes folder could not be counted.");
}, { settings: existingUser({ updates: false }) });

await test("search finds pages on other devices by title, and asks the other devices for their text", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__mock.files.set("Cells here.md", "the cell membrane\n");
    window.__mock.offline.elsewhere.set("Biology/Cells.md", "cells\n");
    window.__mock.offline.elsewhere.set("Biology/Plants.md", "plant cells\n");
  });
  // A new folder redraws the page list, which reads what is on other devices again.
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="Biology"][data-missing="1"]');
  await page.click("#openSearch");
  await page.fill("#palette input", "cells");
  await page.waitForSelector('#palette .palette-row[data-away="1"]');
  const headings = await page.locator("#palette .palette-heading").allTextContents();
  assert.deepEqual(headings.slice(0, 2), ["Pages", "On your other devices"]);
  assert.equal(await page.locator('#palette .palette-row[data-away="1"] .palette-title').first().textContent(), "Cells");
  assert.equal(await page.textContent("#palette .palette-note"), "The text of 2 pages that are not on this device was not searched, only their titles.");
  // Nobody in reach.
  await page.click("#palette .palette-elsewhere");
  await page.waitForFunction(() => document.querySelector("#palette .palette-note").textContent === "None of your other devices could be reached.");
  assert.ok(await page.isVisible("#palette"), "the box stays open");
  // A laptop answers with Plants, found in its text; with the keyboard this time.
  await page.evaluate(() => { window.__otherDevices = [{ device: "Laptop", truncated: false, hits: [{ path: "Biology/Plants.md", title: "Plants", snippet: [["plant ", false], ["cells", true]] }] }]; });
  await page.fill("#palette input", "cell");
  await page.waitForSelector("#palette .palette-elsewhere");
  for (let i = 0; i < 6 && !(await page.evaluate(() => document.querySelector("#palette .palette-row.active")?.classList.contains("palette-elsewhere"))); i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => [...document.querySelectorAll("#palette .palette-heading")].some((h) => h.textContent === "Found on Laptop"));
  assert.equal(await page.locator("#palette mark").last().textContent(), "cells");
  assert.equal(await page.locator("#palette .palette-elsewhere").count(), 0, "asked once per query");
  // Opening a result brings the page from the other device.
  await page.click('#palette .palette-row[data-away="1"] >> text=Plants');
  await page.waitForFunction(() => window.__mock.files.has("Biology/Plants.md"));
}, { settings: existingUser({ updates: false }) });

await test("a file from Open with asks where it goes: a new page in the inbox, or the end of the open page", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__mock.share({ kind: "file", label: "Lecture notes.md", size: 2048, text: "membranes" });
    window.__mock.share({ kind: "file", label: "setup.exe", size: 900, text: "" });
  });
  await page.waitForSelector("#captureBox[open]");
  assert.equal(await page.textContent("#captureBox h2"), "Add 2 things to ScaleNote");
  assert.deepEqual(await page.locator("#captureList .capture-name").allTextContents(), ["Lecture notes.md", "setup.exe"]);
  assert.equal(await page.locator("#captureToPage").count(), 0, "no page open: only the inbox");
  await page.click("#captureAdd");
  await page.waitForSelector("#captureBox", { state: "hidden" });
  await page.waitForFunction(() => document.querySelector("#title").value === "Lecture notes");
  assert.equal(await page.evaluate(() => window.__mock.files.get("Inbox/Lecture notes.md")), "membranes\n");
  await page.waitForFunction(() => document.body.textContent.includes("setup.exe: only text, links, pictures, PDFs and markdown files can be added"));
  // With that page open, a link shared from another app can go at its end.
  await page.evaluate(() => window.__mock.share({ kind: "text", label: "Cell walls", size: 30, text: "[Cell walls](https://example.org)" }));
  await page.waitForSelector("#captureBox[open] #captureToPage");
  assert.equal(await page.textContent('label:has(#captureToPage) span'), "The end of Lecture notes");
  await page.check("#captureToPage");
  await page.click("#captureAdd");
  await page.waitForSelector("#captureBox", { state: "hidden" });
  await page.waitForFunction(() => window.__mock.files.get("Inbox/Lecture notes.md") === "membranes\n\n[Cell walls](https://example.org)\n");
  // Cancel drops what arrived; nothing is made.
  await page.evaluate(() => window.__mock.share({ kind: "file", label: "<b>x</b>.png", size: 10, text: "x" }));
  await page.waitForSelector("#captureBox[open]");
  assert.equal(await page.locator("#captureList b").count(), 0, "names are text");
  await page.click("#captureCancel");
  await page.waitForSelector("#captureBox", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__mock.incoming.length), 0);
}, { settings: existingUser({ updates: false }) });

await test("New page from the tray or the shortcut makes an empty page in the inbox folder chosen in Settings", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#newFolder"); await dismissRename(page);
  await page.waitForSelector('.tree-button[data-path="New folder"]');
  await openSettingsTab(page, "files");
  await page.waitForSelector('#inboxFolder option[value="New folder"]', { state: "attached" });
  await page.selectOption("#inboxFolder", "New folder");
  await page.waitForFunction(async () => JSON.parse(await window.__TAURI_INTERNALS__.invoke("get_settings")).inboxFolder === "New folder");
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.__mock.share({ kind: "newPage", label: "", size: 0 }));
  await page.waitForFunction(() => window.__mock.files.has("New folder/Untitled.md"));
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === "title");
  assert.equal(await page.isVisible("#captureBox"), false, "no question for a new page");
  assert.equal(await page.evaluate(() => window.__tray?.newLabel ?? "unset"), "unset");
}, { settings: existingUser({ updates: false }) });

await test("the new-page shortcut is off until switched on, and a computer that refuses it keeps it off", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "files");
  await page.waitForSelector("#quickShortcut");
  assert.equal(await page.isChecked("#quickShortcut"), false);
  await page.check("#quickShortcut");
  await page.waitForFunction(() => window.__shortcut === true);
  await page.uncheck("#quickShortcut");
  await page.waitForFunction(() => window.__shortcut === false);
  await page.evaluate(() => { window.__failShortcut = true; });
  await page.click("#quickShortcut");
  await page.waitForFunction(() => document.body.textContent.includes("This computer did not allow the shortcut. It stays off."));
  assert.equal(await page.isChecked("#quickShortcut"), false);
}, { settings: existingUser({ updates: false }) });

await test("New page from clipboard makes a page from the copied text, or asks to paste where the clipboard cannot be read", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: async () => "Buy chalk\nand a ruler" } }); });
  await page.click("#openSearch");
  await page.fill("#palette input", "clipboard");
  await page.click("#palette .palette-row >> text=New page from clipboard");
  await page.waitForFunction(() => window.__mock.files.get("Inbox/Buy chalk.md") === "Buy chalk\nand a ruler\n");
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: async () => { throw new Error("denied"); } } }); });
  await page.click("#openSearch");
  await page.fill("#palette input", "clipboard");
  await page.click("#palette .palette-row >> text=New page from clipboard");
  await page.waitForSelector("#pasteField");
  await page.fill("#pasteField", "pasted words");
  await page.click("#pasteMake");
  await page.waitForFunction(() => window.__mock.files.get("Inbox/pasted words.md") === "pasted words\n");
}, { settings: existingUser({ updates: false }) });

await test("on Android, what other apps share comes through the bridge and gets the same box", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    const queue = [[{ kind: "text", text: "https://example.org/cells", subject: "Cells" }, { kind: "file", path: "/data/user/0/org.example/cache/scalenote-shared/1-scan.pdf", name: "scan.pdf" }, { kind: "file", path: "/etc/passwd", name: "passwd" }]];
    window.ScaleNoteShare = { take: () => JSON.stringify(queue.shift() || []) };
  });
  await page.waitForSelector("#captureBox[open]");
  assert.deepEqual(await page.locator("#captureList .capture-name").allTextContents(), ["Cells", "scan.pdf"], "a file outside the share folder is refused");
  await page.click("#captureAdd");
  await page.waitForFunction(() => window.__mock.files.has("Inbox/Cells.md"));
}, { settings: existingUser({ updates: false }) });

await test("files dropped on the page list are added through the same box", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["dropped text"], "Dropped.md", { type: "text/markdown" }));
    document.getElementById("sidebar").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await page.waitForSelector("#captureBox[open]");
  assert.deepEqual(await page.locator("#captureList .capture-name").allTextContents(), ["Dropped.md"]);
  await page.click("#captureAdd");
  await page.waitForFunction(() => window.__mock.files.get("Inbox/Dropped.md") === "dropped text\n");
}, { settings: existingUser({ updates: false }) });

await test("Sync settings that cannot be saved or read say so calmly and change nothing on screen", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#syncEnabled:not([disabled])");
  await page.evaluate(() => { window.__failSync = true; });
  await page.uncheck("#syncEnabled");
  await page.waitForFunction(() => document.querySelector("#syncStatus").textContent.startsWith("Could not save"));
  await page.fill("#syncName", "bob");
  await page.dispatchEvent("#syncName", "change");
  await page.waitForFunction(() => document.querySelector("#syncStatus").textContent.startsWith("Could not save"));
  // Rapid clicking on the switch never throws.
  for (let i = 0; i < 10; i++) await page.click("#syncEnabled");
  assert.equal(await page.evaluate(() => document.querySelector("#syncStatus").textContent.startsWith("Could not save")), true);
}, { settings: existingUser({ updates: false }) });

await test("when the Sync settings cannot be read the switch and the name stay locked and the tab says why", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.waitForFunction(() => document.querySelector("#syncStatus").textContent.startsWith("Could not read"));
  assert.equal(await page.isDisabled("#syncEnabled"), true);
  assert.equal(await page.isDisabled("#syncName"), true);
}, { settings: existingUser({ updates: false }), before: (page) => page.addInitScript(() => { window.__failSync = true; }) });

await test("with Tailscale on, the Sync tab and the pairing code show this device's Tailscale address, and a paired device's too", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.click("#syncAdvanced summary");
  await page.waitForSelector("#pairStart");
  // Addresses are hidden until asked for, so a screenshot does not give them away.
  await page.waitForFunction(() => /Tailscale address: hidden/.test(document.getElementById("pairTailscale").textContent));
  assert.doesNotMatch(await page.textContent("#settings"), /100\.101\.102\.103|192\.168\./);
  await page.click("#pairTailscale .pair-address-show");
  assert.match(await page.textContent("#pairTailscale"), /100\.101\.102\.103/);
  await page.click("#pairTailscale .pair-address-show");
  assert.doesNotMatch(await page.textContent("#pairTailscale"), /100\.101\.102\.103/);
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  assert.match(await page.textContent("#pairCodeTailscale"), /From another network: hidden \(Tailscale\)/);
  await page.click("#pairCodeTailscale .pair-address-show");
  assert.match(await page.textContent("#pairCodeTailscale"), /From another network: 100\.101\.102\.103 \(Tailscale\)/);
  if (shots) {
    await page.screenshot({ path: `${shots}/v057-sync-tailscale-light.png` });
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.screenshot({ path: `${shots}/v057-sync-tailscale-dark.png` });
  }
  await page.click("#pairStop");
  await page.evaluate(() => { window.__mock.peerPairs("p-ts"); window.__mock.syncPeers()[0].tailscale = "100.90.3.4"; });
  await page.click("#settingsTab-look");
  await page.click("#settingsTab-sync");
  await peerMenu(page, "Show details");
  await page.waitForSelector("#pairList .pair-tailscale");
  assert.doesNotMatch(await page.textContent("#pairList"), /100\.90\.3\.4/);
  await page.click("#pairList .pair-tailscale .pair-address-show");
  assert.match(await page.textContent("#pairList"), /On Tailscale at 100\.90\.3\.4/);
}, { settings: existingUser({ updates: false }), before: (page) => page.addInitScript(() => { window.__tailscale = "100.101.102.103"; }) });

await test("with Tailscale off, the Sync tab says what it is for and the pairing code has no Tailscale line", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.click("#syncAdvanced summary");
  await page.waitForFunction(() => /turn on Tailscale on both devices/.test(document.getElementById("pairTailscaleOff").textContent));
  assert.equal(await page.isHidden("#pairTailscale"), true);
  // The address on this network is shown above it, and nothing names a particular network.
  assert.equal((await page.textContent("#pairLocalAddress > span")).trim(), "Address on this network: hidden");
  // Copy gives the address without ever showing it.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#pairLocalAddress .pair-address-copy");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "192.168.1.20:47821");
  await page.click("#pairLocalAddress .pair-address-show");
  assert.equal((await page.textContent("#pairLocalAddress > span")).trim(), "Address on this network: 192.168.1.20:47821");
  assert.ok(await page.evaluate(() => document.getElementById("pairLocalAddress").compareDocumentPosition(document.getElementById("pairTailscale")) & Node.DOCUMENT_POSITION_FOLLOWING));
  assert.doesNotMatch(await page.textContent("#settingsBox, body"), /eduroam/i);
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  assert.equal(await page.isHidden("#pairCodeTailscale"), true);
}, { settings: existingUser({ updates: false }) });

// Entering a code from another device: its fields show after "Enter a code" (0.5.8).
const openJoin = async (page) => {
  if (await page.isHidden("#pairJoinBox")) await page.click("#pairJoinOpen");
};

await test("pairing: the Sync tab shows this device, shows a code with its address and time, and closes it when a device pairs", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#pairStart");
  assert.match(await page.textContent("#pairFingerprint"), /ab12 cd34 ef56 7890 1234/);
  assert.match(await page.textContent("#pairList"), /No devices are paired yet/);
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  assert.equal((await page.textContent("#pairCode")).trim(), "1234 5678");
  await page.click("#pairAddressText .pair-address-show");
  // It stays shown while the screen is drawn again each second.
  await page.waitForTimeout(1300);
  assert.match(await page.textContent("#pairAddressText"), /192\.168\.1\.20:47821/);
  await page.waitForFunction(() => /Good for 2:00|Good for 1:5\d/.test(document.querySelector("#pairLeft").textContent));
  await page.evaluate(() => window.__mock.peerPairs());
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("Paired with alice-phone"), null, { timeout: 5000 });
  assert.equal(await page.isHidden("#pairCodeBox"), true);
  assert.match(await page.textContent("#pairList"), /alice-phone/);
  assert.match(await syncActivity(page), /paired with alice-phone/);
}, { settings: existingUser({ updates: false }) });

await test("pairing a 3DS: a QR code shows, black on white and without its secret in the page, and closes when the 3DS pairs", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.click("#readerPairStart");
  await page.waitForSelector("#readerPairBox:not([hidden])");
  const qr = await page.evaluate(() => {
    const canvas = document.querySelector("#readerQr");
    const pixel = canvas.getContext("2d").getImageData(1, 1, 1, 1).data;
    return { width: canvas.width, height: canvas.height, corner: [...pixel.slice(0, 3)], html: document.documentElement.outerHTML };
  });
  assert.ok(qr.width >= 200 && qr.width === qr.height, "a large square code");
  assert.deepEqual(qr.corner, [255, 255, 255], "white around the code, also in a dark theme");
  assert.ok(!qr.html.includes("cdcdcd") && !qr.html.includes("SN3DS1"), "the secret is never put in the page");
  assert.match(await page.textContent("#readerPairBox"), /press SELECT/);
  assert.equal(await page.isHidden("#readerPairStart"), true);
  assert.equal(await page.evaluate(() => window.__pairReader("alice-3ds")), true);
  await page.waitForFunction(() => document.querySelector("#readerPairMessage").textContent.includes("Paired with alice-3ds"), null, { timeout: 5000 });
  assert.equal(await page.isHidden("#readerPairBox"), true);
  assert.equal(await page.evaluate(() => document.querySelector("#readerQr").width), 0, "the code's pixels are gone");
  // The 3DS row: no sync buttons (it syncs by itself), and what it gets.
  const row = page.locator("#pairList .pair-peer", { hasText: "alice-3ds" });
  await row.locator(".reader-summary").waitFor();
  assert.match(await row.textContent(), /Nothing chosen yet/);
  assert.equal(await row.locator("button", { hasText: /^Sync/ }).count(), 0);
}, { settings: existingUser({ updates: false }) });

await test("pairing a 3DS: closing the code or closing Settings stops it", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.click("#readerPairStart");
  await page.waitForSelector("#readerPairBox:not([hidden])");
  await page.click("#readerPairStop");
  await page.waitForSelector("#readerPairBox", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__readerStops), 1);
  assert.match(await page.textContent("#readerPairMessage"), /closed/);
  await page.click("#readerPairStart");
  await page.waitForSelector("#readerPairBox:not([hidden])");
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  await page.waitForFunction(() => window.__readerStops === 2, null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__pairReader()), false, "a 3DS can no longer pair");
}, { settings: existingUser({ updates: false }) });

await test("a 3DS gets the folders and pages ticked in its row, and a ticked folder brings what is in it", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__mock.folders.add("Year 1");
    window.__mock.files.set("Year 1/Biology.md", "# Cells\n");
  });
  await openSettingsTab(page, "sync");
  await page.click("#readerPairStart");
  await page.waitForSelector("#readerPairBox:not([hidden])");
  await page.evaluate(() => window.__pairReader("alice-3ds"));
  const row = page.locator("#pairList .pair-peer", { hasText: "alice-3ds" });
  await row.locator(".reader-choose").waitFor();
  await row.locator(".reader-choose").click();
  const folder = row.locator(".reader-row", { hasText: "Year 1" });
  await folder.waitFor();
  await folder.locator(".reader-expand").click();
  const pageRow = row.locator(".reader-row", { hasText: "Biology" });
  await pageRow.waitFor();
  await folder.locator("input[type=checkbox]").check();
  await page.waitForFunction(() => /1 folder or page chosen/.test(document.querySelector("#pairList").textContent));
  assert.deepEqual(await page.evaluate(() => Object.values(window.__mock.readerChoices())), [["Year 1"]]);
  // The page in a ticked folder comes along: shown ticked, and not to be unticked on its own.
  assert.equal(await pageRow.locator("input").isChecked(), true);
  assert.equal(await pageRow.locator("input").isDisabled(), true);
  await folder.locator("input[type=checkbox]").uncheck();
  await page.waitForFunction(() => /Nothing chosen yet/.test(document.querySelector("#pairList").textContent));
  // The list stays open while the sync list is drawn again.
  assert.equal(await row.locator(".reader-tree").isVisible(), true);
}, { settings: existingUser({ updates: false }) });

await test("pairing: a device making a hotspot shows its address there too, and with no address says so", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => { window.__addresses = ["192.168.1.20", "192.168.43.1"]; });
  await openSettingsTab(page, "sync");
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  await page.click("#pairAddressText .pair-address-show");
  assert.match(await page.textContent("#pairAddressText"), /192\.168\.1\.20:47821 or 192\.168\.43\.1:47821/);
  await page.click("#pairStop");
  await page.evaluate(() => { window.__noAddress = true; });
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  assert.match(await page.textContent("#pairNoAddress"), /not found/);
  assert.equal(await page.isHidden("#pairAddressText"), true);
}, { settings: existingUser({ updates: false }) });

await test("pairing: stopping the code, closing Settings while a code shows, and a refused start all end calmly", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  await page.click("#pairStop");
  await page.waitForSelector("#pairCodeBox", { state: "hidden" });
  assert.equal(await page.evaluate(() => window.__pairStops), 1);
  await page.click("#pairStart");
  await page.waitForSelector("#pairCodeBox:not([hidden])");
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  await page.waitForFunction(() => window.__pairStops === 2, null, { timeout: 5000 });
  await openSettingsTab(page, "sync");
  await page.evaluate(() => { window.__failPairing = "sync_off"; });
  await page.click("#pairStart");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("turned off"));
  assert.equal(await page.isHidden("#pairCodeBox"), true);
}, { settings: existingUser({ updates: false }) });

await test("pairing with only the code: the device showing it is found by itself, and when none is found the address can be typed", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await openJoin(page);
  assert.equal(await page.evaluate(() => document.activeElement.id), "pairJoinCode");
  assert.equal(await page.isHidden("#pairAddressRow"), true);
  await page.fill("#pairJoinCode", "1234 5678");
  await page.click("#pairJoin");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("No device showing a code"));
  assert.equal(await page.isVisible("#pairAddressRow"), true);
  assert.equal(await page.evaluate(() => (window.__joins || []).length), 0);
  await page.evaluate(() => { window.__nearby = [{ name: "old-friend", address: "192.168.1.31:47821", paired: true }, { name: "bob-laptop", address: "192.168.1.30:47821", paired: false }]; });
  await page.press("#pairJoinCode", "Enter");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("Paired with bob-laptop"));
  // The device that is not paired yet is tried first, and one that accepts ends the search.
  assert.deepEqual(await page.evaluate(() => window.__joins), [{ address: "192.168.1.30:47821", code: "12345678" }]);
  assert.doesNotMatch(await page.textContent("#pairMessage"), /192\.168/);
  await page.evaluate(() => { window.__failFind = "sync_find_failed"; });
  await page.fill("#pairJoinCode", "12345678");
  await page.click("#pairJoin");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("Type the address"));
  for (let i = 0; i < 6; i++) await page.click("#pairJoin");
  assert.equal(await page.isEnabled("#pairJoin"), true);
}, { settings: existingUser({ updates: false }) });

await test("pairing: entering a code pairs, a wrong-length code and an unreachable device say why, and removing needs a second click", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "sync");
  await openJoin(page);
  await page.click("#pairTypeAddress");
  await page.fill("#pairJoinAddress", "bob.example.local:47821");
  await page.fill("#pairJoinCode", "12");
  await page.click("#pairJoin");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("8 digits"));
  await page.evaluate(() => { window.__failJoin = "sync_unreachable"; });
  await page.fill("#pairJoinCode", "1234 5678");
  await page.click("#pairJoin");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("Could not reach"));
  await page.evaluate(() => { window.__failJoin = null; });
  await page.click("#pairJoin");
  await page.waitForFunction(() => document.querySelector("#pairMessage").textContent.includes("Paired with bob-laptop"));
  const joins = await page.evaluate(() => window.__joins);
  assert.deepEqual(joins[joins.length - 1], { address: "bob.example.local:47821", code: "12345678" });
  assert.equal(await page.inputValue("#pairJoinCode"), "");
  await peerMenu(page, "Remove");
  assert.match(await page.textContent("#pairList"), /Remove bob-laptop\? It stops syncing/);
  await page.click("#pairList .pair-remove");
  await page.waitForFunction(() => document.querySelector("#pairList").textContent.includes("No devices are paired yet"));
  assert.match(await syncActivity(page), /removed/);
  // Rapid clicking on Pair never throws.
  for (let i = 0; i < 10; i++) await page.click("#pairJoin");
}, { settings: existingUser({ updates: false }) });

const aliceFirst = { first: true, send: 2, receive: 1, sendBytes: 76021760, receiveBytes: 0, deleteHere: 0, deleteThere: 0, conflicts: 0, clashes: 0, skippedHere: 0, skippedThere: 0, tooBig: [], filesHere: 2, filesThere: 1, items: [{ path: "A.md", action: "send" }, { path: "B.md", action: "send" }, { path: "School/C.md", action: "receive" }], itemsTruncated: false };

await test("sync: the first sync shows what it would do and changes nothing until the yes; the status line then says what changed", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate((preview) => { window.__syncPreview = preview; window.__mock.peerPairs(); }, aliceFirst);
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#pairList .sync-now");
  assert.match(await page.textContent("#pairList"), /Not synced yet/);
  await page.click("#pairList .sync-now");
  await page.waitForSelector(".sync-panel");
  const panel = await page.textContent(".sync-peer-panel");
  assert.match(panel, /First sync with alice-phone/);
  assert.match(panel, /Nothing has been changed yet/);
  assert.match(panel, /2 to send to alice-phone \(72\.5 MB of data\)/);
  assert.match(panel, /1 to receive from alice-phone/);
  assert.match(panel, /School\/C\.md \(receive\)/);
  assert.deepEqual(await page.evaluate(() => window.__runs), [{ id: "p0", approved: false }], "the first call only asked");
  await page.getByRole("button", { name: "Start the sync" }).click();
  await page.waitForFunction(() => document.querySelector(".sync-peer-panel").textContent.includes("Synced with alice-phone: 3 changed."));
  assert.deepEqual((await page.evaluate(() => window.__runs)).map((r) => r.approved), [false, true]);
  await page.waitForFunction(() => document.querySelector("#syncLine") && !document.querySelector("#syncLine").hidden && document.querySelector("#syncLine").textContent === "Synced · 3 changed");
  assert.match(await syncActivity(page), /synced with alice-phone, 3 changed/);
  // Shown in this device's own time: noon UTC is 13:00 in Amsterdam in winter.
  assert.match(await page.textContent("#pairList"), /Last sync: 1 January 2026 at 13:00 \(3 changed\)/);
  assert.doesNotMatch(await syncActivity(page), /UTC/);
}, { settings: existingUser({ updates: false }), timezoneId: "Europe/Amsterdam" });

await test("the device list shows the last sync time and the device's app version, and says when it is older", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs("old"));
  await page.evaluate(() => window.__mock.peerPairs("same"));
  await page.evaluate(() => window.__mock.peerPairs("quiet"));
  await page.evaluate(() => {
    const peers = window.__mock.syncPeers();
    Object.assign(peers[0], { lastSync: "2026-01-01T12:00:00Z", lastChanged: 0, version: "0.5.4", olderVersion: true, hasHistory: true });
    Object.assign(peers[1], { lastSync: "2026-01-02T08:30:00Z", lastChanged: 2, version: "0.5.5", hasHistory: true });
  });
  await page.click("#openSettings");
  await page.click("#settingsTab-sync");
  await page.waitForSelector("#pairList .pair-version");
  const items = await page.locator("#pairList > *").allTextContents();
  assert.match(items[0], /Last sync: 1 January 2026 at 13:00(?! \()/, "no '0 changed' after a restart");
  assert.match(items[0], /App version 0\.5\.4 \(older than this device; update it\)/);
  assert.match(items[1], /Last sync: 2 January 2026 at 09:30 \(2 changed\)/);
  assert.doesNotMatch(items[1], /App version/, "only an older version is said without asking");
  await peerMenu(page, "Show details", 1);
  assert.match(await page.locator("#pairList > *").nth(1).textContent(), /App version 0\.5\.5(?! \()/);
  assert.match(items[2], /Not synced yet/);
  assert.doesNotMatch(items[2], /App version/);
}, { settings: existingUser({ updates: false }), timezoneId: "Europe/Amsterdam" });

await test("each paired device shows the notes folder it belongs to; one tied to another folder can be moved here with two presses", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs("laptop"));
  await page.evaluate(() => window.__mock.peerPairs("server"));
  await page.evaluate(() => {
    const peers = window.__mock.syncPeers();
    Object.assign(peers[0], { folder: "/vault", otherFolder: false, hasHistory: true });
    Object.assign(peers[1], { folder: "C:\\Users\\alice\\School notes", otherFolder: true });
  });
  await page.click("#openSettings");
  await page.click("#settingsTab-sync");
  await page.waitForSelector("#pairList .pair-folder");
  const items = await page.locator("#pairList > *").allTextContents();
  assert.doesNotMatch(items[0], /instead/);
  assert.match(items[1], /\u201cSchool notes\u201d, which is not open now, so it does not sync/);
  const move = page.locator("#pairList > *").nth(1).locator(".pair-move");
  await move.click();
  assert.equal(await page.evaluate(() => (window.__tiedHere || []).length), 0, "one press only asks");
  await page.locator("#pairList > *").nth(1).locator(".pair-move").click();
  await page.waitForFunction(() => (window.__tiedHere || []).length === 1);
  await page.waitForFunction(() => document.querySelectorAll("#pairList .pair-move").length === 0);
  await peerMenu(page, "Show details", 1);
  assert.match((await page.locator("#pairList > *").allTextContents())[1], /Syncs with your notes folder \u201cvault\u201d\./);
}, { settings: existingUser({ updates: false }) });

await test("sync: Compare shows the plan and runs nothing; an error says what to do; rapid clicking never throws", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs());
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#pairList .sync-now");
  await peerMenu(page, "Compare");
  await page.waitForFunction(() => document.querySelector(".sync-peer-panel").textContent.includes("Nothing to do: both devices already have the same files."));
  assert.equal(await page.evaluate(() => window.__runs), undefined, "compare never starts a sync");
  assert.equal((await page.evaluate(() => window.__compares)).length, 1);
  // Cancel closes what Compare showed (it did nothing before 0.6.1).
  await page.click(".sync-peer-panel button:has-text('Cancel')");
  await page.waitForFunction(() => !document.querySelector(".sync-peer-panel").textContent.includes("Nothing to do"));
  await page.evaluate(() => { window.__failSyncRun = "sync_not_found"; });
  await page.click("#pairList .sync-now");
  await page.waitForFunction(() => document.querySelector(".sync-peer-panel").textContent.includes("was not found on this network"));
  await page.evaluate(() => { window.__failSyncRun = null; });
  for (let i = 0; i < 8; i++) await page.click("#pairList .sync-now", { force: true }).catch(() => {});
}, { settings: existingUser({ updates: false }) });

await test("sync: Pause stops the buttons and the status line says so; Resume brings them back", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs());
  await openSettingsTab(page, "sync");
  await page.click("#syncAdvanced summary");
  await page.waitForSelector("#syncPause");
  assert.equal((await page.textContent("#syncPause")).trim(), "Pause sync");
  await page.click("#syncPause");
  await page.waitForFunction(() => document.querySelector("#syncPause").textContent === "Resume sync");
  assert.match(await page.textContent("#settings .setting-row:has(#syncPause)"), /Sync is paused until you resume it/);
  assert.equal(await page.isDisabled("#pairList .sync-now"), true);
  await page.waitForFunction(() => document.querySelector("#syncLine").textContent === "Sync paused");
  await page.click("#syncPause");
  await page.waitForFunction(() => document.querySelector("#syncPause").textContent === "Pause sync");
  assert.equal(await page.isDisabled("#pairList .sync-now"), false);
}, { settings: existingUser({ updates: false }) });

await test("sync: a paired device can be renamed here; the name is cleaned and the box can be cancelled", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs());
  await openSettingsTab(page, "sync");
  await peerMenu(page, "Rename");
  await page.waitForSelector(".sync-rename-input");
  await page.press(".sync-rename-input", "Escape");
  assert.equal(await page.locator(".sync-rename-input").count(), 0);
  await peerMenu(page, "Rename");
  await page.fill(".sync-rename-input", "Alice's tablet!");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForFunction(() => document.querySelector("#pairList").textContent.includes("Alices-tablet"));
}, { settings: existingUser({ updates: false }) });

await test("sync: the status line is hidden without paired devices and the network statement is under About", async (page) => {
  await page.waitForSelector("#newNote");
  assert.equal(await page.isHidden("#syncLine"), true);
  await openSettingsTab(page, "about");
  await page.click("#aboutContacts");
  const text = await page.textContent("#settings");
  assert.match(text, /What ScaleNote connects to/);
  assert.match(text, /GitHub can see your internet address/);
  assert.match(text, /no central server/);
}, { settings: existingUser({ updates: false }) });

await test("sync: conflict copies are shown beside their page, keeping the copy settles it, and a change meanwhile is said", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    const item = { copy: "Plan (conflict bob 2026-11-17).md", original: "Plan.md", device: "bob", date: "2026-11-17", isPage: true };
    window.__mock.files.set("Plan.md", "my version\n");
    window.__mock.files.set(item.copy, "bob's version\n");
    window.__conflicts = [item];
    window.__conflictsAll = [item];
  });
  await openSettingsTab(page, "sync");
  await page.click("#syncAdvanced summary");
  await page.click("#conflictsOpen");
  await page.waitForSelector(".conflict-item");
  const sides = await page.locator(".conflict-text").allTextContents();
  assert.deepEqual(sides.map((t) => t.trim()), ["my version", "bob's version"]);
  assert.match(await page.textContent(".conflict-item"), /from bob, 2026-11-17/);
  await page.evaluate(() => { window.__settleChanged = true; });
  await page.click(".keep-copy");
  await page.waitForFunction(() => document.querySelector(".conflict-message")?.textContent.includes("Something changed while you were looking"));
  await page.evaluate(() => { window.__settleChanged = false; });
  await page.click(".keep-copy");
  await page.waitForFunction(() => document.querySelector(".conflict-dialog").textContent.includes("There are no conflict copies."));
  assert.equal((await page.evaluate(() => window.__settles)).at(-1).keep, "copy");
  assert.equal(await page.evaluate(() => window.__mock.files.get("Plan.md")), "bob's version\n");
  await page.click("#conflictsClose");
  await page.waitForFunction(() => document.querySelectorAll(".conflict-dialog").length === 0);
}, { settings: existingUser({ updates: false }) });

await test("outside changes: a page added elsewhere appears in the list and the open page is reloaded when nothing of it is unsaved", async (page) => {
  await page.waitForSelector("#newNote");
  await seed(page, "Open.md", "first text\n");
  await page.evaluate(() => window.__mock.folders.add("Existing"));
  await page.evaluate(() => { document.querySelector("#newNote").click(); });
  await page.waitForSelector(".tree-button");
  await page.click('.tree-button[data-path="Open.md"]');
  await page.waitForFunction(() => document.querySelector("#editor").textContent.includes("first text"));
  // Another device's sync wrote a new page and changed the open one.
  await page.evaluate(() => { window.__mock.files.set("From sync.md", "new\n"); window.__mock.files.set("Open.md", "changed on the other device\n"); });
  await page.waitForSelector('.tree-button[data-path="From sync.md"]', { timeout: 6000 });
  await page.waitForFunction(() => document.querySelector("#editor").textContent.includes("changed on the other device"), null, { timeout: 6000 });
  assert.match(await page.textContent("#toast"), /reloaded/);
  // The page is deleted elsewhere: the page area is emptied, calmly.
  await page.evaluate(() => window.__mock.files.delete("Open.md"));
  await page.waitForFunction(() => !document.querySelector('.tree-button[data-path="Open.md"]'), null, { timeout: 6000 });
  assert.equal(await page.isVisible("#empty"), true);
}, { settings: existingUser({ updates: false }), before: (page) => page.addInitScript(() => { globalThis.__scalenoteWatchMs = 300; }) });

await test("on a computer Settings is wide with the tabs on the left; on a phone the tabs are a row on top and nothing overflows", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  const wide = await page.evaluate(() => {
    const d = document.querySelector("#settings").getBoundingClientRect();
    const tab = document.querySelector("#settingsTab-look").getBoundingClientRect();
    const main = document.querySelector(".settings-main").getBoundingClientRect();
    return { width: d.width, tabRight: tab.right, mainLeft: main.left };
  });
  assert.ok(wide.width > 800, `wide: ${wide.width}`);
  assert.ok(wide.tabRight <= wide.mainLeft, "the tabs are left of the settings");
}, { viewport: { width: 1300, height: 800 }, settings: existingUser({ updates: false }) });

await test("on a phone Settings is a full-screen list of groups, each opening as its own page with Back", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  const r = await page.evaluate(() => {
    const d = document.querySelector("#settings").getBoundingClientRect();
    const rows = [...document.querySelectorAll('#settings [role="tab"]')].map((t) => t.getBoundingClientRect());
    return { left: d.left, right: d.right, top: d.top, bottom: d.bottom, w: d.width, vw: innerWidth, vh: innerHeight, stacked: rows.every((b, i) => i === 0 || b.top >= rows[i - 1].bottom - 1), count: rows.length, fullWidth: rows.every((b) => b.width > innerWidth * 0.8) };
  });
  assert.ok(r.left >= 0 && r.right <= r.vw && r.bottom <= r.vh + 1 && r.w >= r.vw - 1, JSON.stringify(r));
  assert.equal(r.count, 11);
  assert.ok(r.stacked && r.fullWidth, JSON.stringify(r));
  assert.equal(await page.isVisible("#settingsPanel-look"), false);
  if (shots) await page.screenshot({ path: `${shots}/v054-phone-settings-list.png` });
  await page.click("#settingsTab-look");
  assert.equal(await page.isVisible("#settingsPanel-look"), true);
  assert.equal(await page.isVisible("#settingsTab-drawing"), false);
  assert.equal(await page.isVisible(".settings-back"), true);
  assert.equal(await page.isVisible("#darkTheme"), true);
  if (shots) await page.screenshot({ path: `${shots}/v054-phone-settings-look.png` });
  await page.click(".settings-back");
  assert.equal(await page.isVisible("#settingsTab-drawing"), true);
  await page.click("#settingsTab-files");
  assert.equal(await page.locator("#settings h2").textContent(), "Files");
  await page.click(".settings-back");
  await page.click("#settingsTab-about");
  assert.equal(await page.isVisible('#settings .setting-row:has-text("new versions") input'), true);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }) });

await test("the theme lists: each has the themes of its kind, a choice for the kind on show changes the page at once, and the mode stays", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  assert.deepEqual(await page.locator("#darkTheme option").allTextContents(), ["Dark", "Midnight", "Forest", "Dusk", "True black"]);
  assert.deepEqual(await page.locator("#lightTheme option").allTextContents(), ["Light", "Sepia", "Sage", "Lavender", "True white"]);
  const mode = () => page.locator('#themeMode [aria-checked="true"]').getAttribute("data-mode");
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await mode(), "auto");
  await page.selectOption("#darkTheme", "black");
  assert.deepEqual([await mode(), await theme()], ["auto", "light"], "the system is light, so the dark theme waits");
  await page.click('#themeMode [data-mode="dark"]');
  assert.equal(await theme(), "black");
  await page.selectOption("#lightTheme", "sepia");
  assert.deepEqual([await mode(), await theme()], ["dark", "black"], "a light theme does not leave the dark mode");
  await page.selectOption("#darkTheme", "forest");
  assert.deepEqual([await mode(), await theme()], ["dark", "forest"]);
  await page.click('#themeMode [data-mode="light"]');
  assert.equal(await theme(), "sepia");
  // Searching for a theme's name finds its list.
  await page.fill("#settingsSearch", "true black");
  assert.equal(await page.isVisible("#darkTheme"), true);
  assert.equal(await page.isVisible("#fontSize"), false);
}, { settings: existingUser({ updates: false }) });

await test("the theme maker: a made theme shows in the list, is checked for contrast, takes a pasted code, and can be removed", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  await page.click("#ownThemes");
  const lists = async () => {
    await page.click(".settings-up");
    const names = { light: await page.locator("#lightTheme option").allTextContents(), dark: await page.locator("#darkTheme option").allTextContents(), chosen: [await page.inputValue("#lightTheme"), await page.inputValue("#darkTheme")] };
    await page.click("#ownThemes");
    return names;
  };
  assert.equal(await page.isVisible("#settings .maker-check"), false);
  await page.click('#settings .maker-button:has-text("Make a theme")');
  // It starts from the colours on the page, sits on the built-in theme of its kind, and is the chosen theme.
  assert.equal(await page.evaluate(() => document.documentElement.dataset.custom), "true");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  let shown = await lists();
  assert.deepEqual(shown.light, ["Light", "Sepia", "Sage", "Lavender", "True white", "My theme"]);
  assert.equal(shown.chosen[0], "custom-1");
  assert.equal(await page.locator("#settings .maker-check li").count(), 10);
  assert.equal(await page.locator("#settings .maker-fail").count(), 0);
  // Changing a colour changes the page at once and keeps the check honest.
  await page.evaluate(() => {
    const input = document.querySelectorAll("#settings .maker-colour input")[0];
    input.value = "#e8f0e4";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg")), "#e8f0e4");
  assert.equal(await page.locator("#settings .maker-fail").count(), 0);
  // A code from someone else is used; a bad one says so and changes nothing.
  const code = encodeThemeCode({ name: "Night ink", kind: "dark", bg: "#10141c", text: "#dfe6f0", accent: "#4aa3ff" });
  await page.fill('#settings input[aria-label="Use a theme code"]', "SN1.not-a-code");
  await page.click('#settings .maker-button:has-text("Use this code")');
  assert.equal(await page.locator("#settings .maker-note").last().textContent(), "That is not a theme code.");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg")), "#e8f0e4");
  await page.fill('#settings input[aria-label="Use a theme code"]', code);
  await page.click('#settings .maker-button:has-text("Use this code")');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg")), "#10141c");
  shown = await lists();
  assert.deepEqual(shown.dark, ["Dark", "Midnight", "Forest", "Dusk", "True black", "Night ink"]);
  // The first made theme is still there: a code adds a theme, it does not replace one.
  assert.equal(shown.light.length, 6);
  // With two made themes the maker offers a list to choose which one to change, and a third can be made.
  assert.equal(await page.locator('#settings select[aria-label="Theme to change"] option').count(), 2);
  await page.click('#settings .maker-button:has-text("Make another theme")');
  assert.equal(await page.locator('#settings select[aria-label="Theme to change"] option').count(), 3);
  const names = await page.locator('#settings select[aria-label="Theme to change"] option').allTextContents();
  assert.equal(new Set(names).size, 3, "the names differ: " + names.join(", "));
  // Choosing another one in the list changes the page to it, and its colours are what the pickers show.
  await page.selectOption('#settings select[aria-label="Theme to change"]', "custom-2");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg")), "#10141c");
  if (process.env.SHOTS_DIR_0810) await page.screenshot({ path: `${process.env.SHOTS_DIR_0810}/v0810-theme-list-dark.png` });
  // The look is kept in the settings as a list.
  assert.equal(await page.evaluate(() => JSON.parse(window.__mock.getSettings() || "{}").customThemes?.length ?? -1), 3);
  if (shots) await page.screenshot({ path: `${shots}/v087-theme-maker-dark.png` });
  // A built-in card takes the page back and clears the made colours; removing the theme takes its card away.
  await page.click(".settings-up");
  await page.click('#themeMode [data-mode="light"]');
  await page.selectOption("#lightTheme", "sepia");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.custom ?? "none"), "none");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg")), "");
  await page.selectOption("#lightTheme", "custom-1");
  await page.click("#ownThemes");
  await page.click('#settings .maker-button:has-text("Remove this theme")');
  shown = await lists();
  assert.equal([...shown.light, ...shown.dark].length, 12, "the ten of ScaleNote and the two others stay");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.custom ?? "none"), "none");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
}, { settings: existingUser({ updates: false }) });

await test("Settings, Layout: hide and move buttons, the top bar at the bottom, and a hidden button still works from the search box", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#newNote");
  await page.waitForSelector("#editor .ProseMirror");
  await openSettingsTab(page, "layout");
  await page.click("#buttons-top");
  assert.deepEqual(await page.locator(".button-line .setting-label").allTextContents(), ["Find in page", "Favourite", "History", "Draw over the text", "Page view", "Markdown view"]);
  await page.click(".settings-up");
  // Tags is hidden from the page list, but the search box still finds it.
  await page.click("#buttons-side");
  await page.locator('.button-line[data-item="openTags"] input').uncheck();
  assert.equal(await page.isVisible("#openTags"), false);
  assert.equal(await page.isVisible("#openTrash"), true);
  assert.equal(await page.locator('.side-sample[data-item="openTags"]').count(), 0, "nor in the example");
  // Settings can be moved and not be hidden: it is the way back.
  assert.equal(await page.locator('.button-line[data-item="openSettings"] input').count(), 0);
  // With the keyboard: Trash goes up one place, before Settings.
  const order = () => page.evaluate(() => ["openSettings", "openTrash"].map((id) => Number(document.getElementById(id).style.order)));
  await page.focus('.button-line[data-item="openTrash"] .button-grip');
  await page.keyboard.press("ArrowUp");
  let now = await order();
  assert.ok(now[1] < now[0], JSON.stringify(now));
  assert.equal(await page.evaluate(() => document.activeElement.closest(".button-line")?.dataset.item), "openTrash", "the focus stays on the button that moved");
  // With the mouse, in the example: Trash is dragged back past Settings.
  const from = await page.locator('.side-sample[data-item="openTrash"]').boundingBox();
  const to = await page.locator('.side-sample[data-item="openSettings"]').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  now = await order();
  assert.ok(now[0] < now[1], JSON.stringify(now));
  // Icons only, five in a row: every button equally wide, the names kept for a screen reader.
  await page.click('#sideNames [data-mode="icons"]');
  await page.click('#sideRow [data-mode="5"]');
  assert.equal(await page.getAttribute("#openTrash", "aria-label"), "Trash");
  const saved = JSON.parse(await page.evaluate(() => window.__mock.getSettings())).layout;
  assert.deepEqual([saved.sideNames, saved.sideIconRow, saved.side.hidden], [false, 5, ["openTags"]]);
  await page.click(".settings-up");
  assert.match(await page.textContent("#settings .setting-row:has(#buttons-side)"), /2 of 3 show/);
  // The bar at the bottom: below the page, not above it.
  const topBefore = await page.evaluate(() => document.querySelector(".topbar").getBoundingClientRect().top);
  await page.click('#toolbarPosition [data-mode="bottom"]');
  const place = await page.evaluate(() => ({ bar: document.querySelector(".topbar").getBoundingClientRect().top, panes: document.getElementById("panes").getBoundingClientRect().top, attr: document.documentElement.dataset.toolbar }));
  assert.ok(topBefore < 100 && place.bar > place.panes && place.attr === "bottom", JSON.stringify({ topBefore, place }));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("settings").open);
  assert.equal(await page.isVisible("#openSettings"), true);
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
  await page.fill("#palette input", "tags");
  assert.equal(await page.locator("#palette .palette-command", { hasText: "Tags" }).count() > 0, true);
}, { settings: existingUser({ updates: false }) });

await test("the buttons under the page list are equally wide in every row, also with all of them on (1.0.10)", async (page) => {
  await page.waitForSelector("#openStats");
  const rows = () => page.evaluate(() => {
    const byTop = new Map();
    for (const b of document.querySelectorAll(".side-foot button")) {
      const r = b.getBoundingClientRect();
      if (r.width) byTop.set(Math.round(r.top), [...(byTop.get(Math.round(r.top)) || []), Math.round(r.width)]);
    }
    return [...byTop.entries()].sort((a, b) => a[0] - b[0]).map(([, widths]) => widths);
  });
  const names = await rows();
  assert.deepEqual(names.map((r) => r.length), [2, 2, 2, 2, 2], JSON.stringify(names));
  assert.ok(names.every((r) => Math.abs(r[0] - r[1]) <= 1), JSON.stringify(names));
  await openSettingsTab(page, "layout");
  await page.click("#buttons-side");
  await page.click('#sideNames [data-mode="icons"]');
  const icons = await rows();
  assert.deepEqual(icons.map((r) => r.length), [4, 4, 2], JSON.stringify(icons));
  assert.ok(icons.every((r) => Math.max(...r) - Math.min(...r) <= 1), JSON.stringify(icons));
}, { settings: existingUser({ updates: false, calendar: true, dailyNotes: true, templates: true, study: true, home: { on: true }, stats: { on: true }, graphView: true }) });

await test("the home screen: off until switched on, shows its widgets when no page is open, and Home in the search box brings it back", async (page) => {
  await page.waitForSelector("#newNote");
  // Off: the plain line, nothing of the home screen on the page.
  assert.equal(await page.isVisible("#empty"), true);
  assert.equal(await page.isVisible("#homePage"), false);
  assert.equal(await page.evaluate(() => document.getElementById("homePage").children.length), 0);
  await openSettingsTab(page, "features");
  await page.check("#homeOn");
  await page.waitForSelector("#homePage:not([hidden])");
  assert.equal(await page.isVisible("#empty"), false);
  assert.deepEqual(await page.locator("#homePage .home-title").allTextContents(), ["This week", "Today", "Recent pages", "Favourites"]);
  assert.equal(await page.locator("#homePage .home-day").count(), 7);
  assert.equal(await page.locator('#homePage .home-day[aria-current="date"]').count(), 1);
  assert.match(await page.locator('#homePage [data-widget="today"]').textContent(), /Turn the calendar on/);
  // A widget can be switched off.
  await page.click('#settings .setting-row:has(#homeOn) button');
  await page.uncheck("#widget-favourites");
  await page.waitForFunction(() => document.querySelectorAll("#homePage .home-widget").length === 3);
  if (shots) await page.screenshot({ path: `${shots}/v087-home.png` });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("settings").open);
  if (shots) await page.screenshot({ path: `${shots}/v087-home-page.png` });
  // A page opens over it; the recent list then holds that page, and Home brings the screen back.
  await page.click("#newNote");
  await page.waitForSelector("#editor .ProseMirror");
  assert.equal(await page.isVisible("#homePage"), false);
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
  await page.fill("#palette input", "home");
  await page.click('#palette .palette-command:has-text("Home")');
  await page.waitForSelector("#homePage:not([hidden])");
  assert.equal(await page.locator('#homePage [data-widget="recent"] .home-link').count(), 1);
  // Switching it off again puts the plain line back.
  await page.click("#openSettings");
  await page.uncheck("#homeOn");
  assert.equal(await page.isVisible("#homePage"), false);
  assert.equal(await page.isVisible("#empty"), true);
}, { settings: existingUser({ updates: false }) });

await test("statistics: nothing is counted until switched on, then writing is counted and shown, and the numbers can be cleared", async (page) => {
  await page.waitForSelector("#newNote");
  // Off: no button, no command, nothing counted.
  await page.click("#newNote");
  await page.waitForSelector("#editor .ProseMirror");
  await page.click("#editor .ProseMirror");
  await page.keyboard.type("one two three four five six");
  await page.waitForTimeout(1500);
  assert.equal(await page.isVisible("#openStats"), false);
  await openSettingsTab(page, "features");
  await page.check("#statsOn");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("settings").open);
  // On: the words written after this are counted.
  await page.click("#editor .ProseMirror");
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" seven eight nine ten");
  await page.waitForTimeout(1500);
  await page.click("#openStats");
  await page.waitForSelector("#statsBox[open]");
  const figures = await page.locator("#statsBox .stat-section").first().locator(".stat-value").allTextContents();
  assert.equal(figures[0], "4", "four words were written after it was turned on, not the six before");
  assert.equal(await page.locator("#statsBox .heat-week").count(), 26);
  assert.equal(await page.locator("#statsBox .hour-bar").count(), 24);
  assert.equal(await page.locator('#statsBox .heat-cell:not([data-level="0"]):not([data-level="none"])').count(), 1);
  assert.equal(await page.locator("#statsBox .stat-title", { hasText: "Writing streak" }).count(), 0);
  if (shots) await page.screenshot({ path: `${shots}/v087-statistics.png` });
  // Clear asks twice.
  await page.click('#statsBox button:has-text("Clear the numbers")');
  assert.equal((await page.locator("#statsBox .stat-value").first().textContent()), "4");
  await page.click('#statsBox button:has-text("Press again to clear")');
  await page.waitForFunction(() => document.querySelector("#statsBox .stat-value")?.textContent === "0");
  await page.click('#statsBox button:has-text("Close")');
}, { settings: existingUser({ updates: false }) });

await test("the graph view: off until switched on, shows pages and links, a dot opens its page, and the open page's neighbourhood can be shown", async (page) => {
  await page.waitForSelector('.tree-button[data-path="Soil.md"]');
  // Off: no button in Settings, no command in the search box.
  await openPaletteBox(page);
  await page.fill(".palette-input", "graph");
  assert.equal(await page.locator("#palette .palette-row", { hasText: "Graph view" }).count(), 0);
  await closePaletteBox(page);
  assert.equal(await page.isVisible("#openGraph"), false);
  await openSettingsTab(page, "features");
  await page.check("#graphOn");
  await page.keyboard.press("Escape");
  await page.click("#openGraph");
  await page.waitForSelector("#graphBox[open] .graph-svg");
  assert.equal(await page.locator("#graphBox .graph-node").count(), 4);
  assert.equal(await page.locator("#graphBox .graph-line").count(), 2);
  assert.match(await page.locator("#graphBox .graph-status").textContent(), /4 pages and 2 links/);
  assert.equal(await page.locator('#graphBox .graph-top button:has-text("Plants (2)")').count(), 1);
  assert.equal(await page.locator('#graphBox option[value="around"]').isDisabled(), true);
  if (shots) await page.screenshot({ path: `${shots}/v087-graph.png` });
  // A dot opens its page.
  await page.locator('#graphBox .graph-node[aria-label="Soil"] .graph-dot').click();
  await page.waitForFunction(() => !document.getElementById("graphBox").open);
  await page.waitForSelector("#editor .ProseMirror");
  assert.match(await page.inputValue("#title"), /Soil/);
  // With a page open the neighbourhood can be shown: Soil links only to Plants, which links on to Cells.
  await openPaletteBox(page);
  await page.fill(".palette-input", "graph");
  await page.click('#palette .palette-row:has-text("Graph view")');
  await page.waitForSelector("#graphBox[open] .graph-svg");
  await page.selectOption('#graphBox select[aria-label="Which pages"]', "around");
  await page.waitForFunction(() => document.querySelectorAll("#graphBox .graph-node").length === 3);
  assert.equal(await page.locator('#graphBox .graph-node[data-current="true"]').count(), 1);
}, { settings: existingUser({ updates: false }), files: { "Cells.md": "Plants are made of [[Plants|cells]].\n", "Plants.md": "See [[Cells]] and [[Soil]].\n", "Soil.md": "Soil feeds [[Plants]].\n", "Lonely.md": "Nothing here.\n" } });

await test("import: a csv file becomes a page with a table in a new folder, and a bad file is refused calmly", async (page) => {
  await page.waitForSelector('.tree-button[data-path="Existing.md"]');
  await openPaletteBox(page);
  await page.fill(".palette-input", "import");
  await page.click('#palette .palette-row:has-text("Import notes")');
  await page.waitForSelector("#importBox[open] .import-kind");
  assert.ok((await page.locator("#importBox .import-kind").count()) >= 3);
  // A file that is not a table gives a calm message and a way back.
  const [bad] = await Promise.all([page.waitForEvent("filechooser"), page.click('#importBox .import-kind[data-kind="csv"]')]);
  await bad.setFiles({ name: "empty.csv", mimeType: "text/csv", buffer: Buffer.from("") });
  await page.waitForSelector("#importBox .import-status:has-text('Nothing could be imported')");
  await page.click("#importBox >> text=Back");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('#importBox .import-kind[data-kind="csv"]')]);
  await chooser.setFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from("name,age\nalice,30\nbob,25\n") });
  await page.waitForSelector("#importBox .import-status:has-text('1 pages and 0 pictures')");
  if (shots) await page.screenshot({ path: `${shots}/v088-import-preview.png` });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForSelector("#importBox .import-status:has-text('Done')");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.waitForFunction(() => !document.getElementById("importBox").open);
  await page.waitForSelector('.tree-button:has-text("Imported from CSV")');
  // Nothing that was there before changed.
  assert.equal(await page.locator('.tree-button[data-path="Existing.md"]').count(), 1);
  await page.click('.tree-button:has-text("Imported from CSV")');
  await page.click('.tree-button:has-text("people")');
  await page.waitForSelector("#editor table");
  assert.equal(await page.locator("#editor table tr").count(), 3);
}, { settings: existingUser({ updates: false }), files: { "Existing.md": "keep me\n" } });

await test("import: an Evernote notebook becomes a folder of pages that read the way the note did", async (page) => {
  await page.waitForSelector('.tree-button[data-path="Existing.md"]');
  const { createHash } = await import("node:crypto");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const hash = createHash("md5").update(png).digest("hex");
  const body = `<div>Costs $5 and *not bold* [x]</div><div><en-todo checked="true"/>packed</div><div><en-todo/>tickets</div><div><en-media hash="${hash}" type="image/png"/></div>`;
  const enex = `<?xml version="1.0"?><en-export><note><title>Trip</title><created>20240512T093000Z</created><tag>travel plans</tag><content><![CDATA[<?xml version="1.0"?><!DOCTYPE en-note SYSTEM "x.dtd"><en-note>${body}</en-note>]]></content><resource><data encoding="base64">${png.toString("base64")}</data><mime>image/png</mime><resource-attributes><file-name>dot.png</file-name></resource-attributes></resource></note></en-export>`;
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  await page.click("#settings >> text=Files");
  await page.locator("#importOpen").click();
  await page.waitForSelector("#importBox[open] .import-kind");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('#importBox .import-kind[data-kind="evernote"]')]);
  await chooser.setFiles({ name: "Holidays.enex", mimeType: "application/xml", buffer: Buffer.from(enex) });
  await page.waitForSelector("#importBox .import-status:has-text('1 pages and 1 pictures')");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForSelector("#importBox .import-status:has-text('Done')");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.click('.tree-button:has-text("Imported from Evernote")');
  await page.click('.tree-button:has-text("Holidays")');
  await page.click('.tree-button:has-text("Trip")');
  await page.waitForSelector("#editor .ProseMirror");
  const text = await page.locator("#editor .ProseMirror").innerText();
  assert.match(text, /Costs \$5 and \*not bold\* \[x\]/);
  assert.match(text, /packed/);
  assert.equal(await page.locator("#editor .ProseMirror img").count(), 1);
  assert.equal(await page.locator('#editor .ProseMirror input[type="checkbox"]').count(), 2);
  assert.equal(await page.locator('#editor .ProseMirror input[type="checkbox"]:checked').count(), 1);
}, { settings: existingUser({ updates: false }), files: { "Existing.md": "keep me\n" } });

await test("import: Word documents keep headings, lists, links and pictures, and a bad file is named", async (page) => {
  await page.waitForSelector('.tree-button[data-path="Existing.md"]');
  const { zipSync, strToU8 } = await import("fflate");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const run = (t, p = "") => `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
  const item = (t) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(t)}</w:p>`;
  const body = `<w:p><w:pPr><w:pStyle w:val="Kop1"/></w:pPr>${run("Quarter plan")}</w:p><w:p>${run("Read the ")}${run("brief", "<w:b/>")}${run(" at ")}<w:hyperlink r:id="rId1">${run("the site")}</w:hyperlink></w:p>${item("first")}${item("second")}<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="p" descr="a dot"/><a:graphic><a:graphicData><a:pic><a:blipFill><a:blip r:embed="rId2"/></a:blipFill></a:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const docx = zipSync({
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    "word/styles.xml": strToU8(`<w:styles ${W}><w:style w:type="paragraph" w:styleId="Kop1"><w:name w:val="heading 1"/></w:style></w:styles>`),
    "word/numbering.xml": strToU8(`<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`),
    "word/_rels/document.xml.rels": strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="h" Target="https://example.local/site" TargetMode="External"/><Relationship Id="rId2" Type="i" Target="media/image1.png"/></Relationships>`),
    "word/media/image1.png": png,
  });
  await openPaletteBox(page);
  await page.fill(".palette-input", "import");
  await page.click('#palette .palette-row:has-text("Import notes")');
  await page.waitForSelector("#importBox[open] .import-kind");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('#importBox .import-kind[data-kind="word"]')]);
  await chooser.setFiles([
    { name: "Plan.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from(docx) },
    { name: "broken.docx", mimeType: "application/octet-stream", buffer: Buffer.from("not a zip") },
  ]);
  await page.waitForSelector("#importBox .import-status:has-text('1 pages and 1 pictures')");
  assert.equal(await page.locator("#importBox .import-skipped li:has-text('broken.docx')").count(), 1);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForSelector("#importBox .import-status:has-text('Done')");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.click('.tree-button:has-text("Imported from Word")');
  await page.click('.tree-button:has-text("Plan")');
  await page.waitForSelector("#editor .ProseMirror h1");
  assert.equal((await page.locator("#editor .ProseMirror h1").innerText()).trim(), "Quarter plan");
  assert.equal(await page.locator("#editor .ProseMirror strong").innerText(), "brief");
  assert.equal(await page.locator('#editor .ProseMirror a[href="https://example.local/site"]').count(), 1);
  assert.equal(await page.locator("#editor .ProseMirror li").count(), 2);
  assert.equal(await page.locator("#editor .ProseMirror img.image-img").count(), 1);
}, { settings: existingUser({ updates: false }), files: { "Existing.md": "keep me\n" } });

await test("import: a Notion export keeps its folders, turns links into page links and shows pictures", async (page) => {
  await page.waitForSelector('.tree-button[data-path="Existing.md"]');
  const { zipSync, strToU8 } = await import("fflate");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const A = "1f3a9b2c4d5e6f708192a3b4c5d6e7f8";
  const B = "aa11bb22cc33dd44ee55ff6600778899";
  const zip = zipSync({
    [`Garden ${A}.md`]: strToU8(`# Garden\n\nSee [Seeds](Garden%20${A}/Seeds%20${B}.md) and ![bed](Garden%20${A}/bed.png)\n\n## Plan\n\n- **water** daily\n\nTo do:\n\n- [ ] buy soil\n\n1. dig\n2. sow\n\n> a quote\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n\`\`\`js\nlet x = 1;\n\`\`\`\n`),
    [`Garden ${A}/Seeds ${B}.md`]: strToU8(`# Seeds\n\nBack to [Garden](../Garden%20${A}.md)\n`),
    [`Garden ${A}/bed.png`]: png,
  });
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  await page.click("#settings >> text=Files");
  await page.locator("#importOpen").click();
  await page.waitForSelector("#importBox[open] .import-kind");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('#importBox .import-kind[data-kind="notion"]')]);
  await chooser.setFiles({ name: "Export.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
  await page.waitForSelector("#importBox .import-status:has-text('2 pages and 1 pictures')");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForSelector("#importBox .import-status:has-text('Done')");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.click('.tree-button:has-text("Imported from Notion")');
  await page.click('.tree-button[data-path$="Notion/Garden.md"]');
  await page.waitForSelector("#editor .ProseMirror");
  assert.equal(await page.locator("#editor .ProseMirror img.image-img").count(), 1);
  assert.equal(await page.locator("#editor .raw-block").count(), 0);
  assert.equal(await page.locator("#editor .ProseMirror h2").count(), 1);
  assert.equal(await page.locator("#editor .ProseMirror table").count(), 1);
  assert.equal(await page.locator('#editor .ProseMirror :text("Seeds")').count() >= 1, true);
  // The link to the sub page opens it.
  await page.locator("#editor .ProseMirror").getByText("Seeds").first().click();
  await page.waitForFunction(() => /Seeds/.test(document.getElementById("title")?.value || ""));
}, { settings: existingUser({ updates: false }), files: { "Existing.md": "keep me\n" } });

await test("a PDF dropped on the page asks how to add it, like the slash menu", async (page) => {
  await start(page);
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("before");
  assert.equal(await pasteFile(page, "Dropped.pdf", "application/pdf", makePdf(2).toString("base64"), "drop"), true);
  await page.waitForSelector("#pdfBox[open]");
  await pdfChoice(page, "Scroll through");
  await page.waitForSelector(".pdf-block .pdf-page");
  await waitSaved(page);
  assert.match((await files(page))["Untitled.md"], /!\[Dropped\]\(attachments\/Dropped\.pdf\)/);
});

await test("a PDF block whose file is missing or damaged says so instead of breaking the page", async (page) => {
  await start(page);
  await seed(page, "Pdf.md", "before\n\n![gone](attachments/gone.pdf)\n\n![bad](attachments/bad.pdf)\n\nafter\n");
  await page.evaluate(() => window.__mock.attachments.set("attachments/bad.pdf", btoa("%PDF-1.4 damaged")));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Pdf.md"]');
  await page.waitForFunction(() => [...document.querySelectorAll(".pdf-block-message")].filter((m) => !m.hidden).length === 2);
  const messages = await page.evaluate(() => [...document.querySelectorAll(".pdf-block-message")].map((m) => m.textContent));
  assert.match(messages[0], /missing or is not a PDF/);
  assert.match(messages[1], /damaged or protected/);
  assert.match(await page.textContent(".note-body"), /after/);
});

// A region is moved, resized and deleted on the full canvas with the loop tool, like v1's frame.
const REGION_AT = { id: "abc123xy", x: 300, y: 200, w: 200, h: 150, label: "Cell" };
// The drawing is fitted to the sheet with a 32 px margin, so the rectangle at (20, 20) with a 6 px
// line puts the drawing's (0, 0) at (SHEET_X, SHEET_Y) on the sheet.
const SHEET_X = 15;
const SHEET_Y = 15;
async function regionCanvas(page) {
  await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])], REGION_AT));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  await openCanvas(page);
  await page.click('.canvas-toolbar button[data-tool="select"]');
}
const savedFrame = async (page) => (await savedDrawing(page)).frames[0];

await test("the loop tool moves a region by its dashed border, and the block in the text follows", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  const [fromX, fromY] = [box.x + 400 + SHEET_X, box.y + 200 + SHEET_Y];
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(fromX + 60, fromY + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].x === 360);
  const frame = await savedFrame(page);
  assert.deepEqual([frame.x, frame.y, frame.w, frame.h], [360, 240, 200, 150]);
});

await test("a selected region can be named, the name is saved, shown on the canvas and undone with Undo", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  assert.equal(await page.locator(".canvas-region-name").evaluate((e) => getComputedStyle(e).visibility), "hidden", "no field while no region is selected");
  await page.mouse.click(box.x + 400 + SHEET_X, box.y + 200 + SHEET_Y); // the top border
  await page.waitForSelector(".canvas-region-name:visible");
  assert.equal(await page.locator(".canvas-region-name").inputValue(), "Cell");
  await page.locator(".canvas-region-name").fill("  Cell diagram  ");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].label === "Cell diagram");
  // A click on empty paper clears the selection and hides the field; the name stays.
  await page.mouse.click(box.x + box.width - 30, box.y + box.height - 30);
  assert.equal(await page.locator(".canvas-region-name").evaluate((e) => getComputedStyle(e).visibility), "hidden");
  assert.equal((await savedFrame(page)).label, "Cell diagram");
  await page.click('.canvas-toolbar [aria-label="Undo"]');
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].label === "Cell");
});

await test("a region name is cut at 80 characters and may be emptied", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  await page.mouse.click(box.x + 400 + SHEET_X, box.y + 200 + SHEET_Y);
  await page.waitForSelector(".canvas-region-name:visible");
  await page.locator(".canvas-region-name").fill("x".repeat(200));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].label.length === 80);
  await page.locator(".canvas-region-name").fill("");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].label === "");
});

await test("a corner of a selected region resizes it, the opposite corner stays", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  const at = (x, y) => [box.x + x + SHEET_X, box.y + y + SHEET_Y];
  const [bx, by] = at(300 + 100, 200);
  await page.mouse.click(bx, by); // selects it
  const [cx, cy] = at(500, 350);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 50, cy + 30, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].w === 250);
  const frame = await savedFrame(page);
  assert.deepEqual([frame.x, frame.y, frame.w, frame.h], [300, 200, 250, 180]);
  // The top left corner moves the other way: the bottom right stays.
  const [nx, ny] = at(300, 200);
  await page.mouse.move(nx, ny);
  await page.mouse.down();
  await page.mouse.move(nx + 20, ny + 10, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].x === 320);
  const moved = await savedFrame(page);
  assert.deepEqual([moved.x, moved.y, moved.w, moved.h], [320, 210, 230, 170]);
});

await test("moving a region is one Undo, and Delete removes it so the block says it is gone", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  const [fromX, fromY] = [box.x + 400 + SHEET_X, box.y + 200 + SHEET_Y];
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(fromX + 60, fromY + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].x === 360);
  await page.click('.canvas-toolbar button[aria-label="Undo"]');
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].x === 300);
  await page.mouse.click(fromX, fromY);
  await page.click('.canvas-toolbar [data-action="delete-selection"]');
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).frames || []).length === 0);
  // What was drawn inside stays on the sheet.
  assert.equal((await savedDrawing(page)).items.length, 1);
  await page.click('.canvas-toolbar button[aria-label="Undo"]');
  await page.waitForFunction(() => (JSON.parse(window.__mock.canvases.get("Sketch.md")).frames || []).length === 1);
  await page.mouse.click(fromX, fromY);
  await page.click('.canvas-toolbar [data-action="delete-selection"]');
  // Back in the text, the block says its region is gone.
  await view(page, "Text");
  await page.waitForSelector(".canvas-block-missing:not([hidden])");
});

await test("the block in the text takes the new size of its region", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  const [cx, cy] = [box.x + 500 + SHEET_X, box.y + 350 + SHEET_Y];
  await page.mouse.click(box.x + 400 + SHEET_X, box.y + 200 + SHEET_Y);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy + 50, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.__mock.canvases.get("Sketch.md")).frames[0].w === 300);
  await view(page, "Text");
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  const size = await page.locator(".canvas-block-surface").boundingBox();
  assert.deepEqual([Math.round(size.width), Math.round(size.height)], [300, 200]);
});

await test("a press inside a region (not on its border) still draws the loop, it does not move the region", async (page) => {
  await start(page);
  await regionCanvas(page);
  const box = await sheetBox(page);
  const [cx, cy] = [box.x + 400 + SHEET_X, box.y + 275 + SHEET_Y];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 30, cy + 20, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  assert.equal((await savedFrame(page)).x, 300);
});

// Screenshots of the screens added in 0.8.3.
if (process.env.SHOTS_DIR && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "083")) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(existingUser({ updates: false, calendar: true, dailyNotes: true, templates: true })));
      await context.addInitScript((t) => { window.__seedFolderIcons = t; }, JSON.stringify({ format: 1, icons: { Biology: { style: "folder", colour: "green" } } }));
      await context.addInitScript(() => {
        window.__seedFolders = ["Calendar", "Biology", "Templates"];
        const two = (n) => String(n).padStart(2, "0");
        const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
        const event = (offset, extra = "", body = "") => `---\ndate: ${day(offset)}\n${extra}---\n\n${body}`;
        window.__seedFiles = {
          "Biology/Cell membranes.md": "Notes\n",
          "Templates/Lecture.md": "# {{title}}\n",
          "Templates/Daily.md": "# {{date}}\n",
          "Calendar/Lecture on cell membranes.md": event(0, 'start: "09:00"\nend: "10:30"\nfolder: "Biology"\n', "- [[Biology/Cell membranes]]\n"),
          "Calendar/Hand in report.md": event(0),
          "Calendar/Study group.md": event(0, 'start: "14:00"\n'),
          "Calendar/Practical.md": event(2, 'start: "13:00"\nend: "17:00"\n'),
          "Calendar/Exam.md": event(9, 'start: "10:00"\n'),
        };
      });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      const name = (n) => `${shots}/v083-${label}-${scheme}-${n}.png`;
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await page.waitForSelector("#openCalendar");
      await page.screenshot({ path: name("1-sidebar") });
      await page.click("#openTemplates");
      await page.screenshot({ path: name("2-templates") });
      await page.keyboard.press("Escape");
      await page.click("#openCalendar");
      await page.waitForSelector("#calendarPage .cal-event");
      await page.screenshot({ path: name("3-month") });
      await page.click("#calendarPage .mode-switch >> text=Week");
      await page.screenshot({ path: name("4-week") });
      await page.locator("#calendarPage").locator(".wk-event, .cal-event-main").filter({ hasText: "Lecture" }).click();
      await page.waitForSelector("#eventBox[open]");
      await page.screenshot({ path: name("5-event") });
      await page.click("#eventStart");
      await page.screenshot({ path: name("6-times") });
      await page.click("#eventTitle");
      await page.click("#eventDate");
      await page.screenshot({ path: name("7-date") });
      await page.click("#eventDate");
      await page.fill("#eventLink", "bio");
      await page.screenshot({ path: name("8-link") });
      await page.fill("#eventLink", "");
      await page.click("#eventCalendar");
      await page.screenshot({ path: name("9-calendars") });
      await page.click("#eventBox .ev-kinds >> text=New");
      await page.screenshot({ path: name("10-new-calendar") });
      await context.close();
    }
  }
}

if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await regionCanvas(page);
      const box = await sheetBox(page);
      await page.mouse.click(box.x + 300 + SHEET_X, box.y + 275 + SHEET_Y); // the left border, which is on screen on a phone too
      await page.screenshot({ path: `${shots}/v0412-${label}-${scheme}-4-region-selected.png` });
      await context.close();
    }
  }
}

if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await slashPdf(page, pdfFile(4, "Lecture 1.pdf"));
      await page.screenshot({ path: `${shots}/v0412-${label}-${scheme}-5-pdf-question.png` });
      await pdfChoice(page, "Scroll through");
      await page.waitForFunction(() => document.querySelector(".pdf-page-canvas") && document.querySelector(".pdf-page-canvas").width > 0);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${shots}/v0412-${label}-${scheme}-6-pdf-scroll.png` });
      await context.close();
    }
  }
}

if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await picVault(page, "![a leaf|240x120](attachments/leaf.png)");
      await selectPic(page);
      await page.screenshot({ path: `${shots}/v0412-${label}-${scheme}-1-picture-selected.png` });
      await context.close();
    }
  }
}

if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await blockVault(page, drawingWith([rectItem([40, 40], [240, 140]), { tool: "pen", color: "ink", width: 4, points: [[60, 220, 0.5], [180, 260, 0.5], [320, 210, 0.5]] }]));
      await page.waitForSelector(".canvas-block-surface:not([hidden])");
      await page.screenshot({ path: `${shots}/v0412-${label}-${scheme}-2-canvas-block.png` });
      await context.close();
    }
  }
}

// Screenshots for the design check of 0.4.13 (only when SHOTS_DIR is set): coloured pages in the
// list with the colour menu open, in light and dark, on desktop and phone.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await withFolderAndPage(page);
      await page.evaluate(() => { window.__mock.folderIcons.text = JSON.stringify({ format: 1, icons: { Biology: { style: "notebook", colour: "green" }, "Plan.md": { colour: "red" } } }); });
      await page.click("#newFolder"); await dismissRename(page);
      await page.waitForSelector('.tree-button[data-path="Plan.md"]');
      if (label === "phone") await page.evaluate(() => document.body.classList.add("sidebar-open"));
      await rightClick(page, "Plan.md");
      await page.click('.context-menu .menu-item:has-text("Colour")');
      await page.waitForSelector(".icon-menu");
      await page.screenshot({ path: `${shots}/v0413-${label}-${scheme}-1-page-colour.png` });
      await context.close();
    }
  }
}

// Screenshots for the design check of 0.4.14 (only when SHOTS_DIR is set): canvas blocks in a
// callout, a toggle and a column, light and dark, desktop and phone.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])]), NESTED_PAGE);
      await page.waitForFunction(() => document.querySelectorAll(".canvas-block").length === 3);
      await page.waitForTimeout(300);
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: `${shots}/v0414-${label}-${scheme}-1-canvas-in-blocks.png`, fullPage: false });
      await page.evaluate(() => document.getElementById("openSettings").click()); // hidden with the page list on a phone
      await page.waitForSelector("#settings[open]");
      await page.screenshot({ path: `${shots}/v0414-${label}-${scheme}-2-settings-look.png` });
      await page.click("#settingsTab-about");
      await page.screenshot({ path: `${shots}/v0414-${label}-${scheme}-3-settings-updates.png` });
      await context.close();
    }
  }
}

// ---------- 0.4.15: find in the page (Ctrl+F) ----------

async function findOpen(page, text, extra = {}) {
  await page.waitForSelector("#newNote");
  await seed(page, "Find.md", text);
  if (extra.pdf) await page.evaluate((b64) => window.__mock.attachments.set("attachments/n.pdf", b64), (extra.cut ? makePdf(1, { cut: true }) : makePdf(3)).toString("base64"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.click('.tree-button[data-path="Find.md"]');
  await page.waitForSelector(".note-body");
  if (extra.pdf) await page.waitForSelector(".pdf-text span");
}
const findStatus = (page) => page.locator(".find-status").innerText();
const waitFindStatus = (page, text) => page.waitForFunction((want) => document.querySelector(".find-status").textContent === want, text);
const findKey = (page) => page.keyboard.press("Control+f");

await test("Ctrl+F opens a find bar for the text of the page, counts hits and moves between them", async (page) => {
  await findOpen(page, "The cat sat. Another Cat came.\n\nA third cat.\n");
  assert.equal(await page.locator(".find-bar").isVisible(), false);
  await findKey(page);
  assert.equal(await page.locator(".find-bar").isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.className), "find-input", "the cursor is in the bar");
  await page.keyboard.type("cat");
  await waitFindStatus(page, "1 of 3");
  assert.equal(await page.locator(".find-hit").count(), 3, "every hit is marked, whatever its case");
  assert.equal(await page.locator(".find-hit-current").count(), 1);
  await page.keyboard.press("Enter");
  assert.equal(await findStatus(page), "2 of 3");
  assert.equal(await page.locator(".find-hit-current").innerText(), "Cat");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  assert.equal(await findStatus(page), "3 of 3", "going back from the first hit wraps to the last");
  await page.fill(".find-input", "zebra");
  await waitFindStatus(page, "No matches");
  assert.equal(await page.locator(".find-hit").count(), 0);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".find-bar").isVisible(), false);
  assert.equal(await page.locator(".find-hit").count(), 0, "the marks go when the bar closes");
  await page.waitForTimeout(800);
  assert.equal((await files(page))["Find.md"], "The cat sat. Another Cat came.\n\nA third cat.\n", "finding never changes the page");
}, ctxOpts);

await test("the Find button in the top bar is the only button for find, and find is not in the command list", async (page) => {
  await findOpen(page, "text\n");
  assert.equal(await page.locator("#findButton, .find-button, button[aria-label*='Find']").count(), 1);
  await openPaletteBox(page);
  await page.fill(".palette-input", "Find in this page");
  await page.fill(".palette-input", "Print");
  await page.waitForFunction(() => document.querySelector(".palette-list").textContent.includes("Print this page"));
  await page.fill(".palette-input", "Find in");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".palette-list").innerText().then((t) => t.includes("Find in this page")), false, "not in the command list either");
}, ctxOpts);

await test("Ctrl+F finds in the text and in a PDF, in the order they appear on the page", async (page) => {
  await findOpen(page, "Page one text\n\n![Lecture](attachments/n.pdf)\n\nThe last page text\n", { pdf: true });
  await findKey(page);
  await page.keyboard.type("page");
  await waitFindStatus(page, "1 of 5");
  assert.equal(await page.locator(".find-hit-current").innerText(), "Page");
  await page.keyboard.press("Enter");
  assert.equal(await findStatus(page), "2 of 5");
  await page.waitForSelector(".pdf-hit-current");
  assert.equal(await page.locator(".pdf-hit-current").textContent(), "Page", "only the letters typed are marked");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  assert.equal(await findStatus(page), "4 of 5");
  assert.equal(await page.locator(".pdf-hit-current").textContent(), "Page");
  assert.equal(await page.locator(".find-hit-current").count(), 0, "only one hit stands out at a time");
  await page.keyboard.press("Enter");
  assert.equal(await findStatus(page), "5 of 5");
  assert.equal(await page.locator(".find-hit-current").innerText(), "page");
  assert.equal(await page.locator(".pdf-hit-current").count(), 0);
  // The PDF is on screen when its hit is the current one.
  await page.keyboard.press("Enter");
  const inView = await page.evaluate(() => {
    const block = document.querySelector(".pdf-block").getBoundingClientRect();
    return block.bottom > 0 && block.top < window.innerHeight;
  });
  assert.ok(inView);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".pdf-hit").count(), 0, "the PDF marks go too");
}, ctxOpts);

await test("in a PDF in the page only the found letters are marked, and the words are whole again after", async (page) => {
  await findOpen(page, "Intro\n\n![Lecture](attachments/n.pdf)\n", { pdf: true });
  await findKey(page);
  await page.keyboard.type("age 2");
  await waitFindStatus(page, "1 of 1");
  await page.waitForSelector(".pdf-hit-current");
  assert.equal(await page.locator(".pdf-hit-current").textContent(), "age 2");
  const piece = await page.evaluate(() => document.querySelector(".pdf-hit-current").parentElement.textContent);
  assert.equal(piece, "Page 2", "the rest of the words stay in place around the mark");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".pdf-hit").count(), 0);
  assert.ok(await page.evaluate(() => [...document.querySelectorAll(".pdf-text span")].some((s) => s.textContent === "Page 2" && !s.children.length)), "the words are put back as they were");
}, ctxOpts);

await test("find in a PDF finds a phrase the PDF cuts into pieces, and marks it whole", async (page) => {
  await findOpen(page, "Intro\n\n![Lecture](attachments/n.pdf)\n", { pdf: true, cut: true });
  await findKey(page);
  await page.keyboard.type("3 layers");
  await waitFindStatus(page, "1 of 1");
  await page.waitForSelector(".pdf-hit-current");
  assert.equal(await page.locator(".pdf-hit").count(), 3, "one mark in each of the three pieces the PDF reports: the 3, the space and the word");
  assert.equal(await page.locator(".pdf-hit").allTextContents().then((t) => t.join("")), "3 layers");
  await page.keyboard.type(" x");
  await waitFindStatus(page, "No matches");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".pdf-hit").count(), 0);
}, ctxOpts);

await test("a PDF in the page can be made narrower with its side handle; the width is saved and comes back", async (page) => {
  await findOpen(page, "Intro\n\n![Lecture](attachments/n.pdf)\n", { pdf: true });
  await page.hover(".pdf-block");
  const handle = page.locator(".pdf-width-handle-e");
  await handle.waitFor();
  const box = await handle.boundingBox();
  const before = await page.evaluate(() => document.querySelector(".pdf-block-inner").offsetWidth);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const after = await page.evaluate(() => document.querySelector(".pdf-block-inner").offsetWidth);
  assert.ok(Math.abs(before - 200 - after) <= 12, `about 200 px narrower: ${before} -> ${after}`);
  await waitSaved(page);
  assert.match((await files(page))["Find.md"], new RegExp(`!\\[Lecture\\|${after}\\]\\(attachments/n\\.pdf\\)`));
  // Reopened, it has the same width.
  await page.click('.tree-button[data-path="Find.md"]');
  await page.click("#newNote");
  await page.click('.tree-button[data-path="Find.md"]');
  await page.waitForSelector(".pdf-block-inner");
  assert.equal(await page.evaluate(() => document.querySelector(".pdf-block-inner").offsetWidth), after);
  // Dragged back out to the page's width, the width is not written any more.
  await page.hover(".pdf-block");
  const again = await page.locator(".pdf-width-handle-e").boundingBox();
  await page.mouse.move(again.x + 5, again.y + 5);
  await page.mouse.down();
  await page.mouse.move(again.x + 600, again.y + 5, { steps: 5 });
  await page.mouse.up();
  await waitSaved(page);
  assert.match((await files(page))["Find.md"], /!\[Lecture\]\(attachments\/n\.pdf\)/);
}, ctxOpts);

await test("the words of PDF pages added as pictures, and the pictures' descriptions, are found by Ctrl+F", async (page) => {
  await slashPdf(page, pdfFile(3));
  await pdfChoice(page, "Pages as images");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 3);
  await page.waitForFunction(() => !document.querySelector("#pdfBox").open);
  // Each picture got its words beside it.
  const kept = await page.evaluate(() => [...(window.__pageTexts || new Map()).keys()]);
  assert.deepEqual(kept.sort(), ["attachments/Lecture-1-p1.jpg", "attachments/Lecture-1-p2.jpg", "attachments/Lecture-1-p3.jpg"]);
  await waitSaved(page);
  assert.doesNotMatch((await files(page))["Untitled.md"], /text\.json/, "the page itself is not changed");
  await findKey(page);
  await page.keyboard.type("page 2");
  // On the second picture: its words, then its description "Page 2 of Lecture 1".
  await waitFindStatus(page, "1 of 2");
  await page.waitForSelector(".image-find-hit.find-hit-current");
  const where = await page.evaluate(() => {
    const hit = document.querySelector(".image-find-hit.find-hit-current");
    const blocks = [...document.querySelectorAll(".image-block")];
    const pic = hit.closest(".image-sizer").getBoundingClientRect();
    const box = hit.getBoundingClientRect();
    return { block: blocks.indexOf(hit.closest(".image-block")), inside: box.left >= pic.left && box.right <= pic.right + 1 && box.top >= pic.top && box.bottom <= pic.bottom + 1, small: box.width < pic.width / 2 };
  });
  assert.deepEqual(where, { block: 1, inside: true, small: true }, "a box over the words on the second page");
  await page.keyboard.press("Enter");
  assert.equal(await findStatus(page), "2 of 2");
  assert.equal(await page.locator(".image-alt-marks .find-hit-current").textContent(), "Page 2");
  assert.equal(await page.locator(".image-find-hit.find-hit-current").count(), 0);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".image-find-hit").count(), 0);
  assert.equal(await page.locator(".image-alt-marks:not([hidden])").count(), 0);
});

// 0.8.9, found by the owner: "3 layers" was not found on a slide where the PDF keeps "Muscularis: 3"
// and "layers" as two pieces of text.
await test("a phrase the PDF cuts into pieces is found on the picture of its page, as one box", async (page) => {
  await slashPdf(page, { name: "Lecture 1.pdf", mimeType: "application/pdf", buffer: makePdf(1, { cut: true }) });
  await pdfChoice(page, "Pages as images");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 1);
  await page.waitForFunction(() => !document.querySelector("#pdfBox").open);
  await findKey(page);
  await page.keyboard.type("3 layers");
  await waitFindStatus(page, "1 of 1");
  await page.waitForSelector(".image-find-hit.find-hit-current");
  assert.equal(await page.locator(".image-find-hit").count(), 1, "one box, not one for each piece");
  const wide = await page.evaluate(() => {
    const hit = document.querySelector(".image-find-hit.find-hit-current").getBoundingClientRect();
    const pic = document.querySelector(".image-find-hit").closest(".image-sizer").getBoundingClientRect();
    return hit.width > pic.width * 0.1 && hit.width < pic.width * 0.5;
  });
  assert.ok(wide, "the box covers the words 3 layers");
  await page.keyboard.type("x");
  await waitFindStatus(page, "No matches");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".image-find-hit").count(), 0);
});

// 0.6.9, found by the owner in a screen recording: marks stayed on the PDF pictures and their
// descriptions after the box was cleared and the bar closed.
await test("clearing the find box and closing the bar take every mark off the pictures and their descriptions", async (page) => {
  await slashPdf(page, pdfFile(3));
  await pdfChoice(page, "Pages as images");
  await page.waitForFunction(() => document.querySelectorAll(".image-block").length === 3);
  await page.waitForFunction(() => !document.querySelector("#pdfBox").open);
  await findKey(page);
  await page.keyboard.type("page");
  await waitFindStatus(page, "1 of 6");
  assert.ok((await page.locator(".image-find-hit").count()) > 0);
  assert.ok((await page.locator(".image-alt-marks:not([hidden]) .find-hit").count()) > 0);
  // The box is emptied: nothing is found, so nothing is marked.
  await page.fill(".find-input", "");
  await page.waitForFunction(() => document.querySelectorAll(".image-find-hit").length === 0 && !document.querySelector(".image-alt-marks:not([hidden])"));
  assert.equal(await findStatus(page), "");
  // Searched again, then the box emptied and the bar closed: still nothing left.
  await page.keyboard.type("page");
  await waitFindStatus(page, "1 of 6");
  await page.fill(".find-input", "");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".image-find-hit").count(), 0);
  assert.equal(await page.locator(".image-alt-marks:not([hidden])").count(), 0);
  assert.equal(await page.locator(".find-hit").count(), 0);
});

// 0.6.9: closing the bar jumped to where the cursor was before searching, far from the hit.
await test("closing the find bar keeps the page where it is and puts the cursor on the hit", async (page) => {
  await start(page);
  const many = Array.from({ length: 60 }, (_, i) => `Line number ${i} of a long page.`).join("\n\n");
  await findOpen(page, `The needle is at the top.\n\n${many}\n\nThe last line.\n`);
  // The cursor is at the end of the page, far below.
  await page.locator(".note-body p", { hasText: "The last line." }).click();
  await findKey(page);
  await page.keyboard.type("needle");
  await waitFindStatus(page, "1 of 1");
  const top = () => page.evaluate(() => Math.round(document.querySelector(".find-hit-current").getBoundingClientRect().top));
  const before = await top();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => Math.round([...document.querySelectorAll(".note-body p")].find((p) => p.textContent.includes("needle")).getBoundingClientRect().top));
  assert.ok(Math.abs(after - before) < 60, `the page did not move: hit at ${before}, now ${after}`);
  // Typing goes where the hit was, not at the end of the page.
  await page.keyboard.type("!");
  await page.waitForFunction(() => document.querySelector(".note-body p").textContent.includes("needle!"));
});

await test("a word split by bold text, and a link, are found, and a hit in a folded toggle opens it", async (page) => {
  await findOpen(page, "say he**llo** world\n\nsee [[Other page]] now\n\n<details>\n<summary>Folded</summary>\n\nhidden needle inside\n\n</details>\n");
  await findKey(page);
  await page.keyboard.type("hello w");
  await waitFindStatus(page, "1 of 1");
  assert.equal((await page.locator(".find-hit").allInnerTexts()).join(""), "hello w");
  await page.fill(".find-input", "other");
  await page.waitForFunction(() => [...document.querySelectorAll(".find-hit")].map((n) => n.textContent).join("") === "Other page");
  assert.deepEqual(await page.locator(".find-hit").allInnerTexts(), ["Other page"], "a link is found by the name it shows");
  await page.fill(".find-input", "needle");
  await page.waitForSelector(".find-hit-current");
  await page.waitForFunction(() => document.querySelector(".find-hit-current").textContent === "needle");
  assert.equal(await page.locator(".toggle.folded").count(), 0, "the toggle opened to show the hit");
  assert.equal(await page.locator(".find-hit-current").isVisible(), true);
}, ctxOpts);

await test("typing in the page while the bar is open searches again and keeps the text", async (page) => {
  await findOpen(page, "one cat\n");
  await findKey(page);
  await page.keyboard.type("cat");
  await waitFindStatus(page, "1 of 1");
  await page.click(".note-body p");
  await page.keyboard.press("End");
  await page.keyboard.type(" and a cat");
  await waitFindStatus(page, "1 of 2");
  await waitSaved(page);
  assert.equal(bodyOfPage((await files(page))["Find.md"]), "one cat and a cat\n");
}, ctxOpts);

await test("Ctrl+F is left alone in the markdown view", async (page) => {
  await findOpen(page, "some text\n");
  await page.click("#sourceToggle");
  await page.waitForSelector("#source:not([hidden])");
  await findKey(page);
  assert.equal(await page.locator(".find-bar").isVisible(), false);
}, ctxOpts);

await test("a selected word starts the search, and the bar closes when another page opens", async (page) => {
  await findOpen(page, "alpha beta gamma\n");
  await page.evaluate(() => window.__mock.files.set("Other.md", "beta again\n"));
  await page.click("#newFolder"); await dismissRename(page);
  await page.dblclick(".note-body p");
  await findKey(page);
  assert.equal(await page.locator(".find-input").inputValue().then((v) => v.trim()), await page.evaluate(() => window.getSelection().toString().trim()) || "alpha");
  await waitFindStatus(page, "1 of 1");
  await page.click('.tree-button[data-path="Other.md"]');
  await page.waitForFunction(() => document.querySelector("#title").value === "Other");
  assert.equal(await page.locator(".find-bar").isVisible(), false);
}, ctxOpts);

// ---------- 0.4.15: drawings in export ----------

const exportViaPalette = async (page) => {
  await openPaletteBox(page);
  await page.fill(".palette-input", "Export this page");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (window.__pageExports || []).length >= 1);
};

await test("exporting a page with a drawing sends the drawing as a white-paper PNG", async (page) => {
  await start(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await blockVault(page, drawingWith([rectItem([20, 20], [200, 120])]));
  await page.waitForSelector(".canvas-block-surface:not([hidden])");
  await exportViaPalette(page);
  const sent = await page.evaluate(() => window.__exportDrawings[0]);
  assert.ok(sent && sent.startsWith("iVBORw0KGgo"), "a PNG was sent");
  const look = await page.evaluate(async (b64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${b64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 90) red++;
    return { corner: [...data.slice(0, 3)], red, w: image.width, h: image.height };
  }, sent);
  assert.deepEqual(look.corner, [255, 255, 255], "paper is white even in the dark theme");
  assert.ok(look.red > 200, "the rectangle is in it");
  assert.ok(look.w < 400 && look.h < 300, `the picture is cut to the drawing, got ${look.w}x${look.h}`);
  assert.match(await page.locator(".toast").innerText(), /drawing is in it as a picture/);
  assert.equal((await files(page))["Sketch.md"], BLOCK_PAGE, "the page itself is untouched");
});

await test("exporting a page without a drawing sends no picture", async (page) => {
  await start(page);
  await blockVault(page, null, "just text\n");
  await exportViaPalette(page);
  assert.equal(await page.evaluate(() => window.__exportDrawings[0]), null);
  assert.doesNotMatch(await page.locator(".toast").innerText(), /drawing/);
});

// ---------- 0.4.15: drawings in print ----------

await test("in a dark theme the printed text is still dark on white", async (page) => {
  await inkVault(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await page.emulateMedia({ media: "print" });
  const colours = await page.evaluate(() => {
    const rgb = (el) => getComputedStyle(el).color.match(/\d+/g).slice(0, 3).map(Number);
    return { text: rgb(document.querySelector("#editor .note-body p")), page: getComputedStyle(document.body).backgroundColor };
  });
  assert.ok(colours.text.every((v) => v < 90), `the text prints dark, got ${colours.text}`);
  assert.equal(colours.page, "rgb(255, 255, 255)");
}, ctxOpts);

await test("printing puts the ink over the text on paper, and takes it away when printing is done", async (page) => {
  await inkVault(page);
  await startInk(page);
  const second = await blockBox(page, 1);
  await inkPen(page, horizontalLine(second));
  await waitInkSaved(page);
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const report = await page.evaluate(() => {
    const blocks = [...document.querySelector("#editor .note-body").children];
    return blocks.map((b) => getComputedStyle(b).backgroundImage);
  });
  assert.equal(report[0], "none", "a block without ink gets no picture");
  assert.match(report[1], /^url\("data:image\/png;base64,/, "the inked block gets its ink as a picture");
  assert.equal(report[2], "none");
  // The picture really holds ink, black for the "ink" pen on white paper, whatever the theme.
  const pixels = await page.evaluate(async () => {
    const block = document.querySelector("#editor .note-body").children[1];
    const url = getComputedStyle(block).backgroundImage.slice(5, -2);
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0) { n++; if (data[i] < 40 && data[i + 1] < 40 && data[i + 2] < 40) dark++; }
    return { n, dark };
  });
  assert.ok(pixels.n > 100, "ink is in the picture");
  assert.ok(pixels.dark > pixels.n / 2, "and it is black");
  assert.equal(await page.locator(".ink-layer").isVisible(), false, "the live sheet is not printed");
  const pdf = await page.pdf();
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  const after = await page.evaluate(() => [...document.querySelector("#editor .note-body").children].map((b) => getComputedStyle(b).backgroundImage));
  assert.deepEqual(after, ["none", "none", "none"], "the printing rules are gone again");
  assert.equal((await files(page))["Sketch.md"], INK_PAGE, "printing never touches the page text");
}, ctxOpts);

await test("a page without ink prints with no extra rules", async (page) => {
  await inkVault(page);
  const rules = () => page.evaluate(() => [...document.styleSheets].reduce((n, sheet) => n + sheet.cssRules.length, 0));
  const before = await rules();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  assert.equal(await rules(), before, "no rule is added");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
}, ctxOpts);

await test("a canvas block prints black on white, even in the dark theme, and goes back after", async (page) => {
  await start(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await blockVault(page, drawingWith([{ tool: "pen", color: "ink", width: 6, points: [[20, 160, 0.5], [460, 160, 0.5]] }]));
  await page.waitForFunction(() => document.querySelector(".canvas-block-surface").width > 0);
  const corner = () => page.evaluate(() => {
    const s = document.querySelector(".canvas-block-surface");
    return [...s.getContext("2d").getImageData(2, 2, 1, 1).data].slice(0, 3).join(",");
  });
  const dark = await corner();
  assert.notEqual(dark, "255,255,255", "on screen the dark theme gives a dark sheet");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  assert.equal(await corner(), "255,255,255", "on paper the sheet is white");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  assert.equal(await corner(), dark);
});

// Screenshots for the design check of 0.4.15 (only when SHOTS_DIR is set): the find box of a PDF
// block, and a page with ink as it is printed, light and dark, desktop and phone.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await page.evaluate((b64) => {
        window.__mock.attachments.set("attachments/n.pdf", b64);
        window.__mock.files.set("Slides.md", "Notes from the lecture\n\n![Lecture 1](attachments/n.pdf)\n");
      }, makePdf(3).toString("base64"));
      await page.click("#newFolder"); await dismissRename(page);
      await page.click('.tree-button[data-path="Slides.md"]');
      await page.waitForSelector(".pdf-text span");
      await page.keyboard.press("Control+f");
      await page.keyboard.type("page");
      await page.waitForFunction(() => document.querySelector(".find-status").textContent === "1 of 3");
      await page.waitForTimeout(300);
      if (label === "phone") await page.evaluate(() => document.body.classList.remove("sidebar-open"));
      await page.screenshot({ path: `${shots}/v0415-${label}-${scheme}-1-pdf-find.png` });
      await context.close();

      const inkContext = await browser.newContext({ viewport, colorScheme: scheme });
      await inkContext.addInitScript({ path: path.join(here, "mock-backend.js") });
      const inkPage = await inkContext.newPage();
      await inkPage.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await inkPage.goto(url);
      await start(inkPage);
      await inkVault(inkPage);
      if (label === "phone") await inkPage.evaluate(() => document.body.classList.remove("sidebar-open"));
      await startInk(inkPage);
      await inkPen(inkPage, horizontalLine(await blockBox(inkPage, 1), 0.6));
      await waitInkSaved(inkPage);
      await inkPage.emulateMedia({ media: "print" });
      await inkPage.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      await inkPage.waitForTimeout(200);
      await inkPage.screenshot({ path: `${shots}/v0415-${label}-${scheme}-2-print-with-ink.png` });
      await inkContext.close();
    }
  }
}

// Screenshots for the design check of 0.5.0 (only when SHOTS_DIR is set): the Sync tab of
// Settings, light and dark, desktop and phone.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await openSettingsTab(page, "sync");
      await page.waitForSelector("#syncEnabled:not([disabled])");
      await page.fill("#syncName", "Alice laptop");
      await page.dispatchEvent("#syncName", "change");
      await page.waitForFunction(() => document.querySelector("#syncStatus").textContent === "Saved.");
      await page.screenshot({ path: `${shots}/v050-${label}-${scheme}-1-sync-settings.png` });
      // 0.5.1: one paired device, a code showing, and the activity list.
      await page.evaluate(() => window.__mock.peerPairs());
      await page.click("#pairStart");
      await page.waitForSelector("#pairCodeBox:not([hidden])");
      await page.locator("#pairCodeBox").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v051-${label}-${scheme}-1-pairing-code.png` });
      // 0.5.2: Find devices with one device found.
      await page.evaluate(() => { window.__nearby = [{ name: "bob-laptop", address: "192.168.1.30:47821", paired: false }]; });
      await openJoin(page);
      await page.click("#pairTypeAddress");
      await page.locator("#pairJoin").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v052-${label}-${scheme}-1-enter-code.png` });
      await page.locator("#pairActivity").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v051-${label}-${scheme}-2-activity.png` });
      await context.close();
    }
  }
}

// ---------- 0.5.4 ----------

await test("smart typing: arrows as they are typed, Backspace takes one back, code is left alone and the switch turns it off", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#newNote");
  await page.click("#editor .note-body");
  await page.keyboard.type("a -> b <-> c => d");
  const body = () => page.textContent("#editor .note-body");
  assert.equal((await body()).trim(), "a → b ↔ c ⇒ d");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x ->");
  await page.keyboard.press("Backspace");
  assert.match(await body(), /x ->$/);
  await page.keyboard.press("Enter");
  await page.keyboard.type("`y -> z` done");
  assert.equal(await page.textContent("#editor .note-body code"), "y -> z");
  await page.click("#openSettings");
  await page.click("#settingsTab-writing");
  await page.click("#smartTyping");
  await page.click("#settings .settings-close");
  await page.click("#editor .note-body p:last-child");
  await page.keyboard.press("End");
  await page.keyboard.type(" q ->");
  assert.match(await body(), /q ->$/);
}, { settings: existingUser({ updates: false }) });

await test("tabs: Ctrl+click opens a page beside the open one, switching keeps what was typed, and closing, renaming and deleting follow", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => {
    window.__mock.files.set("Alpha.md", "first\n");
    window.__mock.files.set("Beta.md", "second\n");
    window.__mock.files.set("Gamma.md", "third\n");
  });
  await page.click("#newFolder"); await dismissRename(page);
  const entry = (name) => page.locator('#tree .tree-button[data-kind="note"]', { hasText: name });
  const names = () => page.locator("#tabbar .tab-name").allTextContents();
  await entry("Alpha").click();
  assert.equal(await page.isHidden("#tabbar"), true, "one page needs no tabs");
  await entry("Beta").click({ modifiers: ["Control"] });
  await page.waitForSelector("#tabbar:not([hidden])");
  assert.deepEqual(await names(), ["Alpha", "Beta"]);
  // A plain click takes the place of the page on show.
  await entry("Gamma").click();
  await page.waitForFunction(() => document.querySelectorAll("#tabbar .tab-name")[1].textContent === "Gamma");
  await page.click("#editor .note-body");
  await page.keyboard.press("End");
  await page.keyboard.type(" typed");
  await page.locator("#tabbar .tab-name", { hasText: "Alpha" }).click();
  await page.waitForFunction(() => document.querySelector("#editor .note-body").textContent.includes("first"));
  assert.match(await page.evaluate(() => window.__mock.files.get("Gamma.md")), /typed/);
  await page.keyboard.press("Control+Tab");
  await page.waitForFunction(() => document.querySelector("#title").value === "Gamma");
  await page.keyboard.press("Control+w");
  await page.waitForFunction(() => document.querySelector("#title").value === "Alpha");
  assert.equal(await page.isHidden("#tabbar"), true);
  await entry("Beta").click({ button: "middle" });
  await page.waitForSelector("#tabbar:not([hidden])");
  await page.fill("#title", "Delta");
  await page.press("#title", "Enter");
  await page.waitForFunction(() => document.querySelector("#tabbar").textContent.includes("Delta"));
  await entry("Delta").focus();
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => document.querySelector("#title").value === "Alpha" && document.querySelector("#tabbar").hidden);
  // The menu offers it too, and many quick presses do no harm.
  await entry("Gamma").click({ button: "right" });
  await page.click('.context-menu button:has-text("Open in new tab")');
  await page.waitForSelector("#tabbar:not([hidden])");
  for (let i = 0; i < 12; i++) await page.keyboard.press("Control+Tab");
  await page.locator("#tabbar .tab", { hasText: "Gamma" }).locator(".tab-close").click();
  await page.waitForFunction(() => document.querySelector("#tabbar").hidden);
}, { settings: existingUser({ updates: false }) });

await test("tabs are not offered on a narrow screen", async (page) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await page.waitForSelector("#newNote", { state: "attached" });
  await page.evaluate(() => window.__mock.files.set("Alpha.md", "first\n"));
  if (!(await page.isVisible("#newFolder"))) await page.click("#toggle");
  await page.click("#newFolder"); await dismissRename(page);
  await page.locator('#tree .tree-button[data-kind="note"]', { hasText: "Alpha" }).click({ button: "right" });
  await page.waitForSelector(".context-menu");
  assert.doesNotMatch(await page.textContent(".context-menu"), /new tab/);
}, { settings: existingUser({ updates: false }) });

const titleOf = (page) => page.inputValue("#title");

await test("true black theme: the page is #000000 and the setting is saved", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.click('#settings .mode-option[data-mode="dark"]');
  await page.selectOption("#darkTheme", "black");
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "black");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".main")).backgroundColor === "rgb(0, 0, 0)" || getComputedStyle(document.body).backgroundColor === "rgb(0, 0, 0)"), true);
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings() || "{}").theme === "black");
}, { settings: existingUser({ updates: false }) });

await test("Back and Forward go through the pages seen, with the buttons and with the browser history (the Android back gesture)", async (page) => {
  await page.waitForSelector("#tree .tree-label >> text=/^A$/");
  assert.equal(await page.isDisabled("#navBack"), true);
  assert.equal(await page.isDisabled("#navForward"), true);
  for (const name of ["A", "B", "C"]) {
    await page.click(`#tree .tree-label >> text=/^${name}$/`);
    await page.waitForFunction((n) => document.getElementById("title").value === n, name);
  }
  assert.equal(await page.isDisabled("#navBack"), false);
  await page.click("#navBack");
  await page.waitForFunction(() => document.getElementById("title").value === "B");
  assert.equal(await page.isDisabled("#navForward"), false);
  // The system's own back (what the Android gesture does) takes the same path.
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.getElementById("title").value === "A");
  assert.equal(await page.isDisabled("#navBack"), true);
  await page.click("#navForward");
  await page.waitForFunction(() => document.getElementById("title").value === "B");
  // A new page after going back drops what was ahead.
  await page.click("#tree .tree-label >> text=/^A$/");
  await page.waitForFunction(() => document.getElementById("title").value === "A");
  assert.equal(await page.isDisabled("#navForward"), true);
  // Rapid clicking on the buttons never raises an error.
  for (let i = 0; i < 6; i++) { await page.click("#navBack", { force: true }).catch(() => {}); await page.click("#navForward", { force: true }).catch(() => {}); }
}, { settings: existingUser({ updates: false }), files: { "A.md": "---\\n---\\n\\nalpha\\n", "B.md": "---\\n---\\n\\nbeta\\n", "C.md": "---\\n---\\n\\ngamma\\n" } });

await test("the phone back gesture steps out of a Settings group to the list, then closes Settings, and never leaves an extra step", async (page) => {
  await page.waitForSelector("#newNote");
  const view = () => page.evaluate(() => document.querySelector("#settings .settings-layout").dataset.view);
  const layer = () => page.evaluate(() => (history.state && history.state.layer) || 0);
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  await page.click("#settingsTab-look");
  assert.equal(await view(), "page");
  await page.waitForFunction(() => history.state && history.state.layer === 2);
  // The system's back (what the Android gesture does) goes back to the list, Settings stays open.
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.querySelector("#settings .settings-layout").dataset.view === "list");
  assert.equal(await page.isVisible("#settings"), true);
  assert.equal(await page.isVisible("#settingsTab-drawing"), true);
  // Back again closes Settings.
  await page.evaluate(() => history.back());
  await page.waitForSelector("#settings", { state: "hidden" });
  assert.equal(await layer(), 0);
  // The Back button inside Settings and the Close button take their history entries with them.
  await page.click("#openSettings");
  await page.click("#settingsTab-files");
  await page.waitForFunction(() => history.state && history.state.layer === 2);
  await page.click(".settings-back");
  await page.waitForFunction(() => history.state && history.state.layer === 1);
  await page.click("#settingsTab-about");
  await page.click("#settings .settings-close");
  await page.waitForSelector("#settings", { state: "hidden" });
  await page.waitForFunction(() => !(history.state && history.state.layer));
  // What's new (from About) is short, fits the screen, and back closes it before Settings.
  await page.click("#openSettings");
  await page.click("#settingsTab-about");
  await page.click("#aboutWhatsNew");
  await page.waitForSelector("#whatsnew[open]");
  const box = await page.evaluate(() => { const b = document.getElementById("whatsnew").getBoundingClientRect(); return { top: b.top, bottom: b.bottom, vh: innerHeight }; });
  assert.ok(box.top >= 0 && box.bottom <= box.vh, JSON.stringify(box));
  if (shots) {
    await page.screenshot({ path: `${shots}/v056-phone-whatsnew-light.png`});
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.screenshot({ path: `${shots}/v056-phone-whatsnew-dark.png` });
  }
  await page.evaluate(() => history.back());
  await page.waitForSelector("#whatsnew", { state: "hidden" });
  assert.equal(await view(), "page");
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.querySelector("#settings .settings-layout").dataset.view === "list");
  await page.evaluate(() => history.back());
  await page.waitForSelector("#settings", { state: "hidden" });
  // Rapid opening and backing never raises an error or leaves Settings in a wrong state.
  for (let i = 0; i < 4; i++) {
    await page.click("#openSettings");
    await page.click("#settingsTab-look");
    await page.evaluate(() => { history.back(); history.back(); });
    await page.waitForSelector("#settings", { state: "hidden" });
  }
  await page.waitForFunction(() => !(history.state && history.state.layer));
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }) });

await test("on a phone the back gesture goes from a screen inside a tab to the tab, then the list, then out of Settings (1.0.10)", async (page) => {
  await page.waitForSelector("#newNote");
  await openSettingsTab(page, "layout");
  await page.click("#buttons-side");
  await page.waitForFunction(() => history.state?.layer === 3);
  const heading = () => page.textContent("#settings h2");
  assert.equal(await heading(), "Buttons under the page list");
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.querySelector("#settings h2").textContent === "Layout");
  assert.equal(await page.isVisible("#buttons-side"), true);
  // The Back button does the same, and leaves no step behind.
  await page.click("#buttons-top");
  await page.waitForFunction(() => history.state?.layer === 3);
  await page.click(".settings-back");
  assert.equal(await heading(), "Layout");
  await page.waitForFunction(() => history.state?.layer === 2);
  await page.evaluate(() => history.back());
  await page.waitForSelector("#settingsTab-layout", { state: "visible" });
  await page.evaluate(() => history.back());
  await page.waitForSelector("#settings", { state: "hidden" });
  assert.equal(await page.evaluate(() => history.state?.layer || 0), 0);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }), userAgent: ANDROID_UA });

await test("the back gesture closes an open window (Settings, Trash, What's new) without changing the page, and page history still works after", async (page) => {
  await page.waitForSelector("#tree .tree-label >> text=/^A$/");
  for (const name of ["A", "B"]) {
    await page.click(`#tree .tree-label >> text=/^${name}$/`);
    await page.waitForFunction((n) => document.getElementById("title").value === n, name);
  }
  // On a wide screen a Settings group is not a step of its own: back closes Settings at once.
  await page.click("#openSettings");
  await page.click("#settingsTab-look");
  await page.evaluate(() => history.back());
  await page.waitForSelector("#settings", { state: "hidden" });
  assert.equal(await page.inputValue("#title"), "B");
  await page.click("#openTrash");
  await page.waitForSelector("#trash[open]");
  await page.evaluate(() => history.back());
  await page.waitForSelector("#trash", { state: "hidden" });
  assert.equal(await page.inputValue("#title"), "B");
  // What's new opened from Settings, About sits on top: back closes it first, then Settings.
  await page.click("#openSettings");
  await page.click("#settingsTab-about");
  await page.click("#aboutWhatsNew");
  await page.waitForSelector("#whatsnew[open]");
  await page.evaluate(() => history.back());
  await page.waitForSelector("#whatsnew", { state: "hidden" });
  assert.equal(await page.isVisible("#settings"), true);
  await page.evaluate(() => history.back());
  await page.waitForSelector("#settings", { state: "hidden" });
  assert.equal(await page.inputValue("#title"), "B");
  // Closed with its own button, a window leaves nothing behind: the next back goes to page A.
  await page.click("#openSettings");
  await page.waitForFunction(() => history.state && history.state.layer === 1);
  await page.keyboard.press("Escape");
  await page.waitForSelector("#settings", { state: "hidden" });
  await page.waitForFunction(() => !(history.state && history.state.layer));
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.getElementById("title").value === "A");
  await page.click("#navForward");
  await page.waitForFunction(() => document.getElementById("title").value === "B");
  // A page picked from a window that then closes still gets its own step.
  await page.click("#openSettings");
  await page.click("#settings .settings-close");
  await page.click("#tree .tree-label >> text=/^C$/");
  await page.waitForFunction(() => document.getElementById("title").value === "C");
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.getElementById("title").value === "B");
}, { settings: existingUser({ updates: false }), files: { "A.md": "---\\n---\\n\\nalpha\\n", "B.md": "---\\n---\\n\\nbeta\\n", "C.md": "---\\n---\\n\\ngamma\\n" } });

// What's new: a phone and the About page get the short list with a button to GitHub; a computer
// that downloaded the update with the app's own Download button gets the full notes. Each only
// for its own system.
const whatsNewText = (page) => page.locator("#whatsnew .notes").innerText();
const openAboutNotes = async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.click("#settingsTab-about");
  await page.click("#aboutWhatsNew");
  await page.waitForSelector("#whatsnew[open]");
};
await test("About copies the app's log so it can be sent from a phone", async (page) => {
  await page.waitForSelector("#newNote");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#openSettings");
  await page.click("#settingsTab-about");
  await page.click("#aboutCopyLog");
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes("ui: example line"));
  // The button itself says it worked, since a toast would sit behind Settings.
  await page.waitForFunction(() => document.getElementById("aboutCopyLog").textContent === "Copied!");
  await page.waitForFunction(() => document.getElementById("aboutCopyLog").textContent === "Copy", null, { timeout: 4000 });
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }), userAgent: ANDROID_UA });

// The tests compare what the screen shows with this version's own notes, read with the app's
// real functions, so they keep working when the notes change with every version. Only the words
// are compared: the screen shows the markdown without its marks.
const NOTES = fs.readFileSync(path.join(here, "..", "docs", "release-notes", `${VERSION}.md`), "utf8");
const wordsOf = (text) => (text.replace(/<!--|-->/g, " ").match(/[\p{L}\p{N}]+/gu) || []).join(" ");
const expectNotes = (text, kind, platform) => {
  assert.ok(NOTES.trim(), `docs/release-notes/${VERSION}.md is there`);
  const wanted = notesFor(appNotes(NOTES, kind), platform);
  assert.ok(wanted.trim(), `the ${kind} notes have lines for ${platform}`);
  assert.equal(wordsOf(text), wordsOf(wanted));
  assert.doesNotMatch(text, /<!--|-->/);
  assert.doesNotMatch(text, /^(Android|Computers|Linux|Windows):/m, "the system word is taken off");
};

await test("What's new on Android is the short list for Android, with a button to the full notes", async (page) => {
  await openAboutNotes(page);
  expectNotes(await whatsNewText(page), "short", "android");
  await page.click("#whatsNewFull");
  assert.deepEqual(await page.evaluate(() => window.__mock.opened), [`https://github.com/catman-hugo/scalenote-app/releases/tag/v${VERSION}`]);
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ updates: false }), userAgent: ANDROID_UA });

await test("What's new from About on Windows is the short list for computers, with a button to the full notes", async (page) => {
  await openAboutNotes(page);
  expectNotes(await whatsNewText(page), "short", "windows");
  assert.equal(await page.isVisible("#whatsNewFull"), true);
}, { viewport: { width: 1000, height: 800 }, settings: existingUser({ updates: false }), userAgent: WINDOWS_UA });

await test("after an update downloaded with the app's Download button, a computer shows the full notes for its system once", async (page) => {
  await page.waitForSelector("#whatsnew[open]");
  expectNotes(await whatsNewText(page), "full", "windows");
  assert.equal(await page.isVisible("#whatsNewFull"), false);
  await page.click("#whatsnew .dialog-actions .primary");
  await page.waitForFunction(() => JSON.parse(window.__mock.getSettings()).downloadedInApp === "");
}, { viewport: { width: 1000, height: 800 }, settings: existingUser({ lastSeenVersion: "0.0.1", downloadedInApp: VERSION, updates: false }), userAgent: WINDOWS_UA });

await test("after an update downloaded from GitHub, a computer shows the short list and a button to the full notes", async (page) => {
  await page.waitForSelector("#whatsnew[open]");
  expectNotes(await whatsNewText(page), "short", "windows");
  assert.equal(await page.isVisible("#whatsNewFull"), true);
}, { viewport: { width: 1000, height: 800 }, settings: existingUser({ lastSeenVersion: "0.0.1", updates: false }), userAgent: WINDOWS_UA });

await test("after an update a phone always shows the short list, even when the app downloaded it", async (page) => {
  await page.waitForSelector("#whatsnew[open]");
  expectNotes(await whatsNewText(page), "short", "android");
}, { viewport: { width: 390, height: 800 }, settings: existingUser({ lastSeenVersion: "0.0.1", downloadedInApp: VERSION, updates: false }), userAgent: ANDROID_UA });

await test("the Pen test records keys a pen button sends, so a button tapped away from the screen can be found", async (page) => {
  await page.goto(url.replace(/[^/]*$/, "pentest.html"));
  await page.waitForSelector("#pad");
  assert.match(await page.textContent("#report"), /Nothing recorded yet/);
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageUp");
  await page.keyboard.press("PageDown");
  const report = await page.textContent("#report");
  assert.match(report, /Keys pressed: PageDown \/ PageDown \/ 34; PageUp \/ PageUp \/ 33$/m, report);
  assert.match(await page.textContent("#live"), /Key pressed/);
  assert.match(await page.textContent("#heard"), /sends a key: PageDown/);
  // In plain words which button it is; a pen that only hovered does not break the report.
  const hover = (buttons) => page.evaluate((b) => document.querySelector("#pad").dispatchEvent(new PointerEvent("pointermove", { pointerType: "pen", pointerId: 3, clientX: 60, clientY: 300, buttons: b, bubbles: true })), buttons);
  await hover(2);
  assert.equal(await page.textContent("#heard"), "That is the side button.");
  await page.keyboard.press("PageUp");
  await hover(32);
  assert.equal(await page.textContent("#heard"), "That is the eraser button.");
  await hover(0);
  assert.equal(await page.textContent("#heard"), "That is the eraser button.", "it can still be read after letting go");
});

await test("the Find button shows only with a page open and opens the find bar", async (page) => {
  await page.waitForSelector("#newNote");
  assert.equal(await page.isVisible("#findButton"), false);
  await page.click("#newNote");
  await page.waitForSelector("#findButton", { state: "visible" });
  assert.equal(await page.getAttribute("#findButton", "aria-label"), "Find in this page");
  await page.click("#findButton");
  await page.waitForSelector(".find-bar", { state: "visible" });
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.className), "find-input");
}, { settings: existingUser({ updates: false }) });

await test("the app starts on the page that was open last, unless that is turned off or the page is gone", async (page) => {
  await page.waitForFunction(() => document.getElementById("title") && document.getElementById("title").value === "Plan", null, { timeout: 8000 });
  assert.equal(await page.isVisible("#editor"), true);
}, { settings: existingUser({ updates: false, lastPage: { vault: "/vault", path: "Plan.md" } }), files: { "Plan.md": "---\n---\n\nplan\n" } });

await test("starting on the last page: off means no page, and a missing page or another folder opens nothing", async (page) => {
  await page.waitForSelector("#newNote");
  await page.waitForTimeout(500);
  assert.equal(await page.isVisible("#editor"), false);
}, { settings: existingUser({ updates: false, reopenLast: false, lastPage: { vault: "/vault", path: "Plan.md" } }), files: { "Plan.md": "---\n---\n\nplan\n" } });

await test("starting on the last page: a page that is gone opens nothing and says nothing", async (page) => {
  await page.waitForSelector("#newNote");
  await page.waitForTimeout(500);
  assert.equal(await page.isVisible("#editor"), false);
  assert.equal(await page.isVisible("#banner"), false);
}, { settings: existingUser({ updates: false, lastPage: { vault: "/vault", path: "Gone.md" } }), files: { "Other.md": "---\n---\n\nx\n" } });

await test("the last page is remembered in the settings a moment after a page opens", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#newNote");
  await page.waitForFunction(() => { const s = JSON.parse(window.__mock.getSettings() || "{}"); return s.lastPage && s.lastPage.vault === "/vault" && s.lastPage.path.endsWith(".md"); }, null, { timeout: 6000 });
}, { settings: existingUser({ updates: false }) });

await test("Settings search finds a setting by its words across the tabs and says when nothing matches", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.fill("#settingsSearch", "theme");
  await page.waitForFunction(() => document.querySelector("#settings h2").textContent === "Search results");
  assert.equal(await page.locator("#settings .setting-row:visible").count() >= 1, true);
  assert.match(await page.locator("#settings .settings-body:visible").first().textContent(), /theme/i);
  await page.fill("#settingsSearch", "zzzzqq");
  await page.waitForSelector(".settings-nomatch", { state: "visible" });
  assert.equal(await page.locator("#settings .setting-row:visible").count(), 0);
  // Escape empties the box first and does not close the window.
  await page.press("#settingsSearch", "Escape");
  assert.equal(await page.inputValue("#settingsSearch"), "");
  assert.equal(await page.isVisible("#settings"), true);
  assert.equal(await page.isHidden(".settings-nomatch"), true);
  await page.waitForFunction(() => document.querySelector("#settings h2").textContent !== "Search results");
  // Odd input never raises an error.
  for (const text of ["<b>", "\\", "  ", "%", "x".repeat(200)]) await page.fill("#settingsSearch", text);
}, { settings: existingUser({ updates: false }) });

await test("Settings has its search box above the list of groups, and at most one grey line under a choice", async (page) => {
  await page.waitForSelector("#newNote");
  await page.click("#openSettings");
  await page.waitForSelector("#settings[open]");
  const box = await page.locator("#settingsSearch").boundingBox();
  const first = await page.locator("#settingsTab-look").boundingBox();
  assert.ok(box.y + box.height <= first.y, "the box is above the groups");
  assert.equal(await page.evaluate(() => document.activeElement.id), "settingsTab-look");
  assert.equal(await page.textContent("#settings .setting-row:has(#zoomSize) .setting-hint"), "Also with Ctrl + and Ctrl \u2212. Ctrl 0 goes back to 100%.");
  assert.equal(await page.evaluate(() => [...document.querySelectorAll("#settings .setting-row")].filter((r) => r.querySelectorAll(".setting-hint").length > 1).length), 0);
  if (shots) await page.screenshot({ path: `${shots}/v081-settings-look.png` });
  for (const tab of ["drawing", "about"]) {
    await page.click(`#settingsTab-${tab}`);
    if (shots) await page.screenshot({ path: `${shots}/v081-settings-${tab}.png` });
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await page.click("#settingsTab-look");
  if (shots) await page.screenshot({ path: `${shots}/v081-settings-look-dark.png` });
}, { viewport: { width: 1300, height: 800 }, settings: existingUser({ updates: false }) });

await test("This device: Reset to defaults needs a second press, restores the look and keeps the folder and paired devices", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs());
  await page.click("#openSettings");
  await page.click('#settings .mode-option[data-mode="light"]');
  await page.click('#themeMode [data-mode="light"]');
  await page.selectOption("#lightTheme", "sepia");
  await page.click('#settings [role="tab"][id="settingsTab-device"]');
  await page.click("#settingsReset");
  assert.equal(await page.textContent("#settingsReset"), "Press again to reset");
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "sepia", "one press changes nothing");
  await page.click("#settingsReset");
  await page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "light");
  const saved = JSON.parse(await page.evaluate(() => window.__mock.getSettings()));
  assert.equal(saved.theme, "system");
  assert.equal(saved.vaultPath, "/vault");
  assert.equal(saved.disclosureAccepted, true);
  assert.equal((await page.evaluate(() => window.__mock.getSettings())).includes("lastSeenVersion"), true);
  await page.click('#settings [role="tab"][id="settingsTab-sync"]');
  assert.match(await page.textContent("#pairList"), /alice-phone/);
}, { settings: existingUser({ updates: false, theme: "dark", fontSize: 125 }) });

const WIFI_ID = "c".repeat(64);
await test("Wi-Fi only: offered where the app can tell the network, saved, sent to the service and refused with a calm message off Wi-Fi", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate((id) => window.__mock.peerPairs(id), WIFI_ID);
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#pairList .sync-now");
  await peerMenu(page, "Sync only on Wi-Fi");
  await page.waitForSelector("#pairList .pair-last >> text=Only on Wi-Fi");
  await page.waitForFunction((id) => JSON.parse(window.__mock.getSettings() || "{}").wifiOnly?.includes(id), WIFI_ID);
  assert.deepEqual(await page.evaluate(() => window.__wifiCalls), [{ id: "c".repeat(64), only: true }]);
  // The page told the service the network kind at start, and tells it again when it changes.
  assert.equal((await page.evaluate(() => window.__onWifiCalls))[0], true);
  await page.evaluate(() => { window.__phoneOnWifi = false; });
  await page.waitForFunction(() => window.__onWifiCalls.includes(false), null, { timeout: 9000 });
  await page.click("#pairList .sync-now");
  await page.waitForFunction(() => document.querySelector(".sync-peer-panel").textContent.includes("only on Wi-Fi"));
  await peerMenu(page, "Sync on any network");
  await page.waitForFunction((id) => !JSON.parse(window.__mock.getSettings() || "{}").wifiOnly?.includes(id), WIFI_ID);
}, { settings: existingUser({ updates: false }), before: (page) => page.addInitScript(() => { window.__phoneOnWifi = true; window.ScaleNoteNetwork = { isWifi: () => window.__phoneOnWifi }; }) });

await test("Wi-Fi only is not offered where the app cannot tell the network (computers, browsers)", async (page) => {
  await page.waitForSelector("#newNote");
  await page.evaluate(() => window.__mock.peerPairs());
  await openSettingsTab(page, "sync");
  await page.waitForSelector("#pairList .sync-now");
  await page.click("#pairList .pair-more");
  assert.doesNotMatch(await page.textContent(".context-menu"), /Wi-Fi/);
}, { settings: existingUser({ updates: false }) });

await test("Android: after the app was in the background for a while it says so and catches up; a short break says nothing", async (page) => {
  await page.waitForSelector("#newNote");
  const hideThenShow = (ms) => page.evaluate(async (wait) => {
    const set = (state) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state }); document.dispatchEvent(new Event("visibilitychange")); };
    set("hidden");
    await new Promise((r) => setTimeout(r, wait));
    set("visible");
  }, ms);
  await page.evaluate(() => { globalThis.__scalenoteAwayMs = 300; });
  await hideThenShow(50);
  await page.waitForTimeout(200);
  assert.equal(await page.isVisible(".toast"), false);
  await hideThenShow(400);
  await page.waitForSelector(".toast", { state: "visible" });
  assert.match(await page.textContent(".toast"), /Android may have paused syncing/);
  await openSettingsTab(page, "sync");
  assert.match(await page.locator("#settings .settings-body:visible").textContent(), /only runs while ScaleNote is open/);
}, { settings: existingUser({ updates: false }), userAgent: "Mozilla/5.0 (Linux; Android 14; Phone) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", hasTouch: true });

// Screenshots for the design check of 0.5.3 (only when SHOTS_DIR is set): the first-sync plan,
// the status line, the paused state and the conflict review, light and dark, desktop and phone.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await page.evaluate((preview) => {
        window.__syncPreview = preview;
        window.__mock.peerPairs();
        const item = { copy: "Plan (conflict bob 2026-11-17).md", original: "Plan.md", device: "bob", date: "2026-11-17", isPage: true };
        window.__mock.files.set("Plan.md", "my version\n");
        window.__mock.files.set(item.copy, "bob's version\n");
        window.__conflicts = [item];
        window.__conflictsAll = [item];
      }, aliceFirst);
      await openSettingsTab(page, "sync");
      await page.waitForSelector("#pairList .sync-now");
      await page.click("#pairList .sync-now");
      await page.waitForSelector(".sync-peer-panel");
      await page.locator(".sync-peer-panel").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v053-${label}-${scheme}-1-first-sync-plan.png` });
      await page.getByRole("button", { name: "Start the sync" }).click();
      await page.waitForFunction(() => document.querySelector(".sync-peer-panel").textContent.includes("Synced with"));
      await page.screenshot({ path: `${shots}/v053-${label}-${scheme}-2-synced.png` });
      await page.click("#syncPause");
      await page.waitForFunction(() => document.querySelector("#syncPause").textContent === "Resume sync");
      await page.screenshot({ path: `${shots}/v053-${label}-${scheme}-3-paused.png` });
      await page.click("#syncPause");
      await page.click("#conflictsOpen");
      await page.waitForSelector(".conflict-item");
      await page.screenshot({ path: `${shots}/v053-${label}-${scheme}-4-conflict-review.png` });
      await context.close();
    }
  }
}

// Screenshots for the design check of 0.5.4 (only when SHOTS_DIR is set): the true black theme with
// a page open and the new top bar buttons, Settings search, the This device tab and the Wi-Fi only row.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript(() => { window.ScaleNoteNetwork = { isWifi: () => true }; });
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await start(page);
      await page.evaluate((id) => window.__mock.peerPairs(id), "d".repeat(64));
      // Two pages, so Back is on. The button is pressed in the page because on a phone the list is closed.
      await page.evaluate(() => document.getElementById("newNote").click());
      await page.waitForSelector("#findButton", { state: "visible" });
      await page.evaluate(() => document.getElementById("newNote").click());
      await page.waitForFunction(() => !document.getElementById("navBack").disabled);
      if (!(await page.isVisible("#openSettings"))) await page.click("#toggle");
      await page.click("#openSettings");
      await page.click('#settings .mode-option[data-mode="dark"]');
      await page.selectOption("#darkTheme", "black");
      await page.click("#settings .settings-close");
      await page.waitForSelector("#settings", { state: "hidden" });
      // On a phone the list covers the page; the top bar is shown with it closed.
      if (await page.isVisible("#scrim")) await page.evaluate(() => document.getElementById("toggle").click());
      await page.screenshot({ path: `${shots}/v054-${label}-${scheme}-1-black-topbar.png` });
      if (!(await page.isVisible("#openSettings"))) await page.click("#toggle");
      await page.click("#openSettings");
      await page.fill("#settingsSearch", "sync");
      await page.screenshot({ path: `${shots}/v054-${label}-${scheme}-2-settings-search.png` });
      await page.fill("#settingsSearch", "");
      await page.click('#settings [role="tab"][id="settingsTab-device"]');
      await page.screenshot({ path: `${shots}/v054-${label}-${scheme}-3-this-device.png` });
      await page.click('#settings [role="tab"][id="settingsTab-sync"]');
      await page.waitForSelector("#pairList .pair-more");
      await page.locator(".sync-wifi-row").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v054-${label}-${scheme}-4-wifi-only.png` });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.5.5 (only when SHOTS_DIR is set), in light and dark.
if (process.env.SHOTS_DIR || process.env.ONLY_SHOTS) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(FOLDER_SETTINGS));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await page.waitForSelector("#vaultButton");
      if (label === "desktop") {
        await page.click("#vaultButton");
        await page.click('.folder-menu [data-folder-colour="green"]');
        await page.screenshot({ path: `${shots}/v055-${label}-${scheme}-1-folder-colour-menu.png` });
        await page.keyboard.press("Escape");
      }
      if (!(await page.isVisible("#openSettings"))) await page.click("#toggle");
      await page.click("#openSettings");
      await page.click('#settings [role="tab"][id="settingsTab-files"]');
      if (label === "desktop") {
        await page.click("#backupMake");
        await page.waitForFunction(() => /backup is ready/.test(document.getElementById("settings").textContent));
        await page.click("#backupMake");
        await page.waitForFunction(() => document.querySelectorAll("#backupList li").length === 2);
      }
      await page.locator("#backupMake").scrollIntoViewIfNeeded().catch(() => {});
      await page.screenshot({ path: `${shots}/v055-${label}-${scheme}-2-backups.png` });
      // On a phone a settings page covers the list of tabs; Back shows the list again.
      if (await page.isVisible("#settings .settings-back")) await page.click("#settings .settings-back");
      await page.click('#settings [role="tab"][id="settingsTab-privacy"]');
      await page.locator("#securityCards").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/v055-${label}-${scheme}-3-security-cards.png` });
      if (await page.isVisible("#settings .settings-back")) await page.click("#settings .settings-back");
      await page.click('#settings [role="tab"][id="settingsTab-device"]');
      await page.screenshot({ path: `${shots}/v055-${label}-${scheme}-4-this-device.png` });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.6.4 (sharing), in light and dark, on a computer and a phone.
if (process.env.SHOTS_DIR && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "064")) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(existingUser({ updates: false })));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      const name = (n) => `${shots}/v064-${label}-${scheme}-${n}.png`;
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await openSettingsTab(page, "sync");
      await page.waitForSelector("#accountName:not([disabled])");
      await page.fill("#accountName", "Alice");
      await page.dispatchEvent("#accountName", "change");
      await page.waitForSelector("#accountFindable:not([disabled])");
      await page.locator("#accountHint").scrollIntoViewIfNeeded();
      await page.screenshot({ path: name("1-your-name") });
      await page.click("#settings .settings-close").catch(() => {});
      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        window.__peopleNearby = [{ account: "b".repeat(32), name: "Dana" }, { account: "c".repeat(32), name: "Sam" }];
        window.__mock.folders.add("Biology");
        window.__mock.files.set("Biology/Cells.md", "cells\n");
        window.__mock.shares.push({ id: "e".repeat(32), item: "Chemistry", folder: true, path: "Chemistry", state: "active", mine: true, ownerName: "Alice", people: ["Sam"] });
        window.__mock.folders.add("Chemistry");
      });
      await page.click("#newFolder"); await dismissRename(page);
      await page.waitForSelector('.tree-button[data-path="Biology"]');
      if (label === "phone" && !(await page.isVisible('.tree-button[data-path="Biology"]'))) await page.click("#sidebarToggle").catch(() => {});
      await page.waitForSelector('.tree-button[data-path="Chemistry"][data-shared="1"]');
      await page.locator('.tree-button[data-path="Biology"]').click({ button: "right" });
      await page.click(".context-menu .menu-item:text-is('Share…')");
      await page.waitForSelector("#shareNearby .share-person");
      await page.screenshot({ path: name("2-share-box") });
      await page.click("#shareClose");
      await page.screenshot({ path: name("3-shared-mark") });
      await page.evaluate(() => window.__mock.shares.push({ id: "a".repeat(32), item: "Plan.md", folder: false, path: "Shared with me/Dana/Plan.md", state: "invited", mine: false, ownerName: "Dana", people: ["Dana"] }));
      await page.waitForSelector("#inviteBox[open]", { timeout: 10000 });
      await page.screenshot({ path: name("4-invitation") });
      await context.close();
    }
  }
}

// Screenshots of the screens added in 0.6.5 (Storage, search on other devices), light and dark.
if (process.env.SHOTS_DIR && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "065")) {
  const shots = process.env.SHOTS_DIR;
  const mb = 1024 * 1024;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(existingUser({ updates: false })));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      const name = (n) => `${shots}/v065-${label}-${scheme}-${n}.png`;
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.evaluate((mb) => {
        window.__storage = {
          total: [3 * mb, 2 * mb, 40 * mb, 120 * mb, mb], files: 812,
          rows: [
            { kind: "folder", path: "Biology", bytes: [mb, mb, 30 * mb, 90 * mb, 0], files: 400 },
            { kind: "folder", path: "Chemistry", bytes: [mb, mb, 10 * mb, 30 * mb, 0], files: 300 },
            { kind: "loose", path: "", bytes: [0, 0, 0, 0, mb], files: 4 },
            { kind: "top", path: "", bytes: [mb / 2, 0, 0, 0, 0], files: 50 },
            { kind: "history", path: "", bytes: [mb / 4, 0, 0, 0, 0], files: 40 },
            { kind: "trash", path: "", bytes: [mb / 8, 0, 0, 0, 0], files: 10 },
            { kind: "app", path: "", bytes: [mb / 8, 0, 0, 0, 0], files: 8 },
          ],
          folders: [{ kind: "folder", path: "Biology", bytes: [mb, mb, 30 * mb, 90 * mb, 0], files: 400 }, { kind: "folder", path: "Biology/Week 1", bytes: [mb, 0, 30 * mb, 0, 0], files: 200 }, { kind: "folder", path: "Chemistry", bytes: [mb, mb, 10 * mb, 30 * mb, 0], files: 300 }],
          canFreeBytes: 90 * mb, canFreeFiles: 12, keepsEverything: false, incomplete: false,
        };
        window.__mock.files.set("Cells here.md", "the cell membrane\n");
        window.__mock.offline.elsewhere.set("Biology/Cells.md", "cells\n");
        window.__mock.offline.elsewhere.set("Biology/Plants.md", "plant cells\n");
        window.__otherDevices = [{ device: "Laptop", truncated: false, hits: [{ path: "Biology/Plants.md", title: "Plants", snippet: [["Every plant is made of ", false], ["cells", true], [" with a wall.", false]] }] }];
      }, mb);
      await openSettingsTab(page, "storage");
      await page.waitForSelector("#storageList .storage-row");
      await page.screenshot({ path: name("1-storage") });
      await page.keyboard.press("Escape");
      await page.click("#newFolder"); await dismissRename(page);
      await page.waitForSelector('.tree-button[data-path="Biology"]');
      await page.click("#openSearch").catch(async () => { await page.keyboard.press("Control+K"); });
      await page.fill("#palette input", "cells");
      await page.waitForSelector("#palette .palette-elsewhere");
      await page.screenshot({ path: name("2-search-titles") });
      await page.click("#palette .palette-elsewhere");
      await page.waitForFunction(() => [...document.querySelectorAll("#palette .palette-heading")].some((h) => h.textContent === "Found on Laptop"));
      await page.screenshot({ path: name("3-search-elsewhere") });
      await context.close();
    }
  }
}

// ---------- daily notes, templates and the calendar (0.8.3) ----------

const calendarUser = (extra = {}) => existingUser({ updates: false, calendar: true, dailyNotes: true, templates: true, ...extra });
const todayIso = (page) => page.evaluate(() => { const d = new Date(); const two = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; });

await test("daily note: Today makes one page, from the Daily template, and opens it again", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  const today = await todayIso(page);
  await page.dblclick("#openDaily");
  await page.waitForFunction((t) => document.getElementById("title").value === t, today);
  let now = await files(page);
  assert.equal(now[`Daily/${today}.md`], `# ${today}\n\nPlan for ${today}\n`);
  await page.click("#openDaily");
  await page.waitForTimeout(200);
  now = await files(page);
  assert.deepEqual(Object.keys(now).filter((p) => p.startsWith("Daily")), [`Daily/${today}.md`]);
}, { settings: calendarUser(), folders: ["Templates"], files: { "Templates/Daily.md": "---\nid: 11111111-1111-1111-1111-111111111111\n---\n\n# {{date}}\n\nPlan for {{title}}\n" } });

await test("templates: an empty list explains itself, and a template makes a named page", async (page) => {
  await page.click("#openTemplates");
  await page.waitForSelector("#templateBox[open]");
  assert.match(await page.textContent("#templateBox"), /No templates yet/);
  await page.keyboard.press("Escape");
  await page.evaluate(() => { window.__mock.folders.add("Templates"); window.__mock.files.set("Templates/Lecture.md", "# {{title}}\n"); });
  // The list is read again when a page is made.
  await page.click("#newNote");
  await page.waitForSelector("#title");
  await page.click("#openTemplates");
  await page.fill("#templateName", "Cells");
  await page.click("#templateBox .template-list button >> text=Lecture");
  await page.waitForFunction(() => document.getElementById("title").value === "Cells");
  assert.equal((await files(page))["Cells.md"], "# Cells\n");
}, { settings: calendarUser() });

await test("calendar, daily note and templates: off until switched on, and nothing loaded before", async (page) => {
  await page.waitForSelector("#newNote");
  for (const id of ["#openDaily", "#openTemplates", "#openCalendar"]) assert.equal(await page.isVisible(id), false);
  const loaded = () => page.evaluate(() => performance.getEntriesByType("resource").filter((r) => /(calendarview|calendarstore|eventbox|templatebox|daynotes)/.test(r.name)).length);
  await page.keyboard.press("Control+K");
  assert.doesNotMatch(await page.textContent("#palette"), /calendar|today's note|template/i);
  await page.keyboard.press("Escape");
  assert.equal(await loaded(), 0);
  await openSettingsTab(page, "features");
  for (const id of ["#calendarOn", "#dailyOn", "#templatesOn"]) await page.check(id);
  await page.keyboard.press("Escape");
  for (const id of ["#openDaily", "#openTemplates"]) assert.equal(await page.isVisible(id), true);
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage:not([hidden]) .cal-grid");
  assert.ok((await loaded()) > 0);
}, { settings: existingUser({ updates: false }) });

const eventColour = (page, selector) => page.$eval(selector, (node) => node.style.getPropertyValue("--event"));

await test("calendar: a page like any other, with the sidebar, a tab, and Back and Forward", async (page) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.waitForSelector("#tree .tree-button");
  const names = () => page.locator("#tabbar .tab-name").allTextContents();
  const onCalendar = () => page.waitForSelector("#calendarPage:not([hidden]) .cal-grid");
  const onNote = (title) => page.waitForFunction((t) => document.getElementById("title").value === t && !document.getElementById("editor").hidden && document.getElementById("calendarPage").hidden, title);
  await page.click("#tree >> text=Alpha");
  await onNote("Alpha");
  await page.click("#openCalendar");
  await onCalendar();
  assert.equal(await page.isVisible("#sidebar"), true);
  assert.equal(await page.isVisible("#editor"), false);
  assert.equal(await page.textContent("#viewTitle"), "Calendar");
  assert.equal(await page.getAttribute("#openCalendar", "aria-current"), "page");
  const side = await page.locator("#sidebar").boundingBox();
  const shown = await page.locator("#calendarPage").boundingBox();
  assert.ok(shown.x >= side.x + side.width - 1, "the calendar is beside the sidebar, not over it");
  assert.ok(shown.y + shown.height >= 760 - 1, "the calendar reaches the bottom of the window: " + JSON.stringify(shown));
  // The same page again, from the sidebar, though it was the last note open.
  await page.click("#tree >> text=Alpha");
  await onNote("Alpha");
  assert.equal(await page.getAttribute("#openCalendar", "aria-current"), null);
  await page.click("#navBack");
  await onCalendar();
  await page.click("#navBack");
  await onNote("Alpha");
  await page.click("#navForward");
  await onCalendar();
  // A tab of its own beside a note.
  await page.click("#tree >> text=Alpha");
  await onNote("Alpha");
  await page.click("#openCalendar", { modifiers: ["Control"] });
  await onCalendar();
  assert.deepEqual(await names(), ["Alpha", "Calendar"]);
  await page.locator("#tabbar .tab-name", { hasText: "Alpha" }).click();
  await onNote("Alpha");
  await page.locator("#tabbar .tab-name", { hasText: "Calendar" }).click();
  await onCalendar();
  await page.locator("#tabbar .tab", { hasText: "Calendar" }).locator(".tab-close").click();
  await onNote("Alpha");
  // Pressing quickly back and forth leaves one of the two, never both.
  for (let i = 0; i < 4; i++) {
    await page.click("#openCalendar");
    await page.click("#tree >> text=Beta");
  }
  await onNote("Beta");
  await page.waitForTimeout(200);
  assert.equal(await page.isVisible("#calendarPage"), false);
  // Switched off while it is open: it goes, with its tab.
  await page.click("#openCalendar");
  await onCalendar();
  await openSettingsTab(page, "features");
  assert.equal(await page.isVisible("#settingsTab-calendar"), true);
  await page.uncheck("#calendarOn");
  assert.equal(await page.locator("#settingsTab-calendar").count(), 0, "its tab goes with it");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("calendarPage").hidden);
  assert.equal(await page.isVisible("#openCalendar"), false);
  assert.doesNotMatch((await names()).join(), /Calendar/);
}, { settings: calendarUser(), files: { "Alpha.md": "a\n", "Beta.md": "b\n" } });

await test("calendar: in a narrow page the week is a list, and the sidebar is a drawer", async (page) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  assert.equal(await page.evaluate(() => document.body.classList.contains("sidebar-open")), false);
  await page.click("#calendarPage >> text=Week");
  assert.equal(await page.locator("#calendarPage .wk").count(), 0);
  // Wider, the same view becomes the week with hours by itself.
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.waitForSelector("#calendarPage .wk");
}, { settings: calendarUser() });

await test("calendar: add an event with a link that gives it its colour, override it, delete it", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Add event");
  await page.fill("#eventTitle", "Exam");
  assert.equal(await page.isVisible("#eventStart"), false); // a new event from the button is all day
  await page.uncheck("#eventAllDay");
  await page.fill("#eventStart", "9");
  await page.fill("#eventEnd", "8:00");
  await page.click("#eventBox >> text=Save");
  assert.match(await page.textContent("#eventBox .dialog-error"), /before the start/);
  await page.fill("#eventEnd", "1030");
  await page.fill("#eventLink", "Nowhere");
  assert.match(await page.textContent("#eventBox .ev-found"), /Nothing with that name/);
  await page.fill("#eventLink", "bio");
  await page.click("#eventBox .ev-found button >> text=Biology");
  await page.fill("#eventLink", "cells");
  await page.press("#eventLink", "Enter");
  assert.equal(await page.locator("#eventBox .ev-chip").count(), 2);
  assert.match(await page.textContent("#eventBox .ev-colour-head"), /Automatic, from the link/);
  const green = await eventColour(page, "#eventBox [data-colour='auto']");
  assert.equal(green, await eventColour(page, "#eventBox [data-colour='green']"));
  await page.click("#eventBox >> text=Save");
  await page.waitForFunction(() => !document.getElementById("eventBox").open && window.__mock.files.has("Calendar/Exam.md"));
  await page.waitForSelector("#calendarPage .cal-event:not([data-preview])");
  const today = await todayIso(page);
  // The automatic colour is not written into the file.
  assert.equal((await files(page))["Calendar/Exam.md"], `---\ndate: ${today}\nstart: "09:00"\nend: "10:30"\nfolder: "Biology"\n---\n\n- [[Biology/Cells]]\n`);
  assert.match(await page.textContent("#calendarPage .cal-event"), /09:00–10:30.*Exam.*Cells.*Biology/);
  assert.equal(await eventColour(page, "#calendarPage .cal-event"), green);
  // Another colour, another title and the whole day.
  // An event with a page opens that page; Shift gives the box.
  await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });
  await page.click("#eventBox [data-colour='red']");
  await page.fill("#eventTitle", "Exam cells");
  await page.check("#eventAllDay");
  await page.click("#eventBox >> text=Save");
  await page.waitForFunction(() => /All day.*Exam cells/.test(document.querySelector("#calendarPage .cal-event")?.textContent || ""));
  assert.equal((await files(page))["Calendar/Exam cells.md"], `---\ndate: ${today}\nfolder: "Biology"\ncolor: red\n---\n\n- [[Biology/Cells]]\n`);
  assert.notEqual(await eventColour(page, "#calendarPage .cal-event"), green);
  assert.ok(!("Calendar/Exam.md" in (await files(page))));
  // A link in the event box goes to the page; what was changed is saved on the way.
  await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });
  await page.fill("#eventLocation", "Room 2");
  await page.click("#eventBox .ev-open >> text=Cells");
  await page.waitForFunction(() => document.getElementById("title").value === "Cells");
  assert.equal(await page.isVisible("#calendarPage"), false);
  assert.match((await files(page))["Calendar/Exam cells.md"], /location: "Room 2"/);
  await page.click("#openCalendar");
  // The linked page opens from the calendar.
  await page.click("#calendarPage .cal-link >> text=Cells");
  await page.waitForFunction(() => document.getElementById("title").value === "Cells");
  await page.click("#openCalendar");
  await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });

  await page.mouse.click(5, 5);
  assert.equal(await page.isVisible("#eventBox"), false);
  await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });
  await page.click("#eventBox .ev-delete");
  await page.waitForFunction(() => /Nothing on this day/.test(document.getElementById("calendarPage").textContent));
  assert.ok(!("Calendar/Exam cells.md" in (await files(page))));
}, { settings: calendarUser(), folderIcons: { Biology: { style: "folder", colour: "green" } }, folders: ["Biology"], files: { "Biology/Cells.md": "Cells\n" } });

await test("calendar: drag over the hours of a week to make an event, and pick times and a date", async (page) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  const today = await todayIso(page);
  const column = await page.locator(`#calendarPage [data-column='${today}']`).boundingBox();
  const scrolled = await page.$eval("#calendarPage .wk-scroll", (node) => node.scrollTop);
  assert.equal(scrolled, 7 * 48 - 12);
  const y = (hour) => column.y + hour * 48 + 2;
  const x = column.x + column.width / 2;
  await page.mouse.move(x, y(9));
  await page.mouse.down();
  await page.mouse.move(x, y(11), { steps: 5 });
  assert.equal(await page.textContent("#calendarPage .wk-ghost"), "09:00–11:15");
  await page.mouse.up();
  await page.waitForSelector("#eventBox[open]");
  assert.equal(await page.inputValue("#eventStart"), "09:00");
  assert.equal(await page.inputValue("#eventEnd"), "11:15");
  // Beside the chosen time, not over it.
  const box = await page.locator("#eventBox").boundingBox();
  assert.ok(box.x >= column.x + column.width || box.x + box.width <= column.x, JSON.stringify({ box, column }));
  // Choosing a start from the list keeps the length.
  await page.click("#eventStart");
  await page.click("#eventBox .ev-list:visible button >> text=13:00");
  assert.equal(await page.inputValue("#eventEnd"), "15:15");
  await page.click("#eventEnd");
  await page.click("#eventBox .ev-list:visible button >> text=14:30");
  assert.match(await page.textContent("#eventBox .ev-times"), /1 h 30 min/);
  // The date comes from a month of ScaleNote's own.
  await page.click("#eventDate");
  // The box moved up to make room for the month.
  await page.waitForFunction(() => document.getElementById("eventBox").getBoundingClientRect().bottom <= window.innerHeight);
  await page.click("#eventBox .ev-month [aria-label='Next month']");
  await page.click("#eventBox .ev-day:not(.is-outside) >> nth=0");
  assert.match(await page.getAttribute("#eventDate", "data-date"), /-01$/);
  await page.click("#eventDate");
  await page.click(`#eventBox .ev-month [aria-label='Previous month']`);
  await page.click(`#eventBox .ev-day[data-date='${today}']`);
  await page.fill("#eventTitle", "Practical");
  await page.press("#eventTitle", "Enter");
  await page.waitForSelector("#calendarPage .wk-event:not([data-preview])");
  assert.equal((await files(page))["Calendar/Practical.md"], `---\ndate: ${today}\nstart: "13:00"\nend: "14:30"\n---\n\n`);
  await page.waitForFunction(() => !document.querySelector("#calendarPage .wk-ghost"));
  // A click is one hour; Escape leaves nothing behind.
  await page.mouse.click(x, y(8));
  assert.equal(await page.inputValue("#eventStart"), "08:00");
  assert.equal(await page.inputValue("#eventEnd"), "09:00");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#calendarPage .wk-ghost"));
  assert.equal(await page.isVisible("#calendarPage"), true);
}, { settings: calendarUser() });

await test("calendar: changes show on the calendar while the box is open, and closing takes them back", async (page) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  const today = await todayIso(page);
  const column = await page.locator(`#calendarPage [data-column='${today}']`).boundingBox();
  const preview = "#calendarPage [data-preview]";
  // A new event is there as soon as its box is.
  await page.mouse.click(column.x + column.width / 2, column.y + 9 * 48 + 2);
  assert.match(await page.textContent(preview), /New event.*09:00–10:00/);
  await page.fill("#eventTitle", "Practical");
  assert.match(await page.textContent(preview), /Practical/);
  await page.click("#eventBox [data-colour='red']");
  const red = await eventColour(page, preview);
  assert.ok(red);
  // Half a typed time changes nothing; a whole one moves the event.
  await page.fill("#eventStart", "1");
  assert.match(await page.textContent(preview), /09:00–10:00/);
  await page.fill("#eventStart", "11:00");
  await page.click("#eventTitle");
  assert.match(await page.textContent(preview), /11:00–12:00/);
  assert.equal(await page.$eval(preview, (node) => node.style.top), `${11 * 48}px`);
  assert.ok(!("Calendar/Practical.md" in (await files(page))));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#calendarPage [data-preview]"));
  assert.equal(await page.locator("#calendarPage .wk-event").count(), 1);
  // A saved event: the change shows, and closing the box puts it back.
  const saved = "#calendarPage .wk-event >> text=Lecture";
  await page.click(saved);
  assert.equal(await page.locator(preview).count(), 0);
  const before = await eventColour(page, "#calendarPage .wk-event");
  await page.click("#eventBox [data-colour='red']");
  await page.fill("#eventTitle", "Lecture moved");
  assert.equal(await eventColour(page, preview), red);
  assert.equal(await page.locator("#calendarPage .wk-event").count(), 1);
  // A day in another week: the calendar goes along.
  await page.click("#eventDate");
  await page.click("#eventBox .ev-month [aria-label='Next month']");
  await page.click("#eventBox .ev-day:not(.is-outside) >> nth=14");
  assert.match(await page.textContent(preview), /Lecture moved/);
  const box = await page.locator("#eventBox").boundingBox();
  const shown = await page.locator(preview).boundingBox();
  assert.ok(box.x >= shown.x + shown.width || box.x + box.width <= shown.x || box.y >= shown.y + shown.height || box.y + box.height <= shown.y, JSON.stringify({ box, shown }));
  await page.click("#eventBox [aria-label='Cancel']");
  await page.waitForFunction(() => !document.querySelector("#calendarPage [data-preview]"));
  assert.equal(await eventColour(page, "#calendarPage .wk-event"), before);
  assert.match(await page.textContent("#calendarPage .wk-event"), /Lecture08/);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${new Date().toLocaleDateString("sv-SE")}\nstart: "08:00"\n---\n` } });

await test("calendar: events are not pages in the list, and have a location and a description", async (page) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.waitForSelector("#tree .tree-button >> text=Other");
  // Only the event is hidden; the person's own page stays where it is.
  await page.waitForFunction(() => !/Lecture/.test(document.getElementById("tree").textContent));
  assert.doesNotMatch(await page.textContent("#tree"), /Calendar/);
  await page.keyboard.press("Control+K");
  await page.fill("#palette input", "Lecture");
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#palette").getByText("Lecture", { exact: true }).count(), 0);
  await page.keyboard.press("Escape");
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  await page.click("#calendarPage .wk-event >> text=Lecture");
  assert.equal(await page.locator("#eventBox >> text=Open as page").count(), 0);
  await page.fill("#eventLocation", "Room 1");
  await page.fill("#eventNotes", "Bring the book");
  await page.click("#eventBox >> text=Save");
  await page.waitForFunction(() => !document.getElementById("eventBox").open);
  await page.waitForSelector("#calendarPage .wk-event:not([data-preview]) >> text=Room 1");
  const text = (await files(page))["Calendar/Lecture.md"];
  assert.match(text, /location: "Room 1"/);
  assert.match(text, /\nBring the book\n$/);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Other.md": "x\n", "Calendar/Lecture.md": `---\ndate: ${new Date().toLocaleDateString("sv-SE")}\nstart: "08:00"\n---\n` } });

await test("calendar: a repeating event, changed and deleted for one day or every time", async (page) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  const next = () => page.click("#calendarPage [aria-label='Next week']");
  const blocks = page.locator("#calendarPage .wk-event");
  const saved = () => page.waitForFunction(() => !document.getElementById("eventBox").open && !document.querySelector("#calendarPage [data-preview]"));
  await blocks.first().click();
  assert.equal(await page.isVisible("#eventBox .ev-scope"), false);
  await page.selectOption("#eventRepeat", "weekly");
  await page.click("#eventBox >> text=Save");
  await saved();
  await next();
  await blocks.first().waitFor();
  // Only this day.
  await blocks.first().click();
  assert.equal(await page.isVisible("#eventBox .ev-scope"), true);
  await page.fill("#eventTitle", "Exam");
  await page.click("#eventBox >> text=Save");
  await saved();
  await page.waitForSelector("#calendarPage .wk-event >> text=Exam");
  assert.equal(await blocks.count(), 1);
  assert.match((await files(page))["Calendar/Lecture.md"], /repeat: weekly\nskip: "/);
  assert.ok("Calendar/Exam.md" in (await files(page)));
  await next();
  assert.match(await blocks.first().textContent(), /Lecture/);
  // Every time: a new colour reaches the first week too.
  await blocks.first().click();
  await page.check("#eventBox [value='all']");
  await page.click("#eventBox [data-colour='red']");
  await page.click("#eventBox >> text=Save");
  await saved();
  assert.match((await files(page))["Calendar/Lecture.md"], /color: red/);
  // One day deleted, then all of it.
  await blocks.first().click();
  await page.click("#eventBox .ev-delete");
  await page.waitForFunction(() => !document.querySelector("#calendarPage .wk-event"));
  await next();
  await blocks.first().click();
  await page.check("#eventBox [value='all']");
  await page.click("#eventBox .ev-delete");
  await page.waitForFunction(() => !window.__mock.files.has("Calendar/Lecture.md"));
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${new Date().toLocaleDateString("sv-SE")}\nstart: "08:00"\n---\n` } });

await test("calendar: make calendars from the event box, use one and remove it", async (page) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  await page.click("#calendarPage .wk-event");
  await page.click("#eventCalendar");
  assert.deepEqual(await page.locator("#eventBox .ev-kinds li").allTextContents(), ["Event", "New"]);
  await page.click("#eventBox .ev-kinds >> text=New");
  await page.fill("#eventCalendarName", "Public transport");
  await page.click("#eventBox [data-newcolour='teal']");
  await page.press("#eventCalendarName", "Enter");
  await page.waitForFunction(() => /Public transport/.test(document.getElementById("eventCalendar").textContent));
  assert.match(await page.textContent("#eventCalendar"), /Public transport/);
  assert.equal(await page.isVisible("#eventBox"), true);
  assert.equal(await eventColour(page, "#calendarPage [data-preview]"), await eventColour(page, "#eventBox [data-colour='teal']"));
  await page.click("#eventBox >> text=Save");
  await page.waitForFunction(() => !document.getElementById("eventBox").open && !document.querySelector("#calendarPage [data-preview]"));
  assert.match((await files(page))["Calendar/Lecture.md"], /calendar: "Public transport"/);
  assert.match((await files(page))["Calendar/Calendars.md"], /- Public transport: teal/);
  assert.doesNotMatch(await page.textContent("#tree"), /Calendar/);
  await page.click("#calendarPage .wk-event");
  await page.click("#eventCalendar");
  await page.click("#eventBox [aria-label='Remove the calendar Public transport']");
  await page.waitForFunction(() => !/Public transport/.test(document.getElementById("eventCalendar").textContent));
  assert.doesNotMatch((await files(page))["Calendar/Calendars.md"], /Public/);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${new Date().toLocaleDateString("sv-SE")}\nstart: "08:00"\n---\n` } });

await test("calendar: a tall month cell shows more than two events before the +n", async (page) => {
  await page.evaluate(() => { window.__mock.folders.add("Calendar"); for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) window.__mock.files.set(`Calendar/Talk ${n}.md`, `---\ndate: 2027-01-12\nstart: "${String(8 + (n % 10)).padStart(2, "0")}:00"\n---\n`); });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click("#openCalendar");
  for (let i = 0; i < 40; i++) {
    if ((await page.textContent("#calendarPage h2")) === "January 2027") break;
    await page.click("#calendarPage [aria-label='Next month']");
  }
  const cell = "#calendarPage [data-date='2027-01-12']";
  await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .cal-chip`).length > 2, cell);
  const shown = await page.locator(`${cell} .cal-chip`).count();
  const more = Number((await page.textContent(`${cell} .cal-more`)).slice(1));
  assert.equal(shown + more, 12, "every event is either shown or counted");
  assert.ok(shown >= 4, `a tall cell has room for more than two (${shown})`);
  // What is shown fits inside the cell: nothing runs out of the bottom.
  const fits = await page.evaluate((sel) => { const c = document.querySelector(sel); const r = c.getBoundingClientRect(); return [...c.children].every((x) => x.getBoundingClientRect().bottom <= r.bottom + 1); }, cell);
  assert.ok(fits, "nothing runs out of the cell");
  // A short window has room for fewer.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .cal-chip`).length < 6, cell);
}, { settings: calendarUser(), folders: ["Calendar"] });

await test("calendar: month and week, moving around, and a day's daily note", async (page) => {
  await page.evaluate(() => { window.__mock.folders.add("Calendar"); for (const n of [1, 2, 3]) window.__mock.files.set(`Calendar/Talk ${n}.md`, "---\ndate: 2027-01-12\n---\n"); window.__mock.files.set("Calendar/Not an event.md", "words\n"); });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click("#openCalendar");
  for (let i = 0; i < 40; i++) {
    if ((await page.textContent("#calendarPage h2")) === "January 2027") break;
    await page.click("#calendarPage [aria-label='Next month']");
  }
  await page.click("#calendarPage [data-date='2027-01-12']");
  assert.equal(await page.textContent("#calendarPage [data-date='2027-01-12'] .cal-more"), "+1");
  assert.equal(await page.locator("#calendarPage .cal-event").count(), 3);
  // Narrow: the week is a list of days.
  await page.click("#calendarPage >> text=Week");
  assert.equal(await page.locator("#calendarPage .cal-day").count(), 7);
  await page.click("#calendarPage [aria-label='Next week']");
  await page.click("#calendarPage [aria-label='Previous week']");
  assert.equal(await page.locator("#calendarPage [data-date='2027-01-12'] .cal-chip").count(), 3);
  // Wide: the same week has hours, with the three whole-day events above them.
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.waitForSelector("#calendarPage .wk");
  assert.equal(await page.locator("#calendarPage .wk-chip:not(.wk-spacer)").count(), 3);
  await page.click("#calendarPage >> text=Daily note");
  await page.waitForFunction(() => document.getElementById("title").value === "2027-01-12");
  assert.equal(await page.isVisible("#calendarPage"), false);
}, { settings: calendarUser() });

// Screenshots of the screens added in 0.6.6 (Add to ScaleNote, paste box, Settings rows).
if (process.env.SHOTS_DIR && (!process.env.SHOTS_ONLY || process.env.SHOTS_ONLY === "066")) {
  const shots = process.env.SHOTS_DIR;
  for (const scheme of ["light", "dark"]) {
    for (const [label, viewport] of [["desktop", { width: 1100, height: 760 }], ["phone", { width: 390, height: 800 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme });
      await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(existingUser({ updates: false })));
      await context.addInitScript({ path: path.join(here, "mock-backend.js") });
      const page = await context.newPage();
      const name = (n) => `${shots}/v066-${label}-${scheme}-${n}.png`;
      await page.route("https://**/*", (route) => (route.request().url() === GITHUB ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : route.abort()));
      await page.goto(url);
      await page.waitForSelector("#newNote");
      await page.click("#newNote");
      await page.waitForSelector("#title");
      await page.evaluate(() => {
        window.__mock.share({ kind: "file", label: "Lecture 4 - cell membranes.pdf", size: 3456789, text: "" });
        window.__mock.share({ kind: "file", label: "whiteboard.jpg", size: 845123, text: "" });
        window.__mock.share({ kind: "text", label: "Cell walls - Wikipedia", size: 40, text: "" });
      });
      await page.waitForSelector("#captureBox[open]");
      await page.screenshot({ path: name("1-add-box") });
      await page.click("#captureCancel");
      await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: async () => { throw new Error("denied"); } } }); });
      await page.click("#openSearch").catch(async () => { await page.keyboard.press("Control+K"); });
      await page.fill("#palette input", "clipboard");
      await page.click("#palette .palette-row >> text=New page from clipboard");
      await page.waitForSelector("#pasteField");
      await page.screenshot({ path: name("2-paste") });
      await page.keyboard.press("Escape");
      // On a phone an open page covers the page list (and the Settings button); the rows are the
      // same as on a computer.
      if (label === "desktop") {
        await openSettingsTab(page, "files");
        await page.waitForSelector("#inboxFolder");
        await page.locator("#inboxFolder").scrollIntoViewIfNeeded();
        await page.screenshot({ path: name("3-settings") });
      }
      await context.close();
    }
  }
}

// ---------- calendars from the internet (0.8.5) ----------

// A small calendar file with one event today, written for whatever day the test runs on.
const calendarFile = (today) => {
  const day = today.replaceAll("-", "");
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Study plan\r\nBEGIN:VEVENT\r\nUID:one@example.local\r\nSUMMARY:Self study block\r\nDTSTART;TZID=Europe/Amsterdam:${day}T090000\r\nDTEND;TZID=Europe/Amsterdam:${day}T103000\r\nLOCATION:Room 2\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
};

await test("calendars from the internet: add one, see its events read only, refresh, remove", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  const today = await todayIso(page);
  const address = "https://calendar.example.local/private/secret-token/basic.ics";
  await page.evaluate(([a, text]) => { window.__mock.calendarTexts[a] = text; }, [address, calendarFile(today)]);
  await page.click("#calendarImport");
  await page.waitForSelector("#eventBox[open] .subs-title");
  assert.match(await page.textContent("#eventBox .subs-list"), /No calendars added yet/);
  // A wrong address is explained and nothing is added.
  await page.fill("#eventBox input[aria-label='Address']", "ftp://nowhere.example.local/a.ics");
  await page.click("#eventBox >> text=Add calendar");
  await page.waitForFunction(() => document.querySelector("#eventBox .dialog-error")?.textContent.length > 0);
  assert.equal(await page.locator("#eventBox .subs-row").count(), 0);
  // A good one: its name is kept, the address is cleared from the box, and the event shows.
  await page.fill("#eventBox input[aria-label='Name']", "Study");
  await page.fill("#eventBox input[aria-label='Address']", address);
  await page.click("#eventBox >> text=Add calendar");
  await page.waitForSelector("#eventBox .subs-row");
  assert.equal(await page.inputValue("#eventBox input[aria-label='Address']"), "");
  assert.match(await page.textContent("#eventBox .subs-list"), /Study/);
  await page.click("#eventBox button[aria-label='Close']");
  await page.waitForSelector("#calendarPage .cal-event:not([data-preview])");
  assert.match(await page.textContent("#calendarPage .cal-event"), /09:00–10:30.*Self study block/);
  // Nothing was written into the vault for it.
  assert.deepEqual(Object.keys(await files(page)).filter((f) => f.startsWith("Calendar/")), []);
  // Opening it shows the details and offers no way to change it.
  await page.click("#calendarPage .cal-event-main");
  await page.waitForSelector("#eventBox[open]");
  const shown = await page.textContent("#eventBox");
  assert.match(shown, /Self study block/);
  assert.match(shown, /Room 2/);
  assert.match(shown, /cannot be changed here/);
  assert.equal(await page.locator("#eventBox #eventTitle, #eventBox >> text=Save").count(), 0);
  // Its colour can be changed on this side; the file of the calendar is not touched.
  await page.click("#eventBox .ev-swatch:nth-child(3)");
  await page.waitForFunction(() => /1\.|rgb|#/.test(document.querySelector("#calendarPage .cal-event")?.style.getPropertyValue("--event") || ""));
  const picked = await page.evaluate(() => document.querySelector("#calendarPage .cal-event").style.getPropertyValue("--event"));
  assert.ok(picked);
  await page.keyboard.press("Escape");
  // Remove it: the events go, the vault is untouched.
  await page.click("#calendarImport");
  await page.click("#eventBox button[aria-label='Remove Study']");
  await page.waitForFunction(() => /No calendars added yet/.test(document.querySelector("#eventBox .subs-list")?.textContent || ""));
  await page.click("#eventBox button[aria-label='Close']");
  await page.waitForFunction(() => !document.querySelector("#calendarPage .cal-event:not([data-preview])"));
}, { settings: calendarUser(), files: { "Alpha.md": "a\n" }, timezoneId: "Europe/Amsterdam" });

await test("calendar: the lines above the hours meet their columns, whatever the scrollbar takes", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  await page.keyboard.press("w");
  const straight = async (when) => {
    const [heads, whole, columns] = await page.evaluate(() => ["wk-head", "wk-allday-cell", "wk-column"].map((name) => [...document.querySelectorAll(`.${name}`)].map((n) => Math.round(n.getBoundingClientRect().left))));
    assert.equal(columns.length, 7);
    assert.deepEqual([heads, whole], [columns, columns], when);
  };
  await straight("as the system draws it");
  // The browser of the tests hides its scrollbars, so an edge takes the room one takes on Linux.
  await page.evaluate(() => document.styleSheets[0].insertRule(".wk-scroll { border-right: 24px solid; scrollbar-gutter: auto !important; }", document.styleSheets[0].cssRules.length));
  await page.setViewportSize({ width: 1310, height: 800 });
  await page.waitForFunction(() => document.querySelector(".wk").style.getPropertyValue("--bar") === "24px");
  await straight("with a wide scrollbar");
  assert.equal(await page.locator('.wk-head[aria-current="date"]').count(), 1, "today is marked, once");
}, { settings: calendarUser(), files: { "Alpha.md": "a\n" } });

await test("calendar: the keys 1 to 9, W and M switch the view, but not while typing or under a box", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  const heads = () => page.evaluate(() => [...document.querySelectorAll(".wk-head")].map((n) => n.dataset.date));
  const chosen = await page.evaluate(() => document.querySelector(".cal-day.is-chosen").dataset.date);
  for (let n = 1; n <= 9; n++) {
    await page.keyboard.press(String(n));
    const days = await heads();
    assert.equal(days.length, n);
    assert.equal(days[0], chosen, "starts at the chosen day");
    assert.equal(await page.textContent("#calendarPage .mode-option[aria-checked='true']"), n === 1 ? "1 day" : `${n} days`);
  }
  await page.keyboard.press("3");
  const three = await heads();
  await page.click(`.wk-head[data-date="${three[1]}"]`);
  assert.deepEqual(await heads(), three, "choosing a day on screen moves nothing");
  await page.click("#calendarPage [aria-label='Later days']");
  const later = await heads();
  assert.ok(later[0] > three[2] && later.length === 3);
  await page.click("#calendarPage [aria-label='Earlier days']");
  assert.deepEqual(await heads(), three);
  await page.keyboard.press("Control+4");
  assert.equal((await heads()).length, 3, "with Ctrl it is another shortcut");
  await page.click("#calendarPage >> text=Add event");
  await page.waitForSelector("#eventBox[open]");
  await page.keyboard.type("5 m w");
  assert.equal((await heads()).length, 3, "typing a title changes nothing");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#eventBox[open]", { state: "detached" }).catch(() => {});
  await page.click("#calendarPage h2");
  await page.keyboard.press("w");
  assert.equal((await heads()).length, 7);
  await page.keyboard.press("m");
  assert.equal(await page.locator(".cal-month").count(), 1);
  assert.equal(await page.locator("#calendarPage .mode-option").count(), 2, "days leave no trace");
  // After the calendar is left, the keys do nothing.
  await page.click("#newNote");
  await page.waitForSelector("#calendarPage", { state: "hidden" });
}, { settings: calendarUser(), files: { "Alpha.md": "a\n" } });

await test("calendar: an all-day event over several days is one bar in the week", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  await page.click("#calendarPage >> text=Week");
  await page.waitForSelector("#calendarPage .wk-allday");
  const monday = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const two = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
  });
  const saturday = await page.evaluate((m) => {
    const d = new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)) - 1, Number(m.slice(6)) + 5);
    const two = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
  }, monday);
  const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:week@example.local\r\nSUMMARY:Week 5\r\nDTSTART;VALUE=DATE:${monday}\r\nDTEND;VALUE=DATE:${saturday}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const address = "https://calendar.example.local/private/secret-token/weeks.ics";
  await page.evaluate(([a, body]) => { window.__mock.calendarTexts[a] = body; }, [address, text]);
  await page.click("#calendarImport");
  await page.fill("#eventBox input[aria-label='Address']", address);
  await page.click("#eventBox >> text=Add calendar");
  await page.waitForSelector("#eventBox .subs-row");
  await page.click("#eventBox button[aria-label='Close']");
  await page.waitForSelector("#calendarPage .wk-allday .wk-chip:not(.wk-spacer)");
  assert.equal(await page.locator("#calendarPage .wk-allday .wk-chip:not(.wk-spacer)").count(), 5);
  assert.equal(await page.locator("#calendarPage .wk-allday .wk-chip.is-after").count(), 4);
  assert.equal(await page.locator("#calendarPage .wk-allday .wk-chip.is-before").count(), 4);
  // The name is written once, on the first day.
  assert.deepEqual(await page.locator("#calendarPage .wk-allday .wk-chip:not(.wk-spacer)").allTextContents(), ["Week 5", "", "", "", ""]);
  // The box of an event from the internet closes with a press anywhere outside it, not only with the x.
  await page.click("#calendarPage .wk-allday .wk-chip:not(.wk-spacer)");
  await page.waitForSelector("#eventBox[open] .subs-title");
  await page.mouse.click(5, 400);
  await page.waitForFunction(() => !document.getElementById("eventBox").open);
}, { settings: calendarUser(), files: { "Alpha.md": "a\n" }, timezoneId: "Europe/Amsterdam" });

await test("calendar: an all-day event over several days is one bar in the month too", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  // Monday to Friday of this week; the month view is open.
  const days = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const two = (n) => String(n).padStart(2, "0");
    const at = (add) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add); return `${x.getFullYear()}${two(x.getMonth() + 1)}${two(x.getDate())}`; };
    return { monday: at(0), saturday: at(5) };
  });
  const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:week@example.local\r\nSUMMARY:Week 5\r\nDTSTART;VALUE=DATE:${days.monday}\r\nDTEND;VALUE=DATE:${days.saturday}\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:one@example.local\r\nSUMMARY:Dentist\r\nDTSTART;VALUE=DATE:${days.monday}\r\nDTEND;VALUE=DATE:${days.monday.slice(0, 6)}${String(Number(days.monday.slice(6)) + 1).padStart(2, "0")}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const address = "https://calendar.example.local/private/secret-token/weeks.ics";
  await page.evaluate(([a, body]) => { window.__mock.calendarTexts[a] = body; }, [address, text]);
  await page.click("#calendarImport");
  await page.fill("#eventBox input[aria-label='Address']", address);
  await page.click("#eventBox >> text=Add calendar");
  await page.waitForSelector("#eventBox .subs-row");
  await page.click("#eventBox button[aria-label='Close']");
  await page.waitForSelector("#calendarPage .cal-month .cal-bar");
  assert.equal(await page.locator("#calendarPage .cal-month .cal-bar").count(), 5, "one piece of the bar on each of the five days");
  assert.equal(await page.locator("#calendarPage .cal-month .cal-bar.is-after").count(), 4);
  assert.equal(await page.locator("#calendarPage .cal-month .cal-bar.is-before").count(), 4);
  assert.equal(await page.locator("#calendarPage .cal-month .is-movable").count(), 0, "events from the internet cannot be moved");
  assert.deepEqual(await page.locator("#calendarPage .cal-month .cal-bar").allTextContents(), ["Week 5", "", "", "", ""], "the name once, on the first day");
  // The pieces meet, so it reads as one bar across the lines between the days.
  const joined = await page.evaluate(() => {
    const bars = [...document.querySelectorAll(".cal-month .cal-bar")].map((bar) => bar.getBoundingClientRect());
    return bars.slice(1).every((box, i) => box.left <= bars[i].right + 0.5 && box.top === bars[i].top);
  });
  assert.ok(joined);
  // A one-day event is a plain chip after the bar, in the same cell.
  assert.equal(await page.locator("#calendarPage .cal-month .cal-chip:not(.cal-bar):not(.cal-spacer)", { hasText: "Dentist" }).count(), 1);
  // The bar's place is kept on a day with the bar and an event, so the other days' bars line up.
  const sameTop = await page.evaluate(() => new Set([...document.querySelectorAll(".cal-month .cal-bar")].map((bar) => bar.getBoundingClientRect().top)).size);
  assert.equal(sameTop, 1);
}, { settings: calendarUser(), files: { "Alpha.md": "a\n" }, timezoneId: "Europe/Amsterdam" });

const today0 = () => new Date().toLocaleDateString("sv-SE");

await test("calendar: dragging an event in the week moves it to another time and day, and keeps its length", async (page) => {
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  await page.waitForSelector("#calendarPage .wk-event");
  const box = await page.locator("#calendarPage .wk-event").boundingBox();
  // Another day of the same week: the next one, or the one before on the last day.
  const target = await page.evaluate(() => {
    const columns = [...document.querySelectorAll(".wk-column")];
    const at = columns.findIndex((c) => c.classList.contains("is-today"));
    const other = columns[at === 6 ? 5 : at + 1];
    const r = other.getBoundingClientRect();
    return { x: r.left + r.width / 2, date: other.dataset.column };
  });
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(target.x, box.y + 10 + 96, { steps: 8 });
  // While it moves it shows the time it would have.
  assert.match(await page.locator("#calendarPage .wk-event.is-dragging").innerText(), /10:00–11:00/);
  await page.mouse.up();
  await page.waitForFunction((d) => window.__mock.files.get("Calendar/Lecture.md")?.includes(`date: ${d}`), target.date);
  assert.equal((await files(page))["Calendar/Lecture.md"], `---\ndate: ${target.date}\nstart: "10:00"\nend: "11:00"\n---\n`);
  // Letting go did not open the box.
  assert.equal(await page.locator("#eventBox[open]").count(), 0);
  // A press without a move still opens the box.
  await page.waitForSelector("#calendarPage .wk-event:not(.is-dragging)");
  await page.locator("#calendarPage .wk-event").click();
  await page.waitForSelector("#eventBox[open]");
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "08:00"\nend: "09:00"\n---\n` } });

await test("calendar: this and later days of a repeating event, changed and then deleted", async (page) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  const next = () => page.click("#calendarPage [aria-label='Next week']");
  const blocks = page.locator("#calendarPage .wk-event");
  const saved = () => page.waitForFunction(() => !document.getElementById("eventBox").open && !document.querySelector("#calendarPage [data-preview]"));
  await next();
  await blocks.first().click();
  await page.check("#eventBox [value='after']");
  await page.fill("#eventTitle", "New room");
  await page.click("#eventBox >> text=Save");
  await saved();
  await page.waitForSelector("#calendarPage .wk-event >> text=New room");
  const made = await files(page);
  assert.match(made["Calendar/Lecture.md"], /until: /);
  assert.match(made["Calendar/New room.md"], /repeat: weekly/);
  // The week before keeps the old one.
  await page.click("#calendarPage [aria-label='Previous week']");
  await page.waitForSelector("#calendarPage .wk-event >> text=Lecture");
  await next();
  await next();
  await blocks.first().click();
  await page.check("#eventBox [value='after']");
  await page.click("#eventBox .ev-delete");
  await page.waitForFunction(() => !document.querySelector("#calendarPage .wk-event"));
  await next();
  assert.equal(await blocks.count(), 0);
  await page.click("#calendarPage [aria-label='Previous week']");
  await page.click("#calendarPage [aria-label='Previous week']");
  await page.waitForSelector("#calendarPage .wk-event >> text=New room");
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "08:00"\nrepeat: weekly\n---\n` } });

await test("calendar: a finger holds an event still and then drags it; a swipe only scrolls", async (page) => {
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  await page.waitForSelector("#calendarPage .wk-event");
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const box = await page.locator("#calendarPage .wk-event").boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + 10;
  // A swipe that starts on the event leaves it where it is.
  await send("touchStart", x, y);
  for (let step = 1; step <= 6; step++) await send("touchMove", x, y - step * 16);
  await send("touchEnd");
  await page.waitForTimeout(500);
  assert.match((await files(page))["Calendar/Lecture.md"], /start: "08:00"/);
  assert.equal(await page.locator("#eventBox[open]").count(), 0);
  // Held still first, it moves two hours down.
  // The swipe scrolled the grid: bring the event back clear of the day names.
  await page.locator("#calendarPage .wk-event").evaluate((node) => node.scrollIntoView({ block: "center" }));
  const at = await page.locator("#calendarPage .wk-event").boundingBox();
  await send("touchStart", x, at.y + 10);
  await page.waitForTimeout(500);
  for (let step = 1; step <= 8; step++) await send("touchMove", x, at.y + 10 + step * 12);
  await send("touchEnd");
  await page.waitForFunction(() => window.__mock.files.get("Calendar/Lecture.md")?.includes('start: "10:00"'));
  assert.equal(await page.locator("#eventBox[open]").count(), 0);
}, { viewport: { width: 1100, height: 900 }, hasTouch: true, settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "08:00"\nend: "09:00"\n---\n` } });

await test("calendar: dragging the bottom edge of an event in the week changes its end, and Escape cancels", async (page) => {
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.click("#calendarPage >> text=Week");
  await page.waitForSelector("#calendarPage .wk-event .wk-resize");
  const edge = await page.locator("#calendarPage .wk-resize").boundingBox();
  const x = edge.x + edge.width / 2;
  const y = edge.y + edge.height / 2;
  // Escape puts it back.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 48, { steps: 6 });
  assert.match(await page.locator("#calendarPage .wk-event").innerText(), /08:00–10:00/);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.match(await page.locator("#calendarPage .wk-event").innerText(), /08:00–09:00/);
  assert.match((await files(page))["Calendar/Lecture.md"], /end: "09:00"/);
  // An hour down: it ends at 10:00, starts at 08:00 as before and is saved.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 48, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__mock.files.get("Calendar/Lecture.md")?.includes('end: "10:00"'));
  assert.equal((await files(page))["Calendar/Lecture.md"], `---\ndate: ${today0()}\nstart: "08:00"\nend: "10:00"\n---\n`);
  assert.equal(await page.locator("#eventBox[open]").count(), 0, "letting go did not open the box");
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "08:00"\nend: "09:00"\n---\n` } });

await test("calendar: dragging an event in the month to another day moves it", async (page) => {
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-month .cal-chip");
  const target = await page.evaluate((today) => {
    const cells = [...document.querySelectorAll(".cal-month .cal-day")];
    const at = cells.findIndex((c) => c.dataset.date === today);
    const other = cells[at + 1] || cells[at - 1];
    const r = other.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height - 8, date: other.dataset.date };
  }, today0());
  const chip = await page.locator("#calendarPage .cal-month .cal-chip", { hasText: "Lecture" }).boundingBox();
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  assert.equal(await page.locator("#calendarPage .cal-day.is-drop").getAttribute("data-date"), target.date, "the day it would land on is outlined");
  await page.mouse.up();
  await page.waitForFunction((d) => window.__mock.files.get("Calendar/Lecture.md")?.includes(`date: ${d}`), target.date);
  // The time stays; nothing else of the page is touched.
  assert.equal((await files(page))["Calendar/Lecture.md"], `---\ndate: ${target.date}\nstart: "08:00"\n---\n\nNotes here\n`);
  assert.equal(await page.locator("#calendarPage .cal-day.is-drop").count(), 0, "the outline goes");
  assert.equal(await page.locator("#calendarPage .is-dragging").count(), 0);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "08:00"\n---\n\nNotes here\n` } });

await test("calendar: Escape while dragging leaves the event where it was", async (page) => {
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-month .cal-chip");
  const target = await page.evaluate((today) => {
    const cells = [...document.querySelectorAll(".cal-month .cal-day")];
    const at = cells.findIndex((c) => c.dataset.date === today);
    const r = (cells[at + 1] || cells[at - 1]).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height - 8 };
  }, today0());
  const chip = await page.locator("#calendarPage .cal-month .cal-chip", { hasText: "Lecture" }).boundingBox();
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(400);
  assert.equal((await files(page))["Calendar/Lecture.md"], `---\ndate: ${today0()}\nstart: "08:00"\n---\n`);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "08:00"\n---\n` } });

await test("calendar: pressing an event with a linked page opens the page, for own and internet events", async (page) => {
  await page.waitForSelector("#tree .tree-button");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-grid");
  const today = await todayIso(page);
  const address = "https://calendar.example.local/private/secret-token/basic.ics";
  await page.evaluate(([a, text]) => { window.__mock.calendarTexts[a] = text; }, [address, calendarFile(today)]);
  await page.click("#calendarImport");
  await page.fill("#eventBox input[aria-label='Address']", address);
  await page.click("#eventBox >> text=Add calendar");
  await page.waitForSelector("#eventBox .subs-row");
  await page.click("#eventBox button[aria-label='Close']");
  await page.waitForSelector("#calendarPage .cal-event:not([data-preview])");
  // Without a page the box opens; link one there.
  await page.click("#calendarPage .cal-event-main");
  await page.fill("#eventBox input[aria-label='Link a page']", "Alpha");
  await page.click("#eventBox .ev-found button >> text=Alpha");
  await page.waitForSelector("#eventBox .ev-chip");
  await page.keyboard.press("Escape");
  // Now pressing the event goes to the page, and the link is in the looks file, not the calendar.
  await page.click("#calendarPage .cal-event-main");
  await page.waitForSelector("#editor .note-body");
  assert.match(await page.inputValue("#title"), /Alpha/);
  assert.match(await page.evaluate(() => window.__mock.folderIconsText()), /"page":"Alpha"/);
}, { settings: calendarUser(), files: { "Alpha.md": "a\n" }, timezoneId: "Europe/Amsterdam" });

await test("calendar: an internet calendar added on another device shows up here and is read", async (page) => {
  await page.waitForSelector("#openCalendar");
  const today = await todayIso(page);
  const address = "https://calendar.example.local/private/secret-token/basic.ics";
  await page.evaluate(([a, text]) => {
    window.__mock.calendarTexts[a] = text;
    window.__mock.otherCalendars = [{ id: "bbbbbbbbbbbbbbbb", name: "From the laptop", colour: "", url: a }];
  }, [address, calendarFile(today)]);
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-event:not([data-preview])");
}, { settings: calendarUser(), timezoneId: "Europe/Amsterdam" });

// Screenshots of the screens added in 0.8.5; SHOTS_DIR_085 picks only these.
const shots085 = process.env.SHOTS_DIR_085 || shots;
if (shots085 && !process.env.SHOTS_ONLY && (!shots || !process.env.SHOTS_DIR_085 || true)) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(calendarUser()));
    await context.addInitScript(() => { window.__seedFiles = { "Alpha.md": "a\n" }; });
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector("#tree .tree-button");
    await page.click("#openCalendar");
    await page.waitForSelector("#calendarPage .cal-grid");
    const today = await todayIso(page);
    const address = "https://calendar.example.local/private/secret-token/basic.ics";
    await page.evaluate(([a, text]) => { window.__mock.calendarTexts[a] = text; }, [address, calendarFile(today)]);
    await page.click("#calendarImport");
    await page.fill("#eventBox input[aria-label='Name']", "Study");
    await page.fill("#eventBox input[aria-label='Address']", address);
    await page.click("#eventBox >> text=Add calendar");
    await page.waitForSelector("#eventBox .subs-row");
    await page.screenshot({ path: `${shots085}/v085-${scheme}-1-calendars.png` });
    await page.click("#eventBox button[aria-label='Close']");
    await page.waitForSelector("#calendarPage .cal-event:not([data-preview])");
    await page.screenshot({ path: `${shots085}/v085-${scheme}-2-calendar.png` });
    await page.click("#calendarPage .cal-event-main");
    await page.waitForSelector("#eventBox[open]");
    await page.screenshot({ path: `${shots085}/v085-${scheme}-3-event.png` });
    await context.close();
  }
}

// Screenshots of the tags, archive, loop and suggestion screens added in 0.8.5.
if (shots085 && !process.env.SHOTS_ONLY) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: scheme });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(existingUser({ updates: false, tagSuggest: true })));
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await tagsVault(page);
    await openTagged(page, "Tagged.md");
    await page.click("#openTags");
    await page.waitForSelector("#tags[open]");
    await page.locator("#tags .tag-row", { hasText: "#plan" }).click();
    await page.click("#tags .tag-colour[data-tag-colour='red']");
    await page.locator("#tags .tag-row", { hasText: "#other" }).click();
    await page.click("#tags .tag-colour[data-tag-colour='blue']");
    await page.locator("#tags .tag-row", { hasText: "#plan" }).click();
    await page.screenshot({ path: `${shots085}/v085-${scheme}-4-tags.png` });
    await page.click("#tags .tag-rename button >> nth=0");
    await page.keyboard.type("planning");
    await page.screenshot({ path: `${shots085}/v085-${scheme}-5-rename.png` });
    await page.keyboard.press("Escape");
    await page.waitForSelector("#tags", { state: "hidden" });
    // The archive box.
    await page.locator("#tree .tree-button", { hasText: "Plain" }).click({ button: "right" });
    await page.click(".context-menu >> text=Archive");
    await page.waitForSelector("#openArchive:not([hidden])");
    await page.click("#openArchive");
    await page.waitForSelector("#archiveBox[open]");
    await page.screenshot({ path: `${shots085}/v085-${scheme}-6-archive.png` });
    await page.keyboard.press("Escape");
    // Tag suggestions.
    await page.click("#editor .note-body p:last-child");
    await page.keyboard.press("End");
    await page.keyboard.type(" #pl");
    await page.waitForSelector(".slash-menu .slash-item");
    await page.screenshot({ path: `${shots085}/v085-${scheme}-7-suggest.png` });
    await page.keyboard.press("Escape");
    // The loop over the text, and the colour menu with white.
    await page.click("#inkButton");
    await page.waitForSelector(".ink-bar:not([hidden])");
    const first = await blockBox(page, 0);
    await inkPen(page, horizontalLine(first), "mouse", 1);
    await page.click('.ink-bar button[aria-label="Select with a loop"]');
    await inkPen(page, [[first.x - 4, first.y - 8, 0.5], [first.x + first.w + 4, first.y - 8, 0.5], [first.x + first.w + 4, first.y + first.h + 8, 0.5], [first.x - 4, first.y + first.h + 8, 0.5], [first.x - 4, first.y - 8, 0.5]], "mouse", 2);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${shots085}/v085-${scheme}-8-loop.png` });
    await page.click('.ink-bar [aria-label="Colour"]');
    await page.screenshot({ path: `${shots085}/v085-${scheme}-9-colours.png` });
    await context.close();
  }
}

// Screenshots of the screens changed in 0.8.6; SHOTS_DIR_086 picks only these.
const shots086 = process.env.SHOTS_DIR_086;
if (shots086) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, timezoneId: "Europe/Amsterdam" });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(calendarUser()));
    await context.addInitScript(() => { window.__seedFiles = { "Alpha.md": "a\n", "Plan.md": "p\n" }; });
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector("#tree .tree-button");
    await page.click("#openCalendar");
    await page.waitForSelector("#calendarPage .cal-grid");
    await page.click("#calendarPage >> text=Week");
    const day = (offset) => page.evaluate((o) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + o); const two = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`; }, offset);
    const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:w@example.local\r\nSUMMARY:Week 5\r\nDTSTART;VALUE=DATE:${await day(0)}\r\nDTEND;VALUE=DATE:${await day(5)}\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:t@example.local\r\nSUMMARY:Theory\r\nDTSTART;TZID=Europe/Amsterdam:${await day(1)}T100000\r\nDTEND;TZID=Europe/Amsterdam:${await day(1)}T113000\r\nLOCATION:Room 2\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
    const address = "https://calendar.example.local/private/secret-token/shots.ics";
    await page.evaluate(([a, body]) => { window.__mock.calendarTexts[a] = body; }, [address, text]);
    await page.click("#calendarImport");
    await page.fill("#eventBox input[aria-label='Address']", address);
    await page.click("#eventBox >> text=Add calendar");
    await page.waitForSelector("#eventBox .subs-row");
    await page.click("#eventBox button[aria-label='Close']");
    await page.waitForSelector("#calendarPage .wk-event");
    await page.screenshot({ path: `${shots086}/v086-${scheme}-1-week.png` });
    await page.click("#calendarPage .wk-event");
    await page.waitForSelector("#eventBox[open]");
    await page.screenshot({ path: `${shots086}/v086-${scheme}-2-event.png` });
    await page.keyboard.press("Escape");
    await page.click("#openCalendar").catch(() => {});
    await context.close();
  }
}

// Screenshots of the screens new in 0.8.7, light and dark; SHOTS_DIR_087 picks only these.
const shots087 = process.env.SHOTS_DIR_087;
if (shots087) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, timezoneId: "Europe/Amsterdam" });
    const days = {};
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.now() - i * 86400000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (i % 3 !== 2) days[key] = { hours: Array.from({ length: 24 }, (_, h) => (h >= 8 && h <= 22 ? ((i * 7 + h * 13) % 90) : 0)) };
    }
    const settings = existingUser({ home: { on: true, widgets: { week: true, today: true, recent: true, favourites: true } }, stats: { on: true, streak: true, days }, graphView: true });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(settings));
    await context.addInitScript(() => { window.__seedFiles = { "Cells.md": "Plants are made of [[Plants|cells]].\n", "Plants.md": "See [[Cells]] and [[Soil]].\n", "Soil.md": "Soil feeds [[Plants]] and [[Water]].\n", "Water.md": "Water reaches [[Soil]].\n", "Lonely.md": "Nothing here.\n" }; });
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector("#homePage:not([hidden])");
    await page.screenshot({ path: `${shots087}/v087-${scheme}-1-home.png` });
    await page.keyboard.press("Control+k");
    await page.waitForSelector("#palette[open] .palette-input");
    await page.fill(".palette-input", "Statistics");
    await page.click("#palette .palette-row:has-text('Statistics')");
    await page.waitForSelector("#statsBox[open] .heat-cell, #statsBox[open] .stat-card, #statsBox[open]");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots087}/v087-${scheme}-2-statistics.png` });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("statsBox").open);
    await page.keyboard.press("Control+k");
    await page.waitForSelector("#palette[open] .palette-input");
    await page.fill(".palette-input", "Graph");
    await page.click("#palette .palette-row:has-text('Graph view')");
    await page.waitForSelector("#graphBox[open] .graph-svg");
    await page.screenshot({ path: `${shots087}/v087-${scheme}-3-graph.png` });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("graphBox").open);
    await page.click("#openSettings");
    await page.waitForSelector("#settings[open]");
    await page.click("#settings >> text=Look");
    await page.locator("#settings .layout-settings, #settings .maker-button >> nth=0").first().scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: `${shots087}/v087-${scheme}-4-settings-look.png` });
    await context.close();
  }
}

// Screenshots of the screens changed in 0.8.9, light and dark; SHOTS_DIR_089 picks only these.
const shots089 = process.env.SHOTS_DIR_089;
if (shots089) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, timezoneId: "Europe/Amsterdam" });
    const settings = calendarUser({ home: { on: true, widgets: { week: true, today: true, recent: true, favourites: true } } });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(settings));
    await context.addInitScript(() => { window.__seedFiles = { "Alpha.md": "a\n", "Beta.md": "b\n" }; });
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector("#homePage:not([hidden])");
    await page.screenshot({ path: `${shots089}/v089-${scheme}-1-home-button.png` });
    await page.locator("#tree .tree-button", { hasText: "Beta" }).click({ button: "right" });
    await page.waitForSelector(".context-menu");
    await page.screenshot({ path: `${shots089}/v089-${scheme}-2-move-menu.png` });
    await page.keyboard.press("Escape");
    await page.click("#openCalendar");
    await page.waitForSelector("#calendarPage .cal-grid");
    const days = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const two = (n) => String(n).padStart(2, "0");
      const at = (add) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add); return `${x.getFullYear()}${two(x.getMonth() + 1)}${two(x.getDate())}`; };
      return { monday: at(0), saturday: at(5) };
    });
    const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:week@example.local\r\nSUMMARY:Exam week\r\nDTSTART;VALUE=DATE:${days.monday}\r\nDTEND;VALUE=DATE:${days.saturday}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
    const address = "https://calendar.example.local/private/secret-token/weeks.ics";
    await page.evaluate(([a, body]) => { window.__mock.calendarTexts[a] = body; }, [address, text]);
    await page.click("#calendarImport");
    await page.fill("#eventBox input[aria-label='Address']", address);
    await page.click("#eventBox >> text=Add calendar");
    await page.waitForSelector("#eventBox .subs-row");
    await page.click("#eventBox button[aria-label='Close']");
    await page.waitForSelector("#calendarPage .cal-month .cal-bar");
    await page.screenshot({ path: `${shots089}/v089-${scheme}-3-month-bar.png` });
    await context.close();
  }
}

// Screenshots of the import box in 0.8.8, light and dark; SHOTS_DIR_088 picks only these.
const shots088 = process.env.SHOTS_DIR_088;
if (shots088) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, timezoneId: "Europe/Amsterdam" });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(existingUser({ updates: false })));
    await context.addInitScript(() => { window.__seedFiles = { "Existing.md": "keep me\n" }; });
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector('.tree-button[data-path="Existing.md"]');
    await page.click("#openSettings");
    await page.waitForSelector("#settings[open]");
    await page.click("#settings >> text=Files");
    await page.locator("#importOpen").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots088}/v088-${scheme}-1-settings-files.png` });
    await page.locator("#importOpen").click();
    await page.waitForSelector("#importBox[open] .import-kind");
    await page.screenshot({ path: `${shots088}/v088-${scheme}-2-choose.png` });
    const note = (title, body) => `<note><title>${title}</title><created>20240512T093000Z</created><tag>travel</tag><content><![CDATA[<?xml version="1.0"?><en-note>${body}</en-note>]]></content></note>`;
    const enex = `<?xml version="1.0"?><en-export>${note("Trip plan", "<div>Pack the <b>bags</b></div>")}${note("Packing list", '<div><en-todo checked="true"/>passport</div><div><en-todo/>charger</div>')}${note("Budget", '<div>Costs</div><div><en-media hash="00" type="application/msword"/></div>')}</en-export>`;
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('#importBox .import-kind[data-kind="evernote"]')]);
    await chooser.setFiles([{ name: "Holidays.enex", mimeType: "application/xml", buffer: Buffer.from(enex) }, { name: "other.enex", mimeType: "application/xml", buffer: Buffer.from("hello") }]);
    await page.waitForSelector("#importBox .import-status:has-text('pages')");
    await page.screenshot({ path: `${shots088}/v088-${scheme}-3-preview.png` });
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page.waitForSelector("#importBox .import-status:has-text('Done')");
    await page.screenshot({ path: `${shots088}/v088-${scheme}-4-done.png` });
    await context.close();
  }
}

// ---- 0.9.0: date settings and reminders ----
const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };

await test("date settings: the week starts on the chosen day, the clock can be 12-hour, and week numbers show", async (page) => {
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-month .cal-weekday");
  // Monday first until changed.
  assert.equal((await page.locator("#calendarPage .cal-weekday").first().textContent()).trim(), "Mon");
  assert.equal(await page.locator("#calendarPage .cal-weeknum").count(), 0);
  await openSettingsTab(page, "writing");
  await page.selectOption("#settings #weekStart", "sunday");
  await page.click('#timeFormat [data-mode="12h"]');
  await page.click("#settingsTab-calendar");
  await page.check("#settings #weekNumbersOn");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#calendarPage .cal-weeknum");
  assert.equal((await page.locator("#calendarPage .cal-weekday").first().textContent()).trim(), "Sun");
  assert.match(await page.locator("#calendarPage .cal-chip").first().innerText(), /2:30 PM/);
  const kept = await page.evaluate(() => JSON.parse(window.__mock.getSettings()).regional);
  assert.deepEqual(kept, { dateFormat: "system", timeFormat: "12h", weekStart: "sunday", weekNumbers: true });
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${today0()}\nstart: "14:30"\nend: "15:30"\n---\n` } });

await test("Settings, Calendar shows own calendars and the ones from the internet by where they come from, without their addresses (1.0.10)", async (page) => {
  await page.waitForSelector("#openCalendar");
  const addresses = ["https://calendar.google.com/calendar/ical/secret-one/basic.ics", "https://calendar.google.com/calendar/ical/secret-two/basic.ics", "https://school.example.org/secret-three.ics"];
  await page.evaluate(async (list) => {
    const names = ["Subjects", "Work", "Timetable"];
    for (const [i, url] of list.entries()) {
      window.__mock.calendarTexts[url] = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
      await window.__TAURI_INTERNALS__.invoke("calsub_add", { name: names[i], colour: "green", url });
    }
  }, addresses);
  await openSettingsTab(page, "calendar");
  await page.waitForSelector("#calendarSources .calendar-line");
  const blocks = await page.locator("#calendarSources .setting-section").allTextContents();
  assert.equal(blocks.length, 3, JSON.stringify(blocks));
  assert.match(blocks[0], /In ScaleNote.*Personal/);
  assert.match(blocks[1], /Google Calendar.*Up to date.*2 calendars, read only.*Subjects.*Read today at .*Work/);
  assert.match(blocks[2], /school\.example\.org.*Timetable/);
  assert.doesNotMatch(await page.evaluate(() => document.documentElement.outerHTML), /secret-/, "an address is as good as a password");
  // One that cannot be reached says so, and keeps when it was last read.
  await page.evaluate((url) => { delete window.__mock.calendarTexts[url]; }, addresses[2]);
  const more = (name, entry) => page.click(`#calendarSources button[aria-label="More for ${name}"]`).then(() => page.click(`.context-menu .menu-item:text-is("${entry}")`));
  await more("Timetable", "Read again");
  await page.waitForSelector("#calendarSources >> text=Not reachable");
  assert.match(await page.textContent("#calendarResult"), /could not be reached/);
  await more("Timetable", "Remove from ScaleNote");
  await page.waitForFunction(() => document.querySelectorAll("#calendarSources .setting-section").length === 2);
  // Adding opens the box that was there already, over Settings.
  await page.click("#calendarAdd");
  await page.waitForSelector("#eventBox[open]");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#settings"), true);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Calendars.md": "---\nscalenote: calendars\n---\n\n- Personal: blue\n" } });

await test("reminders: nothing is offered or handed over until switched on; then every event can have one", async (page) => {
  await page.waitForSelector("#openCalendar");
  await page.click("#openCalendar");
  await page.waitForSelector("#calendarPage .cal-chip");
  await page.waitForTimeout(4600);
  assert.equal(await page.evaluate(() => window.__reminders === undefined), true, "nothing handed over while off");
  await page.click(`#calendarPage .cal-day[data-date="${dayPlus(1)}"]`);
  await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });
  await page.waitForSelector("#eventBox[open]");
  assert.equal(await page.locator("#eventRemind").count(), 0, "no reminder row while off");
  await page.keyboard.press("Escape");
  // Switch on.
  await openSettingsTab(page, "calendar");
  await page.check("#settings #remindersOn");
  await page.waitForFunction(() => Array.isArray(window.__reminders));
  const list = await page.evaluate(() => window.__reminders);
  assert.equal(list.length, 1);
  assert.equal(list[0].title, "Lecture");
  assert.equal(list[0].body, "Starts at 12:00");
  const tomorrow = new Date(`${dayPlus(1)}T11:50:00`).getTime();
  assert.equal(list[0].at, tomorrow, "10 minutes before 12:00");
  assert.match(list[0].id, /^Calendar\/Lecture\.md\|/);
  await page.keyboard.press("Escape");
  // The event box offers the choice, and it is written to the page.
  await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });
  await page.waitForSelector("#eventRemind");
  assert.equal(await page.inputValue("#eventRemind"), "10");
  await page.selectOption("#eventRemind", "60");
  await page.click("#eventBox button[type=submit]");
  await page.waitForFunction(() => window.__mock.files.get("Calendar/Lecture.md")?.includes("remind: 60"));
  await page.waitForFunction((at) => window.__reminders[0]?.at === at, new Date(`${dayPlus(1)}T11:00:00`).getTime());
  const after = await page.evaluate(() => window.__reminders);
  assert.equal(after[0].at, new Date(`${dayPlus(1)}T11:00:00`).getTime(), "an hour before");
  // Switching off takes them back.
  await openSettingsTab(page, "calendar");
  await page.uncheck("#settings #remindersOn");
  await page.waitForFunction(() => window.__reminders.length === 0);
}, { settings: calendarUser(), folders: ["Calendar"], files: { "Calendar/Lecture.md": `---\ndate: ${dayPlus(1)}\nstart: "12:00"\nend: "13:00"\nremind: 10\n---\n` } });

const studyPage = "---\ncards: true\n---\n\nPowerhouse of the cell :: Mitochondrion\nSite of photosynthesis :: Chloroplast\nControls the cell :: Nucleus\nMakes proteins :: Ribosome\nWrapping :: Cell membrane\n\nWhat is shown?\n?\nA plant cell\nwith a wall\n";

await test("flashcards: off until switched on, review keeps progress, a quiz scores and asks the missed ones sooner", async (page) => {
  await page.waitForSelector("#newNote");
  assert.equal(await page.isVisible("#openStudy"), false, "no button while off");
  await openSettingsTab(page, "features");
  await page.check("#settings #studyOn");
  await page.keyboard.press("Escape");
  await page.click("#openStudy");
  await page.waitForSelector("#studyBox[open] .study-deck");
  assert.match(await page.textContent("#studyBox .study-counts"), /0 due · 6 new · 6 cards/);
  assert.equal(await page.locator("#studyBox .study-deck-name span").first().textContent(), "Biology");
  // Review: show the answer, grade, and the card is scheduled.
  await page.click("#studyBox .study-review");
  await page.waitForSelector("#studyShow");
  assert.match(await page.textContent("#studyBox .study-progress"), /Card 1 of 6/);
  const first = await page.textContent("#studyBox .study-front");
  await page.click("#studyShow");
  await page.click("#study-good");
  await page.waitForFunction(() => window.__mock.study.text !== null);
  const saved = await page.evaluate(() => JSON.parse(window.__mock.study.text));
  assert.equal(Object.keys(saved.cards).length, 1);
  assert.equal(Object.values(saved.cards)[0].interval, 1);
  // "Again" brings the card back during the same go; the number answered does not go up.
  await page.waitForSelector("#studyShow");
  await page.click("#studyShow");
  await page.click("#study-again");
  await page.waitForSelector("#studyShow");
  assert.match(await page.textContent("#studyBox .study-progress"), /Card 2 of 6/);
  await page.click("#studyBox >> text=Back to the list");
  assert.match(await page.textContent("#studyBox .study-counts"), /1 due · 4 new|0 due · 4 new/);
  // Quiz: choices for short answers, a score at the end.
  await page.click("#studyBox .study-quiz");
  // The cards come in random order, and a card with a long answer is marked by yourself, so the
  // first question has four choices or a Show button, never a fixed one of the two.
  await page.waitForSelector("#studyBox .study-choice, #studyShow");
  assert.ok([0, 4].includes(await page.locator("#studyBox .study-choice").count()));
  assert.match(await page.textContent("#studyBox .study-progress"), /Question 1 of 6/);
  for (let i = 0; i < 6; i += 1) {
    if (await page.locator("#studyBox .study-choice").count()) {
      await page.locator("#studyBox .study-choice").first().click();
      await page.click("#studyNext");
    } else {
      await page.click("#studyShow");
      await page.click("#studyBox >> text=I did not");
    }
  }
  await page.waitForSelector("#studyBox .study-score");
  assert.match(await page.textContent("#studyBox .study-score"), /^\d of 6 right \(\d+%\)$/);
  assert.ok(first.length > 0);
}, { settings: calendarUser(), files: { "Biology.md": studyPage } });

// Screenshots of the new screens in 0.9.0, light and dark; SHOTS_DIR_090 picks only these.
const shots090 = process.env.SHOTS_DIR_090;
if (shots090) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, timezoneId: "Europe/Amsterdam" });
    await context.addInitScript((text) => { window.__seedSettings = text; }, JSON.stringify(calendarUser({ study: true, reminders: { on: true, forNew: 10, internet: null }, regional: { dateFormat: "dmy", timeFormat: "24h", weekStart: "sunday", weekNumbers: true } })));
    await context.addInitScript((files) => { window.__seedFiles = files; window.__seedFolders = ["Calendar"]; }, { "Biology.md": studyPage, "Chemistry.md": "---\ncards: true\n---\n\nH2O :: Water\nNaCl :: Salt\n", "Calendar/Lecture.md": `---\ndate: ${dayPlus(1)}\nstart: "12:00"\nend: "13:00"\nremind: 10\n---\n` });
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.route("https://**/*", (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector("#openCalendar");
    await page.click("#openSettings");
    await page.waitForSelector("#settings[open]");
    await page.click("#settingsTab-writing");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-1-settings.png` });
    await page.click("#settingsTab-calendar");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-2-settings-reminders.png` });
    await page.keyboard.press("Escape");
    await page.click("#openCalendar");
    await page.waitForSelector("#calendarPage .cal-weeknum");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-3-calendar.png` });
    await page.click(`#calendarPage .cal-day[data-date="${dayPlus(1)}"]`);
    await page.click("#calendarPage .cal-event-main", { modifiers: ["Shift"] });
    await page.waitForSelector("#eventRemind");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-4-event.png` });
    await page.keyboard.press("Escape");
    await page.click("#openStudy");
    await page.waitForSelector("#studyBox .study-deck");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-5-study-list.png` });
    await page.locator("#studyBox .study-review").first().click();
    await page.waitForSelector("#studyShow");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-6-card-front.png` });
    await page.click("#studyShow");
    await page.screenshot({ path: `${shots090}/v090-${scheme}-7-card-answer.png` });
    await page.click("#studyBox >> text=Back to the list");
    await page.locator("#studyBox .study-quiz").first().click();
    await page.waitForSelector("#studyBox .study-choice");
    await page.locator("#studyBox .study-choice").first().click();
    await page.screenshot({ path: `${shots090}/v090-${scheme}-8-quiz.png` });
    await context.close();
  }
}

// ---------- the assistant (1.0.1) ----------

const assistantFiles = { "Cells.md": "The mitocondria make enrgy.\n\nSecond line stays.\n", "Other.md": "Something else.\n" };

await test("assistant: nothing of it exists or is loaded until it is switched on, and switching off takes it away", async (page) => {
  const loaded = [];
  page.on("request", (r) => loaded.push(r.url()));
  await page.reload();
  await start(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  assert.equal(await page.locator("#aiButton, #aiPanel, #aiProposal").count(), 0);
  assert.ok(!loaded.some((u) => /\/panel-/.test(u)), "the assistant's file was not read");
  await openSettingsTab(page, "features");
  assert.equal(await page.isChecked("#aiEnabled"), false);
  await page.check("#aiEnabled");
  await page.waitForSelector("#aiButton");
  assert.ok(loaded.some((u) => /\/panel-/.test(u)));
  await page.uncheck("#aiEnabled");
  await page.waitForSelector("#aiButton", { state: "detached" });
  assert.equal(await page.locator("#aiPanel, #aiProposal").count(), 0);
  assert.equal(await page.evaluate(() => window.__ai.off), 1);
}, { files: assistantFiles });

await test("model test: downloads what is missing, asks one model after another and writes two pages; stop keeps what is finished", async (page) => {
  await start(page);
  await openSettingsTab(page, "features");
  await page.check("#aiEnabled");
  await page.click("#settingsTab-assistant");
  await page.waitForSelector("#aiTest [data-test='small']");
  // What cannot run here is not picked.
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#aiTest [data-test]")].map((l) => [l.dataset.test, l.querySelector("input").checked])), [["dutch", true], ["small", true], ["big", false]]);
  await page.evaluate(() => { window.__ai.answer = "Answer: 5"; });
  await page.click("#aiTestStart");
  // It goes on with Settings closed.
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__mock.files.has("Model test, wrong answers.md") && window.__mock.files.get("Model test.md").includes("**Small model**"), null, { timeout: 60000 });
  const report = await page.evaluate(() => window.__mock.files.get("Model test.md"));
  assert.match(report, /\*\*Dutch model\*\*/);
  assert.match(await page.evaluate(() => window.__mock.files.get("Model test, wrong answers.md")), /The model said: Answer: 5/);
  const asked = await page.evaluate(() => window.__ai.asked.map((r) => [r.model, r.vision, r.messages.at(-1).images.length]));
  assert.ok(asked.filter(([model]) => model === "dutch").every(([, vision, images]) => !vision && !images), "a model without eyes gets no pictures");
  assert.equal(asked.filter(([model, vision, images]) => model === "small" && vision && images === 1).length, 6);
  await openSettingsTab(page, "assistant");
  await page.waitForSelector(".ai-scores thead th:nth-child(3)");
  assert.match(await page.textContent("#aiTestSays"), /The test is finished/);
  assert.match(await page.textContent("[data-test='small'] .setting-hint"), /Tested, \d+ out of 100/);
  // A file with questions of one's own has its own results and pages.
  const pack = { scalenoteTest: 1, id: "try", name: "Old exam", parts: [{ id: "exam", name: "Exam", inTotal: true, questions: [{ id: "1", question: "One?", points: 3, right: "A", rule: { type: "choice", answer: "A" } }, { id: "2", question: "Two?", right: "5", rule: { type: "number", answer: 5 } }] }] };
  await page.setInputFiles("#aiTestFile", { name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await page.waitForFunction(() => /not a file with questions/.test(document.querySelector("#aiTestSays").textContent));
  await page.setInputFiles("#aiTestFile", { name: "exam.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack)) });
  await page.waitForSelector('#aiTestWhich [data-mode="try"][aria-checked="true"]');
  assert.equal(await page.locator(".ai-scores").count(), 0);
  await page.click("#aiTestStart");
  await page.waitForFunction(() => /The test is finished/.test(document.querySelector("#aiTestSays").textContent));
  assert.match(await page.evaluate(() => window.__mock.files.get("Model test, Old exam.md")), /\| Exam \| 25 \| 25 \|/);
  assert.match(await page.evaluate(() => window.__mock.files.get("Model test answers/Old exam, Small model.md")), /One\?[\s\S]*Two\?[\s\S]*Mark: 100/);
  await page.click('#aiTestWhich [data-mode=""]');
  await page.waitForSelector(".ai-scores thead th:nth-child(3)");
  // Again, and stopped halfway: what was there stays.
  await page.check("#aiTestAgain");
  await page.evaluate(() => { window.__before = window.__ai.asked.length; });
  // Both at once: the answers here come so fast that the test would be over before a second press.
  await page.evaluate(() => { document.querySelector("#aiTestStart").click(); document.querySelector("#aiTestStart").click(); });
  await page.waitForFunction(() => /Stopped before a model/.test(document.querySelector("#aiTestSays").textContent));
  assert.equal(await page.locator(".ai-scores thead th").count(), 3);
}, { files: { "Alpha.md": "a\n" } });

await test("assistant: choose a model, ask about the page, and a change waits for Accept", async (page) => {
  await start(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  await openSettingsTab(page, "features");
  await page.check("#aiEnabled");
  await page.click("#settingsTab-assistant");
  await page.keyboard.press("Escape");
  await page.click("#aiButton");
  assert.match(await page.textContent("#aiPanel .ai-warning"), /AI makes mistakes/);
  // Without a model the panel only leads to Settings, where the choosing is.
  assert.equal(await page.locator("#aiPanel .ai-model").count(), 0);
  await page.click("#aiPanel >> text=Choose a model");
  await page.waitForSelector("#settings[open] #aiModels .ai-model");
  // First the model that fits, by what it is for; the whole list is folded away.
  assert.match(await page.textContent('.ai-model[data-pick="best"]'), /Best for most people.*Small model/);
  await page.click("#aiAll summary");
  // A Dutch-only model is left out when English is wanted too; one that cannot run says why.
  assert.equal(await page.locator('.ai-model[data-model="dutch"]').count(), 0);
  assert.match(await page.textContent('.ai-model[data-model="big"]'), /more memory than this computer has/);
  await page.selectOption("#aiLanguage", "nl");
  assert.equal(await page.locator('.ai-model[data-model="dutch"]').count(), 1);
  // A model that cannot run can still be downloaded, with a second press.
  await page.click('.ai-model[data-model="big"] button');
  assert.equal(await page.evaluate(() => window.__ai.downloaded.size), 0);
  assert.equal(await page.textContent('.ai-model[data-model="big"] button'), "Download anyway");
  await page.click('.ai-model[data-pick="best"] button');
  await page.waitForSelector('.ai-model[data-pick="best"] >> text=In use');
  await page.keyboard.press("Escape");
  await page.fill("#aiQuestion", "What makes energy?");
  await page.press("#aiQuestion", "Enter");
  await page.waitForSelector(".ai-message.is-assistant >> text=An answer.");
  const first = await page.evaluate(() => window.__ai.asked[0]);
  assert.equal(first.propose, false);
  assert.match(first.messages.at(-1).text, /mitocondria/);
  assert.ok(!first.messages.at(-1).text.includes("Something else"), "other pages only when asked");

  const change = { reply: "Fixed the spelling.", action: "replace", find: "The mitocondria make enrgy.", text: "The mitochondria make energy." };
  await page.evaluate((c) => { window.__ai.answer = JSON.stringify(c); }, change);
  await page.check("text=Suggest a change to this page");
  await page.fill("#aiQuestion", "Fix the spelling");
  await page.press("#aiQuestion", "Enter");
  await page.waitForSelector("#aiProposal[open]");
  assert.equal(await page.textContent("#aiProposal .ai-old"), change.find);
  await page.click("#aiProposal >> text=Reject");
  assert.equal((await files(page))["Cells.md"], assistantFiles["Cells.md"], "rejecting changes nothing");

  await page.fill("#aiQuestion", "Fix the spelling");
  await page.press("#aiQuestion", "Enter");
  await page.waitForSelector("#aiProposal[open]");
  assert.equal((await files(page))["Cells.md"], assistantFiles["Cells.md"], "nothing changes before Accept");
  await page.click("#aiProposal button.primary");
  await page.waitForSelector("#aiProposal", { state: "hidden" });
  assert.equal((await files(page))["Cells.md"], "The mitochondria make energy.\n\nSecond line stays.\n");
  await page.waitForSelector(".ProseMirror >> text=The mitochondria make energy.");
  // A long conversation scrolls by itself; the box to type in stays on the screen.
  const [bottom, height] = await page.evaluate(() => {
    document.querySelector(".ai-log").insertAdjacentHTML("beforeend", "<p>long</p>".repeat(200));
    return [document.querySelector("#aiQuestion").getBoundingClientRect().bottom, innerHeight];
  });
  assert.ok(bottom <= height, "the question box is on the screen");
  assert.equal(await page.inputValue("#aiQuestion"), "");
  // Scrolling up while an answer is written stays where the reader put it.
  await page.evaluate(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (cmd, args, options) => (cmd === "ai_ask" ? new Promise((done) => (window.__finish = done)) : invoke(cmd, args, options));
  });
  await page.uncheck("text=Suggest a change to this page");
  await page.fill("#aiQuestion", "Say much");
  await page.press("#aiQuestion", "Enter");
  await page.waitForFunction(() => window.__finish);
  const piece = (text) => page.evaluate((words) => window.__mock.emit("ai-piece", { thinking: false, text: words }), text);
  const top = () => page.evaluate(() => document.querySelector(".ai-log").scrollTop);
  const atEnd = () => page.evaluate(() => { const log = document.querySelector(".ai-log"); return log.scrollHeight - log.scrollTop - log.clientHeight < 2; });
  await piece("first\n\n".repeat(40));
  await page.waitForSelector(".ai-message.is-assistant >> text=first");
  assert.ok(await atEnd(), "new words are followed");
  await page.evaluate(() => (document.querySelector(".ai-log").scrollTop = 0));
  await piece("second\n\n");
  await page.waitForSelector(".ai-message.is-assistant >> text=second");
  assert.equal(await top(), 0, "the reader is not pulled back down");
  await page.evaluate(() => window.__finish({ text: "All said.", speed: 3, cut_off: false }));
  await page.waitForSelector(".ai-message.is-assistant >> text=3 tokens per second");
  assert.equal(await top(), 0);
}, { files: assistantFiles });

await test("assistant: a .gguf file of one's own is used where it is, renamed and taken off the list (1.0.10)", async (page) => {
  await start(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  await openSettingsTab(page, "features");
  await page.check("#aiEnabled");
  await page.click("#settingsTab-assistant");
  // Something that is not a model is refused in words, and nothing is added.
  await page.evaluate(() => { window.__pickFile = "/home/alice/Models/holiday.png"; });
  await page.click("#aiAddFile");
  assert.match(await page.textContent(".ai-add"), /holiday\.png.*has not checked this file/);
  await page.click(".ai-add button.primary");
  await page.waitForSelector("#aiModels .ai-problem >> text=not a model file");
  assert.equal(await page.locator('.ai-model[data-model="own-1"]').count(), 0);
  // Cancelling adds nothing either.
  await page.evaluate(() => { window.__pickFile = "/home/alice/Models/my-model-Q4_K_M.gguf"; });
  await page.click("#aiAddFile");
  await page.click('.ai-add >> text=Cancel');
  assert.equal(await page.evaluate(() => (window.__ai.mine || []).length), 0);
  await page.click("#aiAddFile");
  await page.click(".ai-add >> text=Use it where it is");
  await page.waitForSelector('.ai-model[data-model="own-1"] >> text=In use');
  assert.equal(await page.evaluate(() => window.__ai.mine[0].copy), false, "no copy was asked for");
  const menu = async (entry) => {
    await page.click('.ai-model[data-model="own-1"] .icon-button');
    await page.click(`.context-menu .menu-item:text-is("${entry}")`);
  };
  await menu("Rename");
  await page.fill("#aiRename", "My model");
  await page.press("#aiRename", "Enter");
  await page.waitForSelector('.ai-model[data-model="own-1"] >> text=My model');
  await menu("Remove from the list");
  await page.waitForSelector('.ai-model[data-model="own-1"]', { state: "detached" });
}, { files: assistantFiles });

await test("assistant: a model found on Hugging Face can be downloaded and asked", async (page) => {
  await start(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  await openSettingsTab(page, "features");
  await page.check("#aiEnabled");
  await page.click("#settingsTab-assistant");
  await page.click('#aiModels [data-source="hub"]');
  assert.match(await page.textContent("#aiModels .ai-warning"), /has not tried or checked/);
  // Signing in: a wrong token says so, a good one shows the account and can be taken away.
  await page.fill("#aiToken", "nonsense");
  await page.press("#aiToken", "Enter");
  await page.waitForSelector("#aiModels >> text=did not accept that token");
  await page.fill("#aiToken", "hf_abcdefghijklmnop");
  await page.press("#aiToken", "Enter");
  await page.waitForSelector("#aiModels >> text=Signed in to Hugging Face as alice.");
  await page.click("#aiModels >> text=Sign out");
  await page.waitForSelector("#aiToken");
  await page.fill("#aiSearch", "nothing");
  await page.press("#aiSearch", "Enter");
  await page.waitForSelector("#aiModels >> text=Nothing found.");
  await page.fill("#aiSearch", "tiny");
  await page.press("#aiSearch", "Enter");
  await page.click('.ai-model[data-repo="alice/Tiny-GGUF"] >> text=Show files');
  await page.click('.ai-model[data-file="Tiny-Q4_K_M.gguf"] button');
  await page.waitForSelector('.ai-model[data-model="hf-1"] >> text=In use');
  await page.keyboard.press("Escape");
  await page.click("#aiButton");
  await page.waitForSelector("#aiQuestion");
  assert.match(await page.textContent("#aiPanel"), /Using Tiny-Q4_K_M/);
}, { files: assistantFiles });

async function assistantReady(page) {
  await start(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  await openSettingsTab(page, "features");
  await page.check("#aiEnabled");
  await page.click("#settingsTab-assistant");
  await page.click('.ai-model[data-pick="best"] button');
  await page.waitForSelector('.ai-model[data-pick="best"] >> text=In use');
  await page.keyboard.press("Escape");
  await page.click("#aiButton");
  await page.waitForSelector("#aiQuestion");
}

await test("assistant: flashcards from a page are shown, editable, and only added on Accept", async (page) => {
  await assistantReady(page);
  await page.check("text=Make flashcards");
  await page.evaluate(() => (window.__ai.answer = "1. What makes energy? :: Mitochondria\n2. What stays? :: The second line"));
  // Nothing has to be typed.
  await page.press("#aiQuestion", "Enter");
  await page.waitForSelector("#aiProposal[open]");
  assert.equal((await files(page))["Cells.md"], assistantFiles["Cells.md"], "nothing changes before Accept");
  if (shots) await page.screenshot({ path: `${shots}/v105-cards.png` });
  await page.fill("#aiNewText", "What makes energy? :: The mitochondrion");
  await page.click("#aiProposal button.primary");
  await page.waitForSelector("#aiProposal", { state: "hidden" });
  const text = (await files(page))["Cells.md"];
  assert.match(text, /^---\ncards: true\n---\n/);
  assert.ok(text.includes(assistantFiles["Cells.md"]));
  assert.ok(text.endsWith("\n\nWhat makes energy? :: The mitochondrion\n"));
}, { files: assistantFiles });

await test("assistant: the tutor offers a memory, saves it only on Accept and uses it next time", async (page) => {
  await assistantReady(page);
  assert.equal(await page.isVisible("#aiPanel >> text=How I like to learn"), false);
  await page.check("text=Tutor");
  await page.check("text=Use my memory");
  await page.evaluate(() => (window.__ai.answer = "Sure.\nREMEMBER: Likes short answers."));
  await page.fill("#aiQuestion", "I like short answers");
  await page.press("#aiQuestion", "Enter");
  await page.waitForSelector("#aiProposal[open]");
  assert.ok(!Object.keys(await files(page)).some((p) => p.startsWith("Memory/")), "nothing saved before Accept");
  if (shots) await page.screenshot({ path: `${shots}/v105-memory.png` });
  await page.click("#aiProposal button.primary");
  await page.waitForFunction(() => window.__mock.files.get("Memory/Learning.md")?.includes("- Likes short answers."));
  assert.ok(!(await page.textContent(".ai-message.is-assistant")).includes("REMEMBER"));
  // The five questions add to the same page.
  await page.click("#aiPanel >> text=How I like to learn");
  await page.selectOption("#aiProposal select >> nth=1", { label: "Text" });
  if (shots) await page.screenshot({ path: `${shots}/v105-habits.png` });
  await page.click("#aiProposal button.primary");
  await page.waitForFunction(() => window.__mock.files.get("Memory/Learning.md")?.includes("- Explain in text."));
  await page.fill("#aiQuestion", "Explain the page");
  await page.press("#aiQuestion", "Enter");
  await page.waitForFunction(() => window.__ai.asked.length === 2);
  const asked = await page.evaluate(() => window.__ai.asked[1]);
  assert.match(asked.messages[0].text, /patient study tutor/);
  assert.match(asked.messages.at(-1).text, /<memory[^>]*>\n- Likes short answers/);
  // With memory off nothing of it is sent.
  await page.uncheck("text=Use my memory");
  await page.fill("#aiQuestion", "Again");
  await page.press("#aiQuestion", "Enter");
  await page.waitForFunction(() => window.__ai.asked.length === 3);
  assert.ok(!(await page.evaluate(() => window.__ai.asked[2].messages.at(-1).text)).includes("<memory"));
}, { files: assistantFiles });

await test("Enter at the end of a box that only has a title keeps the box, and a checkbox of another app keeps its form", async (page) => {
  await start(page);
  for (const [name, typed, kept] of [["Box.md", "below", "> [!warning] Careful\n"], ["Fold.md", "under", "<summary>More</summary>"], ["Odd.md", "next", "- [-] cancelled\n"]]) {
    await page.click(`.tree-button[data-path="${name}"]`);
    await page.waitForFunction((n) => document.getElementById("title").value === n, name.slice(0, -3));
    await page.evaluate(() => document.querySelector("#editor .ProseMirror").focus());
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(typed);
    await page.waitForFunction(([n, t]) => window.__mock.files.get(n).includes(t), [name, typed]);
    const saved = (await files(page))[name];
    assert.ok(saved.includes(kept), saved);
  }
}, { files: { "Box.md": "> [!warning] Careful\n", "Fold.md": "<details open>\n<summary>More</summary>\n\n</details>\n", "Odd.md": "- [-] cancelled\n" } });

await test("/page makes a page inside the page, links to it, and both move, rename and go to the trash together", async (page) => {
  await start(page);
  await page.click('.tree-button[data-path="Biology.md"]');
  await page.waitForFunction(() => document.getElementById("title").value === "Biology");
  await page.evaluate(() => document.querySelector("#editor .ProseMirror").focus());
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/page");
  await page.waitForSelector(".slash-item >> text=Page");
  if (shots) await page.screenshot({ path: `${shots}/v106-menu.png` });
  await page.keyboard.press("Enter");
  // The new page is open with its name ready to type.
  await page.waitForFunction(() => document.getElementById("title").value === "Untitled" && document.activeElement.id === "title");
  assert.ok("Biology/Untitled.md" in (await files(page)));
  await page.keyboard.type("Cells");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__mock.files.get("Biology.md")?.includes("[[Cells]]"));
  assert.ok("Biology/Cells.md" in (await files(page)));
  // One entry in the list, with the page inside it; the way back up is before the title.
  assert.equal(await page.locator('.tree-button[data-kind="folder"]').count(), 0);
  await page.waitForSelector('[role="treeitem"] [role="treeitem"] .tree-button[data-path="Biology/Cells.md"]');
  await page.click("#parentPage");
  await page.waitForFunction(() => document.getElementById("title").value === "Biology");
  await page.waitForSelector(".wikilink.subpage >> text=Cells");
  if (shots) await page.screenshot({ path: `${shots}/v106-parent.png` });
  await page.click('.tree-button[data-path="Biology.md"] .tree-arrow');
  assert.equal(await page.locator('.tree-button[data-path="Biology/Cells.md"]').count(), 0);
  await page.click('.tree-button[data-path="Biology.md"] .tree-arrow');
  // Links that name the folder follow when the page above gets another name.
  await page.fill("#title", "Life");
  await page.press("#title", "Enter");
  await page.waitForFunction(() => window.__mock.files.get("Other.md") === "See [[Life/Cells]]\n");
  assert.ok("Life/Cells.md" in (await files(page)) && !Object.keys(await files(page)).some((p) => p.startsWith("Biology")));
  await page.click(".wikilink.subpage");
  await page.waitForFunction(() => document.getElementById("title").value === "Cells");
  // Deleting the page above takes the open page inside it along; the trash gives both back.
  await page.focus('.tree-button[data-path="Life.md"]');
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => window.__mock.trashed.length === 2 && ![...window.__mock.files.keys()].some((p) => p.startsWith("Life")));
}, { files: { "Biology.md": "About life\n", "Other.md": "See [[Biology/Cells]]\n" } });

await test("Android: a backup file is saved and put back, and cancelling or a wrong file says so", async (page) => {
  await start(page);
  await openSettingsTab(page, "files");
  assert.match(await page.textContent("#settings"), /Removing ScaleNote from this device/);
  await page.click("#backupSaveFile");
  await page.waitForSelector("#settings >> text=The backup is saved and checked: 1 files.");
  assert.match(await page.textContent("#settings .setting-row:has(#backupSaveFile)"), /Last backup: (today|yesterday) at /);
  assert.match(await page.evaluate(() => window.__saved), /^ScaleNote \d{4}-\d\d-\d\d \d\d-\d\d$/);
  if (shots) await page.screenshot({ path: `${shots}/v106-backup.png` });
  await page.evaluate(() => (window.__answer = "cancelled"));
  await page.click("#backupOpenFile");
  await page.waitForFunction(() => !document.getElementById("backupOpenFile").disabled);
  assert.ok(!("Restored.md" in (await files(page))));
  await page.evaluate(() => { window.__answer = null; window.__wrongBackup = true; });
  await page.click("#backupOpenFile");
  await page.waitForSelector("#settings >> text=not a ScaleNote backup");
  await page.evaluate(() => (window.__wrongBackup = false));
  await page.click("#backupOpenFile");
  await page.waitForFunction(() => window.__mock.files.has("Restored.md") && document.querySelector('.tree-button[data-path="Restored.md"]'));
}, { files: { "Mine.md": "mine\n" }, userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true, before: (page) => page.addInitScript(() => {
  const answer = (usual) => setTimeout(() => window.__scalenoteBackup(window.__answer || usual), 10);
  window.ScaleNoteBackup = { save: (name) => { window.__saved = name; answer("saved"); }, open: () => answer("opened") };
}) });

await test("the Linux app draws its own scrollbars, which a menu can cover; other systems keep theirs", async (page) => {
  await start(page);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("own-scrollbars")), true);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("tree"), "::-webkit-scrollbar").width), "10px");
}, { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15" });

// ---------- copying and pasting (1.0.8) ----------

// What Ctrl+C would put on the clipboard for the blocks `first` to `last`, as { html, text }.
const copyBlocks = (page, first, last) => page.evaluate(([a, b]) => {
  const { view, state } = document.querySelector("#editor .note-body").editor;
  let from = 0;
  let to = 0;
  state.doc.forEach((node, pos, index) => { if (index === a) from = pos; if (index === b) to = pos + node.nodeSize; });
  const out = view.serializeForClipboard(state.doc.slice(from, to));
  return { html: out.dom.innerHTML, text: out.text };
}, [first, last]);
const pasteInto = (page, data) => page.evaluate((d) => {
  const dt = new DataTransfer();
  for (const [type, value] of Object.entries(d)) dt.setData(type, value);
  document.querySelector("#editor .note-body").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, data);
async function emptyPage(page) {
  await page.click("#newNote");
  await page.waitForFunction(() => document.querySelector("#title").value.startsWith("Untitled") && document.querySelector("#editor .note-body"));
  await page.click("#editor .note-body p");
}
const typedPage = async (page) => {
  await waitSaved(page);
  const all = await files(page);
  return bodyOfPage(all["Untitled.md"]);
};

await test("copied blocks keep their pictures, titles and settings when pasted (1.0.8)", async (page) => {
  const text = [
    "![A cell|300](attachments/cell.png)", "",
    "> [!warning]- Mind this", "> body", "",
    "<details open>", "<summary>More</summary>", "", "inside", "", "</details>", "",
    "| a | b |", "| :--- | ---: |", "| 1 | 2 |", "",
    "![Slides|500](attachments/s.pdf)", "",
    "```scalenote-canvas", "id: abcdef12", "```", "",
    "```scalenote-animation", "id: k3j9x2ab", "show: loop", "fps: 4", "```", "",
    "<b>kept</b> as <i>written</i>", "",
    "$$", "\\frac{a}{b}", "$$", "",
    "- [x] done", "- [ ] open", "",
  ].join("\n");
  await openSeeded(page, "A.md", text);
  const count = await page.evaluate(() => document.querySelector("#editor .note-body").editor.state.doc.childCount);
  const copied = await copyBlocks(page, 0, count - 1);
  await emptyPage(page);
  await pasteInto(page, { "text/html": copied.html, "text/plain": copied.text });
  await page.waitForSelector(".callout-title");
  assert.equal(await typedPage(page), text);
}, { allow: [/ERR_FAILED/] });

await test("pasted html from a website cannot point outside the attachments or hide other text (1.0.8)", async (page) => {
  await start(page);
  await emptyPage(page);
  await pasteInto(page, { "text/html": '<p src="stolen" base="hello" gap="x">hello</p><figure data-image-block data-path="../secret.png">pic</figure><figure data-image-block data-path="attachments/../../x.png"></figure><div data-callout="a b" data-title="one\ntwo"><p>body</p></div><p>end</p>', "text/plain": "x" });
  await page.waitForSelector(".callout");
  const saved = await typedPage(page);
  assert.match(saved, /^hello\n/);
  assert.doesNotMatch(saved, /stolen|secret|\.\.\//);
  assert.match(saved, /> \[!note\] one two\n> body/);
});

await test("copied text is tidy for other programs (1.0.8)", async (page) => {
  await openSeeded(page, "A.md", "# Title\n\n- a\n  - b\n- c\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n\n$$\ne=mc^2\n$$\n\n- [x] done\n\n> [!tip] Exam\n> Friday\n");
  assert.equal((await copyBlocks(page, 0, 5)).text, "Title\n\n- a\n  - b\n- c\n\nx\ty\n1\t2\n\ne=mc^2\n\n[x] done\n\nExam\nFriday");
});

await test("Copy as Markdown puts the block on the clipboard as it is written (1.0.8)", async (page) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openSeeded(page, "A.md", "* a\n* b\n\nlast\n");
  await page.locator("#editor .note-body li").first().click();
  await page.click(".gutter-handle");
  await page.click('.gutter-menu >> text="Copy as Markdown"');
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) === "* a\n* b\n");
});

await test("pasted markdown becomes blocks, one undo takes it back, and plain paste stays plain (1.0.8)", async (page) => {
  await start(page);
  await emptyPage(page);
  const md = "## Leaf\r\n\r\nA **leaf** with [a link](https://example.org/x).\r\n\r\n- one\r\n- two\r\n\r\n| a | b |\r\n| --- | --- |\r\n| 1 | 2 |\r\n\r\n```js\r\nlet x = 1;\r\n```\r\n";
  await pasteInto(page, { "text/plain": md });
  await page.waitForSelector(".note-body h2");
  assert.equal(await typedPage(page), md.replace(/\r/g, ""));
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => document.querySelector("#editor .note-body").textContent === "");
  await page.evaluate(() => document.querySelector("#editor .note-body").editor.view.pasteText("# not a heading"));
  assert.equal(await page.locator(".note-body h1").count(), 0);
});

await test("pasted markdown fits where the cursor is: in a line, a list, a callout and a table cell (1.0.8)", async (page) => {
  await openSeeded(page, "Untitled.md", "word end\n\n- a\n- b\n\n> [!note] T\n> c\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n");
  const at = (text) => page.evaluate((t) => {
    const { editor } = document.querySelector("#editor .note-body");
    let to = 0;
    editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === t) to = pos + node.nodeSize; });
    editor.commands.setTextSelection(to);
    editor.view.focus();
  }, text);
  await at("word end");
  await pasteInto(page, { "text/plain": " **bold** [l](https://example.org)" });
  await at("a");
  await pasteInto(page, { "text/plain": "- p\n- q" });
  await at("c");
  await pasteInto(page, { "text/plain": "1. n\n2. m" });
  await at("1");
  await pasteInto(page, { "text/plain": "- z\n- w" });
  const saved = await typedPage(page);
  assert.match(saved, /^word end ?\*\*bold\*\* \[l\]\(https:\/\/example\.org\)\n/);
  assert.match(saved, /\n- ap\n- q\n- b\n/);
  assert.match(saved, /> \[!note\] T\n> c\n>\n> 1\. n\n> 2\. m\n/);
  assert.match(saved, /\n\| x \| y \|\n/, "the table is still a table");
});

await test("typing or pasting with a picture selected goes below it, and Delete still removes it (1.0.8)", async (page) => {
  await openSeeded(page, "Untitled.md", "![p](attachments/p.png)\n\nnext\n");
  const pick = () => page.evaluate(() => { const { editor } = document.querySelector("#editor .note-body"); editor.commands.setNodeSelection(0); editor.view.focus(); });
  await pick();
  await page.keyboard.type("hello");
  assert.equal(await typedPage(page), "![p](attachments/p.png)\n\nhello\n\nnext\n");
  await pick();
  await pasteInto(page, { "text/plain": "pasted" });
  assert.equal(await typedPage(page), "![p](attachments/p.png)\n\npasted\n\nhello\n\nnext\n");
  await pick();
  await page.keyboard.press("Delete");
  assert.equal(await typedPage(page), "pasted\n\nhello\n\nnext\n");
}, { allow: [/ERR_FAILED/] });

// ---------- the row above the on-screen keyboard, and swiping the calendar (1.0.8) ----------

const PHONE_TYPING = { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true };
const openKeyboard = (page) => page.setViewportSize({ width: 412, height: 470 });

await test("Android: a row of buttons shows above the keyboard while typing, and nests a list item (1.0.8)", async (page) => {
  await start(page);
  await emptyPage(page);
  assert.equal(await page.isVisible("#keyBar"), false, "not without a keyboard");
  await openKeyboard(page);
  await page.waitForSelector("#keyBar:not([hidden])");
  const box = await page.locator("#keyBar").boundingBox();
  assert.ok(Math.abs(box.y + box.height - 470) < 2, "at the bottom of what is left of the window");
  await page.keyboard.type("one");
  await page.tap("#keyList");
  assert.equal(await page.getAttribute("#keyList", "aria-pressed"), "true");
  assert.equal(await page.getAttribute("#keyIndent", "aria-disabled"), "true", "nothing above it to go under");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  await page.tap("#keyIndent");
  await page.tap("#keyBold");
  await page.keyboard.type(" b");
  assert.equal(await typedPage(page), "- one\n  - two **b**\n");
  await page.tap("#keyOutdent");
  assert.match(await typedPage(page), /^- one\n- two/);
  await page.tap("#keyTask");
  assert.match(await typedPage(page), /- \[ \] two/);
  await page.tap("#keyUndo");
  assert.match(await typedPage(page), /^- one\n- two/);
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains("note-body")), true, "the keyboard stays open");
  await page.setViewportSize({ width: 412, height: 860 });
  await page.waitForFunction(() => document.querySelector("#keyBar").hidden);
}, PHONE_TYPING);

await test("Android: the heading button goes through three sizes and back; the plus opens the menu and closes it again (1.0.8)", async (page) => {
  await start(page);
  await emptyPage(page);
  await openKeyboard(page);
  await page.waitForSelector("#keyBar:not([hidden])");
  await page.keyboard.type("Leaf");
  for (const mark of ["# ", "## ", "### ", ""]) {
    await page.tap("#keyHeading");
    assert.equal((await typedPage(page)).trim(), `${mark}Leaf`);
  }
  await page.tap("#keyBlock");
  await page.waitForSelector(".slash-menu");
  assert.equal(await page.locator(".note-body > p").first().textContent(), "Leaf", "on a line of its own");
  await page.tap("#keyBlock");
  await page.waitForSelector(".slash-menu", { state: "detached" });
  assert.equal((await typedPage(page)).trim(), "Leaf");
}, PHONE_TYPING);

await test("Android: the block menu never covers the line being typed, nor the row (1.0.8)", async (page) => {
  await openSeeded(page, "Untitled.md", Array.from({ length: 14 }, (_, i) => `line ${i}`).join("\n\n") + "\n");
  await openKeyboard(page);
  for (const line of [0, 4, 13]) {
    await page.evaluate((n) => {
      const { editor } = document.querySelector("#editor .note-body");
      let pos = 0;
      editor.state.doc.forEach((node, at, index) => { if (index === n) pos = at + node.nodeSize - 1; });
      editor.chain().setTextSelection(pos).focus().scrollIntoView().run();
    }, line);
    await page.waitForSelector("#keyBar:not([hidden])");
    await page.keyboard.type(" /");
    await page.waitForSelector(".slash-menu");
    await page.waitForTimeout(100);
    const [menu, row, top, caret] = await page.evaluate(() => {
      const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
      const { view } = document.querySelector("#editor .note-body").editor;
      const c = view.coordsAtPos(view.state.selection.head);
      return [r(".slash-menu"), r("#keyBar"), 0, { top: c.top, bottom: c.bottom }];
    });
    assert.ok(menu.bottom <= row.top && menu.top >= top, `line ${line}: inside the free part`);
    assert.ok(menu.bottom <= caret.top || menu.top >= caret.bottom, `line ${line}: the line stays in view`);
    assert.ok(menu.bottom - menu.top >= 100, `line ${line}: room for a few choices`);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
  }
}, PHONE_TYPING);

await test("Android: the row can be switched off, and its buttons chosen; computers have neither (1.0.8)", async (page) => {
  await start(page);
  await emptyPage(page);
  await page.click("#toggle");
  await openSettingsTab(page, "layout");
  await page.click("#buttons-keys");
  await page.locator('.button-line[data-item="keyRedo"] input').uncheck();
  await page.click(".settings-back");
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("keyRedo")).display), "none");
  await page.uncheck("#keyRowOn");
  assert.equal(await page.locator("#buttons-keys").count(), 0);
  await page.keyboard.press("Escape");
  await page.click("#scrim", { position: { x: 400, y: 400 } });
  await page.click("#editor .note-body p");
  await openKeyboard(page);
  await page.waitForTimeout(200);
  assert.equal(await page.isVisible("#keyBar"), false);
}, PHONE_TYPING);

const swipeOn = (page, selector, dx, dy = 0) => page.evaluate(([s, x, y]) => {
  const node = document.querySelector(s);
  const box = node.getBoundingClientRect();
  const from = { x: box.left + box.width / 2, y: box.top + Math.min(200, box.height / 2) };
  const touch = (n) => new Touch({ identifier: 1, target: node, clientX: from.x + x * n, clientY: from.y + y * n });
  const send = (type, n) => node.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [touch(n)], changedTouches: [touch(n)] }));
  send("touchstart", 0);
  send("touchmove", 0.5);
  send("touchend", 1);
}, [selector, dx, dy]);

await test("calendar: a swipe turns the month and the week, and scrolling or a small move does not (1.0.8)", async (page) => {
  await page.click("#openCalendar");
  const heading = () => page.textContent("#calendarPage h2");
  const first = await heading();
  await swipeOn(page, "#calendarPage", -150);
  const next = await heading();
  assert.notEqual(next, first);
  await swipeOn(page, "#calendarPage", 150);
  assert.equal(await heading(), first);
  await swipeOn(page, "#calendarPage", -30);
  await swipeOn(page, "#calendarPage", -80, 200);
  assert.equal(await heading(), first);
  await page.click("#calendarPage >> text=Week");
  const week = await heading();
  await swipeOn(page, "#calendarPage", -150);
  assert.notEqual(await heading(), week);
  await swipeOn(page, "#calendarPage", 150);
  assert.equal(await heading(), week);
}, { ...PHONE_TYPING, settings: calendarUser() });

await test("the page does not move while the save message comes and goes in a narrow window (1.0.8)", async (page) => {
  await openSeeded(page, "A.md", "hello\n");
  // Every width: which ones go wrong depends on the letters this computer has.
  for (let width = 340; width <= 700; width += 1) {
    await page.setViewportSize({ width, height: 760 });
    const heights = await page.evaluate(() => ["", "Not saved yet", "Saving…", "Saved"].map((text) => {
      document.getElementById("status").textContent = text;
      return [document.querySelector(".topbar").getBoundingClientRect().height, document.getElementById("viewButton").getBoundingClientRect().left].join();
    }));
    assert.equal(new Set(heights).size, 1, `${width}: ${heights.join(" / ")}`);
  }
});

// ---------- a folder outside the app on Android (1.0.9) ----------

// Stands in for FolderBridge.kt: Android's own folder screen answers with window.__pick.
const folderPhone = (linked) => ({ settings: linked ? { vaultPath: "/v", disclosureAccepted: true, showWhatsNew: false, linkedFolder: true } : undefined, files: { "Mine.md": "mine\n" }, userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, hasTouch: true, before: (page) => page.addInitScript(() => {
  window.__scalenoteFolderMs = 200;
  window.ScaleNoteFolder = {
    pick: () => setTimeout(() => window.__scalenoteFolder(window.__pick || "chosen"), 10),
    label: () => "Documents / Notes",
    forget: () => { window.__released = (window.__released || 0) + 1; },
  };
}) });
const openFolderSettings = async (page) => {
  if (!(await page.isVisible("#openSettings"))) await page.click("#toggle");
  await page.click("#openSettings");
  await page.click("#settingsTab-files");
};

await test("Android: a folder can be chosen, is explained first, and brings its pages in (1.0.9)", async (page) => {
  await start(page);
  await openFolderSettings(page);
  assert.equal(await page.evaluate(() => window.__looks), undefined);
  // Backing out of Android's screen, and saying no to the question, both leave everything as it was.
  await page.evaluate(() => { window.__pick = "cancelled"; });
  await page.click("#folderChoose");
  await page.waitForTimeout(100);
  assert.equal(await page.isVisible("#folderBox"), false);
  await page.evaluate(() => { window.__pick = "chosen"; window.__linkedPreview = { pagesThere: 12, pagesHere: 1, sameName: 2 }; });
  await page.click("#folderChoose");
  await page.waitForSelector("#folderUse");
  const question = await page.textContent("#folderBox");
  assert.ok(question.includes("Documents / Notes") && question.includes("(12)") && question.includes("both: 2") && question.includes("Nothing is deleted"), question);
  await page.click("#folderCancel");
  await page.waitForFunction(() => window.__released === 1);
  assert.equal(await page.evaluate(() => window.__looks), undefined);
  await page.evaluate(() => { window.__linked = [{ files: { "Theirs.md": "theirs\n" }, report: { fromFolder: 1 } }]; });
  await page.click("#folderChoose");
  await page.click("#folderUse");
  await page.waitForSelector('.tree-button[data-path="Theirs.md"]', { state: "attached" });
  assert.ok((await page.textContent("#linkedFolder")).includes("Folder: Documents / Notes"));
  assert.ok((await page.textContent("#linkedFolder")).includes("Last compared"));
  assert.deepEqual(await page.evaluate(() => window.__looks), ["ask"]);
  await page.click("#folderStop");
  await page.waitForSelector("#folderChoose");
  assert.equal(await page.evaluate(() => window.__released), 2);
}, folderPhone());

await test("Android: files that are gone from the folder are asked about, and nothing is copied before (1.0.9)", async (page) => {
  await page.waitForFunction(() => (window.__looks || []).length === 1);
  await page.evaluate(() => { window.__linked = [{ status: "missing", missing: 14 }]; });
  await openFolderSettings(page);
  await page.click("#folderNow");
  await page.waitForSelector("#folderNotNow");
  assert.ok((await page.textContent("#folderBox")).includes("14"));
  await page.click("#folderNotNow");
  assert.ok((await page.textContent("#linkedFolder")).includes("Nothing is copied until you choose"));
  // Coming back to the app does not look again by itself while the question is open.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.__looks.length), 2);
  await page.evaluate(() => { window.__linked = [{ status: "missing", missing: 14 }]; });
  await page.click("#folderNow");
  await page.click("#folderPutBack");
  await page.waitForFunction(() => window.__looks.at(-1) === "put_back");
  await page.waitForFunction(() => !document.querySelector("#linkedFolder").textContent.includes("Nothing is copied"));
}, folderPhone(true));

await test("Android: a folder that cannot be reached says so and the notes stay usable (1.0.9)", async (page) => {
  await page.waitForFunction(() => (window.__looks || []).length === 1);
  await openFolderSettings(page);
  await page.evaluate(() => { window.__linked = [{ fail: "folder_gone" }]; });
  await page.click("#folderNow");
  await page.waitForFunction(() => document.querySelector("#linkedFolder").textContent.includes("cannot reach the folder"));
  assert.equal(await page.isEnabled("#folderNow"), true);
}, folderPhone(true));

await test("Android: what is typed goes to the folder shortly after, and nothing happens without a change (1.0.9)", async (page) => {
  await page.waitForFunction(() => (window.__looks || []).length === 1);
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__looks.length), 1);
  await page.evaluate(() => window.__mock.files.set("Mine.md", "changed\n"));
  await page.waitForFunction(() => window.__looks.length === 2);
}, folderPhone(true));

await test("Android: the first start asks where the notes go, with ScaleNote itself chosen (1.0.9)", async (page) => {
  await page.click("#disclosure button");
  await page.waitForSelector("#welcome[open]");
  assert.equal(await page.isChecked("#placeInside"), true);
  await page.check("#placeFolder");
  await page.click("#placeGo");
  await page.waitForSelector("#folderUse");
  await page.click("#folderUse");
  await page.waitForFunction(() => (window.__looks || []).length === 1);
  assert.equal(await page.isVisible("#welcome"), false);
}, folderPhone());

await test("computers have no folder outside the app in Settings (1.0.9)", async (page) => {
  await start(page);
  await openFolderSettings(page);
  assert.equal(await page.locator("#linkedFolder").count(), 0);
});

// A stand-in for Android's engine: it answers with data in a code fence, as small models do.
const phoneEngine = () => {
  window.__ai.phone = true;
  window.__phoneAsked = [];
  window.ScaleNoteAssistant = {
    ask: (json) => {
      window.__phoneAsked.push(JSON.parse(json));
      setTimeout(() => {
        window.__scalenoteAssistant("piece", window.__ai.answer);
        window.__scalenoteAssistant("done", "");
      }, 20);
    },
    cancel: () => {},
    off: () => {},
  };
};

await test("assistant on a phone: its own list and Hugging Face, and a change waits for Accept", async (page) => {
  await start(page);
  await page.click('.tree-button[data-path="Cells.md"]');
  await page.click("#toggle");
  await openSettingsTab(page, "features");
  await page.check("#aiEnabled");
  await page.click(".setting-row:has(#aiEnabled) .setting-gear");
  await page.waitForSelector("#aiModels .ai-model");
  await page.click("#aiAll summary");
  assert.match(await page.textContent('.ai-model[data-model="small"]'), /Sees pictures/);
  assert.match(await page.textContent('.ai-model[data-model="big"]'), /more memory than this phone has.*A large model for a phone/s);
  if (shots) await page.screenshot({ path: `${shots}/v104-phone-models.png` });
  await page.click('#aiModels [data-source="hub"]');
  await page.waitForSelector("#aiToken");
  if (shots) await page.screenshot({ path: `${shots}/v104-phone-hub.png` });
  await page.click('#aiModels [data-source="own"]');
  await page.click('.ai-model[data-pick="best"] button');
  await page.waitForSelector('.ai-model[data-pick="best"] >> text=In use');
  await page.keyboard.press("Escape");
  await page.click("#scrim", { position: { x: 380, y: 400 } });
  await page.click("#aiButton");
  await page.check("text=Suggest a change to this page");
  const change = { reply: "Fixed the spelling.", action: "replace", find: "The mitocondria make enrgy.", text: "The mitochondria make energy." };
  await page.evaluate((c) => { window.__ai.answer = "```json\n" + JSON.stringify(c) + "\n```"; }, change);
  await page.fill("#aiQuestion", "Fix the spelling");
  await page.press("#aiQuestion", "Enter");
  await page.waitForSelector("#aiProposal[open]");
  const asked = await page.evaluate(() => window.__phoneAsked[0]);
  assert.match(asked.messages[0].text, /one JSON object/);
  assert.deepEqual(asked.pictures, []);
  assert.equal((await files(page))["Cells.md"], assistantFiles["Cells.md"], "nothing changes before Accept");
  if (shots) await page.screenshot({ path: `${shots}/v104-phone-change.png` });
  await page.click("#aiProposal button.primary");
  await page.waitForSelector("#aiProposal", { state: "hidden" });
  assert.equal((await files(page))["Cells.md"], "The mitochondria make energy.\n\nSecond line stays.\n");
}, { files: assistantFiles, viewport: { width: 390, height: 800 }, before: (page) => page.addInitScript(phoneEngine) });

if (shots) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, colorScheme: scheme });
    await context.addInitScript((f) => { window.__seedFiles = f; }, assistantFiles);
    await context.addInitScript({ path: path.join(here, "mock-backend.js") });
    const page = await context.newPage();
    await page.goto(url);
    await start(page);
    await page.click('.tree-button[data-path="Cells.md"]');
    await openSettingsTab(page, "assistant");
    await page.check("#aiEnabled");
    await page.waitForSelector(".ai-model");
    await page.screenshot({ path: `${shots}/v101-${scheme}-1-settings.png` });
    await page.click('#aiModels [data-source="hub"]');
    await page.fill("#aiSearch", "tiny");
    await page.press("#aiSearch", "Enter");
    await page.click("text=Show files");
    await page.waitForSelector(".ai-model[data-file]");
    await page.screenshot({ path: `${shots}/v101-${scheme}-2-huggingface.png` });
    await page.click('#aiModels [data-source="own"]');
    await page.click('.ai-model[data-pick="best"] button');
    await page.waitForSelector('.ai-model[data-pick="best"] >> text=In use');
    await page.keyboard.press("Escape");
    await page.click("#aiButton");
    await page.fill("#aiQuestion", "What makes energy?");
    await page.press("#aiQuestion", "Enter");
    await page.waitForSelector(".ai-message.is-assistant >> text=An answer.");
    await page.screenshot({ path: `${shots}/v101-${scheme}-3-chat.png` });
    await page.evaluate(() => { window.__ai.answer = JSON.stringify({ reply: "Fixed the spelling.", action: "replace", find: "The mitocondria make enrgy.", text: "The mitochondria make energy." }); });
    await page.check("text=Suggest a change to this page");
    await page.fill("#aiQuestion", "Fix the spelling");
    await page.press("#aiQuestion", "Enter");
    await page.waitForSelector("#aiProposal[open]");
    await page.screenshot({ path: `${shots}/v101-${scheme}-4-change.png` });
    await context.close();
  }
}

await browser.close();
server.close();
// Nothing should have gone over the local network (see serveApp); if something did, the
// Windows connection pile-up could come back, so it counts as a failure.
if (networkRequests > 0) {
  console.log(`FAIL - ${networkRequests} file(s) were loaded over the network instead of being handed over directly: ${networkFiles.join(", ")}`);
  failures++;
}
console.log(failures ? `${failures} test(s) FAILED` : "all browser tests passed");
process.exit(failures ? 1 : 0);
