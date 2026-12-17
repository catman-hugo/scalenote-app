// The box for calendars from the internet and the box for one of their events (0.8.5). Loaded
// only while the calendar page is open. Everything the person sees comes from the language
// file, and text from a calendar is only ever set as text, never as markup.

import { COLOURS, COLOUR_HEX } from "./foldericons.js";
import { button, iconButton, make, say } from "./caldom.js";
import { place } from "./eventbox.js";
import { strings } from "./strings.js";
import { clock } from "./regionalnow.js";

const t = strings.calendar;
const baseOf = (path) => path.replace(/\.md$/i, "").split("/").pop();
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
const timeText = (event) => (event.start ? (event.end ? `${clock(event.start)}–${clock(event.end)}` : clock(event.start)) : t.allDay);
// What a problem is called to the person: the sentence for its code, else a plain one.
export const problemText = (error) => t.subs.problems[typeof error === "string" ? error : error?.code] || t.subs.problems.failed;

function updatedText(sub) {
  if (!sub.fetched) return t.subs.never;
  const when = new Date(sub.fetched * 1000);
  return fill(t.subs.updated, { time: when.toLocaleString(t.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) });
}

/**
 * Opens the list of subscribed calendars in `dialog`. `api`: subs() -> list, subAdd(name,
 * colour, address), subRefresh(id), subRemove(id). `changed()` is called after anything that
 * changes what the calendar shows.
 */
export function openSubscriptions(dialog, api, changed) {
  let subs = [];
  let busy = "";
  let problem = "";

  const list = make("ul", "ev-list subs-list");
  const wrong = make("p", "dialog-error");
  wrong.setAttribute("role", "alert");

  const name = make("input", "ev-field");
  name.type = "text";
  name.maxLength = 60;
  name.autocomplete = "off";
  name.placeholder = t.subs.namePlaceholder;
  name.setAttribute("aria-label", t.subs.name);
  const address = make("input", "ev-field");
  address.type = "text";
  address.maxLength = 2000;
  address.autocomplete = "off";
  address.spellcheck = false;
  address.placeholder = t.subs.addressPlaceholder;
  address.setAttribute("aria-label", t.subs.address);

  let chosen = COLOURS[0];
  const swatches = make("div", "ev-swatches");
  const drawSwatches = () => {
    swatches.replaceChildren(
      ...COLOURS.map((colour) => {
        const swatch = button("", () => {
          chosen = colour;
          drawSwatches();
        }, "ev-swatch");
        swatch.dataset.newcolour = colour;
        swatch.setAttribute("aria-pressed", String(colour === chosen));
        swatch.setAttribute("aria-label", strings.folderIcon.colours[colour]);
        swatch.style.setProperty("--event", COLOUR_HEX[colour]);
        return swatch;
      }),
    );
  };
  drawSwatches();

  const add = make("button", "primary", t.subs.add);
  add.type = "submit";

  function draw() {
    wrong.textContent = problem;
    wrong.hidden = !problem;
    add.disabled = Boolean(busy);
    add.textContent = busy === "add" ? t.subs.adding : t.subs.add;
    list.replaceChildren();
    if (!subs.length) list.append(make("li", "ev-none", t.subs.none));
    for (const sub of subs) {
      const row = make("li", "subs-row");
      const dot = make("span", "ev-dot");
      if (sub.colour && COLOUR_HEX[sub.colour]) dot.style.setProperty("--event", COLOUR_HEX[sub.colour]);
      const text = make("span", "subs-text");
      text.append(make("span", "subs-name", sub.name), make("span", "ev-note", sub.error ? problemText(sub.error) : updatedText(sub)));
      const again = iconButton("repeat", fill(t.subs.refresh, { name: sub.name }), () => refresh(sub));
      again.disabled = Boolean(busy);
      row.append(dot, text, again, iconButton("trash", fill(t.subs.remove, { name: sub.name }), () => remove(sub)));
      list.append(row);
    }
  }

  async function run(what, work) {
    if (busy) return;
    busy = what;
    problem = "";
    draw();
    try {
      await work();
    } catch (error) {
      problem = problemText(error);
    }
    busy = "";
    subs = await api.subs();
    draw();
  }

  const refresh = (sub) => run(sub.id, async () => {
    try {
      await api.subRefresh(sub.id);
    } finally {
      changed();
    }
  });
  const remove = (sub) => run(sub.id, async () => {
    await api.subRemove(sub.id);
    changed();
  });

  const form = make("form", "ev-form");
  form.noValidate = true;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const typed = address.value.trim();
    if (!typed) return address.focus();
    run("add", async () => {
      await api.subAdd(name.value.trim() || typed.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0], chosen, typed);
      // The address is not kept on screen once it has been handed over.
      name.value = "";
      address.value = "";
      changed();
    });
  });
  const head = make("div", "ev-head");
  head.append(make("h2", "subs-title", t.subs.title), iconButton("close", t.subs.close, () => dialog.close()));
  const fields = make("div", "ev-newkind");
  fields.append(name, address, swatches, add);
  form.append(head, make("p", "ev-note", t.subs.intro), list, fields, make("p", "ev-note", t.subs.help), wrong);
  dialog.classList.remove("is-floating");
  dialog.style.left = "";
  dialog.style.top = "";
  dialog.replaceChildren(form);
  draw();
  dialog.showModal();
  void api.subs().then((list) => {
    subs = list;
    draw();
  });
}

/** Shows one event of a subscribed calendar in `dialog`: read only. */
export function openSubscribedEvent(dialog, event, { anchor, colour = "", setColour, pages = [], page = "", setPage, openPage } = {}) {
  const box = make("div", "ev-form");
  const head = make("div", "ev-head");
  head.append(make("h2", "subs-title", event.title || t.untitled), iconButton("close", t.cancel, () => dialog.close()));
  const lines = [[`${say(event.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${timeText(event)}`], [event.location], [event.calendar]];
  box.append(head);
  for (const [text] of lines) if (text) box.append(make("p", "subs-line", text));
  if (event.notes) box.append(make("p", "subs-notes", event.notes));
  box.append(make("p", "ev-note", t.subs.readOnly));
  // A page of the person's own can be linked to the event; pressing the event then opens it.
  if (setPage && event.uid) {
    const holder = make("div", "ev-links");
    const draw = () => {
      const name = page;
      const path = name ? pages.find((item) => item.replace(/\.md$/i, "") === name || baseOf(item) === name) : "";
      holder.replaceChildren();
      if (name) {
        const item = make("div", "ev-chip");
        const open = button(name, () => {
          dialog.close();
          openPage(path);
        }, "ev-open");
        open.disabled = !path;
        item.append(open, iconButton("close", t.removeLink.replace("{page}", name), async () => {
          page = "";
          await setPage("");
          draw();
        }));
        holder.append(item);
        return;
      }
      const search = make("input", "ev-field");
      search.type = "text";
      search.setAttribute("aria-label", t.subs.pagePlaceholder);
      search.placeholder = t.subs.pagePlaceholder;
      const found = make("ul", "ev-list ev-found");
      found.hidden = true;
      search.addEventListener("input", () => {
        const wanted = search.value.trim().toLowerCase();
        const hits = wanted ? pages.filter((item) => item.toLowerCase().includes(wanted)).slice(0, 6) : [];
        found.hidden = hits.length === 0;
        found.replaceChildren(
          ...hits.map((item) => {
            const row = make("li", "");
            row.append(button(item.replace(/\.md$/i, ""), async () => {
              page = item.replace(/\.md$/i, "");
              await setPage(page);
              draw();
            }));
            return row;
          }),
        );
      });
      holder.append(search, found);
    };
    draw();
    box.append(make("p", "ev-note", t.subs.eventPage), holder);
  }
  // The colour of this one event is kept on this side (the calendar itself is never changed).
  if (setColour && event.uid) {
    let chosen = colour;
    const swatches = make("div", "ev-swatches");
    const drawSwatches = () => {
      swatches.replaceChildren(
        ...COLOURS.map((name) => {
          const swatch = button("", async () => {
            // Pressing the colour that is on takes it away, so the calendar's colour shows again.
            chosen = chosen === name ? "" : name;
            drawSwatches();
            await setColour(chosen || "none");
          }, "ev-swatch");
          swatch.setAttribute("aria-pressed", String(name === chosen));
          swatch.setAttribute("aria-label", strings.folderIcon.colours[name]);
          swatch.style.setProperty("--event", COLOUR_HEX[name]);
          return swatch;
        }),
      );
    };
    drawSwatches();
    box.append(make("p", "ev-note", t.subs.eventColour), swatches);
  }
  dialog.replaceChildren(box);
  // A press outside the box closes it. Nothing in it can be half done, so nothing is lost.
  dialog.onpointerdown = (e) => {
    if (e.target === dialog) dialog.close();
  };
  dialog.showModal();
  place(dialog, anchor);
}
