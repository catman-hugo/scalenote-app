// Settings, Look: the switch for the home screen and, once it is on, one switch for each widget.
// While the home screen is off nothing of it is shown anywhere else in the interface.

import { WIDGETS, normalizeHome, setWidget } from "./homerules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function check(label, checked, onChange, id) {
  const row = make("label", "setting-row");
  const box = make("input");
  box.type = "checkbox";
  box.checked = checked;
  if (id) box.id = id;
  box.addEventListener("change", () => onChange(box.checked));
  row.append(make("span", "setting-label", label), box);
  return row;
}

/** `get()` returns the saved home settings, `set(next)` saves and applies them. */
export function homeSettingsRows(get, set) {
  const s = strings.settings.home;
  const holder = make("div", "home-settings");
  const draw = () => {
    const home = normalizeHome(get());
    const rows = [check(s.on, home.on, (on) => { set({ ...normalizeHome(get()), on }); draw(); }, "homeOn")];
    if (home.on) {
      rows.push(make("p", "setting-hint", s.hint));
      for (const id of WIDGETS) rows.push(check(s.widgets[id], home.widgets[id], (on) => set(setWidget(get(), id, on))));
    }
    holder.replaceChildren(...rows);
  };
  draw();
  return holder;
}
