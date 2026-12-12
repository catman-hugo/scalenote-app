// Settings, Look: the switch for statistics, the optional streak, and a button that opens the box.
// While it is off nothing is counted and nothing of it is shown in the interface.

import { normalizeStats } from "./statsrules.js";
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

/** `get()` gives the saved statistics, `set(next)` saves them, `show()` opens the box. */
export function statsSettingsRows(get, set, show) {
  const s = strings.settings.stats;
  const holder = make("div", "stats-settings");
  const draw = () => {
    const stats = normalizeStats(get());
    const rows = [check(s.on, stats.on, (on) => { set({ ...normalizeStats(get()), on }); draw(); }, "statsOn")];
    if (stats.on) {
      rows.push(make("p", "setting-hint", s.hint));
      rows.push(check(s.streak, stats.streak, (on) => set({ ...normalizeStats(get()), streak: on }), "statsStreak"));
      const open = make("button", "maker-button", s.show);
      open.type = "button";
      open.id = "statsShow";
      open.addEventListener("click", show);
      rows.push(open);
    }
    holder.replaceChildren(...rows);
  };
  draw();
  return holder;
}
