// Settings, Look: date format, clock, first day of the week and week numbers.

import { DATE_FORMATS, TIME_FORMATS, WEEK_STARTS, normalizeRegional } from "./regionalrules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function choice(label, id, options, value, onPick) {
  const row = make("label", "setting-row");
  const control = make("select");
  control.id = id;
  for (const [optionValue, text] of options) {
    const option = make("option", "", text);
    option.value = optionValue;
    control.append(option);
  }
  control.value = value;
  control.addEventListener("change", () => onPick(control.value));
  row.append(make("span", "setting-label", label), control);
  return row;
}

/** `get()` returns the saved regional settings, `set(next)` saves and applies them. */
export function regionalSettingsRows(get, set) {
  const s = strings.settings.regional;
  const holder = make("div", "regional-settings");
  const draw = () => {
    const now = normalizeRegional(get());
    const update = (patch) => {
      set({ ...normalizeRegional(get()), ...patch });
      draw();
    };
    const weekNumbers = make("label", "setting-row");
    const box = make("input");
    box.type = "checkbox";
    box.id = "weekNumbersOn";
    box.checked = now.weekNumbers;
    box.addEventListener("change", () => update({ weekNumbers: box.checked }));
    weekNumbers.append(make("span", "setting-label", s.weekNumbers), box);
    holder.replaceChildren(
      choice(s.dateFormat, "dateFormat", DATE_FORMATS.map((f) => [f, s.dateFormats[f]]), now.dateFormat, (dateFormat) => update({ dateFormat })),
      choice(s.timeFormat, "timeFormat", TIME_FORMATS.map((f) => [f, s.timeFormats[f]]), now.timeFormat, (timeFormat) => update({ timeFormat })),
      choice(s.weekStart, "weekStart", Object.keys(WEEK_STARTS).map((d) => [d, s.weekStarts[d]]), now.weekStart, (weekStart) => update({ weekStart })),
      weekNumbers,
    );
  };
  draw();
  return holder;
}
