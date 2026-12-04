// The box for adding or changing one event (0.8.3). It sits beside the time that was chosen, or
// at the bottom of a narrow window. Its own date, time, link and colour controls are used instead
// of the system's, which differ per device and write dates and times in other ways than ScaleNote.

import { addMonths, cleanTime, DEFAULT_LENGTH, eventColour, lengthText, minutesOf, monthWeeks, parseDate, SNAP, timeAt, weekOf } from "./calendarrules.js";
import { baseName, button, iconButton, make, resolveLink, say } from "./caldom.js";
import { COLOUR_HEX, COLOURS } from "./foldericons.js";
import { isoDate } from "./daynotes.js";
import { icon } from "./icons.js";
import { strings } from "./strings.js";

// How many folders and pages are offered while typing a link.
const SUGGESTIONS = 7;
const NARROW = "(max-width: 700px)";
const GAP = 8;

const paint = (node, colour) => (colour ? node.style.setProperty("--event", COLOUR_HEX[colour]) : node.style.removeProperty("--event"));

// A line of the box: an icon on the left, its controls on the right.
function row(iconName, ...content) {
  const line = make("div", "ev-row");
  const mark = make("span", "ev-icon");
  if (iconName) mark.append(icon(iconName));
  const body = make("div", "ev-body");
  body.append(...content);
  line.append(mark, body);
  return line;
}

// A small month to pick a day from. `chosen()` gives the day to mark.
function miniMonth(chosen, pick) {
  const t = strings.calendar;
  const box = make("div", "ev-month");
  let shown = chosen();
  const draw = () => {
    const head = make("div", "ev-month-head");
    const turn = (by) => () => {
      shown = addMonths(shown, by);
      draw();
    };
    head.append(make("span", "", say(shown, { month: "long", year: "numeric" })), iconButton("arrowLeft", t.previousMonth, turn(-1)), iconButton("arrowRight", t.nextMonth, turn(1)));
    const grid = make("div", "ev-month-grid");
    for (const date of weekOf(shown)) grid.append(make("span", "ev-weekday", say(date, { weekday: "narrow" })));
    for (const date of monthWeeks(shown).flat()) {
      const day = button(String(Number(date.slice(8))), () => pick(date), "ev-day");
      day.dataset.date = date;
      day.setAttribute("aria-label", say(date, { day: "numeric", month: "long", year: "numeric" }));
      if (date.slice(0, 7) !== shown.slice(0, 7)) day.classList.add("is-outside");
      if (date === isoDate(new Date())) day.classList.add("is-today");
      if (date === chosen()) day.setAttribute("aria-pressed", "true");
      grid.append(day);
    }
    box.replaceChildren(head, grid);
  };
  draw();
  return box;
}

// A time that can be typed ("9:15") or picked from a list. `offers()` gives [{ time, note }].
function timeField(id, label, value, offers, changed) {
  const wrap = make("div", "ev-time");
  const input = make("input", "ev-field");
  input.id = id;
  input.type = "text";
  input.inputMode = "decimal";
  input.autocomplete = "off";
  input.maxLength = 8;
  input.value = value;
  input.placeholder = strings.calendar.timePlaceholder;
  input.setAttribute("aria-label", label);
  const list = make("ul", "ev-list");
  list.hidden = true;
  const close = () => {
    list.hidden = true;
  };
  const open = () => {
    list.replaceChildren(
      ...offers().map(({ time, note }) => {
        const item = make("li");
        const choose = button(time, () => {
          input.value = time;
          close();
          changed();
        });
        choose.tabIndex = -1;
        if (note) choose.append(make("span", "ev-note", note));
        if (time === input.value) choose.classList.add("is-chosen");
        // Pressing in the list must not take the focus away, which would close it first.
        choose.addEventListener("pointerdown", (e) => e.preventDefault());
        item.append(choose);
        return item;
      }),
    );
    list.hidden = false;
    const near = list.querySelector(".is-chosen") || [...list.querySelectorAll("button")].find((b) => b.textContent >= (input.value || "09:00"));
    if (near) list.scrollTop = near.offsetTop - list.clientHeight / 3;
  };
  input.addEventListener("focus", open);
  input.addEventListener("click", open);
  input.addEventListener("input", close);
  input.addEventListener("blur", () => {
    close();
    const clean = cleanTime(input.value);
    if (clean !== null) input.value = clean;
    changed();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !list.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  wrap.append(input, list);
  return { wrap, input };
}

// Places the box next to `anchor` (a rectangle on screen), inside the window.
function place(dialog, anchor) {
  const floating = anchor && !window.matchMedia(NARROW).matches;
  dialog.classList.toggle("is-floating", floating);
  dialog.style.left = "";
  dialog.style.top = "";
  if (!floating) return;
  const { width, height } = dialog.getBoundingClientRect();
  let left = anchor.right + GAP;
  if (left + width > window.innerWidth - GAP) left = anchor.left - width - GAP;
  if (left < GAP) left = (window.innerWidth - width) / 2;
  const top = Math.max(GAP, Math.min(anchor.top, window.innerHeight - height - GAP));
  dialog.style.left = `${Math.round(left)}px`;
  dialog.style.top = `${Math.round(top)}px`;
}

/**
 * Opens the box in `dialog`. `event` is null for a new one, which starts from `draft`
 * ({ date, start, end }). `anchor` is the rectangle it belongs to, or null.
 * `done(date)` redraws the calendar after saving or deleting. `leave()` closes the calendar.
 * `preview(fields)` shows the event on the calendar as it is being changed and gives back where
 * it is drawn (or null); `preview(null)` puts the calendar back when nothing was saved.
 */
export function openEventBox(dialog, api, { event, draft, anchor, done, leave, preview }) {
  const t = strings.calendar;
  const pages = api.pages();
  const folders = api.folders();
  const from = event?.path || "";
  const was = event || { title: "", folder: "", color: "", links: [], ...draft };
  let date = was.date;
  let folder = was.folder;
  let links = [...was.links];
  let color = was.color;
  let busy = false;
  let dirty = false;
  let saved = false;
  // Replaced below, once every control the preview reads from exists.
  let show = () => {};

  const title = make("input", "ev-title");
  title.id = "eventTitle";
  title.type = "text";
  title.maxLength = 100;
  title.value = was.title;
  title.placeholder = t.eventName;
  title.autocomplete = "off";
  title.setAttribute("aria-label", t.eventName);

  const wrong = make("p", "dialog-error");
  wrong.setAttribute("role", "alert");
  wrong.hidden = true;
  const complain = (text) => {
    wrong.textContent = text;
    wrong.hidden = false;
  };

  // ---- day ----
  const dateButton = button("", () => {
    month.hidden = !month.hidden;
    if (!month.hidden) month.replaceChildren(miniMonth(() => date, pickDay));
    dateButton.setAttribute("aria-expanded", String(!month.hidden));
  }, "ev-field ev-date");
  dateButton.id = "eventDate";
  const month = make("div");
  month.hidden = true;
  const showDate = () => {
    dateButton.textContent = say(date, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
    dateButton.dataset.date = date;
  };
  function pickDay(day) {
    date = day;
    dirty = true;
    month.hidden = true;
    dateButton.setAttribute("aria-expanded", "false");
    showDate();
    dateButton.focus();
    show();
  }
  dateButton.setAttribute("aria-expanded", "false");
  showDate();

  // ---- times ----
  const allDay = make("input");
  allDay.type = "checkbox";
  allDay.id = "eventAllDay";
  allDay.checked = !was.start;
  const quarters = (after) => {
    const out = [];
    for (let m = after; m < 24 * 60; m += SNAP) out.push(timeAt(m));
    return out;
  };
  let lastStart = was.start;
  const start = timeField("eventStart", t.start, was.start, () => quarters(0).map((time) => ({ time })), () => {
    // Moving the start keeps the length.
    const next = cleanTime(start.input.value);
    const stop = cleanTime(end.input.value);
    if (next && stop && lastStart && next !== lastStart) end.input.value = timeAt(minutesOf(next) + minutesOf(stop) - minutesOf(lastStart));
    if (next) lastStart = next;
    showLength();
    show();
  });
  const end = timeField("eventEnd", t.end, was.end, () => {
    const begin = cleanTime(start.input.value);
    return quarters(begin ? minutesOf(begin) + SNAP : 0).map((time) => ({ time, note: begin ? lengthText(begin, time, t.length) : "" }));
  }, () => {
    showLength();
    show();
  });
  const length = make("span", "ev-note");
  const showLength = () => {
    const a = cleanTime(start.input.value);
    const b = cleanTime(end.input.value);
    length.textContent = a && b && b > a ? lengthText(a, b, t.length) : "";
  };
  const times = make("div", "ev-times");
  times.append(start.wrap, make("span", "ev-note", "–"), end.wrap, length);
  const allDayLabel = make("label", "ev-check");
  allDayLabel.append(allDay, make("span", "", t.allDay));
  const showTimes = () => {
    times.hidden = allDay.checked;
  };
  allDay.addEventListener("change", () => {
    if (!allDay.checked && !start.input.value) {
      start.input.value = lastStart || "09:00";
      end.input.value = timeAt(minutesOf(start.input.value) + DEFAULT_LENGTH);
      lastStart = start.input.value;
      showLength();
    }
    showTimes();
    show();
  });
  showTimes();
  showLength();

  // ---- linked folder and pages ----
  const chips = make("ul", "ev-chips");
  const search = make("input", "ev-field");
  search.id = "eventLink";
  search.type = "text";
  search.autocomplete = "off";
  search.placeholder = t.linkPlaceholder;
  search.setAttribute("aria-label", t.linkPlaceholder);
  const found = make("ul", "ev-list ev-found");
  found.hidden = true;

  const linkedPaths = () => links.map((link) => resolveLink(pages, from, link)).filter(Boolean);
  const mark = (path, isFolder) => {
    const node = icon(isFolder ? "folder" : "note");
    const colour = api.colourOf(path);
    if (colour) node.style.color = COLOUR_HEX[colour];
    return node;
  };
  const chip = (name, node, remove) => {
    const item = make("li", "ev-chip");
    item.append(node, make("span", "", name), iconButton("close", t.removeLink.replace("{page}", name), remove));
    return item;
  };
  function drawChips() {
    const items = [];
    if (folder) {
      items.push(chip(folder, mark(folder, true), () => {
        folder = "";
        changedLinks();
      }));
    }
    for (const link of links) {
      const path = resolveLink(pages, from, link);
      items.push(chip(path ? baseName(path) : link, mark(path || "", false), () => {
        links = links.filter((other) => other !== link);
        changedLinks();
      }));
    }
    chips.replaceChildren(...items);
    chips.hidden = !items.length;
  }
  function changedLinks() {
    dirty = true;
    drawChips();
    drawColours();
    show();
  }

  // Folders first, then pages, whose name or path holds what was typed.
  function matches(text) {
    const wanted = text.toLowerCase();
    const all = [...folders.map((path) => ({ path, isFolder: true })), ...pages.map((path) => ({ path, isFolder: false }))];
    const hit = all.filter(({ path, isFolder }) => path.toLowerCase().includes(wanted) && !(isFolder ? path === folder : linkedPaths().includes(path)));
    const starts = (item) => (baseName(item.path).toLowerCase().startsWith(wanted) ? 0 : 1);
    return hit.sort((a, b) => starts(a) - starts(b)).slice(0, SUGGESTIONS);
  }
  function choose({ path, isFolder }) {
    if (isFolder) folder = path;
    else {
      const name = path.replace(/\.md$/i, "");
      if (!links.includes(name) && !/[[\]]/.test(name)) links.push(name);
    }
    search.value = "";
    found.hidden = true;
    wrong.hidden = true;
    changedLinks();
  }
  function offer() {
    const list = matches(search.value.trim());
    found.replaceChildren(
      ...list.map((item) => {
        const line = make("li");
        const pickIt = button("", () => choose(item));
        pickIt.append(mark(item.path, item.isFolder), make("span", "", baseName(item.path)));
        const dir = item.path.slice(0, Math.max(0, item.path.lastIndexOf("/")));
        if (dir) pickIt.append(make("span", "ev-note", dir));
        pickIt.addEventListener("pointerdown", (e) => e.preventDefault());
        line.append(pickIt);
        return line;
      }),
    );
    if (!list.length) found.append(make("li", "ev-none", t.noSuchPage));
    found.hidden = false;
  }
  search.addEventListener("focus", offer);
  search.addEventListener("input", offer);
  search.addEventListener("blur", () => {
    // Kept open while the keyboard moves into the list.
    setTimeout(() => {
      if (!found.contains(document.activeElement)) found.hidden = true;
    }, 0);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const [first] = search.value.trim() ? matches(search.value.trim()) : [];
      if (first) choose(first);
    } else if (e.key === "Escape" && !found.hidden) {
      e.preventDefault();
      e.stopPropagation();
      found.hidden = true;
    }
  });

  // ---- colour ----
  const swatches = make("div", "ev-swatches");
  swatches.setAttribute("role", "radiogroup");
  swatches.setAttribute("aria-label", t.colour);
  const colourNote = make("span", "ev-note");
  const dot = make("span", "ev-dot");
  function drawColours() {
    const automatic = eventColour({ color: "", folder }, linkedPaths(), api.colourOf);
    swatches.replaceChildren(
      ...["", ...COLOURS].map((name) => {
        const label = name ? strings.folderIcon.colours[name] : t.automatic;
        const swatch = button(name ? "" : t.automaticShort, () => {
          color = name;
          dirty = true;
          drawColours();
          show();
          swatches.querySelector("[aria-checked='true']")?.focus();
        }, "ev-swatch");
        swatch.dataset.colour = name || "auto";
        swatch.setAttribute("role", "radio");
        swatch.setAttribute("aria-checked", String(name === color));
        swatch.setAttribute("aria-label", label);
        swatch.title = label;
        paint(swatch, name || automatic);
        return swatch;
      }),
    );
    colourNote.textContent = color ? strings.folderIcon.colours[color] : automatic ? t.automaticFrom : t.automatic;
    paint(dot, color || automatic);
  }
  drawChips();
  drawColours();

  // ---- saving ----
  const run = async (work, after) => {
    if (busy) return;
    busy = true;
    try {
      await work();
      saved = true;
      dialog.close();
      await done(after);
    } catch (error) {
      complain(api.failed(error));
    } finally {
      busy = false;
    }
  };

  const form = make("form", "ev-form");
  form.noValidate = true;
  form.addEventListener("submit", (submitted) => {
    submitted.preventDefault();
    const begin = allDay.checked ? "" : cleanTime(start.input.value);
    const stop = allDay.checked ? "" : cleanTime(end.input.value);
    if (!parseDate(date)) return complain(t.badDate);
    if (begin === null || stop === null) return complain(t.badTime);
    if (stop && !begin) return complain(t.endNeedsStart);
    if (stop && stop < begin) return complain(t.endBeforeStart);
    run(() => api.save(event, title.value.trim(), { date, start: begin, end: stop, folder, color, links }), date);
  });
  form.addEventListener("input", (e) => {
    if (e.target !== search) dirty = true;
  });

  const head = make("div", "ev-head");
  head.append(make("h2", "", event ? t.editEvent : t.newEvent), iconButton("close", t.cancel, () => dialog.close()));
  const colourHead = make("div", "ev-colour-head");
  colourHead.append(make("span", "", t.colour), colourNote);

  const actions = make("div", "ev-actions");
  if (event) {
    actions.append(
      iconButton("trash", t.delete, () => run(() => api.remove(event))),
      button(t.openPage, () => {
        dialog.close();
        leave();
        api.openPage(event.path);
      }),
    );
  }
  const ok = make("button", "primary", t.save);
  ok.type = "submit";
  actions.append(ok);

  const linkBox = make("div", "ev-linkbox");
  linkBox.append(search, found);
  form.append(
    head,
    title,
    row("clock", dateButton, month, times, allDayLabel),
    row("folder", chips, linkBox),
    row("", colourHead, swatches),
    wrong,
    actions,
  );
  form.querySelectorAll(".ev-icon")[2].append(dot);
  dialog.replaceChildren(form);
  // A press outside closes the box, but never throws away something that was changed.
  dialog.onpointerdown = (e) => {
    if (e.target === dialog && !dirty) dialog.close();
  };
  dialog.showModal();
  place(dialog, anchor);
  // The box grows when the month or a list opens: move it so it stays inside the window.
  const grown = new ResizeObserver(() => place(dialog, anchor));
  grown.observe(form);
  dialog.addEventListener(
    "close",
    () => {
      grown.disconnect();
      if (!saved) preview(null);
    },
    { once: true },
  );

  // ---- showing the changes on the calendar before they are saved ----
  const shown = { start: was.start, end: was.end };
  // A time half typed ("1" on the way to "14:00") must not move the event about.
  const timeNow = (key, input) => {
    const clean = cleanTime(input.value);
    if (clean !== null && (document.activeElement !== input || /^\d{1,2}[:.]\d{2}$/.test(input.value.trim()))) shown[key] = clean;
    return shown[key];
  };
  show = () => {
    const begin = allDay.checked ? "" : timeNow("start", start.input);
    const stop = begin ? timeNow("end", end.input) : "";
    const at = preview({ title: title.value.trim() || t.newEvent, date, start: begin, end: stop, folder, color, links: [...links] });
    if (!at || !dialog.classList.contains("is-floating")) return;
    // If the box now lies over the event, it moves beside it.
    const box = dialog.getBoundingClientRect();
    if (at.left < box.right && at.right > box.left && at.top < box.bottom && at.bottom > box.top) {
      anchor = at;
      place(dialog, anchor);
    }
  };
  title.addEventListener("input", show);
  start.input.addEventListener("input", show);
  end.input.addEventListener("input", show);
  // A new event is on the calendar from the start.
  if (!event) {
    show();
    title.focus();
  }
}
