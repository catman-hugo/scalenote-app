// Small helpers shared by the calendar page and the event box.

import { createResolver } from "./wikilinkrules.js";
import { parseDate } from "./calendarrules.js";
import { dateNumbers } from "./regionalnow.js";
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

// A whole date follows the date format setting; a month name, a weekday or a day number stay as written.
export function say(date, options) {
  const numbers = options && options.day && options.month && options.year ? dateNumbers(date) : null;
  if (!numbers) return parseDate(date).toLocaleDateString(strings.calendar.locale, options);
  if (!options.weekday) return numbers;
  return `${parseDate(date).toLocaleDateString(strings.calendar.locale, { weekday: options.weekday })} ${numbers}`;
}
export const baseName = (path) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

// The page a link line points at, or null.
export function resolveLink(pages, from, link) {
  const page = link.split(/[|#]/)[0].trim();
  return page ? createResolver(pages).resolve(page, from) : null;
}
