// The Import box: pick the app the file came from, choose the file, see what it holds, then bring
// it in. Everything goes into one new folder, so nothing that is already in the vault changes.
// The importers themselves are loaded only when one is chosen. Every sentence is in strings.js.

import { describePlan } from "./importrules.js";
import { strings } from "./strings.js";

const MB = 1024 * 1024;

// One entry per importer. `plan(files)` gets `[{ name, bytes }]` and gives an import plan.
export const IMPORTERS = [
  { id: "notion", accept: ".zip,application/zip", multiple: false, maxBytes: 200 * MB, plan: async (files) => (await import("./importnotion.js")).planNotion(files) },
  { id: "evernote", accept: ".enex,application/xml,text/xml", multiple: true, maxBytes: 100 * MB, plan: async (files) => (await import("./importenex.js")).planEnex(files) },
  { id: "word", accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document", multiple: true, maxBytes: 50 * MB, plan: async (files) => (await import("./importdocx.js")).planDocx(files) },
  { id: "csv", accept: ".csv,text/csv", multiple: true, maxBytes: 5 * MB, plan: async (files) => (await import("./importcsv.js")).planCsv(files) },
];

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

/** Opens the system's file chooser. Resolves to an array of files (empty when cancelled). */
function chooseFiles(importer) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = importer.accept;
    input.multiple = importer.multiple;
    input.hidden = true;
    input.addEventListener("change", () => {
      resolve([...(input.files || [])]);
      input.remove();
    });
    input.addEventListener("cancel", () => {
      resolve([]);
      input.remove();
    });
    document.body.append(input);
    input.click();
  });
}

/**
 * Opens the box in `dialog`. `run(plan, rootName, progress, stopped)` carries a plan out (it resolves
 * to the result of importrunner.js), `done()` is called when the box closes after something was made.
 */
export function openImport(dialog, { run, done = () => {} }) {
  const t = strings.import;
  let made = false;
  let stopFlag = false;
  dialog.classList.add("import-dialog");
  dialog.onclose = () => {
    stopFlag = true;
    if (made) done();
  };

  const screen = (...children) => {
    const close = make("button", "primary", t.close);
    close.type = "button";
    close.addEventListener("click", () => dialog.close());
    const foot = make("div", "dialog-actions");
    foot.append(close);
    dialog.replaceChildren(make("h2", "", t.title), ...children, foot);
    return foot;
  };

  const status = (text) => {
    const line = make("p", "setting-hint import-status", text);
    line.setAttribute("role", "status");
    return line;
  };

  function pick() {
    const list = make("ul", "import-kinds");
    for (const importer of IMPORTERS) {
      const info = t.kinds[importer.id];
      const row = make("li");
      const button = make("button", "import-kind");
      button.type = "button";
      button.dataset.kind = importer.id;
      button.append(make("span", "import-kind-name", info.name), make("span", "import-kind-hint", info.hint));
      button.addEventListener("click", () => void choose(importer));
      row.append(button);
      list.append(row);
    }
    screen(make("p", "setting-hint", t.hint), list);
  }

  // Once files are chosen, a second press while they are being read does nothing. The chooser itself is
  // not guarded: some webviews never say when it was cancelled, and the box must not stay stuck.
  let busy = false;
  async function choose(importer) {
    const files = await chooseFiles(importer);
    if (!files.length || busy) return;
    busy = true;
    screen(status(t.reading));
    try {
      const read = [];
      for (const file of files) {
        if (file.size > importer.maxBytes) throw Object.assign(new Error("big"), { code: "file_too_large" });
        read.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
      }
      const plan = await importer.plan(read);
      preview(importer, plan);
    } catch (error) {
      screen(status(t.errors[error && error.code] || t.errors.failed), again());
    } finally {
      busy = false;
    }
  }

  function again() {
    const back = make("button", "", t.back);
    back.type = "button";
    back.addEventListener("click", pick);
    return back;
  }

  function reasons(skipped) {
    const list = make("ul", "import-skipped");
    for (const item of skipped.slice(0, 30)) list.append(make("li", "", fill(t.reasons[item.reason] || t.reasons.other, { name: item.name })));
    if (skipped.length > 30) list.append(make("li", "", fill(t.more, { count: skipped.length - 30 })));
    return list;
  }

  function preview(importer, plan) {
    const info = describePlan(plan);
    const folder = t.kinds[importer.id].folder;
    if (!info.pages) {
      screen(status(t.nothing), ...(plan.skipped.length ? [reasons(plan.skipped)] : []), again());
      return;
    }
    const go = make("button", "primary", t.start);
    go.type = "button";
    go.addEventListener("click", () => void start(plan, folder));
    const foot = screen(
      status(fill(t.preview, { pages: info.pages, pictures: info.pictures, folder })),
      ...(info.cut ? [make("p", "setting-hint", t.cut)] : []),
      ...(plan.skipped.length ? [make("p", "setting-hint", t.skippedTitle), reasons(plan.skipped)] : []),
    );
    foot.prepend(again(), go);
  }

  async function start(plan, folder) {
    stopFlag = false;
    const line = status(fill(t.working, { done: 0, total: plan.pages.length }));
    const stop = make("button", "", t.stop);
    stop.type = "button";
    stop.addEventListener("click", () => {
      stopFlag = true;
      stop.disabled = true;
    });
    const foot = screen(line);
    foot.prepend(stop);
    const result = await run(plan, folder, (n, total) => (line.textContent = fill(t.working, { done: n, total })), () => stopFlag);
    made = result.pages > 0;
    const text = result.failed ? t.errors.failed : result.stopped ? t.stopped : t.done;
    screen(status(fill(text, { pages: result.pages, pictures: result.pictures, folder: result.root || "" })), ...(result.skipped.length ? [make("p", "setting-hint", t.skippedTitle), reasons(result.skipped)] : []));
  }

  pick();
  if (!dialog.open) dialog.showModal();
}
