// Tests the theme maker's rules with the real functions: the colours made from three picked colours
// are readable, the contrast check tells the truth, and a shared code can only carry a valid theme.
import test from "node:test";
import assert from "node:assert/strict";
import { CODE_MAX_LENGTH, CODE_PREFIX, CODE_PREFIX_MORE, EXTRAS, TOKENS, checkContrast, contrast, decodeThemeCode, deriveTheme, encodeThemeCode, fixTheme, mix, normalizeCustomTheme, readable } from "../web/themerules.js";

const LIGHT = { name: "Paper", kind: "light", bg: "#f4efe6", text: "#2b2b2b", accent: "#2f6f5e" };
const DARK = { name: "Ink", kind: "dark", bg: "#10141c", text: "#dfe6f0", accent: "#4aa3ff" };

test("contrast is 21 for black on white and 1 for the same colour", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  assert.equal(contrast("#336699", "#336699"), 1);
});

test("mix goes from one colour to the other", () => {
  assert.equal(mix("#000000", "#ffffff", 0), "#000000");
  assert.equal(mix("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
});

for (const theme of [LIGHT, DARK]) {
  test(`a ${theme.kind} theme gets every colour, all solid, and passes the contrast check`, () => {
    const colours = deriveTheme(theme);
    for (const token of TOKENS) assert.match(colours[token], /^#[0-9a-f]{6}$/, token);
    assert.equal(Object.keys(colours).length, TOKENS.length);
    const failed = checkContrast(colours).filter((row) => !row.ok);
    assert.deepEqual(failed, []);
  });
}

test("a text colour that is too faint is nudged until it is readable", () => {
  const colours = deriveTheme({ kind: "light", bg: "#ffffff", text: "#cccccc", accent: "#0066cc" });
  assert.ok(contrast(colours["--text"], colours["--bg"]) >= 7);
});

test("the check reports a pair that cannot pass, instead of hiding it", () => {
  const colours = { ...deriveTheme(LIGHT), "--text-soft": "#f4efe6" };
  const rows = checkContrast(colours);
  assert.equal(rows.find((r) => r.id === "softText").ok, false);
  assert.equal(readable(colours), false);
  assert.equal(readable(deriveTheme(LIGHT)), true);
});

test("a theme code round-trips and keeps the three colours, the kind and the name", () => {
  const code = encodeThemeCode(LIGHT);
  assert.ok(code.startsWith(CODE_PREFIX));
  assert.deepEqual(decodeThemeCode(code), LIGHT);
  assert.deepEqual(decodeThemeCode(`  ${encodeThemeCode(DARK)}\n`), DARK);
});

test("a name with accents and other letters survives a code", () => {
  const theme = { ...LIGHT, name: "Café Ünï" };
  assert.equal(decodeThemeCode(encodeThemeCode(theme)).name, "Café Ünï");
});

test("codes that are not ours are refused without throwing", () => {
  const good = encodeThemeCode(LIGHT);
  const b64 = (obj) => CODE_PREFIX + Buffer.from(JSON.stringify(obj)).toString("base64url");
  const bad = [
    "", "SN1.", "SN3." + good.slice(4), "hello", good.slice(0, -3), `${good}!!`,
    "SN1." + "A".repeat(CODE_MAX_LENGTH),
    b64({ n: "x", k: "l", b: "red", t: "#000000", a: "#ffffff" }),
    b64({ n: "x", k: "l", b: "url(javascript:1)", t: "#000000", a: "#ffffff" }),
    b64({ n: "x", k: "q", b: "#000000", t: "#ffffff", a: "#ff0000" }),
    b64([1, 2, 3]), b64(null), b64("text"),
  ];
  for (const code of bad) assert.equal(decodeThemeCode(code), null, code.slice(0, 40));
  for (const value of [undefined, null, 5, {}, []]) assert.equal(decodeThemeCode(value), null);
});

const FULL = { ...LIGHT, side: "#dfe8dc", row: "#cfe0d6", code: "#ffffff", mark: "#ffe08a", soft: "#4d5a52", line: "#b9c4ba" };

test("picked colours are used as they are, and the others are still worked out", () => {
  const colours = deriveTheme(FULL);
  for (const [key, token] of EXTRAS) assert.equal(colours[token], FULL[key], key);
  const one = deriveTheme({ ...LIGHT, side: "#dfe8dc" });
  assert.equal(one["--bg-side"], "#dfe8dc");
  assert.equal(one["--bg-code"], deriveTheme(LIGHT)["--bg-code"]);
  assert.equal(normalizeCustomTheme({ ...LIGHT, side: "red" }).side, undefined);
});

test("a theme with more colours gets the newer kind of code, one with three keeps the old kind", () => {
  const code = encodeThemeCode(FULL);
  assert.ok(code.startsWith(CODE_PREFIX_MORE) && code.length <= CODE_MAX_LENGTH);
  assert.deepEqual(decodeThemeCode(code), FULL);
  assert.ok(encodeThemeCode({ ...FULL, name: "\u{10400}".repeat(12) }).length <= CODE_MAX_LENGTH);
  assert.ok(encodeThemeCode(LIGHT).startsWith(CODE_PREFIX));
  const b64 = (prefix, more) => prefix + Buffer.from(JSON.stringify({ n: "x", k: "l", b: "#ffffff", t: "#000000", a: "#004488", ...more })).toString("base64url");
  assert.equal(decodeThemeCode(b64(CODE_PREFIX_MORE, { s: "url(x)" })), null);
  assert.equal(decodeThemeCode(b64(CODE_PREFIX, { s: "#123456" })).side, undefined);
});

test("Fix it makes any theme readable, and leaves a readable one alone", () => {
  assert.deepEqual(fixTheme(FULL), FULL);
  // One wrong colour is repaired, the good picks stay.
  const fixed = fixTheme({ ...FULL, soft: "#d5d5d5" });
  assert.ok(readable(deriveTheme(fixed)));
  assert.deepEqual([fixed.side, fixed.row, fixed.bg], [FULL.side, FULL.row, FULL.bg]);
  let seed = 99;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const hex = () => `#${Math.floor(rand() * 0xffffff).toString(16).padStart(6, "0")}`;
  for (let i = 0; i < 400; i += 1) {
    const theme = { name: "x", kind: rand() < 0.5 ? "light" : "dark", bg: hex(), text: hex(), accent: hex() };
    for (const [key] of EXTRAS) if (rand() < 0.5) theme[key] = hex();
    assert.ok(readable(deriveTheme(fixTheme(theme))), JSON.stringify(theme));
  }
});

test("a name cannot carry markup or be long", () => {
  const theme = normalizeCustomTheme({ ...LIGHT, name: "<img src=x onerror=1>" + "a".repeat(100) });
  assert.doesNotMatch(theme.name, /[<>=]/);
  assert.ok(theme.name.length <= 24);
  assert.equal(normalizeCustomTheme({ ...LIGHT, bg: "#fff" }), null);
  assert.equal(normalizeCustomTheme({ ...LIGHT, kind: "grey" }), null);
  assert.equal(deriveTheme(null), null);
  assert.equal(encodeThemeCode({ kind: "light" }), "");
});

test("a few thousand random themes, with a page colour that fits their kind, always come out readable", () => {
  let seed = 12345;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const hex = () => `#${Math.floor(rand() * 0xffffff).toString(16).padStart(6, "0")}`;
  const stuck = [];
  for (let i = 0; i < 3000; i += 1) {
    const kind = rand() < 0.5 ? "light" : "dark";
    // A light page is a colour pulled towards white, a dark one towards black.
    const bg = mix(hex(), kind === "light" ? "#ffffff" : "#000000", 0.75);
    const theme = { kind, bg, text: hex(), accent: hex() };
    const rows = checkContrast(deriveTheme(theme)).filter((r) => !r.ok);
    if (rows.length) stuck.push({ theme, rows: rows.map((r) => r.id) });
  }
  assert.deepEqual(stuck.slice(0, 3), []);
});

test("a page colour that does not fit its kind is reported by the check, not hidden", () => {
  // A mid-grey page cannot hold text at 7 to 1 whichever way the text is moved.
  const rows = checkContrast(deriveTheme({ kind: "light", bg: "#808080", text: "#ffffff", accent: "#ff0000" }));
  assert.ok(rows.some((r) => !r.ok));
});
