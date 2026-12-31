// The parts every settings screen is made of: a section with a heading and a grey block, and rows of
// one form (the name, one grey line under it, and the control at the right). Using these everywhere is
// what keeps the screens calm, so a new setting should be one of these and not a new layout.

import { icon } from "./icons.js";

export function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let lastId = 0;

/**
 * One row. `control` is a node or a list of nodes. With a single box or list the row is a label, so
 * its words work too. `hint` is the grey line; `row.hint(text)` changes it later. `state` is a short
 * grey text before the control, `chip` a small label behind the name, `picture` the icon in front.
 */
export function row(name, control, { hint = "", state = "", chip = "", ok = false, picture = "" } = {}) {
  const controls = [control].flat().filter(Boolean);
  const field = controls.find((node) => node.matches?.("input, select"));
  const line = make(field ? "label" : "div", "setting-row");
  const words = make("span", "setting-words");
  const title = make("span", "setting-name");
  title.append(make("span", "setting-label", name));
  if (chip) title.append(make("span", ok ? "setting-chip is-ok" : "setting-chip", chip));
  const small = make("span", "setting-hint");
  small.id = `settingHint${(lastId += 1)}`;
  words.append(title, small);
  line.hint = (text) => {
    small.textContent = text;
    small.hidden = !text;
  };
  line.hint(hint);
  if (picture) {
    const tile = make("span", "setting-tile");
    tile.setAttribute("aria-hidden", "true");
    tile.append(icon(picture));
    line.append(tile);
  }
  line.append(words);
  const at = make("span", "setting-state", state);
  at.hidden = !state;
  line.state = (text) => {
    at.textContent = text;
    at.hidden = !text;
  };
  line.append(at, ...controls);
  // The name alone is what a screen reader calls the control; the grey line is its description.
  if (field) {
    if (!field.hasAttribute("aria-label")) field.setAttribute("aria-label", name);
    field.setAttribute("aria-describedby", small.id);
  }
  return line;
}

/** An on/off switch. `onChange(on)` hears each change. */
export function toggle(name, on, onChange, { id, ...more } = {}) {
  const box = make("input", "switch");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  if (id) box.id = id;
  box.checked = on;
  box.addEventListener("change", () => onChange(box.checked, box));
  const line = row(name, box, more);
  line.box = box;
  return line;
}

/** A list to choose from. `options` is a list of [value, text]. */
export function choice(name, options, value, onChange, { id, ...more } = {}) {
  const list = make("select");
  if (id) list.id = id;
  for (const [key, text] of options) list.append(new Option(text, String(key)));
  list.value = String(value);
  list.addEventListener("change", () => onChange(list.value, list));
  const line = row(name, list, more);
  line.list = list;
  return line;
}

/** A few choices side by side. `options` is a list of [value, text]. */
export function segments(name, options, value, onChange, { id, ...more } = {}) {
  const group = make("span", "mode-switch");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", name);
  if (id) group.id = id;
  const paint = (now) => {
    for (const button of group.children) {
      const on = button.dataset.mode === String(now);
      button.setAttribute("aria-checked", String(on));
      button.tabIndex = on ? 0 : -1;
    }
  };
  for (const [key, text] of options) {
    const button = make("button", "mode-option", text);
    button.type = "button";
    button.dataset.mode = String(key);
    button.setAttribute("role", "radio");
    button.addEventListener("click", () => {
      paint(key);
      onChange(key);
    });
    group.append(button);
  }
  // One stop for the Tab key; the arrows move between the choices, as in any group of these.
  group.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...group.children];
    const next = all[(all.indexOf(document.activeElement) + step + all.length) % all.length];
    next.click();
    next.focus();
  });
  paint(value);
  const line = row(name, group, more);
  line.paint = paint;
  return line;
}

export function button(text, onClick, { id, className = "" } = {}) {
  const node = make("button", className, text);
  node.type = "button";
  if (id) node.id = id;
  node.addEventListener("click", () => onClick(node));
  return node;
}

/** A row with a button. `line.button` is the button. */
export function action(name, text, onClick, { id, danger = false, ...more } = {}) {
  const press = button(text, onClick, { id, className: danger ? "danger" : "" });
  const line = row(name, press, more);
  line.button = press;
  return line;
}

/** A button that asks for a second press within five seconds, for what cannot be undone. */
export function action2(name, text, sure, onClick, more = {}) {
  let armed = null;
  const line = action(name, text, async () => {
    if (!armed) {
      line.button.textContent = sure;
      armed = setTimeout(() => {
        armed = null;
        line.button.textContent = text;
      }, 5000);
      return;
    }
    clearTimeout(armed);
    armed = null;
    line.button.textContent = text;
    await onClick(line);
  }, more);
  return line;
}

/** A row that opens a screen of its own. */
export function door(name, onOpen, { id, ...more } = {}) {
  const open = make("button", "setting-door");
  open.type = "button";
  if (id) open.id = id;
  open.setAttribute("aria-label", name);
  open.append(icon("chevronRight"));
  open.addEventListener("click", onOpen);
  const line = row(name, open, more);
  // The whole row opens it; the button is there for the keyboard and the screen reader.
  line.classList.add("opens");
  line.addEventListener("click", (event) => {
    if (!open.contains(event.target)) onOpen();
  });
  return line;
}

/** Words that say what happened after a press. Takes no room while empty. */
export function report(id) {
  const line = make("p", "setting-hint setting-report");
  line.setAttribute("role", "status");
  if (id) line.id = id;
  return line;
}

/**
 * A section: a heading and a grey block with rows. `press` is a button beside the heading. A section
 * with `fold` starts closed: it holds what most people never need.
 */
export function section(name, rows, { id, press = null, fold = false, lead = "" } = {}) {
  const box = make(fold ? "details" : "section", "setting-section");
  if (id) box.id = id;
  if (name) {
    const head = make(fold ? "summary" : "div", "setting-head");
    if (fold) head.append(icon("chevronRight"));
    head.append(make("h3", "", name));
    if (press) head.append(press);
    box.append(head);
  }
  if (lead) box.append(make("p", "setting-hint setting-lead", lead));
  const block = make("div", "setting-block");
  block.append(...rows.filter(Boolean));
  box.append(block);
  return box;
}
