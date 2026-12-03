// The row of tabs above a page. It shows from two tabs on; with one page there is nothing to
// switch between, so the screen looks as it did before tabs.

import { icon } from "./icons.js";
import { strings } from "./strings.js";

/**
 * Draws the tabs into `bar`. `view` is `{ list, current, title(path), open(path), close(path) }`.
 */
export function drawTabs(bar, { list, current, title, open, close }) {
  bar.hidden = list.length < 2;
  // The keyboard focus stays on the same tab over a redraw.
  const focused = bar.contains(document.activeElement) ? document.activeElement.closest(".tab")?.dataset.path : null;
  bar.replaceChildren();
  if (bar.hidden) return;
  for (const path of list) {
    const name = title(path);
    const tab = document.createElement("div");
    tab.className = "tab";
    tab.dataset.path = path;
    const choose = document.createElement("button");
    choose.type = "button";
    choose.className = "tab-name";
    choose.textContent = name;
    choose.title = path.replace(/\.md$/i, "");
    if (path === current) {
      tab.classList.add("current");
      choose.setAttribute("aria-current", "page");
    }
    choose.addEventListener("click", () => open(path));
    const shut = document.createElement("button");
    shut.type = "button";
    shut.className = "tab-close";
    shut.append(icon("close"));
    shut.setAttribute("aria-label", strings.tabs.close.replace("{name}", () => name));
    shut.title = strings.tabs.closeTitle;
    shut.addEventListener("click", () => close(path));
    // The middle mouse button closes a tab, as in a browser.
    tab.addEventListener("mousedown", (event) => {
      if (event.button === 1) event.preventDefault();
    });
    tab.addEventListener("auxclick", (event) => {
      if (event.button === 1) close(path);
    });
    tab.append(choose, shut);
    bar.append(tab);
    if (path === focused) choose.focus();
    if (path === current) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
