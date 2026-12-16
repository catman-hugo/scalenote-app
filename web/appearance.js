// The look settings: theme, text size, editor width and list width. Kept apart from the
// screens so the rules (what values are allowed, how they reach the page) can be tested.

import { DEFAULT_LAYOUT, normalizeLayout } from "./layoutrules.js";
import { TOKENS, deriveTheme, normalizeCustomTheme } from "./themerules.js";

// Themes the person makes in the theme maker (themerules.js) are kept in `customThemes`, each with an id
// like "custom-2" (the one made before 0.8.10 keeps the id "custom"). They are not in THEMES, which lists
// the built-in blocks of themes.css, but each can be the chosen theme and the chosen light or dark theme.
export const MAX_MADE = 8;
export const isMadeId = (name) => typeof name === "string" && /^custom(-[0-9]{1,3})?$/.test(name);
export const madeTheme = (list, id) => (isMadeId(id) && list.find((t) => t.id === id)) || null;

/** The next id no made theme uses yet. */
export function nextMadeId(list) {
  for (let n = 1; ; n++) if (!list.some((t) => t.id === `custom-${n}`)) return `custom-${n}`;
}

/**
 * Reads the saved list of made themes from untrusted json: a theme with a wrong part, a wrong or
 * repeated id, or past MAX_MADE is dropped. Settings from before 0.8.10 had one `customTheme`; it is
 * used (with the id "custom") only when there is no list yet.
 */
export function normalizeMadeThemes(list, legacy) {
  const source = Array.isArray(list) ? list : legacy ? [{ ...legacy, id: "custom" }] : [];
  const out = [];
  for (const raw of source) {
    if (out.length >= MAX_MADE) break;
    const theme = normalizeCustomTheme(raw);
    if (!theme || !isMadeId(raw.id) || out.some((t) => t.id === raw.id)) continue;
    out.push({ id: raw.id, ...theme });
  }
  return out;
}
export const THEMES = ["system", "light", "dark", "sepia", "midnight", "sage", "forest", "lavender", "dusk", "white", "black"];
// Whether each named theme is a light or a dark one. A test compares this with the colour scheme
// each block in themes.css declares. The order is the order of the cards: matching colours sit above each
// other (Sage over Forest, Lavender over Dusk) and the two true themes come last., so the two cannot drift apart.
export const THEME_KIND = { light: "light", sepia: "light", sage: "light", lavender: "light", white: "light", dark: "dark", midnight: "dark", forest: "dark", dusk: "dark", black: "dark" };
export const LIGHT_THEMES = Object.keys(THEME_KIND).filter((t) => THEME_KIND[t] === "light");
export const DARK_THEMES = Object.keys(THEME_KIND).filter((t) => THEME_KIND[t] === "dark");

// Percent of the normal text size. Everything is sized in rem, so one number scales the app.
export const FONT_SIZES = [80, 90, 100, 112, 125];
// Width of the note column. "full" lets it use all the room.
export const EDITOR_WIDTHS = { narrow: "36rem", medium: "46rem", wide: "60rem", full: "none" };
// Zoom of the whole window, in percent (Ctrl +, Ctrl -, Ctrl 0). On a computer the window's own
// zoom is used, so everything grows together, drawings included; on Android, where the window
// cannot zoom, the text and everything sized by it grow instead.
export const ZOOMS = [80, 90, 100, 110, 125, 150, 175, 200];
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 420;
export const SIDEBAR_STEP = 20;

// `theme` is "system" (Auto) or one fixed theme. `lightTheme` and `darkTheme` are the themes used in light
// and dark mode, and by Auto when the system is light or dark.
export const DEFAULT_APPEARANCE = { theme: "system", lightTheme: "light", darkTheme: "dark", customThemes: [], layout: DEFAULT_LAYOUT, fontSize: 100, editorWidth: "medium", sidebarWidth: 280, zoom: 100 };

/** "light" or "dark" for a theme name, a made one included (its kind is part of the saved theme). */
export function kindOf(name, customThemes) {
  if (isMadeId(name)) return madeTheme(customThemes || [], name)?.kind ?? null;
  return THEME_KIND[name] || null;
}

/** Reads the look settings from untrusted json: anything not allowed becomes the default. */
export function normalizeAppearance(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_APPEARANCE;
  const width = Number(source.sidebarWidth);
  // A made theme only counts when every part of it is valid; a chosen one that is gone falls back.
  const customThemes = normalizeMadeThemes(source.customThemes, source.customTheme);
  const fits = (name, kind) => kindOf(name, customThemes) === kind;
  const theme = THEMES.includes(source.theme) || madeTheme(customThemes, source.theme) ? source.theme : d.theme;
  // A fixed theme is also the one chosen for its kind, so the picker never shows another card as chosen.
  let lightTheme = fits(source.lightTheme, "light") ? source.lightTheme : d.lightTheme;
  let darkTheme = fits(source.darkTheme, "dark") ? source.darkTheme : d.darkTheme;
  if (kindOf(theme, customThemes) === "light") lightTheme = theme;
  if (kindOf(theme, customThemes) === "dark") darkTheme = theme;
  return {
    theme,
    lightTheme,
    darkTheme,
    customThemes,
    layout: normalizeLayout(source.layout),
    fontSize: FONT_SIZES.includes(source.fontSize) ? source.fontSize : d.fontSize,
    editorWidth: Object.hasOwn(EDITOR_WIDTHS, source.editorWidth) ? source.editorWidth : d.editorWidth,
    sidebarWidth: Number.isFinite(width) ? Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width / SIDEBAR_STEP) * SIDEBAR_STEP)) : d.sidebarWidth,
    zoom: ZOOMS.includes(source.zoom) ? source.zoom : d.zoom,
  };
}

/** The next zoom step up (`step` 1) or down (-1) from `zoom`, staying between the smallest and largest. */
export function nextZoom(zoom, step) {
  const at = ZOOMS.indexOf(ZOOMS.includes(zoom) ? zoom : 100);
  return ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + step))];
}

/** "auto", "light" or "dark": which of the three the person picked in the mode switch. */
export function modeOf(appearance) {
  const { theme, customThemes } = normalizeAppearance(appearance);
  return theme === "system" ? "auto" : kindOf(theme, customThemes);
}

/** The change to make when a mode is picked. Light and dark use the theme chosen for them. */
export function pickMode(appearance, mode) {
  const a = normalizeAppearance(appearance);
  if (mode === "light") return { theme: a.lightTheme };
  if (mode === "dark") return { theme: a.darkTheme };
  return { theme: "system" };
}

/**
 * The change to make when a theme card is picked. The card becomes the choice for its kind. In Auto the
 * mode stays Auto (the card is used when the system is of that kind); in light or dark mode the page
 * switches to the card at once, which also changes the mode if the card is of the other kind.
 */
export function pickTheme(appearance, name) {
  const a = normalizeAppearance(appearance);
  const kind = kindOf(name, a.customThemes);
  if (!kind) return {};
  const patch = kind === "light" ? { lightTheme: name } : { darkTheme: name };
  if (a.theme !== "system") patch.theme = name;
  return patch;
}

/** The theme the page shows now. `systemDark` says whether the system is set to dark. */
export function effectiveTheme(appearance, systemDark) {
  const a = normalizeAppearance(appearance);
  if (a.theme !== "system") return a.theme;
  return systemDark ? a.darkTheme : a.lightTheme;
}

function systemIsDark() {
  return typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Calls `redraw` when the system switches between light and dark (it matters in Auto). Returns a stop function. */
export function followSystem(redraw) {
  if (typeof globalThis.matchMedia !== "function") return () => {};
  const query = globalThis.matchMedia("(prefers-color-scheme: dark)");
  query.addEventListener("change", redraw);
  return () => query.removeEventListener("change", redraw);
}

/** Puts the settings on the page. `root` is the <html> element. */
export function applyAppearance(root, appearance) {
  const a = normalizeAppearance(appearance);
  // The attribute is always set, also in Auto (then from the system's light or dark setting), so
  // the Light card always looks like Light. Without it the page fell back to the older built-in
  // colours in style.css, which are nearly white, so Auto with Light and Dark looked like True white.
  const shown = effectiveTheme(a, systemIsDark());
  // A made theme sits on the built-in theme of its kind (so every rule written for light or dark still
  // applies) and puts its own colours over it as inline properties. A built-in theme removes them again.
  const made = madeTheme(a.customThemes, shown);
  const colours = made ? deriveTheme(made) : null;
  root.setAttribute("data-theme", made ? made.kind : shown);
  for (const token of TOKENS) {
    if (colours) root.style.setProperty(token, colours[token]);
    else root.style.removeProperty?.(token);
  }
  if (colours) root.setAttribute("data-custom", "true");
  else root.removeAttribute?.("data-custom");
  // The chosen size times the screen's own scale (style.css makes it smaller on a phone). The
  // browser works this out again whenever the window changes size or the phone is turned.
  root.style.fontSize = `calc(${a.fontSize}% * var(--screen-scale, 1) * var(--zoom, 1))`;
  root.style.setProperty("--editor-width", EDITOR_WIDTHS[a.editorWidth]);
  root.style.setProperty("--sidebar-width", `${a.sidebarWidth}px`);
}
