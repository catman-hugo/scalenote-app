// Settings, Look: the switch for the graph view and, once it is on, a button that opens it. While it is off
// nothing of it is shown in the interface and its code is never fetched.

import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** `get()` says whether it is on, `set(on)` saves that, `show()` opens the graph. */
export function graphSettingsRows(get, set, show) {
  const s = strings.settings.graph;
  const holder = make("div", "graph-settings");
  const draw = () => {
    const row = make("label", "setting-row");
    const box = make("input");
    box.type = "checkbox";
    box.id = "graphOn";
    box.checked = get() === true;
    box.addEventListener("change", () => {
      set(box.checked);
      draw();
    });
    row.append(make("span", "setting-label", s.on), box);
    const rows = [row];
    if (get() === true) {
      rows.push(make("p", "setting-hint", s.hint));
      const open = make("button", "maker-button", s.show);
      open.type = "button";
      open.id = "graphShow";
      open.addEventListener("click", show);
      rows.push(open);
    }
    holder.replaceChildren(...rows);
  };
  draw();
  return holder;
}
