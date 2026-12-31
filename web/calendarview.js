// The calendar page (0.8.3). Loaded only when the calendar is opened. A month view, and a week
// view (or 1 to 9 days, 1.0.11) with the hours of the day: drag over them to make an event of that length. In a narrow
// window the week is a list of days instead.

import { addDays, addMonths, applyChange, DEFAULT_LENGTH, draggedTimes, eventColour, layoutDay, minutesOf, monthWeeks, movedTimes, occurrences, resizedEnd, SNAP, timeAt, weekOf } from "./calendarrules.js";
import { baseName, button, iconButton, make, resolveLink, say } from "./caldom.js";
import { openEventBox } from "./eventbox.js";
import { openSubscribedEvent, openSubscriptions } from "./subsbox.js";
import { COLOUR_HEX } from "./foldericons.js";
import { isoDate } from "./daynotes.js";
import { icon } from "./icons.js";
import { onSwipe } from "./swipe.js";
import { strings } from "./strings.js";
import { clock as clockOf, regionalNow } from "./regionalnow.js";
import { isoWeekNumber } from "./regionalrules.js";

// How many event titles a day of the month view shows before "+2" until the cells have been
// measured: after that it is as many as the cell has room for (`monthCapacity`).
const PER_DAY = 2;
const MOST_PER_DAY = 8;
// The height of one hour on the week grid, in pixels (the style sheet uses the same number).
const HOUR = 48;
// The week grid opens scrolled to 07:00, a little above it so that its label is whole.
const FIRST_SCROLL = 7 * HOUR - 12;
// Below this width of the page (not of the window: the sidebar takes its share) the month shows
// marks instead of titles and the week is a list. style.css uses the same number.
const NARROW = 560;

const longDay = (date) => say(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeText = (event) => (event.start ? (event.end ? `${clockOf(event.start)}–${clockOf(event.end)}` : clockOf(event.start)) : strings.calendar.allDay);

/**
 * Shows the calendar in `page`, the part of the window where a note is shown, and returns
 * `{ reload(), close() }`; `editor` is the dialog for one event. `api`:
 * load() -> { events, truncated, calendars }, saveCalendars(list), pages() and folders() -> paths, colourOf(path) -> name or "",
 * save(event, title, fields, only), remove(event, only) (`only` as in applyChange), openPage(path), openFolder(path),
 * openDaily(date) or null when daily notes are off, failed(error) -> sentence.
 * Calendars from the internet (0.8.5): subs() -> list, subAdd(name, colour, address), subRefresh(id),
 * subRemove(id), refreshStale() -> whether any was read again. Their events come in load() with
 * `readOnly: true`; they open in a box that cannot change them.
 * `state` remembers the view ("month", "week", or a number of days from `state.from`), the chosen day and the scroll position while the app runs.
 */
// Two entries are the same event on neighbouring days when name, calendar and source are the same
// (an event of several days is one event on each of its days).
const eventKey = (event) => `${event.calendar}|${event.uid || ""}|${event.title}`;

/**
 * The keys of the all-day events that run over more than one day among `days` (in order): they
 * are on a day and on the day before it. The month shows these as bars (0.8.9).
 */
// How long a finger rests on an event before it can be dragged, and how far it may slip meanwhile.
const HOLD_MS = 350;
const HOLD_SLIP = 8;

export function multiDayKeys(days, byDate) {
  const keys = new Set();
  let before = new Set();
  for (const date of days) {
    const today = new Set();
    for (const event of byDate.get(date) || []) {
      if (event.start) continue;
      const key = eventKey(event);
      today.add(key);
      if (before.has(key)) keys.add(key);
    }
    before = today;
  }
  return keys;
}

/**
 * The all-day events of a week, placed so an event on neighbouring days is one run in one lane.
 * Returns lanes: each a list of runs { from, to (day numbers 0-6), byDay: Map date -> event }.
 * Two events are the same run when they have the same name, calendar and source (an event of
 * several days is one event on each of its days).
 */
export function allDayLanes(days, byDate) {
  const runs = [];
  const open = new Map();
  days.forEach((date, index) => {
    const seen = new Set();
    for (const event of (byDate.get(date) || []).filter((item) => !item.start)) {
      const key = eventKey(event);
      if (seen.has(key)) {
        runs.push({ from: index, to: index, byDay: new Map([[date, event]]) });
        continue;
      }
      seen.add(key);
      const run = open.get(key);
      if (run && run.to === index - 1) {
        run.to = index;
        run.byDay.set(date, event);
      } else {
        const fresh = { from: index, to: index, byDay: new Map([[date, event]]) };
        runs.push(fresh);
        open.set(key, fresh);
      }
    }
  });
  const lanes = [];
  for (const run of [...runs].sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from))) {
    const lane = lanes.find((items) => items.every((item) => item.to < run.from || item.from > run.to));
    if (lane) lane.push(run);
    else lanes.push([run]);
  }
  return lanes;
}

export function openCalendar(page, editor, api, state) {
  const t = strings.calendar;
  const today = isoDate(new Date());
  state.day ||= today;
  state.view ||= "month";
  let closed = false;
  const isNarrow = () => {
    const style = getComputedStyle(page);
    return page.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) <= NARROW;
  };
  let narrow = false;
  let perDay = PER_DAY;
  let events = [];
  let truncated = false;
  let problem = "";
  let calendars = [];
  // The change being made in the box, shown as it would be saved: { event, fields, only }.
  let pending = null;
  // The entry of the pending change, marked on screen.
  let changing = null;

  // The events as they would be after the pending change.
  function afterChange() {
    changing = null;
    if (!pending) return events;
    const { event, fields, only } = pending;
    const { series, single } = applyChange(event, fields, only);
    const old = event?.series || event;
    const list = events.filter((item) => item !== old);
    const path = event?.path || "";
    if (series) {
      // Only this day: the series keeps its own title, and lacks that day.
      const kept = { ...old, ...series, path, title: single ? old.title : fields.title };
      if (!single) changing = kept;
      list.push(kept);
    }
    if (single) {
      changing = { ...single, title: fields.title, path };
      list.push(changing);
    }
    return list;
  }

  async function reload() {
    try {
      ({ events, truncated, calendars } = await api.load());
      problem = "";
    } catch (error) {
      problem = api.failed(error);
    }
    draw();
  }

  // Opening another page closes the calendar by itself (main.js), so leaving is just going there.
  const leave = (go) => go?.();

  const linkedPaths = (event) => event.links.map((link) => resolveLink(api.pages(), event.path, link)).filter(Boolean);
  const paint = (node, event) => {
    const calendar = calendars.find((item) => item.name === event.calendar);
    const own = event.readOnly ? api.subEventColour?.(event) || "" : "";
    const colour = eventColour(own ? { ...event, color: own } : event, linkedPaths(event), api.colourOf, calendar?.colour || event.subColour);
    if (colour) node.style.setProperty("--event", COLOUR_HEX[colour]);
    return node;
  };

  // Shift held at the press: the box opens even for an event that has a page.
  let shiftHeld = false;
  // Letting go of a dragged event must not also press whatever is under the pointer.
  let justDragged = false;
  page.addEventListener("click", (e) => {
    shiftHeld = e.shiftKey;
    if (justDragged) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);

  // The page an event is linked to, if it has one that can be opened: pressing the event goes
  // there straight away (0.8.6). Shift and the box's own button still give the box.
  function pageOf(event) {
    if (!event || !api.opensLinkedPage?.()) return "";
    if (event.readOnly) {
      const name = api.subEventPage?.(event);
      return name ? api.pages().find((item) => item.replace(/\.md$/i, "") === name) || "" : "";
    }
    return linkedPaths(event)[0] || "";
  }

  function edit(event, draft, anchor) {
    if (justDragged) return;
    const direct = !shiftHeld && pageOf(event);
    shiftHeld = false;
    if (direct) return leave(() => api.openPage(direct));
    // An event from a calendar on the internet is only shown.
    if (event?.readOnly) {
      return openSubscribedEvent(editor, event, {
        anchor,
        pages: api.pages(),
        page: api.subEventPage?.(event) || "",
        setPage: (name) => api.setSubEventPage(event, name),
        openPage: (path) => leave(() => api.openPage(path)),
        colour: api.subEventColour?.(event) || "",
        setColour: async (colour) => {
          await api.setSubEventColour(event, colour);
          void reload();
        },
      });
    }
    const dayBefore = state.day;
    const opener = page.contains(document.activeElement) ? labelOf(document.activeElement) : null;
    openEventBox(editor, api, {
      event,
      draft: draft || { date: state.day, start: "", end: "" },
      anchor,
      calendars,
      leave,
      done: async (date) => {
        pending = null;
        if (date) state.day = date;
        await reload();
      },
      preview: (fields, only) => {
        if (!fields) {
          if (!pending) return null;
          pending = null;
          state.day = dayBefore;
          draw();
          focusButton(opener);
          return null;
        }
        pending = { event, fields, only };
        // Another day chosen: the calendar goes there, so it can be seen.
        state.day = fields.date;
        draw();
        return page.querySelector("[data-preview]")?.getBoundingClientRect() || null;
      },
    });
  }

  const labelOf = (node) => node.getAttribute("aria-label") || node.textContent;
  const focusButton = (label) => {
    if (label) [...page.querySelectorAll("button")].find((b) => labelOf(b) === label)?.focus();
  };
  const markPending = (node, event) => {
    if (changing && (event === changing || event.series === changing)) node.dataset.preview = "";
    return node;
  };

  // The days next to each other of the week view, or of a view of 1 to 9 days. Those stay where they
  // are while a day among them is chosen, and start at the chosen day when it is outside them.
  function daysInRow() {
    if (typeof state.view !== "number") return weekOf(state.day);
    if (!state.from || state.day < state.from || state.day > addDays(state.from, state.view - 1)) state.from = state.day;
    return Array.from({ length: state.view }, (_, i) => addDays(state.from, i));
  }

  function move(step) {
    if (state.view === "month") state.day = addMonths(state.day, step);
    else {
      const days = typeof state.view === "number" ? state.view : 7;
      state.day = addDays(state.day, step * days);
      if (state.from) state.from = addDays(state.from, step * days);
    }
    draw();
  }

  function show(view) {
    state.view = view;
    state.from = state.day;
    draw();
  }

  // 1 to 9 show that many days from the chosen day, W the week and M the month (1.0.11). Not while
  // typing, and not under a dialog or a menu.
  function viewKeys(event) {
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!page.offsetParent || event.target.closest?.("input, textarea, select, [contenteditable='true'], [role='menu']")) return;
    if (document.querySelector("dialog[open], [role='menu']:not([hidden])")) return;
    const view = /^[1-9]$/.test(event.key) ? Number(event.key) : { w: "week", m: "month" }[event.key.toLowerCase()];
    if (!view) return;
    event.preventDefault();
    show(view);
  }
  document.addEventListener("keydown", viewKeys);

  function pick(date) {
    state.day = date;
    draw();
    page.querySelector(`[data-date="${date}"]`)?.focus();
  }

  // ---- moving an event by dragging it (0.8.9) ----
  // Only the person's own events move; an event from a calendar on the internet is only shown. A
  // finger scrolls the page, so with a finger the event is held still for a moment first (1.0.5);
  // the mouse and the pen drag at once. A repeating event moves only the day that was dragged, like "only this day" in the box.

  async function moveEvent(event, { date, start, end }) {
    const base = { date, start, end, folder: event.folder, color: event.color, links: [...event.links] };
    // A change to one day makes a new event, which needs all the fields; a plain move only the ones that change.
    const fields = event.series ? { ...base, calendar: event.calendar, location: event.location, notes: event.notes, repeat: event.repeat, until: event.until } : base;
    try {
      await api.save(event, event.title, fields, Boolean(event.series));
      state.day = date;
    } catch (error) {
      problem = api.failed(error);
    }
    await reload();
  }

  // The press, the moves and the let-go of one drag. `follow(move)` shows where it would land and
  // gives back what to do on let-go (or null when nothing changes); `reset()` takes the marks off.
  function dragging(node, event, follow, reset) {
    node.classList.add("is-movable");
    // True once a finger has been held long enough: from then the page must not scroll under it.
    // These two listeners have to be there before the finger touches, or the browser ignores them.
    let held = false;
    node.addEventListener("touchmove", (m) => held && m.preventDefault(), { passive: false });
    node.addEventListener("contextmenu", (m) => held && m.preventDefault());
    node.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || closed) return;
      const finger = e.pointerType === "touch";
      held = false;
      let wait = 0;
      const from = { x: e.clientX, y: e.clientY };
      let started = false;
      let land = null;
      // After Escape the pointer is still down: the drag stays cancelled until it is let go, and that
      // let-go must not press the event (it would open the box).
      let cancelled = false;
      try {
        node.setPointerCapture(e.pointerId);
      } catch {
        return;
      }
      const end = () => {
        clearTimeout(wait);
        held = false;
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", up);
        node.removeEventListener("pointercancel", cancel);
        document.removeEventListener("keydown", keys, true);
        node.classList.remove("is-dragging");
        reset();
      };
      const move = (m) => {
        if (cancelled) return;
        if (finger && !held) {
          // Moved before the hold was over: that is scrolling, not dragging.
          if (Math.hypot(m.clientX - from.x, m.clientY - from.y) > HOLD_SLIP) end();
          return;
        }
        if (!started && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 5) return;
        if (!started) node.classList.add("is-dragging");
        started = true;
        land = follow(m, from);
      };
      const up = () => {
        end();
        if (!started) return;
        justDragged = true;
        setTimeout(() => (justDragged = false), 0);
        if (land) void moveEvent(event, land);
      };
      const cancel = () => end();
      const keys = (k) => {
        if (k.key === "Escape" && started) {
          k.preventDefault();
          land = null;
          cancelled = true;
          node.classList.remove("is-dragging");
          reset();
        }
      };
      if (finger) {
        wait = setTimeout(() => {
          held = true;
          node.classList.add("is-dragging");
        }, HOLD_MS);
      }
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", up);
      node.addEventListener("pointercancel", cancel);
      // On the page, not the entry: a chip is not something the keyboard can be on.
      document.addEventListener("keydown", keys, true);
    });
  }

  // An entry that moves to another day: the day under the pointer is outlined.
  const DAY_PLACES = ".cal-day[data-date], .wk-head[data-date], [data-allday]";
  function dragToDay(node, event) {
    let over = null;
    dragging(
      node,
      event,
      (m) => {
        const place = document.elementFromPoint(m.clientX, m.clientY)?.closest(DAY_PLACES) || null;
        if (over !== place) {
          over?.classList.remove("is-drop");
          over = place;
          over?.classList.add("is-drop");
        }
        const date = place?.dataset.date || place?.dataset.allday;
        return date && date !== event.date ? { date, start: event.start, end: event.end } : null;
      },
      () => {
        over?.classList.remove("is-drop");
        over = null;
      },
    );
  }

  // ---- month, and the week as a list on narrow screens ----

  // `bars` ({ lanes, index, keys }) is given for a day of the month with room for titles: the
  // events over several days are drawn first, as one bar across the days (0.8.9), the rest after.
  function dayCell(date, onDay, bars = null) {
    const cell = button("", () => pick(date), "cal-day");
    cell.dataset.date = date;
    if (date === today) {
      cell.classList.add("is-today");
      cell.setAttribute("aria-current", "date");
    }
    if (date === state.day) cell.classList.add("is-chosen");
    if (state.view === "month" && date.slice(0, 7) !== state.day.slice(0, 7)) cell.classList.add("is-outside");
    cell.setAttribute("aria-pressed", String(date === state.day));
    cell.setAttribute("aria-label", `${longDay(date)}${onDay.length ? `, ${onDay.map((e) => e.title).join(", ")}` : ""}`);
    const number = state.view === "month" ? String(Number(date.slice(8))) : say(date, { weekday: "short", day: "numeric" });
    cell.append(make("span", "cal-number", number));
    // The bars come first; each takes one of the day's places, an empty one keeps the bars of the
    // other days at the same height, and bars beyond the places are counted in "+2".
    const barred = new Set();
    let places = 0;
    if (bars) {
      const runOn = (lane) => lane.find((item) => item.from <= bars.index && bars.index <= item.to);
      const used = bars.lanes.reduce((last, lane, at) => (runOn(lane) ? at : last), -1);
      for (const lane of bars.lanes.slice(0, Math.min(used + 1, perDay))) {
        const run = runOn(lane);
        const event = run?.byDay.get(date);
        places++;
        if (!event) {
          cell.append(make("span", "cal-chip cal-spacer", "\u00a0"));
          continue;
        }
        // The name is written on the first day of the bar in this week, as in the week view.
        const bar = make("span", "cal-chip cal-bar", bars.index === run.from ? event.title : "");
        if (bars.index > run.from) bar.classList.add("is-after");
        if (bars.index < run.to) bar.classList.add("is-before");
        cell.append(markPending(paint(bar, event), event));
        barred.add(event);
      }
    }
    const rest = bars ? onDay.filter((event) => event.start || !bars.keys.has(eventKey(event))) : onDay;
    const shown = state.view === "month" ? rest.slice(0, Math.max(0, perDay - places)) : rest;
    // The event being changed is never one of the hidden ones.
    const edited = rest.find((event) => changing && (event === changing || event.series === changing));
    if (edited && !shown.includes(edited)) {
      if (shown.length) shown[shown.length - 1] = edited;
      else shown.push(edited);
    }
    for (const event of shown) {
      const chip = markPending(paint(make("span", "cal-chip", event.start ? `${clockOf(event.start)} ${event.title}` : event.title), event), event);
      if (!event.readOnly) dragToDay(chip, event);
      cell.append(chip);
    }
    const hidden = onDay.length - barred.size - shown.length;
    if (hidden > 0) cell.append(make("span", "cal-more", `+${hidden}`));
    return cell;
  }

  function grid(byDate) {
    const box = make("div", `cal-grid cal-${state.view === "month" ? "month" : "week"}`);
    const weeks = state.view === "month" ? monthWeeks(state.day) : [daysInRow()];
    if (state.view === "month") for (const date of weeks[0]) box.append(make("span", "cal-weekday", say(date, { weekday: "short" })));
    // Bars over several days only where the days are wide enough for titles.
    const keys = state.view === "month" && !narrow ? multiDayKeys(weeks.flat(), byDate) : new Set();
    for (const week of weeks) {
      const barDays = new Map(week.map((date) => [date, (byDate.get(date) || []).filter((event) => !event.start && keys.has(eventKey(event)))]));
      const lanes = keys.size ? allDayLanes(week, barDays) : [];
      week.forEach((date, index) => {
        const cell = dayCell(date, byDate.get(date) || [], keys.size ? { lanes, index, keys } : null);
        if (index === 0 && regionalNow().weekNumbers && state.view === "month") cell.append(make("span", "cal-weeknum", `${t.weekShort} ${isoWeekNumber(date)}`));
        box.append(cell);
      });
    }
    return box;
  }

  function eventRow(event) {
    const row = markPending(paint(make("li", "cal-event"), event), event);
    const main = button("", () => edit(event, null, row.getBoundingClientRect()), "cal-event-main");
    main.append(make("span", "cal-time", timeText(event)), make("span", "cal-title", event.title));
    if (event.location) main.append(make("span", "cal-where", event.location));
    row.append(main);
    const links = make("div", "cal-links");
    for (const path of linkedPaths(event)) links.append(button(baseName(path), () => leave(() => api.openPage(path)), "cal-link"));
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
    actions.append(button(t.addEvent, (e) => edit(null, null, e.currentTarget.getBoundingClientRect())));
    if (api.openDaily) actions.append(button(t.dailyNote, () => leave(() => api.openDaily(state.day))));
    panel.append(actions);
    return panel;
  }

  // ---- the week with hours ----

  function block(item) {
    const { event, from, to, lane, lanes } = item;
    const node = paint(button("", (e) => edit(event, null, e.currentTarget.getBoundingClientRect()), "wk-event"), event);
    node.style.top = `${(from / 60) * HOUR}px`;
    node.style.height = `${((to - from) / 60) * HOUR - 2}px`;
    node.style.left = `${(lane / lanes) * 100}%`;
    node.style.width = `calc(${100 / lanes}% - 3px)`;
    node.setAttribute("aria-label", `${event.title}, ${timeText(event)}`);
    node.append(make("span", "wk-event-title", event.title), make("span", "wk-event-time", timeText(event)));
    if (event.location) node.append(make("span", "wk-event-time", event.location));
    // Pressing an event must not start a drag for a new one.
    node.addEventListener("pointerdown", (e) => e.stopPropagation());
    node.addEventListener("click", (e) => e.stopPropagation());
    if (!event.readOnly) {
      dragBlock(node, event, from);
      resizeBlock(node, event, from, to);
    }
    return markPending(node, event);
  }

  // The bottom edge of a timed event is a handle: dragging it down or up changes when the event
  // ends, in steps of SNAP minutes, and shows the end it would have (0.8.10). The start stays.
  function resizeBlock(node, event, from, to) {
    if (resizedEnd(event.start, event.end, 0) === null) return;
    const handle = make("span", "wk-resize");
    handle.setAttribute("aria-hidden", "true");
    node.append(handle);
    const clock = node.querySelector(".wk-event-time");
    handle.addEventListener("pointerdown", (e) => e.stopPropagation());
    dragging(
      handle,
      event,
      (m, begin) => {
        const end = resizedEnd(event.start, event.end, ((m.clientY - begin.y) / HOUR) * 60);
        node.style.height = `${((minutesOf(end) - from) / 60) * HOUR - 2}px`;
        if (clock) clock.textContent = `${clockOf(event.start)}–${clockOf(end)}`;
        return end === (event.end || timeAt(from + (to - from))) ? null : { date: event.date, start: event.start, end };
      },
      () => {
        node.style.height = `${((to - from) / 60) * HOUR - 2}px`;
        if (clock) clock.textContent = timeText(event);
      },
    );
  }

  // A timed event moves to another time and day: it follows the pointer in steps of SNAP minutes
  // and by whole days, and shows the time it would have.
  function dragBlock(node, event, from) {
    const clock = node.querySelector(".wk-event-time");
    const columns = () => [...page.querySelectorAll(".wk-column")];
    dragging(
      node,
      event,
      (m, begin) => {
        const all = columns();
        const origin = all.find((column) => column.dataset.column === event.date);
        const over = all.find((column) => m.clientX >= column.getBoundingClientRect().left && m.clientX < column.getBoundingClientRect().right) || origin;
        const times = movedTimes(event.start, event.end, ((m.clientY - begin.y) / HOUR) * 60);
        const across = origin && over ? over.getBoundingClientRect().left - origin.getBoundingClientRect().left : 0;
        node.style.transform = `translate(${across}px, ${((minutesOf(times.start) - from) / 60) * HOUR}px)`;
        if (clock) clock.textContent = event.end ? `${clockOf(times.start)}–${clockOf(times.end)}` : clockOf(times.start);
        const date = over?.dataset.column || event.date;
        return date === event.date && times.start === event.start ? null : { date, ...times };
      },
      () => {
        node.style.transform = "";
        if (clock) clock.textContent = timeText(event);
      },
    );
  }

  // Dragging down a day column marks a time; letting go opens the box for it. A finger scrolls
  // the page instead, and a tap makes an event of an hour.
  function draggable(column, date) {
    let begin = null;
    let ghost = null;
    let touched = false;
    const minutes = (e) => ((e.clientY - column.getBoundingClientRect().top) / HOUR) * 60;
    const mark = (times) => {
      ghost ||= column.appendChild(make("div", "wk-ghost"));
      ghost.style.top = `${(minutesOf(times.start) / 60) * HOUR}px`;
      ghost.style.height = `${((minutesOf(times.end) - minutesOf(times.start)) / 60) * HOUR}px`;
      ghost.textContent = `${clockOf(times.start)}–${clockOf(times.end)}`;
    };
    const finish = (times) => {
      state.day = date;
      mark(times);
      const kept = ghost;
      editor.addEventListener("close", () => kept.remove(), { once: true });
      ghost = null;
      edit(null, { date, ...times }, kept.getBoundingClientRect());
    };
    const hour = (e) => {
      const first = Math.max(0, Math.min(24 * 60 - DEFAULT_LENGTH, Math.floor(minutes(e) / (2 * SNAP)) * 2 * SNAP));
      return { start: timeAt(first), end: timeAt(first + DEFAULT_LENGTH) };
    };
    column.addEventListener("pointerdown", (e) => {
      touched = e.pointerType === "touch";
      if (touched || e.button !== 0) return;
      e.preventDefault();
      begin = { y: minutes(e), clientY: e.clientY };
      column.setPointerCapture(e.pointerId);
      mark(draggedTimes(begin.y, begin.y));
    });
    column.addEventListener("pointermove", (e) => {
      if (begin) mark(draggedTimes(begin.y, minutes(e)));
    });
    column.addEventListener("pointerup", (e) => {
      if (!begin) return;
      // A click without a drag is an hour.
      const times = Math.abs(e.clientY - begin.clientY) < 5 ? hour(e) : draggedTimes(begin.y, minutes(e));
      begin = null;
      finish(times);
    });
    column.addEventListener("pointercancel", () => {
      begin = null;
      ghost?.remove();
      ghost = null;
    });
    column.addEventListener("click", (e) => {
      if (touched) finish(hour(e));
    });
  }

  function weekGrid(byDate) {
    const days = daysInRow();
    const box = make("div", "wk");
    box.style.setProperty("--days", String(days.length));
    const heads = make("div", "wk-row wk-heads");
    const whole = make("div", "wk-row wk-allday");
    heads.append(make("span"));
    whole.append(make("span", "wk-label", t.allDay));
    const lanes = allDayLanes(days, byDate);
    for (const date of days) {
      const head = button("", () => pick(date), "wk-head");
      head.dataset.date = date;
      head.setAttribute("aria-label", longDay(date));
      head.setAttribute("aria-pressed", String(date === state.day));
      if (date === today) {
        head.classList.add("is-today");
        head.setAttribute("aria-current", "date");
      }
      head.append(make("span", "wk-weekday", say(date, { weekday: "short" })), make("span", "wk-number", String(Number(date.slice(8)))));
      heads.append(head);
      const cell = make("div", "wk-allday-cell");
      cell.dataset.allday = date;
      cell.addEventListener("click", (e) => {
        if (e.target === cell) edit(null, { date, start: "", end: "" }, cell.getBoundingClientRect());
      });
      const index = days.indexOf(date);
      const runOn = (lane) => lane.find((item) => item.from <= index && index <= item.to);
      // Empty places only before the last bar of the day, so a day with one event stays short.
      const used = lanes.reduce((last, lane, at) => (runOn(lane) ? at : last), -1);
      for (const lane of lanes.slice(0, used + 1)) {
        const run = runOn(lane);
        const event = run?.byDay.get(date);
        if (!event) {
          // An empty place keeps the bars of the other days at the same height.
          cell.append(make("div", "wk-chip wk-spacer", "\u00a0"));
          continue;
        }
        // A bar over several days says its name on the first day only, and runs on through the
        // gaps between the cells, so it reads as one bar like in other calendars.
        const chip = button(index === run.from ? event.title : "", (e) => edit(event, null, e.currentTarget.getBoundingClientRect()), "wk-chip");
        chip.setAttribute("aria-label", event.title);
        if (index > run.from) chip.classList.add("is-after");
        if (index < run.to) chip.classList.add("is-before");
        if (!event.readOnly) dragToDay(chip, event);
        cell.append(markPending(paint(chip, event), event));
      }
      whole.append(cell);
    }
    const scroll = make("div", "wk-scroll");
    const body = make("div", "wk-row wk-hours");
    const labels = make("div", "wk-labels");
    for (let hour = 0; hour < 24; hour++) labels.append(make("span", "", hour ? timeAt(hour * 60) : ""));
    body.append(labels);
    for (const date of days) {
      const column = make("div", "wk-column");
      column.dataset.column = date;
      if (date === today) {
        column.classList.add("is-today");
        const now = new Date();
        const line = make("div", "wk-now");
        line.style.top = `${(now.getHours() + now.getMinutes() / 60) * HOUR}px`;
        column.append(line);
      }
      for (const item of layoutDay(byDate.get(date) || [])) column.append(block(item));
      draggable(column, date);
      body.append(column);
    }
    scroll.append(body);
    scroll.addEventListener("scroll", () => (state.scroll = scroll.scrollTop));
    box.append(heads, whole, scroll);
    return box;
  }

  // ---- the page ----

  function draw() {
    // A box saving after the person went to another page has nothing to draw.
    if (closed) return;
    const byDate = new Map();
    // Only the days on screen are worked out: a repeating event has no last day.
    const days = state.view === "month" ? monthWeeks(state.day).flat() : daysInRow();
    for (const event of occurrences(afterChange(), days[0], days.at(-1))) byDate.set(event.date, [...(byDate.get(event.date) || []), event]);
    const several = typeof state.view === "number";
    const range = days.length === 1 ? longDay(days[0]) : `${say(days[0], { day: "numeric", month: "short" })} – ${say(days.at(-1), { day: "numeric", month: "short", year: "numeric" })}`;
    const heading = state.view === "month" ? say(state.day, { month: "long", year: "numeric" }) : regionalNow().weekNumbers && !several ? `${range} (${t.weekHeading.replace("{n}", String(isoWeekNumber(days[0])))})` : range;
    narrow = isNarrow();
    const hours = state.view !== "month" && !narrow;

    const head = make("div", "cal-head");
    const turns = make("div", "cal-turns");
    turns.append(
      button(t.today, () => pick(today)),
      iconButton("arrowLeft", state.view === "month" ? t.previousMonth : several ? t.previousDays : t.previousWeek, () => move(-1)),
      iconButton("arrowRight", state.view === "month" ? t.nextMonth : several ? t.nextDays : t.nextWeek, () => move(1)),
    );
    const switcher = make("div", "mode-switch");
    // A number of days has a place here only while it is shown: it is chosen with a key.
    for (const view of ["month", "week", ...(several ? [state.view] : [])]) {
      const name = typeof view === "string" ? t[view] : view === 1 ? t.oneDay : t.days.replace("{n}", String(view));
      const option = button(name, () => show(view), "mode-option");
      if (typeof view === "string") option.title = t.viewKey[view];
      option.setAttribute("aria-checked", String(state.view === view));
      option.setAttribute("role", "radio");
      switcher.append(option);
    }
    switcher.setAttribute("role", "radiogroup");
    switcher.setAttribute("aria-label", t.view);
    const tools = make("div", "cal-tools");
    tools.append(switcher);
    // The week with hours has no panel for the chosen day, so its buttons are up here.
    if (hours) {
      if (api.openDaily) tools.append(button(t.dailyNote, () => leave(() => api.openDaily(state.day))));
      tools.append(button(t.addEvent, (e) => edit(null, null, e.currentTarget.getBoundingClientRect()), "primary"));
    }
    head.append(make("h2", "", heading), turns, tools);

    const parts = [head];
    if (problem) parts.push(Object.assign(make("p", "tags-error", problem), { role: "alert" }));
    if (truncated) parts.push(make("p", "hint", t.truncated));
    if (hours) parts.push(weekGrid(byDate));
    else {
      const body = make("div", "cal-body");
      body.append(grid(byDate), dayPanel(byDate.get(state.day) || []));
      parts.push(body);
    }
    // Redrawing must not throw the keyboard back to the top of the page.
    const focused = page.contains(document.activeElement) ? labelOf(document.activeElement) : null;
    const scrolled = state.scroll ?? FIRST_SCROLL;
    page.replaceChildren(...parts);
    const scroll = page.querySelector(".wk-scroll");
    if (scroll) scroll.scrollTop = scrolled;
    fitHeads();
    focusButton(focused);
    // A tall cell shows more than two events: the room is measured once the cells are on screen,
    // and the month is drawn again when that changes the count.
    const room = monthCapacity();
    if (room && room !== perDay) {
      perDay = room;
      draw();
    }
  }

  // Only the hours have a scrollbar. The rows above them leave the same room free, or their lines drift
  // away from the columns. Measured, because scrollbar-gutter does not do this in Linux's web view.
  function fitHeads() {
    const scroll = page.querySelector(".wk-scroll");
    if (scroll) scroll.parentElement.style.setProperty("--bar", `${scroll.offsetWidth - scroll.clientWidth}px`);
  }

  // How many event lines a cell of the month has room for, one line kept for "+n". Null when
  // there is nothing to measure (week view, narrow screen, page not shown).
  function monthCapacity() {
    if (state.view !== "month" || narrow) return null;
    const cell = page.querySelector(".cal-month .cal-day");
    if (!cell || !cell.clientHeight) return null;
    const style = getComputedStyle(cell);
    const gap = parseFloat(style.rowGap) || 0;
    const probe = make("span", "cal-chip", "\u00a0");
    cell.append(probe);
    const line = probe.offsetHeight;
    probe.remove();
    const number = cell.querySelector(".cal-number")?.offsetHeight || 0;
    if (!line) return null;
    const free = cell.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0) - number - gap;
    const lines = Math.floor((free + gap) / (line + gap));
    return Math.min(MOST_PER_DAY, Math.max(PER_DAY, lines - 1));
  }

  const watcher = new ResizeObserver(() => {
    const room = monthCapacity();
    if (isNarrow() !== narrow || (room && room !== perDay)) draw();
    else fitHeads();
  });
  draw();
  watcher.observe(page);
  // An event that is being dragged with a finger must not turn the page.
  const stopSwipe = onSwipe(page, (step) => move(step), () => justDragged || Boolean(page.querySelector(".is-dragging")));
  void reload();
  // Calendars from the internet are read again when their copy is old: now, and while the page stays open.
  const refreshOld = async () => {
    try {
      if (!closed && (await api.refreshStale())) await reload();
    } catch {
      // A failed reading is shown in the list of calendars; the page goes on with the old copy.
    }
  };
  void refreshOld();
  const timer = setInterval(() => void refreshOld(), 5 * 60 * 1000);

  return {
    reload,
    // The "Import calendar" button sits in the window's top bar, so main.js calls this.
    importCalendar: () => openSubscriptions(editor, api, () => void reload()),
    close() {
      closed = true;
      document.removeEventListener("keydown", viewKeys);
      clearInterval(timer);
      watcher.disconnect();
      stopSwipe();
      page.replaceChildren();
    },
  };
}
