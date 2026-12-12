// The theme maker on the Look tab: make a theme from three colours, see the contrast check as it
// changes, share it as a code, or use a code someone sent. The rules are in themerules.js; this file
// only draws them. Every sentence comes from strings.js.

import { CUSTOM, normalizeAppearance } from "./appearance.js";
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

  const update = (patch) => {
    const a = normalizeAppearance(state());
    change({ customTheme: { ...a.customTheme, ...patch }, theme: CUSTOM });
    draw();
  };

  function drawCode(a) {
    const code = make("div", "maker-code");
    const copy = make("button", "maker-button", s.copyCode);
    copy.type = "button";
    const note = make("span", "setting-hint maker-note");
    note.setAttribute("role", "status");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(encodeThemeCode(a.customTheme));
        note.textContent = s.copied;
      } catch {
        note.textContent = s.copyFailed;
      }
    });
    code.append(copy, note);
    return code;
  }

  function drawCheck(a) {
    const list = make("ul", "maker-check");
    list.setAttribute("aria-label", s.checkTitle);
    for (const row of checkContrast(deriveTheme(a.customTheme))) {
      const item = make("li", row.ok ? "maker-pass" : "maker-fail");
      // Words as well as colour, so a pass and a fail do not depend on seeing the colour.
      item.textContent = `${s.pairs[row.id]}: ${row.ratio.toFixed(1)} (${row.need} ${s.needed}) ${row.ok ? s.pass : s.fail}`;
      list.append(item);
    }
    return list;
  }

  function drawEditor(a) {
    const t = a.customTheme;
    const name = make("input");
    name.type = "text";
    name.maxLength = NAME_MAX_LENGTH;
    name.value = t.name;
    name.setAttribute("aria-label", s.name);
    name.placeholder = s.name;
    name.addEventListener("change", () => update({ name: name.value }));
    const kind = make("select");
    for (const k of ["light", "dark"]) {
      const option = make("option", "", s.kinds[k]);
      option.value = k;
      kind.append(option);
    }
    kind.value = t.kind;
    kind.setAttribute("aria-label", s.kind);
    kind.addEventListener("change", () => {
      update({ kind: kind.value });
      onShape();
    });
    const remove = make("button", "maker-button", s.remove);
    remove.type = "button";
    remove.addEventListener("click", () => {
      // The made theme goes; if it was the chosen one the app goes back to the plain theme of its kind.
      change({ customTheme: null, theme: a.theme === CUSTOM ? (t.kind === "dark" ? "dark" : "light") : a.theme });
      draw();
      onShape();
    });
    const row = make("div", "maker-row");
    row.append(name, kind, remove);
    body.append(
      row,
      colourInput(s.page, t.bg, (v) => update({ bg: v })),
      colourInput(s.text, t.text, (v) => update({ text: v })),
      colourInput(s.accent, t.accent, (v) => update({ accent: v })),
      make("h4", "maker-subtitle", s.checkTitle),
      drawCheck(a),
      drawCode(a),
    );
  }

  function drawStart() {
    const start = make("button", "maker-button", s.make);
    start.type = "button";
    start.addEventListener("click", () => {
      change({ customTheme: { name: s.defaultName, ...currentColours() }, theme: CUSTOM });
      draw();
      onShape();
    });
    body.append(make("p", "setting-hint", s.hint), start);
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
      change({ customTheme: theme, theme: CUSTOM });
      draw();
      onShape();
    });
    const row = make("div", "maker-row");
    row.append(input, use);
    body.append(make("h4", "maker-subtitle", s.codeLabel), row, note);
  }

  function draw() {
    body.replaceChildren();
    const a = normalizeAppearance(state());
    if (a.customTheme) drawEditor(a);
    else drawStart();
    drawImport();
  }
  draw();
  return box;
}
