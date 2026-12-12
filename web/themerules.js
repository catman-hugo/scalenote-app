// The theme maker's rules: a theme made of three colours (page, text, accent) and a kind (light or
// dark) is turned into the full set of colours the app needs, checked for contrast, and packed into
// a short code that can be shared. Kept apart from the screens so every rule can be tested.
//
// Nothing here trusts its input: a code or a saved theme comes from a file or from another person.

const HEX = /^#[0-9a-f]{6}$/;
export const CODE_PREFIX = "SN1.";
// A code is a few hundred characters at most; anything longer is not one of ours.
export const CODE_MAX_LENGTH = 400;
export const NAME_MAX_LENGTH = 24;

// The colours a custom theme sets on the page, in the same names themes.css uses.
export const TOKENS = ["--bg", "--bg-side", "--bg-hover", "--bg-code", "--text", "--text-soft", "--line", "--accent", "--accent-text", "--accent-soft", "--warn-bg", "--warn-text", "--bad", "--kind-ok", "--kind-warn", "--kind-info", "--highlight"];

// Colours that are not part of the three the person picks. They are the ones of the built-in Light
// and Dark themes, and are nudged below until they are readable on the new page colour.
const FIXED = {
  light: { warnBg: "#fbeeda", warnText: "#5c3a00", bad: "#a3231b", ok: "#296c36", warn: "#8e5100", info: "#1f5fa8", highlight: "#fbe58a" },
  dark: { warnBg: "#3d3018", warnText: "#f2d9a6", bad: "#d76a64", ok: "#7fd18f", warn: "#f0b45a", info: "#8fbcf0", highlight: "#4d3d00" },
};

export function isHex(value) {
  return typeof value === "string" && HEX.test(value);
}

function parse(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function toHex(channels) {
  return `#${channels.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

/** The colour `amount` (0 to 1) of the way from `a` to `b`. */
export function mix(a, b, amount) {
  const [x, y] = [parse(a), parse(b)];
  return toHex(x.map((c, i) => c + (y[i] - c) * amount));
}

function luminance(hex) {
  const [r, g, b] = parse(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, from 1 (the same) to 21 (black on white). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Moves `colour` towards white or black (whichever the page needs: the opposite of its kind) in small
 * steps until it reaches `need` against every surface, or until it cannot go further.
 */
function nudge(colour, surfaces, need, kind) {
  const target = kind === "light" ? "#000000" : "#ffffff";
  let result = colour;
  for (let step = 0; step <= 20 && !surfaces.every((s) => contrast(result, s) >= need); step += 1) {
    result = mix(colour, target, step / 20);
  }
  return result;
}

/** The text colour on top of the accent: white or near-black, whichever reads better. */
function onAccent(accent) {
  return contrast("#ffffff", accent) >= contrast("#15121f", accent) ? "#ffffff" : "#15121f";
}

/**
 * The accent has to read on the page and also carry its own label (white or near-black text on top of
 * it). A mid-tone accent can fail the second, so it is moved further the same way until both hold.
 */
function fitAccent(colour, surfaces, kind) {
  const target = kind === "light" ? "#000000" : "#ffffff";
  const ok = (c) => surfaces.every((s) => contrast(c, s) >= 4.5) && contrast(onAccent(c), c) >= 4.5;
  let result = colour;
  for (let step = 0; step <= 20 && !ok(result); step += 1) result = mix(colour, target, step / 20);
  return result;
}

/**
 * The faint tint of the accent used for chosen rows. Its strength is lowered until the strongest
 * possible text (black on light, white on dark) still reads on it, so the text colour can be fixed later.
 */
function softAccent(bg, accent, kind) {
  const extreme = kind === "light" ? "#000000" : "#ffffff";
  let amount = 0.18;
  while (amount > 0.02 && contrast(extreme, mix(bg, accent, amount)) < 7.5) amount -= 0.02;
  return mix(bg, accent, amount);
}

/** Reads a saved or received custom theme. Returns null unless every part is valid. */
export function normalizeCustomTheme(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = raw.kind === "light" || raw.kind === "dark" ? raw.kind : null;
  if (!kind || !isHex(raw.bg) || !isHex(raw.text) || !isHex(raw.accent)) return null;
  // Only plain letters, digits, spaces and a few marks: a name is shown in the interface.
  const name = String(raw.name ?? "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, NAME_MAX_LENGTH);
  return { name, kind, bg: raw.bg, text: raw.text, accent: raw.accent };
}

/** The full set of colours for a custom theme (`{ "--bg": "#…", … }`). */
export function deriveTheme(theme) {
  const t = normalizeCustomTheme(theme);
  if (!t) return null;
  const light = t.kind === "light";
  const fixed = FIXED[t.kind];
  const bg = t.bg;
  // The side bar and the hover colour step away from the page, towards the text colour.
  const side = mix(bg, t.text, light ? 0.07 : 0.05);
  const hover = mix(bg, t.text, light ? 0.1 : 0.09);
  const code = light ? mix(bg, "#ffffff", 0.6) : mix(bg, t.text, 0.03);
  const surfaces = [bg, side, hover];
  const highlight = fixed.highlight;
  // The accent is settled first because the soft accent (a tint of it) and the highlight are also
  // surfaces that text sits on, so the text colour is nudged against all of them.
  const accent = fitAccent(t.accent, surfaces, t.kind);
  const accentSoft = softAccent(bg, accent, t.kind);
  const text = nudge(t.text, [...surfaces, code, accentSoft, highlight], 7, t.kind);
  const soft = nudge(mix(text, bg, 0.3), surfaces, 4.5, t.kind);
  return {
    "--bg": bg,
    "--bg-side": side,
    "--bg-hover": hover,
    "--bg-code": code,
    "--text": text,
    "--text-soft": soft,
    "--line": mix(bg, text, 0.22),
    "--accent": accent,
    "--accent-text": onAccent(accent),
    "--accent-soft": accentSoft,
    "--warn-bg": fixed.warnBg,
    "--warn-text": fixed.warnText,
    "--bad": nudge(fixed.bad, surfaces, 4.5, t.kind),
    "--kind-ok": nudge(fixed.ok, surfaces, 4.5, t.kind),
    "--kind-warn": nudge(fixed.warn, surfaces, 4.5, t.kind),
    "--kind-info": nudge(fixed.info, surfaces, 4.5, t.kind),
    "--highlight": highlight,
  };
}

/**
 * The contrast check: each pair that carries text, with its ratio, the ratio it needs and whether it
 * passes. The needs are the same as the ones tests/themes.test.mjs holds the built-in themes to.
 * `colours` is the output of deriveTheme, so the check also shows what the nudging could not fix.
 */
export function checkContrast(colours) {
  if (!colours) return [];
  const pairs = [
    ["text", "--text", "--bg", 7],
    ["softText", "--text-soft", "--bg", 4.5],
    ["sideText", "--text", "--bg-side", 7],
    ["hoverText", "--text-soft", "--bg-hover", 4.5],
    ["accent", "--accent", "--bg", 4.5],
    ["onAccent", "--accent-text", "--accent", 4.5],
    ["accentSoft", "--text", "--accent-soft", 7],
    ["code", "--text", "--bg-code", 7],
    ["highlight", "--text", "--highlight", 7],
    ["warning", "--warn-text", "--warn-bg", 4.5],
  ];
  return pairs.map(([id, fg, bgToken, need]) => {
    const ratio = contrast(colours[fg], colours[bgToken]);
    return { id, ratio: Math.round(ratio * 100) / 100, need, ok: ratio >= need };
  });
}

/** True when every pair in the check passes. */
export function readable(colours) {
  return checkContrast(colours).every((row) => row.ok);
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const binary = atob(padded);
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** A shareable code for a theme: "SN1." and the theme as url-safe text. Returns "" for an invalid theme. */
export function encodeThemeCode(theme) {
  const t = normalizeCustomTheme(theme);
  if (!t) return "";
  const body = JSON.stringify({ n: t.name, k: t.kind === "light" ? "l" : "d", b: t.bg, t: t.text, a: t.accent });
  return CODE_PREFIX + toBase64Url(body);
}

/**
 * Reads a code someone pasted. Returns the theme, or null when the text is not a valid code. It
 * never throws and never accepts a colour that is not six hex digits, so a code can only ever
 * set the three colours and a short name.
 */
export function decodeThemeCode(code) {
  if (typeof code !== "string") return null;
  const text = code.trim();
  if (text.length > CODE_MAX_LENGTH || !text.startsWith(CODE_PREFIX)) return null;
  try {
    const data = JSON.parse(fromBase64Url(text.slice(CODE_PREFIX.length)));
    if (!data || typeof data !== "object") return null;
    return normalizeCustomTheme({ name: data.n, kind: data.k === "l" ? "light" : data.k === "d" ? "dark" : "", bg: data.b, text: data.t, accent: data.a });
  } catch {
    return null;
  }
}
