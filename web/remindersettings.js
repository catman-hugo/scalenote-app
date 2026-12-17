// Settings: the switch for reminders and, once it is on, what new events and events from internet
// calendars start with. While it is off nothing of reminders is shown in the event box either.

import { REMIND_CHOICES } from "./calendarrules.js";
import { normalizeReminders } from "./reminderrules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function choice(label, id, value, onChange) {
  const row = make("label", "setting-row");
  const select = make("select");
  select.id = id;
  const t = strings.calendar.reminds;
  select.append(new Option(t[""], ""));
  for (const minutes of REMIND_CHOICES) select.append(new Option(t[minutes], String(minutes)));
  select.value = value === null ? "" : String(value);
  select.addEventListener("change", () => onChange(select.value === "" ? null : Number(select.value)));
  row.append(make("span", "setting-label", label), select);
  return row;
}

/**
 * `get()` returns the saved reminder settings, `set(next)` saves and applies them,
 * `ask()` asks the system for the right to show notifications and answers true or false.
 */
export function reminderSettingsRows(get, set, ask) {
  const s = strings.settings.reminders;
  const holder = make("div", "reminder-settings");
  const note = make("p", "setting-hint");
  note.hidden = true;
  const draw = () => {
    const now = normalizeReminders(get());
    const row = make("label", "setting-row");
    const box = make("input");
    box.type = "checkbox";
    box.id = "remindersOn";
    box.checked = now.on;
    box.addEventListener("change", async () => {
      note.hidden = true;
      if (box.checked && !(await ask())) {
        // The switch stays on: a person may allow notifications later, and the list is kept.
        note.textContent = s.denied;
        note.hidden = false;
      }
      set({ ...normalizeReminders(get()), on: box.checked });
      draw();
    });
    row.append(make("span", "setting-label", s.on), box);
    const rows = [row];
    if (now.on) {
      rows.push(make("p", "setting-hint", s.hint));
      rows.push(choice(s.forNew, "remindForNew", now.forNew, (forNew) => set({ ...normalizeReminders(get()), forNew })));
      rows.push(choice(s.internet, "remindInternet", now.internet, (internet) => set({ ...normalizeReminders(get()), internet })));
    }
    rows.push(note);
    holder.replaceChildren(...rows);
  };
  draw();
  return holder;
}
