// Which pages have a tab, as plain data: `{ list: [path], active: index }`. Every function
// returns a new value and touches nothing else; tabs.js draws it and main.js opens the pages.

export const MAX_TABS = 20;
const MAX_PATH = 1000;

export const noTabs = () => ({ list: [], active: 0 });

const within = (index, length) => Math.max(0, Math.min(index, length - 1));

// One tab too many: the oldest one that is not the active one goes.
function trim({ list, active }) {
  if (list.length <= MAX_TABS) return { list, active };
  const gone = active === 0 ? 1 : 0;
  return { list: list.filter((_, index) => index !== gone), active: active > gone ? active - 1 : active };
}

/**
 * `path` was opened. A page that has a tab already is switched to. Otherwise it takes the place
 * of the page that was on show (`shown`, null when none was), the way a browser follows a link.
 */
export function showTab(tabs, path, shown = null) {
  const at = tabs.list.indexOf(path);
  if (at >= 0) return { list: tabs.list, active: at };
  if (shown !== null && tabs.list[tabs.active] === shown) {
    return { list: tabs.list.map((p, index) => (index === tabs.active ? path : p)), active: tabs.active };
  }
  return newTab(tabs, path);
}

/** A tab of its own for `path`, right of the active one; the page that has one is switched to. */
export function newTab(tabs, path) {
  const at = tabs.list.indexOf(path);
  if (at >= 0) return { list: tabs.list, active: at };
  const where = tabs.list.length === 0 ? 0 : tabs.active + 1;
  return trim({ list: [...tabs.list.slice(0, where), path, ...tabs.list.slice(where)], active: where });
}

/** Closes the tab of `path`. When it was the active one, its right (or else left) neighbour is. */
export function closeTab(tabs, path) {
  return dropTabs(tabs, (p) => p === path);
}

/** Closes every tab whose page `gone(path)` says is no longer there. */
export function dropTabs(tabs, gone) {
  const kept = [];
  let before = 0;
  tabs.list.forEach((path, index) => {
    if (gone(path)) return;
    if (index < tabs.active) before++;
    kept.push(path);
  });
  return { list: kept, active: kept.length ? within(before, kept.length) : 0 };
}

/** After a page or folder was renamed or moved. */
export function remapTabs(tabs, fix) {
  return { list: tabs.list.map(fix), active: tabs.active };
}

/** The tab `step` places along from the active one, going round at the ends; null with none. */
export function tabAlong(tabs, step) {
  const { list, active } = tabs;
  return list.length ? list[(((active + step) % list.length) + list.length) % list.length] : null;
}

/** Tabs as read from the settings file: anything unexpected is left out. */
export function cleanTabs(saved) {
  const raw = Array.isArray(saved?.list) ? saved.list : [];
  const list = [...new Set(raw.filter((p) => typeof p === "string" && p && p.length <= MAX_PATH))].slice(0, MAX_TABS);
  const active = Number.isInteger(saved?.active) ? saved.active : 0;
  return { list, active: list.length ? within(active, list.length) : 0 };
}
