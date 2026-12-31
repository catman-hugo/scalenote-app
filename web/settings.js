// The settings window: the list of tabs in groups, a search box, and the tab that is open. What is on a
// tab comes from settingstabs.js; the parts it is made of are in settingparts.js. Changes are applied as
// they are made. Nothing here is typed text: every label comes from strings.js.

import { addLayer } from "./backlayers.js";
import { icon } from "./icons.js";
import { make } from "./settingparts.js";
import { strings } from "./strings.js";

// The tab that was open last, kept while the app runs so the window opens where it was left.
let lastTab = "look";
// A tab asked for from outside (Ctrl / opens Shortcuts): it opens as its own page, also on a phone.
let askedTab = null;
export function openSettingsAt(id) {
  askedTab = id;
}

// The window that is open, for the tabs that open a screen of their own or switch a tab on or off.
let open = null;

/** Opens a screen inside the open tab: { title, lead, content, onLeave }. Back returns to the tab. */
export function openSettingsPage(page) {
  open?.enter(page);
}

/** Goes back from a screen inside a tab. */
export function leaveSettingsPage() {
  open?.leave();
}

/** Goes to another tab, as pressing it does. */
export function goToSettingsTab(id) {
  open?.go(id);
}

/** Looks again at which tabs there are, after a feature was switched on or off. */
export function refreshSettingsTabs() {
  open?.refresh();
}

/**
 * Fills the dialog and opens it. `groups` is a list of { name, tabs }, a tab being
 * { id, icon, title, lead, when, sections }: `when()` says whether the tab is there, and `sections()`
 * makes what is on it. A tab that is not there is not made at all, so a feature that is off leaves
 * nothing behind.
 */
export function openSettings(dialog, groups) {
  const s = strings.settings;
  const all = groups.flatMap((group) => group.tabs);
  const there = (tab) => !tab.when || tab.when();

  dialog.replaceChildren();
  dialog.classList.add("settings-dialog");
  const layout = make("div", "settings-layout");
  const nav = make("div", "settings-tabs");
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-orientation", "vertical");
  nav.setAttribute("aria-label", s.title);
  const main = make("div", "settings-main");
  const heading = make("h2");
  const lead = make("p", "settings-lead");
  const up = make("button", "settings-up");
  up.type = "button";
  up.hidden = true;
  up.addEventListener("click", () => leave());
  const top = make("div", "settings-top");
  top.append(up, heading, lead);
  const scroll = make("div", "settings-scroll");
  const column = make("div", "settings-column");
  scroll.append(column);
  main.append(scroll);
  const inner = make("div", "settings-inner");
  inner.hidden = true;

  // On a phone the tabs are a full-screen list and a tab opens as its own page with a Back button.
  // style.css reads data-view; on a wide screen the attribute has no effect. An open tab, and a screen
  // inside it, is a layer of its own (backlayers.js), so the back gesture goes one step back instead of
  // closing Settings.
  let leaveGroup = null;
  let leaveInner = null;
  let innerPage = null;
  const phone = window.matchMedia("(max-width: 640px)");
  const setView = (view) => {
    layout.dataset.view = view;
    if (view === "page" && !leaveGroup && phone.matches) {
      leaveGroup = addLayer(() => {
        leaveGroup = null;
        layout.dataset.view = "list";
      });
    } else if (view === "list" && leaveGroup) {
      leaveGroup();
      leaveGroup = null;
    }
  };

  const buttons = new Map();
  const panels = new Map();
  const titleOf = (id) => all.find((tab) => tab.id === id);

  function show(id) {
    if (innerPage) closeInner();
    lastTab = id;
    for (const [tabId, button] of buttons) {
      const on = tabId === id;
      button.setAttribute("aria-selected", String(on));
      button.tabIndex = on ? 0 : -1;
      panels.get(tabId).hidden = !on;
    }
    heading.textContent = titleOf(id).title;
    lead.textContent = titleOf(id).lead || "";
    lead.hidden = !lead.textContent;
    scroll.scrollTop = 0;
  }

  // ---------- a screen inside a tab ----------

  let keptScroll = 0;
  function enter(page) {
    if (innerPage) closeInner();
    else keptScroll = scroll.scrollTop;
    // Found by searching: the search makes way for the screen.
    if (search.value) {
      search.value = "";
      filter();
    }
    innerPage = page;
    setView("page");
    for (const panel of panels.values()) panel.hidden = true;
    inner.replaceChildren(...page.content);
    inner.hidden = false;
    up.hidden = false;
    up.textContent = s.backTo.replace("{tab}", titleOf(lastTab).title);
    heading.textContent = page.title;
    lead.textContent = page.lead || "";
    lead.hidden = !lead.textContent;
    scroll.scrollTop = 0;
    up.focus();
    if (phone.matches) {
      leaveInner = addLayer(() => {
        leaveInner = null;
        leave();
      });
    }
  }

  function closeInner() {
    const page = innerPage;
    innerPage = null;
    leaveInner?.();
    leaveInner = null;
    inner.hidden = true;
    inner.replaceChildren();
    up.hidden = true;
    page?.onLeave?.();
  }

  function leave() {
    if (!innerPage) return;
    const at = keptScroll;
    show(lastTab);
    scroll.scrollTop = at;
    if (!phone.matches) buttons.get(lastTab)?.focus();
  }

  // ---------- the list of tabs ----------

  // Makes the buttons and panels that should be there and are not, and takes away the others.
  function refresh() {
    for (const tab of all) {
      if (there(tab) === panels.has(tab.id)) continue;
      if (panels.has(tab.id)) {
        panels.get(tab.id).remove();
        panels.delete(tab.id);
        continue;
      }
      const panel = make("div", "settings-body");
      panel.id = `settingsPanel-${tab.id}`;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", `settingsTab-${tab.id}`);
      panel.hidden = true;
      panel.append(...tab.sections());
      // In the order of the list, also when a feature is switched on later: search results follow it.
      const after = all.slice(all.indexOf(tab) + 1).find((other) => panels.has(other.id));
      column.insertBefore(panel, after ? panels.get(after.id) : inner);
      panels.set(tab.id, panel);
    }
    buttons.clear();
    nav.replaceChildren();
    for (const group of groups) {
      const tabs = group.tabs.filter((tab) => panels.has(tab.id));
      if (!tabs.length) continue;
      const box = make("div", "settings-group");
      box.setAttribute("role", "presentation");
      const name = make("p", "settings-group-name", group.name);
      name.setAttribute("role", "presentation");
      box.append(name);
      for (const tab of tabs) {
        const button = make("button", "settings-tab");
        button.append(icon(tab.icon), make("span", "", tab.title), icon("chevronRight"));
        button.type = "button";
        button.id = `settingsTab-${tab.id}`;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-controls", `settingsPanel-${tab.id}`);
        button.setAttribute("aria-selected", String(tab.id === lastTab));
        button.tabIndex = tab.id === lastTab ? 0 : -1;
        button.addEventListener("click", () => go(tab.id));
        buttons.set(tab.id, button);
        box.append(button);
      }
      nav.append(box);
    }
  }

  function go(id) {
    if (!panels.has(id)) return;
    if (search.value) {
      search.value = "";
      filter();
    }
    show(id);
    setView("page");
  }

  // Up and down move between the tabs, like the tab lists of other apps.
  nav.addEventListener("keydown", (event) => {
    const ids = [...buttons.keys()];
    const at = ids.indexOf(lastTab);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = ids[(at + step + ids.length) % ids.length];
    show(next);
    buttons.get(next).focus();
  });

  // ---------- searching ----------

  // While the box holds text, every tab shows only its rows that hold the words. A row keeps extra words
  // in data-words: the names of what is on the screen it opens.
  const search = make("input", "settings-search");
  search.type = "search";
  search.id = "settingsSearch";
  search.autocomplete = "off";
  search.maxLength = 60;
  search.placeholder = s.searchPlaceholder;
  search.setAttribute("aria-label", s.search);
  const nothing = make("p", "setting-hint settings-nomatch", s.searchNone);
  nothing.hidden = true;
  const filter = () => {
    const wanted = search.value.trim().toLowerCase();
    layout.classList.toggle("is-searching", wanted !== "");
    if (wanted) setView("page");
    if (innerPage) closeInner();
    if (!wanted) {
      for (const node of column.querySelectorAll(".search-miss")) node.classList.remove("search-miss");
      for (const fold of column.querySelectorAll("details[data-was]")) {
        fold.open = fold.dataset.was === "open";
        delete fold.dataset.was;
      }
      nothing.hidden = true;
      show(lastTab);
      return;
    }
    const has = (node) => `${node.textContent} ${node.dataset.words || ""}`.toLowerCase().includes(wanted);
    let found = 0;
    for (const [id, panel] of panels) {
      let here = 0;
      for (const box of panel.querySelectorAll(".setting-section")) {
        const named = box.querySelector(".setting-head h3")?.textContent.toLowerCase().includes(wanted) === true;
        let hits = 0;
        for (const line of box.querySelector(".setting-block")?.children || []) {
          const hit = named || has(line);
          line.classList.toggle("search-miss", !hit);
          if (hit) hits += 1;
        }
        box.classList.toggle("search-miss", hits === 0);
        if (box.tagName === "DETAILS") {
          box.dataset.was ??= box.open ? "open" : "closed";
          box.open = hits > 0;
        }
        here += hits;
      }
      panel.hidden = here === 0;
      panel.dataset.title = titleOf(id).title;
      found += here;
    }
    for (const button of buttons.values()) button.setAttribute("aria-selected", "false");
    heading.textContent = s.searchResults;
    lead.hidden = true;
    nothing.hidden = found > 0;
  };
  search.addEventListener("input", filter);
  search.addEventListener("keydown", (event) => {
    // Escape empties the box first; only an empty box lets Escape close the window.
    if (event.key === "Escape" && search.value) {
      event.preventDefault();
      event.stopPropagation();
      search.value = "";
      filter();
    }
  });

  // ---------- the window ----------

  // On a computer a small cross at the top right closes the window. On a phone Close is at the bottom
  // right with Back just left of it, where the thumb is.
  const shut = () => dialog.close();
  const close = make("button", "settings-close");
  close.type = "button";
  close.setAttribute("aria-label", s.close);
  close.title = s.close;
  close.append(icon("close"), make("span", "", s.close));
  close.addEventListener("click", shut);
  const back = make("button", "settings-back", s.back);
  back.type = "button";
  back.addEventListener("click", () => (innerPage ? leave() : setView("list")));
  const footer = make("div", "settings-footer");
  footer.append(back, close);

  column.append(top, nothing, inner);
  refresh();
  const asked = askedTab;
  askedTab = null;
  if (asked && panels.has(asked)) lastTab = asked;
  if (!panels.has(lastTab)) lastTab = "look";
  layout.dataset.view = asked ? "page" : "list";
  // The search box sits above the list of tabs. It stays outside the tab list itself, which may only
  // hold tabs.
  const side = make("div", "settings-side");
  const name = make("p", "settings-name", s.title);
  side.append(name, search, nav);
  layout.append(side, main, footer);
  dialog.append(layout);
  show(lastTab);
  // Opening focuses the first thing that can take it. That must not be the search box, which would
  // raise the keyboard on a phone.
  buttons.get(lastTab).autofocus = true;
  open = { enter, leave, go, refresh };
  dialog.addEventListener("close", () => {
    if (innerPage) closeInner();
  }, { once: true });
  if (!dialog.open) dialog.showModal();
}
