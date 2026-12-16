// The theme maker on the Look tab: make a theme from three colours, see the contrast check as it
// changes, share it as a code, or use a code someone sent. The rules are in themerules.js; this file
// only draws them. Every sentence comes from strings.js.

import { MAX_MADE, madeTheme, nextMadeId, normalizeAppearance } from "./appearance.js";
import { checkContrast, decodeThemeCode, deriveTheme, encodeThemeCode, NAME_MAX_LENGTH } from "./themerules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The three colours the page shows now, as the starting point of a new theme.
function currentColours() {
  const style = getComputedStyle(document.documentElement);
  const read = (token, fallback) => {
    const value = style.getPropertyValue(token).trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(value) ? value : fallback;
  };
  const dark = style.colorScheme.includes("dark");
  return { kind: dark ? "dark" : "light", bg: read("--bg", dark ? "#181818" : "#f9f7f4"), text: read("--text", dark ? "#e8e6e3" : "#1a1816"), accent: read("--accent", dark ? "#c879ff" : "#805c29") };
}

function colourInput(label, value, onInput) {
  const row = make("label", "maker-colour");
  const input = make("input");
  input.type = "color";
  input.value = value;
  input.addEventListener("input", () => onInput(input.value));
  row.append(make("span", "setting-label", label), input);
  return row;
}

/**
 * `state()` returns the look settings and `change(patch)` saves a change, as in settings.js. `onShape` is
 * called after a change that adds or removes the made theme, so the picker can redraw its cards.
 */
export function themeMaker(state, change, onShape) {
  const s = strings.settings.maker;
  const box = make("div", "setting-row theme-maker");
  const body = make("div", "maker-body");
  box.append(make("h3", "theme-group-title", s.title), body);

  // The made theme being changed: the chosen one when it is a made theme, else the last one looked at.
  let editing = null;
  const current = (a) => madeTheme(a.customThemes, a.theme) || madeTheme(a.customThemes, editing) || a.customThemes[0] || null;

  // Saves the list with one theme replaced, and makes that theme the chosen one so the page shows it.
  const update = (id, patch) => {
    const a = normalizeAppearance(state());
    editing = id;
    change({ customThemes: a.customThemes.map((t) => (t.id === id ? { ...t, ...patch } : t)), theme: id });
    draw();
  };

  // Adds a theme to the list (the id is made here) and chooses it.
  const add = (theme) => {
    const a = normalizeAppearance(state());
    const id = nextMadeId(a.customThemes);
    editing = id;
    change({ customThemes: [...a.customThemes, { id, ...theme }], theme: id });
    draw();
    onShape();
  };

  function drawCode(t) {
    const code = make("div", "maker-code");
    const copy = make("button", "maker-button", s.copyCode);
    copy.type = "button";
    const note = make("span", "setting-hint maker-note");
    note.setAttribute("role", "status");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(encodeThemeCode(t));
        note.textContent = s.copied;
      } catch {
        note.textContent = s.copyFailed;
      }
    });
    code.append(copy, note);
    return code;
  }

  function drawCheck(t) {
    const list = make("ul", "maker-check");
    list.setAttribute("aria-label", s.checkTitle);
    for (const row of checkContrast(deriveTheme(t))) {
      const item = make("li", row.ok ? "maker-pass" : "maker-fail");
      // Words as well as colour, so a pass and a fail do not depend on seeing the colour.
      item.textContent = `${s.pairs[row.id]}: ${row.ratio.toFixed(1)} (${row.need} ${s.needed}) ${row.ok ? s.pass : s.fail}`;
      list.append(item);
    }
    return list;
  }

  function drawEditor(a, t) {
    if (a.customThemes.length > 1) {
      const which = make("select");
      for (const item of a.customThemes) {
        const option = make("option", "", item.name || s.defaultName);
        option.value = item.id;
        which.append(option);
      }
      which.value = t.id;
      which.setAttribute("aria-label", s.which);
      which.addEventListener("change", () => {
        editing = which.value;
        change({ theme: which.value });
        draw();
        onShape();
      });
      body.append(which);
    }
    const name = make("input");
    name.type = "text";
    name.maxLength = NAME_MAX_LENGTH;
    name.value = t.name;
    name.setAttribute("aria-label", s.name);
    name.placeholder = s.name;
    name.addEventListener("change", () => update(t.id, { name: name.value }));
    const kind = make("select");
    for (const k of ["light", "dark"]) {
      const option = make("option", "", s.kinds[k]);
      option.value = k;
      kind.append(option);
    }
    kind.value = t.kind;
    kind.setAttribute("aria-label", s.kind);
    kind.addEventListener("change", () => {
      update(t.id, { kind: kind.value });
      onShape();
    });
    const remove = make("button", "maker-button", s.remove);
    remove.type = "button";
    remove.addEventListener("click", () => {
      // The made theme goes; if it was the chosen one the app goes back to the plain theme of its kind.
      change({ customThemes: a.customThemes.filter((item) => item.id !== t.id), theme: a.theme === t.id ? (t.kind === "dark" ? "dark" : "light") : a.theme });
      editing = null;
      draw();
      onShape();
    });
    const row = make("div", "maker-row");
    row.append(name, kind, remove);
    body.append(
      row,
      colourInput(s.page, t.bg, (v) => update(t.id, { bg: v })),
      colourInput(s.text, t.text, (v) => update(t.id, { text: v })),
      colourInput(s.accent, t.accent, (v) => update(t.id, { accent: v })),
      make("h4", "maker-subtitle", s.checkTitle),
      drawCheck(t),
      drawCode(t),
    );
  }

  // The names are unique in the list ("My theme", "My theme 2", ...) so the cards can be told apart.
  const newName = (a) => {
    const names = new Set(a.customThemes.map((t) => t.name));
    let name = s.defaultName;
    for (let n = 2; names.has(name); n++) name = `${s.defaultName} ${n}`;
    return name;
  };

  function drawStart(made) {
    const start = make("button", "maker-button", made ? s.makeAnother : s.make);
    start.type = "button";
    start.addEventListener("click", () => add({ name: newName(normalizeAppearance(state())), ...currentColours() }));
    return start;
  }

  function drawImport() {
    const input = make("input");
    input.type = "text";
    input.placeholder = s.codePlaceholder;
    input.setAttribute("aria-label", s.codeLabel);
    input.autocomplete = "off";
    const use = make("button", "maker-button", s.useCode);
    use.type = "button";
    const note = make("span", "setting-hint maker-note");
    note.setAttribute("role", "status");
    use.addEventListener("click", () => {
      const theme = decodeThemeCode(input.value);
      if (!theme) {
        note.textContent = s.badCode;
        return;
      }
      if (normalizeAppearance(state()).customThemes.length >= MAX_MADE) {
        note.textContent = s.tooMany.replace("{n}", String(MAX_MADE));
        return;
      }
      add(theme);
    });
    const row = make("div", "maker-row");
    row.append(input, use);
    body.append(make("h4", "maker-subtitle", s.codeLabel), row, note);
  }

  function draw() {
    body.replaceChildren();
    const a = normalizeAppearance(state());
    const t = current(a);
    if (t) drawEditor(a, t);
    else body.append(make("p", "setting-hint", s.hint));
    // A new theme can be made until the list is full.
    if (a.customThemes.length < MAX_MADE) body.append(drawStart(Boolean(t)));
    else body.append(make("p", "setting-hint", s.tooMany.replace("{n}", String(MAX_MADE))));
    drawImport();
  }
  draw();
  box.redraw = draw;
  return box;
}
