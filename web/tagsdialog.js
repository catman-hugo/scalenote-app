// The Tags box: every tag in the notes folder with the number of pages, and the pages of the
// tag you choose. Nothing in here changes a page; opening a page closes the box.

import { buildTagList, clickTag, pageTitle, parentTags, tagRows } from "./tagindex.js";
import { icon } from "./icons.js";
import { COLOURS, COLOUR_HEX } from "./foldericons.js";
import { isTagName } from "./tagrules.js";
import { strings } from "./strings.js";

// Drawing thousands of rows would make the box slow on a phone, so only this many are drawn.
const MAX_ROWS = 300;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function fill(text, values) {
  return text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
}

const countText = (n) => (n === 1 ? strings.tags.pageCountOne : fill(strings.tags.pageCount, { count: n }));

/**
 * Opens the Tags box in `dialog`. `load()` returns the page index ({ pages, truncated }),
 * `open(path)` opens a page, `onError(error)` logs a problem and returns the sentence to show,
 * and `select` is the tag to show first (when a tag in a page was clicked). `colours()` gives the
 * tag colours ({ lower case name: colour name }) and `setColour(name, colour)` saves one and
 * returns the colours now in effect, or null when it could not be saved. `rename(from, to)`
 * renames a tag in every page (or merges it into another) and returns { changed, skipped,
 * truncated }; without it the box has no Rename button.
 */
export async function openTags(dialog, { load, open, onError, select, colours = () => ({}), setColour = async () => null, rename = null }) {
  const t = strings.tags;
  let list = [];
  let truncated = false;
  let message = "";
  let selected = select ? select.replace(/^#/, "").toLowerCase() : "";
  let filter = "";
  // The main tags whose subtags are showing. Every main tag starts folded.
  let unfolded = new Set();
  // The tag being renamed: { key, step: "ask" | "confirm", name, busy }.
  let renaming = null;
  let notice = "";

  const input = make("input", "tags-filter");
  // A plain text box, not type="search": in a search box the first Escape only clears the text.
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = t.filterLabel;
  input.setAttribute("aria-label", t.filterLabel);
  input.maxLength = 100;
  const listBox = make("div", "tags-list-box");

  function pageRows(item) {
    const pages = make("ul", "tag-pages");
    pages.setAttribute("aria-label", fill(t.pagesLabel, { tag: `#${item.name}` }));
    for (const path of item.pages.slice(0, MAX_ROWS)) {
      const row = make("li");
      const go = make("button", "tag-page");
      go.type = "button";
      go.append(make("span", "", pageTitle(path)));
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (folder) go.append(make("span", "tag-page-folder", folder));
      go.addEventListener("click", () => {
        dialog.close();
        open(path);
      });
      row.append(go);
      pages.append(row);
    }
    if (item.pages.length > MAX_ROWS) pages.append(make("li", "tags-note", fill(t.morePages, { count: MAX_ROWS })));
    return pages;
  }

  // The colours to pick from for the open tag: the sixteen of the folders and "No colour".
  function colourRow(item) {
    const row = make("div", "tag-colours");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", fill(t.colourLabel, { tag: `#${item.name}` }));
    const now = colours()[item.key] || "none";
    for (const name of ["none", ...COLOURS]) {
      const button = make("button", "tag-colour");
      button.type = "button";
      button.dataset.tagColour = name;
      const label = name === "none" ? t.colourNone : strings.folderIcon.colours[name];
      button.title = label;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(name === now));
      if (name !== "none") button.style.setProperty("--swatch", COLOUR_HEX[name]);
      else button.append(icon("close"));
      button.addEventListener("click", async () => {
        const saved = await setColour(item.name, name);
        message = saved ? "" : t.colourFailed;
        drawList();
        const again = listBox.querySelector(`.tag-colour[data-tag-colour="${name}"]`);
        if (again) again.focus();
      });
      row.append(button);
    }
    return row;
  }

  const pagesText = (n) => (n === 1 ? t.pageCountOne : fill(t.pageCount, { count: n }));

  // Rename or merge the open tag: ask for the new name, then say what it will change, then do it.
  function renameRow(item) {
    const box = make("div", "tag-rename");
    if (!renaming || renaming.key !== item.key) {
      const start = make("button", "", t.rename);
      start.type = "button";
      start.addEventListener("click", () => {
        renaming = { key: item.key, step: "ask", name: item.name, busy: false };
        notice = "";
        drawList();
        listBox.querySelector(".tag-rename input")?.select();
      });
      box.append(start);
      return box;
    }
    const merges = (name) => list.some((other) => other.key === name.toLowerCase() && other.key !== item.key);
    const wrong = make("p", "tags-error");
    wrong.setAttribute("role", "alert");
    wrong.hidden = true;
    if (renaming.step === "ask") {
      const form = make("form", "tag-rename-form");
      form.noValidate = true;
      const field = make("input", "tags-filter");
      field.type = "text";
      field.autocomplete = "off";
      field.spellcheck = false;
      field.maxLength = 101;
      field.value = renaming.name;
      field.setAttribute("aria-label", fill(t.renameLabel, { tag: `#${item.name}` }));
      const go = make("button", "primary", merges(field.value) ? t.mergeDo : t.renameDo);
      go.type = "submit";
      field.addEventListener("input", () => (go.textContent = merges(field.value.trim().replace(/^#/, "")) ? t.mergeDo : t.renameDo));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const name = field.value.trim().replace(/^#/, "");
        if (!isTagName(name)) return void Object.assign(wrong, { hidden: false, textContent: t.renameBad });
        if (name === item.name) return void Object.assign(wrong, { hidden: false, textContent: t.renameSame });
        renaming = { ...renaming, step: "confirm", name };
        drawList();
        listBox.querySelector(".tag-rename .primary")?.focus();
      });
      const cancel = make("button", "", t.renameCancel);
      cancel.type = "button";
      cancel.addEventListener("click", () => {
        renaming = null;
        drawList();
      });
      form.append(field, go, cancel);
      box.append(make("p", "setting-hint", t.renameHint), form, wrong);
      return box;
    }
    const target = renaming.name;
    const text = merges(target) ? fill(t.renameConfirmMerge, { pages: pagesText(item.pages.length), to: target, from: item.name }) : fill(t.renameConfirm, { pages: pagesText(item.pages.length) });
    const yes = make("button", "primary", t.renameYes);
    yes.type = "button";
    yes.disabled = renaming.busy;
    yes.addEventListener("click", async () => {
      renaming.busy = true;
      yes.disabled = true;
      try {
        const report = await rename(item.name, target);
        notice = fill(t.renameDone, { pages: pagesText(report.changed) });
        if (report.skipped) notice += " " + fill(t.renameSkipped, { count: report.skipped });
        if (report.truncated) notice += " " + t.renameTruncated;
        message = "";
        selected = target.toLowerCase();
        unfolded = new Set([...parentTags(selected)]);
      } catch (error) {
        message = onError(error) || t.renameFailed;
        notice = "";
      }
      renaming = null;
      try {
        const index = await load();
        list = buildTagList(index.pages);
        truncated = Boolean(index.truncated);
      } catch {
        message = message || t.loadFailed;
      }
      drawList();
    });
    const back = make("button", "", t.renameBack);
    back.type = "button";
    back.addEventListener("click", () => {
      renaming = { ...renaming, step: "ask" };
      drawList();
    });
    box.append(make("p", "setting-hint", text), make("div", "dialog-actions", ""), wrong);
    box.querySelector(".dialog-actions").append(back, yes);
    return box;
  }

  function drawList() {
    listBox.replaceChildren();
    if (message) {
      const problem = make("p", "tags-error", message);
      problem.setAttribute("role", "alert");
      listBox.append(problem);
    }
    if (notice) listBox.append(make("p", "tags-note", notice));
    if (truncated) listBox.append(make("p", "tags-note", t.truncated));
    if (!list.length) {
      if (!message) listBox.append(make("p", "tags-empty", t.empty));
      return;
    }
    const shown = tagRows(list, filter, unfolded);
    if (!shown.length) {
      listBox.append(make("p", "tags-empty", t.noMatch));
      return;
    }
    const ul = make("ul", "tags-list");
    ul.setAttribute("aria-label", t.listLabel);
    let selectedRow = null;
    for (const item of shown.slice(0, MAX_ROWS)) {
      const li = make("li");
      const open = item.key === selected;
      const row = make("button", "tag-row" + (open ? " selected" : ""));
      row.type = "button";
      // For a main tag "expanded" means its subtags are showing; for any other, its pages.
      row.setAttribute("aria-expanded", String(item.parent ? item.unfolded : open));
      row.dataset.depth = String(Math.min(item.depth, 4));
      // An arrow in front of a main tag; the same room is left in front of the others, so
      // the names line up.
      const arrow = make("span", "tag-arrow");
      if (item.parent) {
        arrow.append(icon(item.unfolded ? "chevronDown" : "chevronRight"));
        row.dataset.parent = "";
      }
      const name = make("span", "tag-label");
      const colour = colours()[item.key];
      const dot = make("span", "tag-dot");
      if (colour && COLOUR_HEX[colour]) dot.style.setProperty("--swatch", COLOUR_HEX[colour]);
      else dot.hidden = true;
      name.append(arrow, make("span", "tag-name", `#${item.name}`), dot);
      row.append(name, make("span", "tag-count", countText(item.pages.length)));
      row.addEventListener("click", () => {
        ({ unfolded, selected } = clickTag(item, unfolded, selected));
        drawList();
        // Drawing the list again makes new buttons; keep the keyboard on the one pressed.
        const again = [...listBox.querySelectorAll(".tag-row")].find((b) => b.dataset.key === item.key);
        if (again) again.focus();
      });
      row.dataset.key = item.key;
      li.append(row);
      if (open) {
        li.append(colourRow(item));
        if (rename) li.append(renameRow(item));
        li.append(pageRows(item));
        selectedRow = row;
      }
      ul.append(li);
    }
    listBox.append(ul);
    if (shown.length > MAX_ROWS) listBox.append(make("p", "tags-note", fill(t.moreTags, { count: MAX_ROWS })));
    if (selectedRow && select) selectedRow.scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("input", () => {
    filter = input.value;
    drawList();
  });

  try {
    const index = await load();
    list = buildTagList(index.pages);
    truncated = Boolean(index.truncated);
  } catch (error) {
    message = onError(error) || t.loadFailed;
  }
  // A tag that was only just typed is not in the files yet: show it in the filter instead.
  if (selected && !list.some((item) => item.key === selected)) {
    filter = selected;
    input.value = select.replace(/^#/, "");
    selected = "";
  }
  // A tag opened from a page must be in view: unfold the tags it sits in, and itself.
  if (selected) unfolded = new Set([...parentTags(selected), selected]);

  const close = make("button", "primary", t.close);
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  const foot = make("div", "dialog-actions");
  foot.append(close);
  dialog.classList.add("tags-dialog");
  dialog.replaceChildren(make("h2", "", t.title), make("p", "setting-hint", t.hint), input, listBox, foot);
  drawList();
  if (!dialog.open) dialog.showModal();
  if (!select) input.focus();
}
