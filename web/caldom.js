// Small helpers shared by the calendar page and the event box.

import { createResolver } from "./wikilinkrules.js";
import { parseDate } from "./calendarrules.js";
import { icon } from "./icons.js";
import { strings } from "./strings.js";

export function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text, onClick, className) {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

export function iconButton(name, label, onClick) {
  const node = button("", onClick, "icon-button");
  node.append(icon(name));
  node.setAttribute("aria-label", label);
  node.title = label;
  return node;
}

export const say = (date, options) => parseDate(date).toLocaleDateString(strings.calendar.locale, options);
export const baseName = (path) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

// The page a link line points at, or null.
export function resolveLink(pages, from, link) {
  const page = link.split(/[|#]/)[0].trim();
  return page ? createResolver(pages).resolve(page, from) : null;
}
