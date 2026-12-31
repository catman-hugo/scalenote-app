// What can be done with one paired device in the Sync tab: Sync now, Compare (what would
// change, without changing anything), Rename, and the panel that shows the answer.
//
// The list of devices is redrawn from time to time, so what is shown for each device (a
// preview, a result, the rename box) is kept in `views`, outside the drawing, and drawn again.

import { BackendError, backend } from "./backend.js";
import { sizeText } from "./storagepanel.js";
import { actionLabel, previewLines, previewTotal, reportLine } from "./syncrules.js";
import { strings } from "./strings.js";

const SHOWN_FILES = 40;
const views = new Map(); // device id -> { view, busy, render }

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick, primary) {
  const node = element("button", text, primary ? "primary" : "");
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function errorSentence(error) {
  const code = error instanceof BackendError ? error.code : "unknown";
  return strings.errors[code] || strings.errors.unknown;
}

// `ask` holds `start` when the panel asks before a first sync; `close` always hides the panel.
function previewPanel(peer, preview, ask, close, text) {
  const box = element("div", "", "sync-panel");
  box.append(element("h4", fill(preview.first ? text.previewFirstHeading : text.previewHeading, { name: peer.name }), "sync-panel-title"));
  if (preview.first) box.append(element("p", text.previewFirstHint, "setting-hint"));
  const lines = previewLines(preview, peer.name, text, sizeText);
  if (lines.length === 0) box.append(element("p", text.previewNothing, "setting-hint"));
  const list = element("ul", "", "pair-list");
  for (const line of lines) list.append(element("li", line));
  box.append(list);
  if (preview.items.length > 0) {
    const files = element("ul", "", "pair-list sync-files");
    for (const item of preview.items.slice(0, SHOWN_FILES)) files.append(element("li", `${item.path} (${actionLabel(item.action, text)})`));
    if (preview.items.length > SHOWN_FILES || preview.itemsTruncated) {
      const more = Math.max(preview.items.length - SHOWN_FILES, 0);
      files.append(element("li", more > 0 ? fill(text.previewMore, { n: more }) + (preview.itemsTruncated ? "…" : "") : "…"));
    }
    box.append(files);
  }
  const row = element("div", "", "sync-panel-buttons");
  if (ask) row.append(button(text.previewStart, ask.start, true));
  // After Compare there is nothing to start, but Cancel still closes the panel.
  row.append(button(text.previewCancel, close, false));
  box.append(row);
  return box;
}

/**
 * The controls of one paired device: { button, panel, actions }: the Sync now button, the panel that
 * shows the answer, and the entries for its menu. `done(report)` is called after a sync ran, so the
 * screen and the page list can be refreshed; `changed()` after a choice for this device.
 */
export function peerControls(peer, { logProblem, done, paused, wifi = null, changed = async () => {} }) {
  const text = strings.settings;
  const state = views.get(peer.id) || { view: null, busy: false, render: null };
  views.set(peer.id, state);
  const panel = element("div", "", "sync-peer-panel");
  const answer = element("div");
  answer.setAttribute("role", "status");
  panel.append(answer);

  const syncButton = button(text.syncNow, () => run(false));
  syncButton.className = "sync-now";
  syncButton.setAttribute("aria-label", fill(text.syncNowWith, { name: peer.name }));

  function show(view) {
    state.view = view;
    state.render();
  }

  state.render = () => {
    const disabled = state.busy || paused;
    syncButton.disabled = disabled;
    answer.replaceChildren();
    const view = state.view;
    if (!view) return;
    if (view.type === "message") answer.append(element("p", view.text, "setting-hint"));
    if (view.type === "error") answer.append(element("p", view.text, "setting-hint sync-error"));
    if (view.type === "preview") answer.append(previewPanel(peer, view.preview, view.ask ? { start: () => run(true) } : null, () => show(null), text));
    if (view.type === "rename") answer.append(renameBox());
  };

  function renameBox() {
    const box = element("div", "", "sync-panel");
    const input = element("input");
    input.type = "text";
    input.className = "sync-rename-input";
    input.maxLength = 40;
    input.value = peer.name;
    input.setAttribute("aria-label", text.renameLabel);
    const save = button(text.renameSave, async () => {
      try {
        await backend.syncRenamePeer(peer.id, input.value);
        show(null);
        await done(null);
      } catch (error) {
        logProblem("renaming a device failed", error);
        show({ type: "error", text: text.renameFailed });
      }
    }, true);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") save.click();
      if (event.key === "Escape") {
        // Closes this box only, not the Settings window around it.
        event.preventDefault();
        event.stopPropagation();
        show(null);
      }
    });
    box.append(element("p", text.renameHint, "setting-hint"), input, save, button(text.renameCancel, () => show(null)));
    queueMicrotask(() => input.focus());
    return box;
  }

  async function busy(doing, work) {
    state.busy = true;
    syncButton.textContent = doing;
    state.render();
    try {
      await work();
    } catch (error) {
      logProblem("sync action failed", error);
      show({ type: "error", text: errorSentence(error) });
    } finally {
      state.busy = false;
      syncButton.textContent = text.syncNow;
      state.render();
    }
  }

  function compare() {
    return busy(text.syncComparing, async () => show({ type: "preview", preview: await backend.syncCompare(peer.id), ask: false }));
  }

  function run(approved) {
    return busy(text.syncRunning, async () => {
      const result = await backend.syncRun(peer.id, approved);
      if (result.needsApproval) {
        show({ type: "preview", preview: result.preview, ask: true });
        return;
      }
      const report = result.report;
      let sentence = reportLine(report, peer.name, text);
      if (report.merged > 0) sentence += ` ${fill(text.reportMerged, { n: report.merged })}`;
      if (report.conflicts > 0) sentence += ` ${fill(text.reportConflicts, { n: report.conflicts })}`;
      show({ type: "message", text: sentence });
      await done(report);
    });
  }

  state.render();
  // Comparing and renaming are in the menu behind the three dots.
  const actions = [{ label: text.syncRename, run: () => show({ type: "rename" }) }];
  if (!paused) actions.unshift({ label: text.syncCompare, run: () => void compare() });
  // Only where the app can tell the kind of network (the Android app).
  if (wifi?.available) {
    actions.push({ label: peer.wifiOnly ? text.wifiAny : text.wifiOnly, run: async () => {
      try {
        await wifi.change(peer.id, !peer.wifiOnly);
      } catch (error) {
        logProblem("changing Wi-Fi only failed", error);
      }
      await changed();
    } });
  }
  return { button: syncButton, panel, actions };
}
