// Which buttons the top bar and the page list's lower part show, and in what order, and whether the
// top bar sits at the top or the bottom. Kept apart from the screens so every rule can be tested.
//
// A hidden button is only hidden from view. What it does still works from the search box (Ctrl+K)
// and from its shortcut, and a button that would lock the person out (Settings, the page list
// toggle, the back and forward buttons) can never be hidden.

// The ids are the ones in index.html. The order here is the order the buttons have at the start.
export const TOP_ITEMS = ["findButton", "favorite", "historyButton", "inkButton", "viewButton", "sourceToggle"];
export const SIDE_ITEMS = ["openHome", "openDaily", "openTemplates", "openCalendar", "openTags", "openArchive", "openTrash"];
// The row above the on-screen keyboard (keybar.js).
export const KEY_ITEMS = ["keyUndo", "keyRedo", "keyBlock", "keyHeading", "keyBold", "keyList", "keyTask", "keyIndent", "keyOutdent"];
export const BARS = { top: TOP_ITEMS, side: SIDE_ITEMS, keys: KEY_ITEMS };
export const POSITIONS = ["top", "bottom"];
// Buttons that stay where they are and cannot be hidden. Listed so a test can check none is customisable.
export const PINNED = ["toggle", "navBack", "navForward", "openSettings"];

export const DEFAULT_LAYOUT = {
  toolbarPosition: "top",
  top: { order: [...TOP_ITEMS], hidden: [] },
  side: { order: [...SIDE_ITEMS], hidden: [] },
  keys: { order: [...KEY_ITEMS], hidden: [] },
  keyRow: true,
};

function list(raw) {
  return Array.isArray(raw) ? raw : [];
}

// One bar from untrusted json: only known ids, each once, in the saved order; ids the saved order lacks
// (a button added by a later version) go at the end; hidden only holds known ids.
function cleanBar(raw, known) {
  const source = raw && typeof raw === "object" ? raw : {};
  const order = [];
  for (const id of list(source.order)) if (known.includes(id) && !order.includes(id)) order.push(id);
  for (const id of known) if (!order.includes(id)) order.push(id);
  const hidden = known.filter((id) => list(source.hidden).includes(id));
  return { order, hidden };
}

/** Reads the layout from untrusted json. Anything not allowed becomes the default. */
export function normalizeLayout(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    toolbarPosition: POSITIONS.includes(source.toolbarPosition) ? source.toolbarPosition : DEFAULT_LAYOUT.toolbarPosition,
    top: cleanBar(source.top, TOP_ITEMS),
    side: cleanBar(source.side, SIDE_ITEMS),
    keys: cleanBar(source.keys, KEY_ITEMS),
    keyRow: source.keyRow !== false,
  };
}

/** The layout with `id` of `bar` moved one place up (`step` -1) or down (1). Moving past an end changes nothing. */
export function moveItem(layout, bar, id, step) {
  const l = normalizeLayout(layout);
  const order = [...l[bar].order];
  const from = order.indexOf(id);
  const to = from + step;
  if (from === -1 || to < 0 || to >= order.length) return l;
  [order[from], order[to]] = [order[to], order[from]];
  return { ...l, [bar]: { ...l[bar], order } };
}

/** The layout with `id` of `bar` shown or hidden. */
export function setHidden(layout, bar, id, hide) {
  const l = normalizeLayout(layout);
  if (!BARS[bar]?.includes(id)) return l;
  const hidden = l[bar].hidden.filter((x) => x !== id);
  if (hide) hidden.push(id);
  return { ...l, [bar]: { ...l[bar], hidden: BARS[bar].filter((x) => hidden.includes(x)) } };
}

/**
 * Puts the layout on the page. `doc` is the document. A button is hidden with a class, not with the
 * `hidden` attribute, because the app itself uses that attribute (the calendar button is only shown
 * when the calendar is on) and the two must not undo each other. Order is a CSS order, so no button
 * is moved in the page and everything that finds a button by its id keeps working.
 */
export function applyLayout(doc, layout) {
  const l = normalizeLayout(layout);
  doc.documentElement.setAttribute("data-toolbar", l.toolbarPosition);
  for (const bar of Object.keys(BARS)) {
    l[bar].order.forEach((id, index) => {
      const node = doc.getElementById(id);
      if (!node) return;
      node.style.order = String(index);
      node.classList.toggle("layout-hidden", l[bar].hidden.includes(id));
    });
  }
}
