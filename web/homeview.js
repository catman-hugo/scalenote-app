// Draws the home screen: the widgets the person switched on. It only draws what it is given and
// calls back to open something. Every sentence comes from strings.js.

import { WIDGETS } from "./homerules.js";
import { clock } from "./regionalnow.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function widget(id, title) {
  const section = make("section", "home-widget");
  section.dataset.widget = id;
  section.append(make("h2", "home-title", title));
  return section;
}

function pageList(items, open, emptyText) {
  if (!items.length) return make("p", "home-empty", emptyText);
  const list = make("ul", "home-list");
  for (const item of items) {
    const row = make("li");
    const button = make("button", "home-link", item.title);
    button.type = "button";
    button.addEventListener("click", () => open(item.path));
    row.append(button);
    list.append(row);
  }
  return list;
}

/**
 * `data`: { widgets, strip: [{ iso, day, today }], events (null when the calendar is off), recent, favourites
 * (each [{ path, title }]), dailyOn }. `actions`: { openPage(path), openDay(iso) }.
 */
export function drawHome(container, data, actions) {
  const s = strings.home;
  container.replaceChildren();
  for (const id of WIDGETS) {
    if (!data.widgets[id]) continue;
    if (id === "week") {
      const box = widget(id, s.week);
      const strip = make("div", "home-week");
      for (const [index, day] of data.strip.entries()) {
        const cell = make(data.dailyOn ? "button" : "div", "home-day");
        if (data.dailyOn) {
          cell.type = "button";
          cell.addEventListener("click", () => actions.openDay(day.iso));
        }
        if (day.today) cell.setAttribute("aria-current", "date");
        cell.append(make("span", "home-weekday", s.weekdays[(new Date(`${day.iso}T12:00:00`).getDay() + 6) % 7]), make("span", "home-date", String(day.day)));
        cell.dataset.date = day.iso;
        strip.append(cell);
      }
      box.append(strip);
      container.append(box);
    } else if (id === "today") {
      const box = widget(id, s.today);
      if (data.events === null) box.append(make("p", "home-empty", s.calendarOff));
      else if (!data.events.length) box.append(make("p", "home-empty", s.noEvents));
      else {
        const list = make("ul", "home-list");
        for (const event of data.events) {
          const row = make("li", "home-event");
          row.append(make("span", "home-time", event.start ? clock(event.start) : s.allDay), make("span", "", event.title));
          list.append(row);
        }
        box.append(list);
      }
      container.append(box);
    } else if (id === "recent") {
      const box = widget(id, s.recent);
      box.append(pageList(data.recent, actions.openPage, s.noRecent));
      container.append(box);
    } else if (id === "favourites") {
      const box = widget(id, s.favourites);
      box.append(pageList(data.favourites, actions.openPage, s.noFavourites));
      container.append(box);
    }
  }
}
