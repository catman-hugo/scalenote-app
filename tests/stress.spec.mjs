// A stress test for the interface: a seeded "monkey" that presses, types and drags anywhere, over
// the built app (dist/) with the in-memory backend. It looks for errors nothing handled and for a
// window that stops answering. A failure prints its seed, so it can be run again the same way.
//
//   npm run build && node tests/stress.spec.mjs            every seed
//   SEEDS=7 STEPS=2000 node tests/stress.spec.mjs          one seed, longer

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "..", "dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const url = "http://scalenote.test/";
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

const STEPS = Number(process.env.STEPS || 700);
const SEEDS = process.env.SEEDS ? process.env.SEEDS.split(",").map(Number) : [1, 2, 3, 4, 5, 6, 7, 8];
const JUNK = ["a", "hello world", "# ", "- [ ] ", "```", "$$", "[[", "#tag", "| a | b |", "<img src=x onerror=alert(1)>", "../..", "CON", "é漢字🙂", "\u202e", "x".repeat(3000), " ", "0", "99:99", "2026-02-30", "---\n: :\n---", "::: ", "> [!note]", "![[", "*_~`"];
const KEYS = ["Enter", "Escape", "Tab", "Backspace", "Delete", "ArrowDown", "ArrowUp", "ArrowLeft", "Control+z", "Control+y", "Control+a", "Control+b", "Control+k", "Control+f", "Shift+Tab", "Alt+ArrowLeft", "Control+Enter", "F2", "Home", "End", "PageDown"];

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const today = new Date().toLocaleDateString("sv-SE");
const files = {
  "Cells.md": "---\ncards: true\n---\nWhat makes ATP? :: Mitochondria\n\n# Head\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nlet x;\n```\n\n- [ ] task #bio [[Other]]\n",
  "Other.md": "Something $x^2$\n\n[^1]: note\n",
  "Biology/Deep/Plant.md": "plant\n",
  "Calendar/Lecture.md": `---\ndate: ${today}\nstart: "08:00"\nrepeat: weekly\n---\n`,
  "Broken.md": "---\n: [\n\u0000 <script>\n",
};

async function stillAlive(context, page) {
  const ask = async () => {
    const session = await context.newCDPSession(page);
    const drawn = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(document.readyState))))";
    return (await session.send("Runtime.evaluate", { expression: drawn, awaitPromise: true })).result.value === "complete";
  };
  return Promise.race([ask().catch(() => false), new Promise((done) => setTimeout(() => done(false), 8000))]);
}

async function run(seed) {
  const rand = random(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const phone = seed % 4 === 0;
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 800 }, hasTouch: true } : { viewport: { width: 1200, height: 800 } });
  await context.route(`${url}**`, (route) => {
    const file = path.join(dist, new URL(route.request().url()).pathname.replace(/^\/$/, "/index.html"));
    if (!file.startsWith(dist) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ status: 200, contentType: types[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
  });
  await context.route("https://**/*", (route) => route.abort());
  const settings = { disclosureAccepted: true, vaultPath: "/notes", updates: false, calendar: true, dailyNotes: true, templates: true, study: true, graphView: true, aiEnabled: seed % 2 === 0, home: { on: seed % 3 === 0, widgets: {} }, stats: { on: true, streak: true, days: [] } };
  await context.addInitScript(([text, seeded]) => {
    window.__seedSettings = text;
    window.__seedFiles = seeded;
    // A real folder of notes always lists the folders above a page.
    window.__seedFolders = ["Biology", "Biology/Deep", "Calendar"];
  }, [JSON.stringify(settings), files]);
  await context.addInitScript({ path: path.join(here, "mock-backend.js") });
  const page = await context.newPage();
  const problems = [];
  const trail = [];
  const note = (text) => problems.push(`${text}\n      after: ${trail.slice(-8).join(" > ")}`);
  page.on("pageerror", (e) => note("pageerror: " + e.message + " " + (e.stack || "").split("\n")[1]));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|net::/.test(m.text()) && note("console: " + m.text().slice(0, 300)));
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  page.on("popup", (p) => p.close().catch(() => {}));
  await page.goto(url);
  await page.waitForSelector("#newNote", { state: "attached" });
  const { width, height } = page.viewportSize();
  for (let step = 0; step < STEPS && problems.length < 5; step++) {
    const kind = rand();
    const act = async () => {
      if (kind < 0.62) {
        // Something that can be pressed, and is really on top where it is.
        const targets = await page.evaluate(() => [...document.querySelectorAll("button, input, select, textarea, a[href], summary, [role='button'], [role='tab'], [role='menuitem'], .ProseMirror, canvas")]
          .map((n) => ({ r: n.getBoundingClientRect(), label: n.id || n.getAttribute("aria-label") || n.textContent.trim().slice(0, 20) || n.tagName, n }))
          .filter(({ r, n }) => r.width && r.height && n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
          .map(({ r, label }) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, label })));
        if (!targets.length) { await page.keyboard.press("Escape"); return; }
        const at = pick(targets);
        const button = rand() < 0.05 ? "right" : "left";
        const clickCount = rand() < 0.08 ? 2 : 1;
        trail.push(`${button === "right" ? "right-" : ""}press ${at.label}`);
        await page.mouse.click(at.x, at.y, { button, clickCount });
      } else if (kind < 0.76) {
        const text = pick(JUNK);
        trail.push(`type ${JSON.stringify(text.slice(0, 20))}`);
        await page.keyboard.insertText(text);
      } else if (kind < 0.9) {
        const key = pick(KEYS);
        trail.push(key);
        await page.keyboard.press(key);
      } else if (kind < 0.96) {
        const [x, y, x2, y2] = [rand() * width, rand() * height, rand() * width, rand() * height];
        trail.push("drag");
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x2, y2, { steps: 4 });
        await page.mouse.up();
      } else {
        trail.push("resize");
        await page.setViewportSize({ width: 360 + Math.floor(rand() * 1000), height: 500 + Math.floor(rand() * 400) });
        await page.setViewportSize({ width, height });
      }
    };
    // Every step, the driver's own calls included, has to finish: a window in an endless loop
    // would otherwise hang the test instead of failing it.
    let timer;
    const late = new Promise((_, no) => (timer = setTimeout(() => no(new Error("stuck")), 15000)));
    try {
      await Promise.race([act().then(() => page.evaluate(() => 0)), late]);
    } catch (error) {
      if (error.message === "stuck") {
        // A key sent in the instant the window goes to another page can get lost in the test
        // driver, which then waits for ever. A window that still answers a new connection, and
        // goes on drawing, is not stuck; one that does not is.
        if (await stillAlive(context, page)) { console.log(`       seed ${seed}: the driver lost a step at ${step}, the window was fine`); break; }
        note("the window stopped answering");
        break;
      }
      if (/closed|crash/i.test(error.message)) { note("the page was closed or crashed: " + error.message.split("\n")[0]); break; }
    } finally {
      clearTimeout(timer);
    }
  }
  console.log(`${problems.length ? "FAIL" : "ok  "} - seed ${seed}${phone ? " (phone)" : ""}`);
  for (const problem of problems) console.log("    " + problem);
  await Promise.race([context.close(), new Promise((done) => setTimeout(done, 10000))]);
  return problems.length;
}

let failed = 0;
for (let i = 0; i < SEEDS.length; i += 2) failed += (await Promise.all(SEEDS.slice(i, i + 2).map(run))).reduce((a, b) => a + b, 0);
await browser.close();
console.log(failed ? `${failed} problem(s)` : "no problems");
process.exit(failed ? 1 : 0);
