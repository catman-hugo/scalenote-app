// One's own themes on Settings > Look: a list of them, a box to make or change one with a preview, and
// codes to share them. The rules are in themerules.js; this file only draws them. Nothing on the page
// changes while a theme is being made: the preview shows it, and Save keeps it.

import { DARK_THEMES, LIGHT_THEMES, MAX_MADE, madeTheme, nextMadeId, normalizeAppearance } from "./appearance.js";
import { openContextMenu } from "./contextmenu.js";
import { icon } from "./icons.js";
import { button, make, row, section, segments } from "./settingparts.js";
import { checkContrast, decodeThemeCode, deriveTheme, encodeThemeCode, EXTRAS, fixTheme, NAME_MAX_LENGTH, normalizeCustomTheme } from "./themerules.js";
import { strings } from "./strings.js";

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
const BACKGROUNDS = ["bg", "side", "row", "code", "mark"];
const TEXTS = ["text", "soft", "line", "accent"];
const TOKEN = { bg: "--bg", text: "--text", accent: "--accent", ...Object.fromEntries(EXTRAS.map(([key, token]) => [key, token])) };

// Every colour of a theme as it is on `node`, all picked, so the start looks exactly like it.
function coloursOf(node) {
  const style = getComputedStyle(node);
  const kind = style.colorScheme.includes("dark") ? "dark" : "light";
  return normalizeCustomTheme({ kind, ...Object.fromEntries(Object.entries(TOKEN).map(([key, token]) => [key, style.getPropertyValue(token).trim().toLowerCase()])) });
}

// A built-in theme's colours, read from themes.css by way of a node that nobody sees.
function builtIn(name) {
  const node = make("span", "theme-swatch");
  node.dataset.card = name;
  node.hidden = true;
  document.body.append(node);
  const colours = coloursOf(node);
  node.remove();
  return colours;
}

/** A small ScaleNote in the colours of `theme`; decoration, so it is hidden from screen readers. */
function preview(theme) {
  const t = strings.settings.maker.sample;
  const box = make("div", "maker-preview");
  box.setAttribute("aria-hidden", "true");
  for (const [token, value] of Object.entries(deriveTheme(theme) || {})) box.style.setProperty(token, value);
  const side = make("div", "maker-preview-side");
  t.list.forEach((name, i) => side.append(make("div", i === 1 ? "is-chosen" : "", name)));
  const page = make("div", "maker-preview-page");
  const line = make("p");
  line.append(t.before, make("mark", "", t.mark), t.after, make("span", "maker-preview-link", t.link));
  const last = make("div", "maker-preview-last");
  last.append(make("code", "", t.code), make("span", "maker-preview-button", t.button));
  page.append(make("strong", "", t.heading), make("small", "", t.grey), line, last);
  box.append(side, page);
  return box;
}

/**
 * The box to make or change a theme. `theme` is what it starts with, `save(theme)` keeps it. The dialog is
 * the app's own #themeBox, on top of Settings.
 */
function openMaker({ title, theme, fresh, save }) {
  const s = strings.settings.maker;
  const dialog = document.getElementById("themeBox");
  let now = normalizeCustomTheme(theme);
  let details = false;

  const name = make("input");
  name.type = "text";
  name.id = "themeName";
  name.maxLength = NAME_MAX_LENGTH;
  name.value = now.name;
  name.placeholder = s.defaultName;
  name.setAttribute("aria-label", s.name);
  const kind = segments(s.kind, ["light", "dark"].map((k) => [k, s.kinds[k]]), now.kind, (k) => change({ kind: k }), { id: "themeKind" });
  const groups = make("div", "maker-groups");
  const seen = make("div", "maker-seen");
  const check = make("div", "maker-reading");
  check.setAttribute("role", "status");
  const swatches = {};

  function change(patch) {
    now = normalizeCustomTheme({ ...now, ...patch });
    paint();
  }

  function swatch(key) {
    const line = make("div", "maker-colour");
    line.dataset.colour = key;
    const label = make("label");
    const input = make("input");
    input.type = "color";
    input.addEventListener("input", () => change({ [key]: input.value }));
    label.append(input, make("span", "", s.colours[key]));
    line.append(label);
    swatches[key] = { input };
    // Page, text and accent are always the person's; the others are ScaleNote's until they are picked.
    if (EXTRAS.some(([extra]) => extra === key)) {
      const auto = make("span", "setting-hint", s.auto);
      const reset = button(s.reset, () => {
        change({ [key]: undefined });
        input.focus();
      }, { className: "maker-reset" });
      reset.setAttribute("aria-label", fill(s.resetLabel, { name: s.colours[key] }));
      line.append(auto, reset);
      Object.assign(swatches[key], { auto, reset });
    }
    return line;
  }

  // What is on the screen after a change. The inputs themselves stay: a colour window is open on one of them.
  function paint() {
    const colours = deriveTheme(now);
    kind.paint(now.kind);
    for (const [key, { input, auto, reset }] of Object.entries(swatches)) {
      const value = now[key] || colours[TOKEN[key]];
      if (input.value !== value) input.value = value;
      if (auto) auto.hidden = Boolean(now[key]);
      if (reset) reset.hidden = !now[key];
    }
    seen.replaceChildren(preview(now));
    const rows = checkContrast(colours);
    const wrong = rows.filter((r) => !r.ok);
    const says = make("span", wrong.length ? "maker-fail" : "maker-pass", wrong.length ? fill(s.unreadable, { pairs: wrong.map((r) => s.pairs[r.id].toLowerCase()).join(", ") }) : s.readable);
    const line = make("div", "maker-reading-line");
    line.append(says);
    if (wrong.length) {
      line.append(button(s.fix, () => {
        now = fixTheme(now);
        paint();
      }, { id: "themeFix" }));
    }
    const more = make("details");
    more.open = details;
    more.addEventListener("toggle", () => (details = more.open));
    const list = make("ul", "maker-check");
    for (const r of rows) list.append(make("li", r.ok ? "maker-pass" : "maker-fail", `${s.pairs[r.id]}: ${r.ratio.toFixed(1)} (${r.need} ${s.needed}) ${r.ok ? s.pass : s.fail}`));
    more.append(make("summary", "", s.details), list);
    check.replaceChildren(line, more);
  }

  for (const [heading, keys] of [[s.backgrounds, BACKGROUNDS], [s.textAndLines, TEXTS]]) {
    const group = make("fieldset", "maker-group");
    group.append(make("legend", "", heading), ...keys.map(swatch));
    groups.append(group);
  }

  const form = make("form", "maker-form");
  // Beside each other where there is room: what to choose, and what it looks like.
  const columns = make("div", "maker-columns");
  const choose = make("div", "maker-side");
  const look = make("div", "maker-side");
  columns.append(choose, look);
  choose.append(name);
  if (fresh) {
    const from = make("select");
    from.id = "themeStart";
    from.append(new Option(s.startNow, ""), ...[...LIGHT_THEMES, ...DARK_THEMES].map((id) => new Option(strings.settings.themes[id], id)));
    from.addEventListener("change", () => {
      now = { ...(from.value ? builtIn(from.value) : normalizeCustomTheme(theme)), name: "" };
      paint();
    });
    choose.append(row(s.startFrom, from));
  }
  const actions = make("div", "dialog-actions");
  const keep = make("button", "primary", s.save);
  keep.type = "submit";
  actions.append(button(s.cancel, () => dialog.close()), keep);
  choose.append(kind, groups);
  look.append(make("h3", "maker-subtitle", s.preview), seen, check);
  form.append(make("h2", "", title), columns, actions);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    save(normalizeCustomTheme({ ...now, name: name.value }));
    dialog.close();
  });
  dialog.classList.add("theme-dialog");
  dialog.replaceChildren(form);
  dialog.setAttribute("aria-label", title);
  paint();
  dialog.showModal();
}

/**
 * The sections of the "Your own themes" page. `state()` returns the look settings and `change(patch)` saves a
 * change, as in settings.js.
 */
export function themePage(state, change) {
  const s = strings.settings.maker;
  const box = make("div", "settings-part theme-page");
  let note = "";
  const looks = () => normalizeAppearance(state());
  const nameOf = (t) => t.name || s.defaultName;

  // The names are unique in the list ("My theme", "My theme 2", ...) so they can be told apart.
  const freeName = (wanted, but = "") => {
    const names = new Set(looks().customThemes.filter((t) => t.id !== but).map((t) => t.name));
    let name = wanted;
    // The number takes the place of the last letters of a name that is as long as it may be.
    for (let n = 2; names.has(name); n++) name = `${wanted.slice(0, NAME_MAX_LENGTH - String(n).length - 1).trimEnd()} ${n}`;
    return name;
  };
  const use = (id) => {
    change({ theme: id });
    draw();
  };
  const add = (theme) => {
    const list = looks().customThemes;
    const id = nextMadeId(list);
    change({ customThemes: [...list, { ...theme, id, name: freeName(theme.name || s.defaultName) }], theme: id });
    note = "";
    draw();
  };
  const replace = (id, theme) => {
    change({ customThemes: looks().customThemes.map((t) => (t.id === id ? { ...theme, id, name: freeName(theme.name || s.defaultName, id) } : t)) });
    draw();
  };
  const remove = (t) => {
    const a = looks();
    // If it was the chosen one the app goes back to the plain theme of its kind.
    change({ customThemes: a.customThemes.filter((item) => item.id !== t.id), theme: a.theme === t.id ? t.kind : a.theme });
    draw();
  };
  const copyCode = async (t) => {
    try {
      await navigator.clipboard.writeText(encodeThemeCode(t));
      note = s.copied;
    } catch {
      note = s.copyFailed;
    }
    draw();
  };

  function themeRow(a, t) {
    const inUse = document.documentElement.dataset.custom === "true" && [a.theme, a.theme === "system" ? a[`${t.kind}Theme`] : ""].includes(t.id) && t.kind === document.documentElement.dataset.theme;
    const name = nameOf(t);
    const more = button("", () => {
      const spot = more.getBoundingClientRect();
      const items = [{ label: s.copyCode, run: () => void copyCode(t) }];
      if (a.customThemes.length < MAX_MADE) items.push({ label: s.copy, run: () => add({ ...t, name: fill(s.copyName, { name }).slice(0, NAME_MAX_LENGTH) }) });
      items.push({ label: s.remove, run: () => remove(t) });
      openContextMenu(spot.right - 200, spot.bottom + 4, items, { returnFocus: more, label: fill(strings.settings.moreFor, { name }) });
    }, { className: "icon-button" });
    more.setAttribute("aria-label", fill(strings.settings.moreFor, { name }));
    more.setAttribute("aria-haspopup", "menu");
    more.append(icon("more"));
    const edit = button(s.edit, () => openMaker({ title: fill(s.editTitle, { name }), theme: madeTheme(looks().customThemes, t.id), save: (theme) => replace(t.id, theme) }));
    const line = row(name, [inUse ? null : button(s.use, () => use(t.id)), edit, more], { hint: s.kinds[t.kind], chip: inUse ? s.inUse : "", ok: inUse });
    line.classList.add("theme-row");
    line.dataset.theme = t.id;
    line.prepend(preview(t));
    return line;
  }

  function codeRow() {
    const input = make("input");
    input.type = "text";
    input.id = "themeCode";
    input.placeholder = s.codePlaceholder;
    input.setAttribute("aria-label", s.codeLabel);
    input.autocomplete = "off";
    const go = button(s.useCode, () => {
      const theme = decodeThemeCode(input.value);
      const full = looks().customThemes.length >= MAX_MADE;
      if (theme && !full) return add(theme);
      status.textContent = theme ? fill(s.tooMany, { n: MAX_MADE }) : s.badCode;
    });
    const status = make("p", "setting-hint maker-note", note);
    status.setAttribute("role", "status");
    const line = make("div", "maker-row");
    line.append(input, go);
    return [make("p", "setting-hint", s.codeHint), line, status];
  }

  function draw() {
    const a = looks();
    const full = a.customThemes.length >= MAX_MADE;
    const fresh = button(s.make, () => openMaker({ title: s.newTitle, theme: { ...coloursOf(document.documentElement), name: "" }, fresh: true, save: add }), { id: "newTheme", className: "primary" });
    fresh.disabled = full;
    box.replaceChildren(
      section(strings.settings.ownThemes, a.customThemes.length ? a.customThemes.map((t) => themeRow(a, t)) : [make("p", "setting-hint", s.none)], { press: fresh, lead: full ? fill(s.tooMany, { n: MAX_MADE }) : "" }),
      section(s.codeLabel, codeRow()),
    );
  }
  draw();
  return [box];
}
