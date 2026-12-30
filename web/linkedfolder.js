// "Also in a folder on this phone" (1.0.9, Android, a test version): asks which folder, says when
// it is compared with the notes, and shows how it went. What gets copied is decided in Rust
// (core/src/sync/linked.rs). Android's folder screen is opened by FolderBridge.kt.
//
// The folder is compared at the start, when the app comes back on screen (another app may have
// changed something), when it leaves the screen, and shortly after the notes changed.

import { strings } from "./strings.js";

const LOOK_MS = () => globalThis.__scalenoteFolderMs || 20000;
/** Listing a big folder costs battery, so without a change here it is only done this often. */
const QUIET_LOOKS = 15;

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => (key in values ? String(values[key]) : `{${key}}`));

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

/** A question with buttons; gives the value of the pressed one, or `escape` for Escape and Back. */
function ask(dialog, title, lines, choices, escape) {
  return new Promise((resolve) => {
    const finish = (value) => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.close();
      resolve(value);
    };
    const onCancel = (event) => {
      event.preventDefault();
      finish(escape);
    };
    const actions = make("div", undefined, "dialog-actions");
    for (const { value, label, primary, id } of choices) {
      const button = make("button", label, primary ? "primary" : "");
      button.type = "button";
      button.id = id;
      button.addEventListener("click", () => finish(value));
      actions.append(button);
    }
    dialog.replaceChildren(make("h2", title), ...lines.map((line) => make("p", line)), actions);
    dialog.addEventListener("cancel", onCancel);
    if (!dialog.open) dialog.showModal();
  });
}

/**
 * `settings()` is the app's settings object; `save()` stores it. `flush()` writes what is still
 * being typed. `changed()` is called when files were brought in. `usable()` is false while the
 * app is locked or has no notes open.
 */
export function createLinkedFolder({ bridge, backend, dialog, settings, save, flush, changed, usable, toast, logProblem }) {
  const t = strings.linked;
  let busy = false;
  let asking = false;
  let told = false;
  let problem = "";
  let lastSignature = null;
  let quiet = 0;
  const painters = new Set();
  const repaint = () => painters.forEach((paint) => paint());

  // While the question about missing files is unanswered, or was put off, nothing is copied.
  let paused = false;

  async function look({ missing = "ask", byHand = false } = {}) {
    if (!settings().linkedFolder || busy || asking || !usable() || (paused && !byHand)) return;
    busy = true;
    repaint();
    let reply = null;
    try {
      await flush();
      reply = await backend.linkedLook(missing);
      if (reply.status === "done") {
        paused = false;
        problem = reply.report.skipped ? fill(t.skipped, { count: reply.report.skipped }) : "";
        settings().linkedLast = new Date().toISOString();
        await save();
        if (reply.report.fromFolder || reply.report.removedHere || reply.report.copies) await changed();
        // A page that changed while this ran is taken at the next look.
        lastSignature = reply.report.later ? null : await backend.vaultSignature();
      }
    } catch (error) {
      logProblem("linked folder failed", error);
      problem = error && error.code === "folder_gone" ? t.gone : t.failed;
      if (!told) toast(t.failedShort);
      told = true;
    } finally {
      busy = false;
      repaint();
    }
    if (reply && reply.status === "missing") await askMissing(reply.missing);
  }

  async function askMissing(count) {
    paused = true;
    problem = fill(t.missingShort, { count });
    repaint();
    // Not over another box, and not while nobody is looking: then it waits in Settings.
    if (document.visibilityState === "hidden" || dialog.open) return;
    asking = true;
    const answer = await ask(dialog, fill(t.missingTitle, { folder: bridge.label() }), [fill(t.missingBody, { count })], [
      { value: null, label: t.notNow, id: "folderNotNow" },
      { value: "remove_here", label: t.removeHere, id: "folderRemoveHere" },
      { value: "put_back", label: t.putBack, id: "folderPutBack", primary: true },
    ], null);
    asking = false;
    if (answer) await look({ missing: answer, byHand: true });
  }

  /** Lets the person choose a folder and says what will happen. True when it is in use afterwards. */
  async function link() {
    const status = await new Promise((done) => {
      window.__scalenoteFolder = done;
      bridge.pick();
    });
    if (status === "cancelled") return false;
    if (status !== "chosen") {
      toast(t.cannotUse);
      return false;
    }
    try {
      await flush();
      await backend.linkedForget();
      const found = await backend.linkedPreview();
      const lines = [fill(found.pagesThere ? t.confirmPages : t.confirmEmpty, { there: found.pagesThere, here: found.pagesHere })];
      if (found.sameName) lines.push(fill(t.confirmSame, { same: found.sameName }));
      lines.push(t.confirmNote);
      const yes = await ask(dialog, fill(t.confirmTitle, { folder: bridge.label() }), lines, [
        { value: false, label: t.cancel, id: "folderCancel" },
        { value: true, label: t.use, id: "folderUse", primary: true },
      ], false);
      if (!yes) {
        bridge.forget();
        return false;
      }
    } catch (error) {
      logProblem("looking into the folder failed", error);
      bridge.forget();
      toast(t.cannotUse);
      return false;
    }
    settings().linkedFolder = true;
    settings().linkedLast = "";
    paused = false;
    problem = "";
    told = false;
    await save();
    await look({ byHand: true });
    return true;
  }

  async function unlink() {
    settings().linkedFolder = false;
    settings().linkedLast = "";
    problem = "";
    paused = false;
    await save();
    await backend.linkedForget();
    bridge.forget();
    toast(t.stopped);
    repaint();
  }

  function rows() {
    const root = make("div");
    root.id = "linkedFolder";
    const paint = () => {
      const on = settings().linkedFolder;
      const button = (label, id, work) => {
        const element = make("button", label);
        element.type = "button";
        element.id = id;
        element.disabled = busy;
        element.addEventListener("click", () => void work());
        return element;
      };
      const parts = [make("h3", t.heading, "setting-heading"), make("p", t.hint, "setting-hint")];
      if (on) {
        const last = settings().linkedLast;
        const when = busy ? t.busy : last ? fill(t.last, { when: new Date(last).toLocaleString() }) : t.never;
        parts.push(make("p", fill(t.folder, { folder: bridge.label() || t.unknown })), make("p", when, "setting-hint"));
        if (problem && !busy) parts.push(make("p", problem, "setting-hint folder-problem"));
        const actions = make("div", undefined, "folder-actions");
        actions.append(button(t.now, "folderNow", () => look({ byHand: true })), button(t.stop, "folderStop", unlink));
        parts.push(actions);
      } else {
        parts.push(button(t.choose, "folderChoose", link));
      }
      root.replaceChildren(...parts);
    };
    painters.clear();
    painters.add(paint);
    paint();
    return [root];
  }

  function start() {
    document.addEventListener("visibilitychange", () => void look());
    setInterval(async () => {
      if (!settings().linkedFolder || busy || paused || document.visibilityState === "hidden" || !usable()) return;
      quiet += 1;
      try {
        const signature = await backend.vaultSignature();
        if (signature === lastSignature && quiet < QUIET_LOOKS) return;
      } catch {
        return;
      }
      quiet = 0;
      await look();
    }, LOOK_MS());
  }

  return { look, link, rows, start };
}

/** The question at the first start on Android. Resolves to true for "also in a folder". */
export function askPlace(dialog, { withFolder }) {
  const w = strings.welcome;
  return new Promise((resolve) => {
    const logo = make("img", undefined, "logo-large");
    Object.assign(logo, { src: "logo.png", alt: "", width: 48, height: 48 });
    const radio = (id, label, hint, checked) => {
      const row = make("label", undefined, "setting-row offline-mode place-choice");
      const input = make("input");
      Object.assign(input, { type: "radio", name: "place", id, checked });
      const words = make("span");
      words.append(make("strong", label), make("span", hint, "setting-hint"));
      row.append(input, words);
      return { row, input };
    };
    const inside = radio("placeInside", w.inside, w.insideHint, true);
    const outside = radio("placeFolder", w.alsoFolder, w.alsoFolderHint, false);
    const go = make("button", w.go, "primary");
    go.type = "button";
    go.id = "placeGo";
    go.addEventListener("click", () => {
      dialog.close();
      resolve(outside.input.checked);
    });
    const actions = make("div", undefined, "dialog-actions");
    actions.append(go);
    dialog.replaceChildren(logo, make("h2", w.title), make("p", w.place), inside.row, ...(withFolder ? [outside.row] : []), actions);
    // Leaving without an answer would leave the app without a place for the notes.
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    dialog.showModal();
  });
}
