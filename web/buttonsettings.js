// Settings, Layout: the screens that say which buttons a bar shows and in what order. The one for the
// page list also has a live example on top, and says whether the names show and how many go in a row.
// The rules are in layoutrules.js. Every sentence comes from strings.js.

import { icon } from "./icons.js";
import { ICON_ROWS, PINNED, SIDE_ROWS, normalizeLayout, placeItem, setHidden } from "./layoutrules.js";
import { make, row, section, segments, toggle } from "./settingparts.js";
import { openSettingsPage } from "./settings.js";
import { strings } from "./strings.js";

// The icon each button has in the app, so a row shows the button people know by sight.
export const BUTTON_ICONS = {
  findButton: "search", favorite: "star", historyButton: "clock", inkButton: "pen", viewButton: "chevronDown", sourceToggle: "code",
  openHome: "home", openStudy: "cards", openDaily: "today", openTemplates: "template", openCalendar: "calendar", openTags: "tag",
  openSettings: "settings", openTrash: "trash", openStats: "stats", openGraph: "graph", openArchive: "archive",
  keyUndo: "undo", keyRedo: "redo", keyBlock: "plus", keyHeading: "heading", keyBold: "bold", keyList: "bullets", keyTask: "task", keyIndent: "indent", keyOutdent: "outdent",
};

// Puts the nodes of `box` in the order of `ids` without ever moving `held`: a node that is taken out of
// the page loses the finger or the focus that is on it, so the others move around it.
function arrange(box, ids, held) {
  const nodes = new Map([...box.children].map((node) => [node.dataset.item, node]));
  const still = nodes.get(held);
  let before = Boolean(still);
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node) continue;
    if (node === still) before = false;
    else if (before) box.insertBefore(node, still);
    else box.append(node);
  }
}

/**
 * Lets the children of `box` (each with data-item) be dragged with a mouse, a pen or a finger, by the
 * part that `handle` matches, and moved with the arrow keys on it. `place(id, target)` moves one in the
 * order, and `done()` is called when it was let go.
 */
export function sortable(box, handle, { place, done }) {
  box.addEventListener("pointerdown", (down) => {
    const grip = down.target.closest(handle);
    const node = down.target.closest("[data-item]");
    if (!grip || !node || down.button !== 0) return;
    // Without this a mouse would start selecting text, and a finger scrolling (see touch-action).
    down.preventDefault();
    grip.focus?.({ preventScroll: true });
    node.classList.add("is-held");
    const move = (event) => {
      if (event.pointerId !== down.pointerId) return;
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-item]");
      if (over && over !== node && over.parentElement === box) place(node.dataset.item, over.dataset.item);
    };
    const stop = (event) => {
      if (event.pointerId !== down.pointerId) return;
      node.classList.remove("is-held");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      done();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  });
  box.addEventListener("keydown", (event) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    const node = event.target.closest(handle) && event.target.closest("[data-item]");
    if (!step || !node) return;
    event.preventDefault();
    const next = step < 0 ? node.previousElementSibling : node.nextElementSibling;
    if (!next) return;
    place(node.dataset.item, next.dataset.item);
    done();
  });
}

/** The words behind a bar's row in Settings: "6 of 8 show". `there(id)` says whether the button exists now. */
export function shownText(layout, bar, there) {
  const l = normalizeLayout(layout);
  const all = l[bar].order.filter(there);
  return strings.settings.layout.shown.replace("{n}", String(all.filter((id) => !l[bar].hidden.includes(id)).length)).replace("{all}", String(all.length));
}

/**
 * Opens the screen for `bar` ("top", "side" or "keys"). `state()` gives the look settings and
 * `change(patch)` saves a change; `there(id)` says whether a button exists now (the button of a feature
 * that is off does not); `onLeave()` is called when the screen is left.
 */
export function openButtonSettings(bar, { state, change, there = () => true, onLeave = () => {} }) {
  const s = strings.settings.layout;
  let layout = normalizeLayout(state().layout);
  const save = () => change({ layout });
  const said = make("p", "visually-hidden");
  said.setAttribute("role", "status");

  const list = make("div", "button-list");
  list.dataset.bar = bar;
  const example = make("div", "side-example");
  example.setAttribute("role", "group");
  example.setAttribute("aria-label", s.example);
  const ids = () => layout[bar].order.filter(there);

  const place = (held) => (id, target) => {
    layout = placeItem(layout, bar, id, target);
    arrange(list, ids(), held === list ? id : null);
    arrange(example, ids(), held === example ? id : null);
    said.textContent = s.moved.replace("{name}", s.items[id]).replace("{n}", String(ids().indexOf(id) + 1)).replace("{all}", String(ids().length));
  };

  function line(id) {
    const grip = make("button", "button-grip");
    grip.type = "button";
    grip.setAttribute("aria-label", s.move.replace("{name}", s.items[id]));
    grip.title = s.moveHint;
    grip.append(icon("grip"));
    const pinned = PINNED.includes(id);
    const more = { picture: BUTTON_ICONS[id] };
    const made = pinned
      ? row(s.items[id], null, { ...more, state: s.always })
      : toggle(s.items[id], !layout[bar].hidden.includes(id), (on) => {
        layout = setHidden(layout, bar, id, !on);
        save();
        paintExample();
      }, more);
    // The handle is a button of its own, so it cannot be inside the label of the switch.
    const box = make("div", "button-line");
    box.dataset.item = id;
    box.append(grip, made);
    return box;
  }

  function paintExample() {
    if (bar !== "side") return;
    example.classList.toggle("is-icons", !layout.sideNames);
    example.style.setProperty("--side-row", String(layout.sideNames ? layout.sideRow : layout.sideIconRow));
    const shown = ids().filter((id) => !layout.side.hidden.includes(id));
    example.replaceChildren(...shown.map((id) => {
      const button = make("button", "side-sample");
      button.type = "button";
      button.dataset.item = id;
      button.title = s.items[id];
      button.setAttribute("aria-label", s.move.replace("{name}", s.items[id]));
      button.append(icon(BUTTON_ICONS[id]), make("span", "btn-label", s.short[id] || s.items[id]));
      return button;
    }));
  }

  const look = make("div");
  function paintLook() {
    const names = layout.sideNames;
    const each = names ? SIDE_ROWS : ICON_ROWS;
    look.replaceChildren(section(s.look, [
      segments(s.names, [["names", s.withNames], ["icons", s.onlyIcons]], names ? "names" : "icons", (value) => {
        layout = { ...layout, sideNames: value === "names" };
        save();
        paintLook();
        paintExample();
        look.querySelector("[aria-checked='true']")?.focus();
      }, { id: "sideNames", hint: names ? "" : s.onlyIconsHint }),
      segments(s.inRow, each.map((n) => [n, String(n)]), names ? layout.sideRow : layout.sideIconRow, (n) => {
        layout = { ...layout, [names ? "sideRow" : "sideIconRow"]: n };
        save();
        paintExample();
      }, { id: "sideRow" }),
    ]));
  }

  list.append(...ids().map(line));
  sortable(list, ".button-grip", { place: place(list), done: save });
  const content = [said];
  if (bar === "side") {
    paintLook();
    paintExample();
    sortable(example, ".side-sample", { place: place(example), done: save });
    const stage = make("div", "side-stage");
    stage.append(example);
    content.push(stage, look);
  }
  content.push(section(bar === "side" ? s.which : "", [list]));
  openSettingsPage({ title: s.titles[bar], lead: bar === "side" ? s.leadSide : s.lead, content, onLeave });
}
