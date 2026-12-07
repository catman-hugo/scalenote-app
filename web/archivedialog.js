// The Archive box: pages put away with "Archive". They are not in the page list or in search, and
// their files stay where they were. From here a page can be opened or taken out of the archive.

import { pageTitle } from "./tagindex.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
// Drawing thousands of rows would make the box slow on a phone.
const MAX_ROWS = 300;

/**
 * Opens the Archive box in `dialog`. `paths()` gives the archived pages now, `open(path)` opens
 * one, `restore(path)` takes it out of the archive (true when that worked) and `changed()` is
 * called afterwards so the page list can be drawn again.
 */
export function openArchive(dialog, { paths, open, restore, changed }) {
  const t = strings.archive;
  let problem = "";
  const list = make("ul", "archive-list");
  list.setAttribute("aria-label", t.listLabel);
  const wrong = make("p", "tags-error");
  wrong.setAttribute("role", "alert");

  function draw() {
    wrong.textContent = problem;
    wrong.hidden = !problem;
    list.replaceChildren();
    const shown = paths();
    if (!shown.length) list.append(make("li", "tags-empty", t.empty));
    for (const path of shown.slice(0, MAX_ROWS)) {
      const row = make("li", "archive-row");
      const go = make("button", "tag-page");
      go.type = "button";
      go.append(make("span", "", pageTitle(path)));
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (folder) go.append(make("span", "tag-page-folder", folder));
      go.addEventListener("click", () => {
        dialog.close();
        open(path);
      });
      const back = make("button", "", t.restore);
      back.type = "button";
      back.setAttribute("aria-label", fill(t.restoreLabel, { name: pageTitle(path) }));
      back.addEventListener("click", async () => {
        back.disabled = true;
        const done = await restore(path);
        problem = done ? "" : t.failed;
        if (done) changed();
        draw();
      });
      row.append(go, back);
      list.append(row);
    }
    if (shown.length > MAX_ROWS) list.append(make("li", "tags-note", fill(t.more, { count: MAX_ROWS })));
  }

  const close = make("button", "primary", t.close);
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  const foot = make("div", "dialog-actions");
  foot.append(close);
  dialog.classList.add("tags-dialog");
  dialog.replaceChildren(make("h2", "", t.title), make("p", "setting-hint", t.hint), wrong, list, foot);
  draw();
  if (!dialog.open) dialog.showModal();
}
