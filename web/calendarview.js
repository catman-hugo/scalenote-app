// The calendar page and the event editor (0.8.3). Loaded only when the calendar is opened.

import { addDays, addMonths, cleanTime, monthWeeks, parseDate, weekOf } from "./calendarrules.js";
import { isoDate } from "./daynotes.js";
import { createResolver } from "./wikilinkrules.js";
import { icon } from "./icons.js";
import { strings } from "./strings.js";

// How many event titles a day of the month view shows before "+2".
const PER_DAY = 2;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, onClick, className) {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function iconButton(name, label, onClick) {
  const node = button("", onClick, "icon-button");
  node.append(icon(name));
  node.setAttribute("aria-label", label);
  node.title = label;
  return node;
}

const say = (date, options) => parseDate(date).toLocaleDateString(strings.calendar.locale, options);
const longDay = (date) => say(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeText = (event) => (event.start ? (event.end ? `${event.start}–${event.end}` : event.start) : strings.calendar.allDay);

// The page a link line points at, or null.
function resolveLink(pages, from, link) {
  const page = link.split(/[|#]/)[0].trim();
  return page ? createResolver(pages).resolve(page, from) : null;
}

/**
 * Opens the calendar page in `dialog` (it fills the window; a dialog so Escape and the phone's back
 * gesture leave it); `editor` is the dialog for one event. `api`:
 * load() -> { events, truncated }, pages() and folders() -> paths, save(event, title, fields),
 * remove(event), openPage(path), openFolder(path), openDaily(date), failed(error) -> sentence.
 * `state` remembers the view and the chosen day while the app runs.
 */
export async function openCalendar(dialog, editor, api, state) {
  const t = strings.calendar;
  const today = isoDate(new Date());
  state.day ||= today;
  state.view ||= "month";
  let events = [];
  let truncated = false;
  let problem = "";

  async function reload() {
    try {
      ({ events, truncated } = await api.load());
      problem = "";
    } catch (error) {
      problem = api.failed(error);
    }
    draw();
  }

  const leave = (go) => {
    dialog.close();
    go();
  };

  function move(step) {
    state.day = state.view === "month" ? addMonths(state.day, step) : addDays(state.day, step * 7);
    draw();
  }

  function pick(date) {
    state.day = date;
    draw();
    dialog.querySelector(`[data-date="${date}"]`)?.focus();
  }

  function dayCell(date, onDay) {
    const cell = button("", () => pick(date), "cal-day");
    cell.dataset.date = date;
    if (date === today) cell.classList.add("is-today");
    if (date === state.day) cell.classList.add("is-chosen");
    if (state.view === "month" && date.slice(0, 7) !== state.day.slice(0, 7)) cell.classList.add("is-outside");
    cell.setAttribute("aria-pressed", String(date === state.day));
    cell.setAttribute("aria-label", `${longDay(date)}${onDay.length ? `, ${onDay.map((e) => e.title).join(", ")}` : ""}`);
    const number = state.view === "month" ? String(Number(date.slice(8))) : say(date, { weekday: "short", day: "numeric" });
    cell.append(make("span", "cal-number", number));
    const shown = state.view === "month" ? onDay.slice(0, PER_DAY) : onDay;
    for (const event of shown) cell.append(make("span", "cal-chip", state.view === "week" && event.start ? `${event.start} ${event.title}` : event.title));
    if (onDay.length > shown.length) cell.append(make("span", "cal-more", `+${onDay.length - shown.length}`));
    return cell;
  }

  function grid(byDate) {
    const box = make("div", `cal-grid cal-${state.view}`);
    const weeks = state.view === "month" ? monthWeeks(state.day) : [weekOf(state.day)];
    if (state.view === "month") for (const date of weeks[0]) box.append(make("span", "cal-weekday", say(date, { weekday: "short" })));
    for (const date of weeks.flat()) box.append(dayCell(date, byDate.get(date) || []));
    return box;
  }

  function eventRow(event) {
    const row = make("li", "cal-event");
    const main = button("", () => edit(event), "cal-event-main");
    main.append(make("span", "cal-time", timeText(event)), make("span", "cal-title", event.title));
    row.append(main);
    const links = make("div", "cal-links");
    for (const link of event.links) {
      const path = resolveLink(api.pages(), event.path, link);
      if (path) links.append(button(path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, ""), () => leave(() => api.openPage(path)), "cal-link"));
    }
    if (event.folder && api.folders().includes(event.folder)) {
      const folder = button("", () => leave(() => api.openFolder(event.folder)), "cal-link");
      folder.append(icon("folder"), make("span", "", event.folder));
      links.append(folder);
    }
    if (links.childElementCount) row.append(links);
    return row;
  }

  function dayPanel(onDay) {
    const panel = make("section", "cal-panel");
    panel.append(make("h3", "", longDay(state.day)));
    if (onDay.length) {
      const list = make("ul", "cal-events");
      for (const event of onDay) list.append(eventRow(event));
      panel.append(list);
    } else panel.append(make("p", "hint", t.noEvents));
    const actions = make("div", "cal-day-actions");
    actions.append(
      button(t.addEvent, () => edit(null), "primary"),
      button(t.dailyNote, () => leave(() => api.openDaily(state.day))),
    );
    panel.append(actions);
    return panel;
  }

  function draw() {
    const byDate = new Map();
    for (const event of events) byDate.set(event.date, [...(byDate.get(event.date) || []), event]);
    const week = weekOf(state.day);
    const heading = state.view === "month" ? say(state.day, { month: "long", year: "numeric" }) : `${say(week[0], { day: "numeric", month: "short" })} – ${say(week[6], { day: "numeric", month: "short", year: "numeric" })}`;
    const bar = make("div", "cal-bar");
    const switcher = make("div", "mode-switch");
    for (const view of ["month", "week"]) {
      const option = button(t[view], () => {
        state.view = view;
        draw();
      }, "mode-option");
      option.setAttribute("aria-checked", String(state.view === view));
      option.setAttribute("role", "radio");
      switcher.append(option);
    }
    switcher.setAttribute("role", "radiogroup");
    switcher.setAttribute("aria-label", t.view);
    bar.append(
      iconButton("arrowLeft", state.view === "month" ? t.previousMonth : t.previousWeek, () => move(-1)),
      iconButton("arrowRight", state.view === "month" ? t.nextMonth : t.nextWeek, () => move(1)),
      button(t.today, () => pick(today)),
      switcher,
    );
    const back = button("", () => dialog.close(), "cal-back");
    back.append(icon("arrowLeft"), make("span", "", t.back));
    const head = make("div", "cal-head");
    head.append(back, make("h2", "", heading));
    const parts = [head, bar];
    if (problem) parts.push(Object.assign(make("p", "tags-error", problem), { role: "alert" }));
    if (truncated) parts.push(make("p", "hint", t.truncated));
    const body = make("div", "cal-body");
    body.append(grid(byDate), dayPanel(byDate.get(state.day) || []));
    parts.push(body);
    // Redrawing must not throw the keyboard back to the top of the box.
    const focused = dialog.contains(document.activeElement) ? document.activeElement.getAttribute("aria-label") || document.activeElement.textContent : null;
    dialog.replaceChildren(...parts);
    if (focused) [...dialog.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.textContent) === focused)?.focus();
  }

  function edit(event) {
    openEventEditor(editor, api, event, state.day, async (date) => {
      if (date) state.day = date;
      await reload();
    });
  }

  draw();
  dialog.showModal();
  await reload();
}

function field(labelText, control) {
  const label = make("label", "dialog-field");
  label.append(make("span", "", labelText), control);
  return label;
}

function input(type, value, placeholder) {
  const node = make("input");
  node.type = type;
  node.value = value;
  if (placeholder) node.placeholder = placeholder;
  return node;
}

// The box for one event; `event` is null for a new one on `day`. `done(date)` redraws the calendar.
function openEventEditor(dialog, api, event, day, done) {
  const t = strings.calendar;
  const pages = api.pages();
  let links = event ? [...event.links] : [];
  let busy = false;

  const title = input("text", event ? event.title : "", t.eventName);
  title.maxLength = 100;
  const date = input("date", event ? event.date : day, t.datePlaceholder);
  const start = input("time", event ? event.start : "", t.timePlaceholder);
  const end = input("time", event ? event.end : "", t.timePlaceholder);
  title.id = "eventTitle";
  date.id = "eventDate";
  start.id = "eventStart";
  end.id = "eventEnd";
  const folder = make("select");
  folder.id = "eventFolder";
  const names = ["", ...api.folders()];
  // A folder that was renamed elsewhere stays chosen until the person changes it.
  if (event?.folder && !names.includes(event.folder)) names.push(event.folder);
  for (const name of names) {
    const option = make("option", "", name || t.noFolder);
    option.value = name;
    folder.append(option);
  }
  folder.value = event?.folder || "";

  const linked = make("ul", "cal-linked");
  const drawLinks = () => {
    linked.replaceChildren(
      ...links.map((link) => {
        const row = make("li");
        row.append(
          make("span", "", link),
          iconButton("close", t.removeLink.replace("{page}", link), () => {
            links = links.filter((other) => other !== link);
            drawLinks();
          }),
        );
        return row;
      }),
    );
  };
  const add = input("text", "", t.linkPlaceholder);
  add.id = "eventLink";
  add.setAttribute("list", "eventPages");
  const choices = make("datalist");
  choices.id = "eventPages";
  for (const path of pages.slice(0, 2000)) choices.append(Object.assign(make("option"), { value: path.replace(/\.md$/i, "") }));
  const wrong = make("p", "dialog-error");
  wrong.setAttribute("role", "alert");
  wrong.hidden = true;
  const complain = (text) => {
    wrong.textContent = text;
    wrong.hidden = false;
  };
  const addLink = () => {
    const typed = add.value.trim();
    if (!typed) return true;
    const path = resolveLink(pages, event?.path || "", typed);
    if (!path) {
      complain(t.noSuchPage);
      return false;
    }
    const name = path.replace(/\.md$/i, "");
    if (!links.includes(name) && !/[[\]]/.test(name)) links.push(name);
    add.value = "";
    wrong.hidden = true;
    drawLinks();
    return true;
  };
  const addRow = make("div", "cal-add-link");
  addRow.append(add, button(t.link, addLink));

  const run = async (work, after) => {
    if (busy) return;
    busy = true;
    try {
      await work();
      dialog.close();
      await done(after);
    } catch (error) {
      complain(api.failed(error));
    } finally {
      busy = false;
    }
  };

  const form = make("form");
  form.noValidate = true;
  form.addEventListener("submit", (submitted) => {
    submitted.preventDefault();
    if (!addLink()) return;
    const when = date.value.trim();
    const from = cleanTime(start.value);
    const to = cleanTime(end.value);
    if (!parseDate(when)) return complain(t.badDate);
    if (from === null || to === null) return complain(t.badTime);
    if (to && !from) return complain(t.endNeedsStart);
    if (to && to < from) return complain(t.endBeforeStart);
    run(() => api.save(event, title.value.trim(), { date: when, start: from, end: to, folder: folder.value, links }), when);
  });

  const times = make("div", "cal-times");
  times.append(field(t.start, start), field(t.end, end));
  const actions = make("div", "dialog-actions");
  if (event) {
    actions.append(
      button(t.openPage, () => {
        dialog.close();
        dialog.dispatchEvent(new Event("leave-calendar"));
        api.openPage(event.path);
      }),
      button(t.delete, () => run(() => api.remove(event))),
    );
  }
  const ok = make("button", "primary", t.save);
  ok.type = "submit";
  actions.append(button(t.cancel, () => dialog.close()), ok);
  form.append(
    make("h2", "", event ? t.editEvent : t.newEvent),
    field(t.eventName, title),
    field(t.date, date),
    times,
    make("p", "hint", t.timeHint),
    field(t.folder, folder),
    field(t.linkedPages, addRow),
    choices,
    linked,
    wrong,
    actions,
  );
  drawLinks();
  dialog.replaceChildren(form);
  dialog.showModal();
  if (!event) title.focus();
}
