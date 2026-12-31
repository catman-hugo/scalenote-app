// Settings, Calendar: the calendars this app shows, one block for each place they come from, and the
// reminders. Own calendars are kept in the notes folder (calendarstore.js). The ones from the internet are
// read only; their addresses are secrets, so the site's name is all that is ever shown of one.

import { REMIND_CHOICES } from "./calendarrules.js";
import { openContextMenu } from "./contextmenu.js";
import { COLOUR_HEX } from "./foldericons.js";
import { icon } from "./icons.js";
import { normalizeReminders } from "./reminderrules.js";
import { button, choice, make, report, row, section, toggle } from "./settingparts.js";
import { strings } from "./strings.js";

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));

/** The switch for reminders and, once it is on, what new events and events from the internet start with. */
export function reminderRows({ get, set, ask }) {
  const s = strings.settings.reminders;
  const holder = make("div", "settings-part");
  const names = strings.calendar.reminds;
  const minutes = (value) => (value === "" ? null : Number(value));
  let denied = false;
  const draw = () => {
    const now = normalizeReminders(get());
    const update = (patch) => set({ ...normalizeReminders(get()), ...patch });
    const options = [["", names[""]], ...REMIND_CHOICES.map((n) => [n, names[n]])];
    const note = report("reminderNote");
    note.textContent = denied ? s.denied : "";
    holder.replaceChildren(section(s.heading, [
      toggle(s.on, now.on, async (on) => {
        // The switch stays on: a person may allow notifications later, and the list is kept.
        denied = on && !(await ask());
        update({ on });
        draw();
        holder.querySelector("#remindersOn").focus();
      }, { id: "remindersOn", hint: s.hint }),
      now.on ? choice(s.forNew, options, now.forNew ?? "", (v) => update({ forNew: minutes(v) }), { id: "remindForNew" }) : null,
      now.on ? choice(s.internet, options, now.internet ?? "", (v) => update({ internet: minutes(v) }), { id: "remindInternet" }) : null,
      note,
    ]));
  };
  draw();
  return holder;
}

/** The internet calendars in groups by the site they come from: [{ site, subs }], in the order they were added. */
export function bySite(subs) {
  const groups = new Map();
  for (const sub of subs) {
    const site = sub.site || "";
    groups.set(site, [...(groups.get(site) || []), sub]);
  }
  return [...groups].map(([site, list]) => ({ site, subs: list }));
}

/**
 * The sections with the calendars. `own()` gives the person's own ([{ name, colour }]), `subs()` the ones
 * from the internet, `add(done)` opens the box to add one, `refresh(id)` reads one again, `remove(id)`
 * takes one out of the list, and `when(moment)` writes a time.
 */
export function calendarSettings({ own, subs, add, refresh, remove, when, logProblem }) {
  const t = strings.settings.calendars;
  const holder = make("div", "settings-part");
  holder.id = "calendarSources";
  const said = report("calendarResult");
  let busy = false;

  const dot = (colour) => {
    const spot = make("span", "calendar-dot");
    if (COLOUR_HEX[colour]) spot.style.background = COLOUR_HEX[colour];
    return spot;
  };
  const counted = (n) => fill(n === 1 ? t.one : t.many, { n });

  const run = async (work) => {
    if (busy) return;
    busy = true;
    said.textContent = t.reading;
    let failed = "";
    try {
      await work();
    } catch (error) {
      logProblem("a calendar from the internet could not be changed", error?.code || error);
      failed = strings.calendar.subs.problems[error?.code] || strings.calendar.subs.problems.failed;
    }
    busy = false;
    await draw();
    said.textContent = failed;
  };

  const dots = (name, items) => {
    const more = button("", () => {
      const spot = more.getBoundingClientRect();
      openContextMenu(spot.right - 180, spot.bottom + 4, items(), { returnFocus: more, label: fill(strings.settings.moreFor, { name }) });
    }, { className: "icon-button" });
    more.setAttribute("aria-label", fill(strings.settings.moreFor, { name }));
    more.setAttribute("aria-haspopup", "menu");
    more.append(icon("more"));
    return more;
  };

  // A block: the place itself on top, its calendars under it.
  const block = (name, picture, hint, lines, more = {}) => section("", [row(name, more.menu, { picture, hint, chip: more.chip, ok: more.ok }), ...lines]);

  function ownBlock(list) {
    const lines = list.map(({ name, colour }) => {
      const line = row(name, null);
      line.prepend(dot(colour));
      line.classList.add("calendar-line");
      return line;
    });
    return block(t.own, "calendar", list.length ? `${counted(list.length)}, ${t.ownHint}` : t.ownNone, lines);
  }

  function siteBlock({ site, subs: list }) {
    const failing = list.some((sub) => sub.error);
    const unread = list.some((sub) => !sub.fetched);
    const name = site === "calendar.google.com" ? t.google : site || t.internet;
    const lines = list.map((sub) => {
      const line = row(sub.name, dots(sub.name, () => [
        { label: t.again, run: () => void run(() => refresh(sub.id)) },
        { label: t.remove, run: () => void run(() => remove(sub.id)) },
      ]), { state: sub.fetched ? fill(t.read, { when: when(sub.fetched * 1000) }) : t.never, hint: sub.error ? strings.calendar.subs.problems[sub.error] || strings.calendar.subs.problems.failed : "" });
      line.prepend(dot(sub.colour));
      line.classList.add("calendar-line");
      line.dataset.calendar = sub.id;
      return line;
    });
    return block(name, "cloud", `${counted(list.length)}, ${t.readOnly}`, lines, {
      chip: failing ? t.chipFailed : unread ? "" : t.chipFresh,
      ok: !failing,
      menu: dots(name, () => [{ label: t.againAll, run: () => void run(async () => {
        let problem = null;
        for (const sub of list) await refresh(sub.id).catch((error) => (problem = error));
        if (problem) throw problem;
      }) }]),
    });
  }

  async function draw() {
    const [mine, theirs] = await Promise.all([own().catch(() => []), subs().catch(() => [])]);
    const press = button(t.add, () => add(() => void draw()), { id: "calendarAdd", className: "primary" });
    // Only a heading: each place its calendars come from is a block of its own under it.
    const head = make("div", "setting-head");
    head.append(make("h3", "", t.heading), press);
    holder.replaceChildren(head, ownBlock(mine), ...bySite(theirs).map(siteBlock), said);
  }
  void draw();
  return [holder];
}
