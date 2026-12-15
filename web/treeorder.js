// The order of the pages and folders in the sidebar, when the person has set it by hand (0.8.6).
//
// Without it a folder lists its folders first, then everything by name. Once an entry is put
// somewhere, that folder keeps a list of the names inside it in the order wanted. The list is
// kept in the looks file (.scalenote/folder-icons.json, see foldericons.js) under
// ":order:<folder>" ("" for the top), with the names in a field "order". The entry stays valid
// for older versions, which read its "style" and "colour" and ignore the rest, so they simply
// keep listing by name. That file already syncs entry by entry; two devices that set the order
// of the same folder at once end up with the newer one for that folder only.
//
// An entry that is not in the list (a page made later, or by another device) comes after the
// listed ones, in the usual order, so nothing is ever hidden by a list that is out of date.

import { FORMAT, withEntryFields } from "./foldericons.js";

export const ORDER_PREFIX = ":order:";
const MAX_NAMES = 1000;
const MAX_NAME = 255;

export const orderKey = (folder) => ORDER_PREFIX + folder;

const parentOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);

function namesIn(entry) {
  if (!entry || typeof entry !== "object" || !Array.isArray(entry.order)) return null;
  const names = entry.order.filter((name) => typeof name === "string" && name && name.length <= MAX_NAME);
  return names.slice(0, MAX_NAMES);
}

/** Every hand-set order in the parsed file, as a Map from folder path ("" is the top) to names. */
export function ordersOf(parsed) {
  const orders = new Map();
  for (const [key, value] of Object.entries(parsed.raw)) {
    if (!key.startsWith(ORDER_PREFIX)) continue;
    const names = namesIn(value);
    if (names) orders.set(key.slice(ORDER_PREFIX.length), names);
  }
  return orders;
}

/** `children` (nodes with a `name`) with the listed names first, in the order of the list. */
export function applyOrder(children, names) {
  if (!names || names.length === 0) return children;
  const byName = new Map(children.map((child) => [child.name, child]));
  const listed = [];
  for (const name of names) {
    const child = byName.get(name);
    if (child && !listed.includes(child)) listed.push(child);
  }
  return [...listed, ...children.filter((child) => !listed.includes(child))];
}

const store = (names) => ({ style: "folder", colour: "none", order: names });

/**
 * The file text after `moved` (a name) was put before or after `ref` in `folder`. `current` is the
 * names of that folder as they are shown now, which become the list so nothing else changes
 * place. Null when it cannot be done (ref not there, file not writable).
 */
export function withPlacement(parsed, folder, current, moved, place, ref) {
  const rest = current.filter((name) => name !== moved);
  const at = rest.indexOf(ref);
  if (at === -1) return null;
  rest.splice(place === "after" ? at + 1 : at, 0, moved);
  return withEntryFields(parsed, orderKey(folder), () => store(rest.slice(0, MAX_NAMES)));
}

/**
 * The name next to `name` in `shown` (the names of a folder as they are shown), one place up
 * (`step` -1) or down (1). Names in `fixed` stay where they are (the folders pinned to the top),
 * so they are never a neighbour. Null at either end, or when `name` is not in the list.
 */
export function neighbourOf(shown, name, step, fixed = []) {
  const movable = shown.filter((n) => !fixed.includes(n));
  const at = movable.indexOf(name);
  const next = at === -1 ? undefined : movable[at + step];
  return next === undefined ? null : next;
}

/**
 * The file text after `name` moved one place up or down in `folder` (0.8.9). It is the same as
 * putting it before or after its neighbour, so what is shown now becomes the list and only
 * these two entries change place. Null when there is nowhere to move it.
 */
export function withStep(parsed, folder, shown, name, step, fixed = []) {
  const neighbour = neighbourOf(shown, name, step, fixed);
  if (neighbour === null) return null;
  return withPlacement(parsed, folder, shown, name, step < 0 ? "before" : "after", neighbour);
}

/** The file text after the hand-set order of `folder` was dropped, so it lists by name again. Null when it had none. */
export function withoutOrder(parsed, folder) {
  if (parsed.readOnly || !ordersOf(parsed).has(folder)) return null;
  return withEntryFields(parsed, orderKey(folder), () => null);
}

/**
 * The file text after an entry was renamed or moved from `from` to `to`: its name changes (or
 * goes) in the list of the folder it was in and the list of the folder it is in now, and the
 * lists of the folders inside a moved folder follow it. Null when nothing needs to change.
 */
export function withOrderMoved(parsed, from, to) {
  if (parsed.readOnly) return null;
  const raw = { ...parsed.raw };
  let changed = false;
  const fromParent = parentOf(from);
  const toParent = parentOf(to);
  // The lists of the folders inside.
  for (const [key, value] of Object.entries(parsed.raw)) {
    if (!key.startsWith(ORDER_PREFIX)) continue;
    const folder = key.slice(ORDER_PREFIX.length);
    if (folder === from || folder.startsWith(`${from}/`)) {
      delete raw[key];
      raw[orderKey(to + folder.slice(from.length))] = value;
      changed = true;
    }
  }
  const oldKey = orderKey(fromParent);
  const names = namesIn(raw[oldKey]);
  if (names && names.includes(nameOf(from))) {
    const same = fromParent === toParent;
    const next = same ? names.map((name) => (name === nameOf(from) ? nameOf(to) : name)) : names.filter((name) => name !== nameOf(from));
    raw[oldKey] = store(next);
    changed = true;
  }
  return changed ? JSON.stringify({ format: FORMAT, icons: raw }) : null;
}
