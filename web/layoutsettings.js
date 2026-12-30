// Settings, Look: where the top bar sits, and which of its buttons and which of the page list's buttons
// show, in what order. The rules are in layoutrules.js. Every sentence comes from strings.js.

import { POSITIONS, moveItem, normalizeLayout, setHidden } from "./layoutrules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** `state()` gives the look settings and `change(patch)` saves a change, as in settings.js. */
export function layoutSettings(state, change) {
  const s = strings.settings.layout;
  const box = make("div", "setting-row layout-settings");
  const body = make("div", "layout-body");
  box.append(make("h3", "theme-group-title", s.title), body);

  const layout = () => normalizeLayout(state().layout);
  const save = (next) => {
    change({ layout: next });
    draw();
  };

  function drawList(bar, title) {
    const l = layout();
    const group = make("div", "layout-group");
    group.append(make("h4", "maker-subtitle", title));
    const list = make("ul", "layout-list");
    l[bar].order.forEach((id, index) => {
      const row = make("li", "layout-item");
      const label = make("label", "layout-show");
      const check = make("input");
      check.type = "checkbox";
      check.checked = !l[bar].hidden.includes(id);
      check.addEventListener("change", () => save(setHidden(layout(), bar, id, !check.checked)));
      label.append(check, make("span", "", s.items[id]));
      const up = make("button", "maker-button", s.up);
      up.type = "button";
      up.disabled = index === 0;
      up.setAttribute("aria-label", `${s.up}: ${s.items[id]}`);
      up.addEventListener("click", () => save(moveItem(layout(), bar, id, -1)));
      const down = make("button", "maker-button", s.down);
      down.type = "button";
      down.disabled = index === l[bar].order.length - 1;
      down.setAttribute("aria-label", `${s.down}: ${s.items[id]}`);
      down.addEventListener("click", () => save(moveItem(layout(), bar, id, 1)));
      row.append(label, up, down);
      list.append(row);
    });
    group.append(list);
    return group;
  }

  // The row above the on-screen keyboard: on or off, and when on, which buttons.
  function keyRow() {
    const group = make("div", "layout-group");
    const label = make("label", "layout-show");
    const check = make("input");
    check.type = "checkbox";
    check.id = "keyRowOn";
    check.checked = layout().keyRow;
    check.addEventListener("change", () => save({ ...layout(), keyRow: check.checked }));
    label.append(check, make("span", "", s.keyRow));
    group.append(label);
    if (check.checked) group.append(drawList("keys", s.keyRowTitle));
    return group;
  }

  function draw() {
    body.replaceChildren();
    const position = make("select");
    for (const p of POSITIONS) {
      const option = make("option", "", s.positions[p]);
      option.value = p;
      position.append(option);
    }
    position.value = layout().toolbarPosition;
    position.setAttribute("aria-label", s.position);
    position.addEventListener("change", () => save({ ...layout(), toolbarPosition: position.value }));
    const row = make("label", "maker-colour");
    row.append(make("span", "setting-label", s.position), position);
    body.append(make("p", "setting-hint", s.hint), row, drawList("top", s.topBar), drawList("side", s.pageList));
    if (/Android/i.test(navigator.userAgent)) body.append(keyRow());
  }
  draw();
  return box;
}
