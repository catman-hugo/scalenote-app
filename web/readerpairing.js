// The 3DS in Settings, Sync (0.8.0). A 3DS pairs by scanning a QR code that this device shows
// (sync/reader.rs in Rust: the code holds this device's address, key and a one-time secret), and
// it only reads the folders and pages chosen for it here. It starts each sync itself.
//
// The QR code is drawn black on white whatever the theme: the 3DS camera needs the contrast. It
// holds a secret, so its text is never put in the page (no attribute, no log); it only exists as
// pixels while the code is shown.

import qrcode from "qrcode-generator";
import { backend } from "./backend.js";
import { strings } from "./strings.js";

const POLL_MS = 1000;
// Modules of white around the code, as the QR standard asks, so a camera finds its edges.
const QUIET = 4;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => (key in values ? String(values[key]) : `{${key}}`));

/** Draws `text` as a QR code on `canvas`, at about `size` pixels square, sharp at any scale. */
export function drawQr(canvas, text, size = 360) {
  const code = qrcode(0, "M");
  code.addData(text, "Byte");
  code.make();
  const count = code.getModuleCount();
  const cell = Math.max(3, Math.floor(size / (count + 2 * QUIET)));
  const side = (count + 2 * QUIET) * cell;
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, side, side);
  context.fillStyle = "#000";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) context.fillRect((col + QUIET) * cell, (row + QUIET) * cell, cell, cell);
    }
  }
  return count;
}

/**
 * The "Pair a 3DS" button and the box with the QR code. `onPaired(name)` is called when a 3DS
 * paired while the code was shown. Returns the button (for the row of pairing buttons), the rows
 * to show under it, and `stop`.
 */
export function readerPairing({ logProblem, onPaired, errorSentence }) {
  const s = strings.settings;
  const open = button(s.readerPairStart, () => start());
  open.id = "readerPairStart";
  const box = element("div", "", "reader-pair-box");
  box.id = "readerPairBox";
  box.hidden = true;
  const canvas = element("canvas", "", "reader-qr");
  canvas.id = "readerQr";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", s.readerQrLabel);
  const steps = element("ol", "", "reader-steps");
  for (const step of s.readerSteps) steps.append(element("li", step));
  const close = button(s.readerPairStop, () => stop(s.readerPairEnded));
  close.id = "readerPairStop";
  box.append(canvas, steps, close);
  const message = element("p", "", "setting-hint");
  message.id = "readerPairMessage";
  message.setAttribute("role", "status");

  let timer = null;
  let readersBefore = null;

  const readers = (status) => status.peers.filter((p) => p.reader);

  function end(text) {
    if (timer) clearInterval(timer);
    timer = null;
    box.hidden = true;
    open.hidden = false;
    // Wipe the code's pixels: the secret should not stay on screen or in memory longer than needed.
    canvas.width = 0;
    canvas.height = 0;
    if (text !== null) message.textContent = text;
  }

  async function start() {
    message.textContent = "";
    try {
      const text = await backend.syncStartReaderPairing();
      readersBefore = readers(await backend.syncStatus()).map((p) => p.id);
      drawQr(canvas, text);
      box.hidden = false;
      open.hidden = true;
      timer = setInterval(check, POLL_MS);
    } catch (error) {
      logProblem("starting 3DS pairing failed", error);
      message.textContent = errorSentence(error);
    }
  }

  async function check() {
    // Settings was closed: close the code too, so nothing waits for a 3DS unseen.
    if (!box.isConnected || !box.closest("dialog")?.open) {
      stop(null);
      return;
    }
    try {
      const status = await backend.syncStatus();
      const fresh = readers(status).find((p) => !readersBefore.includes(p.id));
      if (fresh) {
        end(fill(s.readerPaired, { name: fresh.name }));
        onPaired(fresh.name);
      } else if (!status.readerPairing) {
        end(s.readerPairEnded);
      }
    } catch (error) {
      logProblem("reading the sync status failed", error);
    }
  }

  async function stop(text) {
    end(text);
    try {
      await backend.syncStopReaderPairing();
    } catch (error) {
      logProblem("stopping 3DS pairing failed", error);
    }
  }

  return { button: open, rows: [box, message], stop };
}

/** Folders and pages, each under its folder, in the order of the page list. */
function nest(entries) {
  const children = new Map([["", []]]);
  for (const entry of entries) {
    if (entry.kind === "folder") children.set(entry.path, []);
  }
  for (const entry of entries) {
    const slash = entry.path.lastIndexOf("/");
    const parent = slash < 0 ? "" : entry.path.slice(0, slash);
    (children.get(parent) || children.get("")).push(entry);
  }
  return children;
}

// Whether a folder above `path` is chosen: then the page or folder comes along already.
const chosenAbove = (choices, path) => choices.some((c) => c !== path && path.startsWith(`${c}/`));

/**
 * The part of a 3DS's row that says which folders and pages it gets: a button that opens a list
 * with a box to tick for each. Ticking a folder sends everything in it, also pages added later.
 */
export function readerChoices(peer, { logProblem, errorSentence }) {
  const s = strings.settings;
  const wrap = element("div", "", "reader-choices");
  const summary = element("p", "", "setting-hint reader-summary");
  const toggle = button(s.readerChoose, () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) load();
  });
  toggle.className = "reader-choose";
  toggle.setAttribute("aria-expanded", "false");
  const panel = element("div", "", "reader-tree");
  panel.hidden = true;
  const problem = element("p", "", "setting-hint");
  wrap.append(element("p", s.readerHint, "setting-hint"), summary, toggle, panel, problem);

  let choices = [];
  let tree = [];
  const open = new Set();

  function showSummary() {
    summary.textContent = choices.length === 0 ? s.readerNothing : fill(choices.length === 1 ? s.readerChosenOne : s.readerChosen, { n: choices.length });
  }

  async function choose(path, chosen) {
    problem.textContent = "";
    try {
      choices = await backend.syncChooseForReader(peer.id, path, chosen);
    } catch (error) {
      logProblem("choosing for the 3DS failed", error);
      problem.textContent = errorSentence(error);
    }
    showSummary();
    render();
  }

  function row(entry, depth, children) {
    const item = element("li", "", "reader-row");
    item.style.setProperty("--depth", String(depth));
    const label = element("label", "", "reader-label");
    const box = element("input");
    box.type = "checkbox";
    const above = chosenAbove(choices, entry.path);
    box.checked = above || choices.includes(entry.path);
    box.disabled = above;
    box.addEventListener("change", () => choose(entry.path, box.checked));
    const name = entry.kind === "note" ? entry.name.replace(/\.md$/i, "") : entry.name;
    label.append(box, element("span", name));
    if (above) label.title = s.readerFromFolder;
    if (entry.kind === "folder") {
      const more = button(open.has(entry.path) ? s.readerCollapse : s.readerExpand, () => {
        if (open.has(entry.path)) open.delete(entry.path);
        else open.add(entry.path);
        render();
      });
      more.className = "reader-expand";
      more.setAttribute("aria-expanded", String(open.has(entry.path)));
      more.setAttribute("aria-label", fill(open.has(entry.path) ? s.readerCollapseLabel : s.readerExpandLabel, { name }));
      // After the name, so names line up by depth.
      item.append(label, more);
    } else {
      item.append(label);
    }
    const list = [item];
    if (entry.kind === "folder" && open.has(entry.path)) {
      for (const child of children.get(entry.path) || []) list.push(...row(child, depth + 1, children));
    }
    return list;
  }

  function render() {
    const children = nest(tree);
    const list = element("ul", "", "reader-list");
    for (const entry of children.get("") || []) list.append(...row(entry, 0, children));
    if (!tree.length) list.append(element("li", s.readerEmpty));
    panel.replaceChildren(list);
  }

  async function load() {
    try {
      const [listing, chosen] = await Promise.all([backend.tree(), backend.syncReaderChoices(peer.id)]);
      tree = listing.entries.filter((e) => e.kind === "folder" || e.kind === "note");
      choices = chosen;
      showSummary();
      render();
    } catch (error) {
      logProblem("reading the 3DS choices failed", error);
      problem.textContent = errorSentence(error);
    }
  }

  // The summary shows before the list is opened.
  backend
    .syncReaderChoices(peer.id)
    .then((chosen) => {
      choices = chosen;
      showSummary();
    })
    .catch((error) => logProblem("reading the 3DS choices failed", error));
  return wrap;
}
