// The drawing of a page: what an item on it is, how it is read from and written to the page's
// `.canvas.json` file, and the geometry that erasing and selecting need. No page or screen code
// in here, so the tests can load it on their own.
//
// An item is one of:
//   pen / highlighter  a stroke: colour, width and a list of [x, y, pressure] points
//   shape              a line, arrow, rectangle or ellipse between two corners
//   note               a sticky note: a coloured box with some text
//
// The file is untrusted text (another program or an older version may have written it), so it
// is read by one strict function. If anything in it is wrong the drawing is NOT used and NOT
// saved over: the screen shows it read-only. Dropping the bad items and saving would silently
// destroy them.
//
// Coordinates are in "canvas units" on an unbounded sheet, not in screen pixels, so a drawing
// looks the same at any zoom or window size. Pressure is 0 to 1.
//
// File versions: format 1 (0.4.0) holds pen strokes only, under the key "strokes". Format 2 holds
// every kind of item under the key "items". A drawing with only pen strokes is still written as
// format 1, so an older ScaleNote on another device can keep opening it. Format 3 (0.4.5) is a
// format 2 drawing that also has a paper (rule or grid lines) and/or a page colour; it is only
// written when one of them is set, and an older ScaleNote shows it read-only instead of saving
// over it and losing the paper.

// Format 4 (0.4.7) is a drawing in which a pen or highlighter stroke has a `clip`: the figure the
// stroke was cut to when it was drawn. It is only written when a clip exists; an older ScaleNote
// shows it read-only, because opening and saving it there would drop the cut and show the overshoot.

// Format 5 (0.4.10) is a drawing that also has `ink`: strokes drawn over the text of the page. Each
// one belongs to a block of the text and its points are fractions of that block, so it stays on its
// words at any window width. It is only written when there is such ink; an older ScaleNote shows it
// read-only, because opening and saving it there would drop the ink.

// Format 7 (0.7.0) is a drawing that also has `animations`: boxes of steps that a page shows one
// after another (see the section on animations below). It is only written when the page has an
// animation; an older ScaleNote sees a newer format and shows the drawing read-only, so it never
// saves over the steps.

// Format 8 (1.0.3) is a drawing that keeps its own ready-made pens (`pens`, up to five), or whose
// paper lines have their own colour: `lineAcross` for the
// horizontal lines, `lineDown` for the vertical ones (the margin line of rule lines too), each the
// name of a pen colour. It is only written when one of these is there; an older ScaleNote shows the
// drawing read-only, because opening and saving it there would drop them.

export const FORMAT = 8;
export const LINE_KEYS = ["lineAcross", "lineDown"];
export const MAX_PENS = 5;
// The pen colours, in the order of the picker, along the colour wheel then the greys: rows of six, the last row with white (0.8.5, true
// white #ffffff; "silver" is a light grey). A drawing that uses white opens read-only in a version
// before 0.8.5, like any colour that version does not know, so it is never saved over. The first
// version had only ink, red, blue, green, orange and purple; those names still mean the same
// colour family, so older drawings open as before (a little brighter than they were).
export const PEN_COLOURS = [
  "red", "orange", "yellow", "lime", "green", "sky",
  "blue", "navy", "indigo", "purple", "raspberry", "pink",
  "ink", "charcoal", "grey", "silver", "white",
];
// Six line widths, picked with a slider. 0.7.11 added a finer line (1) for small labels and
// dropped the thickest (12); 0.8.2 brought that one back, because it was in use. Any width up to
// 100 is a valid file; a width that is not a stop is shown at the nearest one.
export const PEN_WIDTHS = [1, 2, 4, 6, 8, 12];
// The width a new drawing starts with: the medium line, 4, as before.
export const DEFAULT_PEN_WIDTH = 4;
export function nearestWidthStop(width) {
  let best = 0;
  PEN_WIDTHS.forEach((value, index) => {
    if (Math.abs(value - width) < Math.abs(PEN_WIDTHS[best] - width)) best = index;
  });
  return best;
}

// A width typed into the box under the slider can be anything between the stops, and a bit past
// both ends. `factor` is how much wider the tool in hand draws than the stored width (a
// highlighter is wider), so the box always shows and takes what is really drawn.
export const WIDTH_LIMITS = { min: 0.5, max: 100 };
export function parseWidth(text, factor = 1) {
  // A comma is taken as well as a point: that is how decimals are written in many countries.
  const match = /^\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:px)?\s*$/i.exec(String(text));
  if (!match) return null;
  const width = Number(match[1].replace(",", ".")) / factor;
  if (!(width > 0)) return null;
  return Math.min(WIDTH_LIMITS.max, Math.max(WIDTH_LIMITS.min, Math.round(width * 100) / 100));
}
export const widthText = (width, factor = 1) => String(Math.round(width * factor * 100) / 100);
export const SHAPES = ["line", "arrow", "rect", "ellipse"];
// A highlighter line is this many times as wide as the pen line of the same width setting.
export const HIGHLIGHT_FACTOR = 4;
export const NOTE = { width: 180, minHeight: 60, padding: 8, fontSize: 14, lineHeight: 19 };
export const LIMITS = {
  items: 20_000,
  pointsPerStroke: 5_000,
  totalPoints: 1_000_000,
  coordinate: 1_000_000,
  noteText: 2_000,
  noteMin: 20,
  noteMax: 2_000,
};

// ---- paper and page colour ----
// The paper is the lines behind the drawing: none, rule lines (with a margin line) or a grid, each
// in four spacings from tight to wide. The spacings are multiples of the shape grid, so a shape
// that snapped to the grid sits exactly on a line of it. They are in drawing space, so they zoom
// and move with the drawing. Like OneNote, the paper belongs to the page, not to the app.
export const PAPERS = ["none", "rule-1", "rule-2", "rule-3", "rule-4", "grid-1", "grid-2", "grid-3", "grid-4"];
const PAPER_STEPS = [20, 40, 60, 80];
// Where the margin line of rule lines runs, in drawing units from the left edge of the sheet.
export const MARGIN_X = 60;

/** `{ kind: "rule" | "grid", step }` for a paper, or null for none (or a name that is not a paper). */
export function paperLayout(paper) {
  const match = /^(rule|grid)-([1-4])$/.exec(paper);
  return match ? { kind: match[1], step: PAPER_STEPS[Number(match[2]) - 1] } : null;
}

// The 16 page colours, in the order of the picker (four rows of four, like OneNote's). A page
// colour is stored by name and turned into a real colour here, for the theme that is showing:
// on a light theme it is exactly OneNote's colour (very pale, so the ruled lines stay easy to
// see; tinting it with the theme made it darker and hid them), on a dark one a dark tint is
// mixed into the theme's background. The light values were measured from OneNote.
export const PAGE_COLOURS = [
  "none",
  "sky", "aqua", "mint", "rose",
  "periwinkle", "frost", "meadow", "blush",
  "iris", "fog", "pistachio", "sand",
  "lilac", "orchid", "cream", "peach",
];
const LIGHT_TINTS = [
  "#ecf3fa", "#eef8f6", "#f1f9f3", "#fceeee",
  "#eef1f9", "#f0f8fa", "#f2f9ed", "#fdf5f5",
  "#f2f1f9", "#f5f7f9", "#f5f9eb", "#f6ede6",
  "#f9f1f8", "#fdeff7", "#fef8e6", "#fcf3ea",
];
// How much of the dark tint replaces the theme's own dark background.
const DARK_MIX = 0.75;
const DARK_TINTS = [
  "#0b1b30", "#0b1f1e", "#0c2415", "#2b0f10",
  "#14183a", "#0a1e20", "#162010", "#2a1012",
  "#1c1838", "#14141c", "#1e1e0e", "#2a1c14",
  "#2a1030", "#2c0f34", "#221c08", "#2a1a0a",
];

function toRgb(hex) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!match) return null;
  const full = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
}
const toHex = (rgb) => "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const isLightColour = (rgb) => (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 > 0.5;

// Relative luminance and contrast as in WCAG 2 (https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio).
const channel = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (rgb) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** The contrast a pen line needs on a dark page (WCAG's level for graphics). */
export const INK_CONTRAST = 3;

/**
 * The colour a pen line is drawn in on `background`. On a dark page, a pen colour too dark to see
 * (charcoal, navy, indigo) is mixed with white just until it can be seen, so writing done on a
 * light page does not vanish when the page turns dark. On a light page the colour is kept as it
 * is: the light colours there (silver, yellow) are faint on purpose. Only the drawing changes;
 * the stored colour name stays the same.
 */
export function readableInk(colour, background) {
  const ink = toRgb(colour);
  const page = toRgb(background);
  if (!ink || !page || isLightColour(page) || contrast(ink, page) >= INK_CONTRAST) return colour;
  for (let step = 1; step <= 10; step++) {
    const mixed = ink.map((v) => v + (255 - v) * (step / 10));
    if (contrast(mixed, page) >= INK_CONTRAST) return toHex(mixed);
  }
  return "#ffffff";
}

/** Whether a background colour (a "#rrggbb" string) is light. A colour that cannot be read counts as light. */
export function isLightBackground(background) {
  const rgb = toRgb(background);
  return rgb ? isLightColour(rgb) : true;
}

/** The colour of the page for a page-colour name on a theme background; the background itself for "none". */
export function pageFill(name, background) {
  const at = PAGE_COLOURS.indexOf(name);
  const base = toRgb(background);
  if (at < 1 || !base) return background;
  if (isLightColour(base)) return LIGHT_TINTS[at - 1];
  // Mixed in rather than screened: screening a dark tint onto a dark grey page made the colours
  // too bright and muddy (peach turned brown), where OneNote's dark pages stay nearly black.
  const tint = toRgb(DARK_TINTS[at - 1]);
  return toHex(base.map((v, i) => v * (1 - DARK_MIX) + tint[i] * DARK_MIX));
}

/** The colours of the paper lines and the margin line on a page of this colour. */
export function paperInks(fill) {
  return isLightBackground(fill) ? { line: "#caebfd", margin: "#ff5050" } : { line: "#1f4a75", margin: "#8a2a2a" };
}

export const emptyCanvas = () => ({ items: [], paper: "none", page: "none", lineAcross: "none", lineDown: "none", pens: [], ink: [], frames: [], animations: [] });

// ---- frames (format 6) ----
// A frame is a rectangle of the sheet that a canvas block in the text shows, named by an id the
// block's markdown holds. It is not drawn on, it only says which part of the sheet to show.
export const FRAME_LIMITS = { count: 200, min: 40, max: 4_000, label: 80 };
const FRAME_ID = /^[a-z0-9]{6,16}$/;

function validFrame(frame) {
  const size = (value) => isNumber(value) && value >= FRAME_LIMITS.min && value <= FRAME_LIMITS.max;
  return isObject(frame) && typeof frame.id === "string" && FRAME_ID.test(frame.id) && inRange(frame.x) && inRange(frame.y) && size(frame.w) && size(frame.h) && typeof frame.label === "string" && frame.label.length <= FRAME_LIMITS.label;
}

/**
 * What a press at `point` (in drawing space) touches on the frames of a drawing: a corner of the
 * selected frame (a resize), or the dashed border of any frame (a move). The inside of a frame is
 * left alone so the loop can still be drawn there. The frame drawn last is on top. `grab` is in
 * screen pixels, so a finger or pen can hit a thin line at any zoom.
 */
export function frameHit(frames, selected, point, scale, grab = 12) {
  const slack = grab / scale;
  if (selected) {
    const corners = { nw: [selected.x, selected.y], ne: [selected.x + selected.w, selected.y], sw: [selected.x, selected.y + selected.h], se: [selected.x + selected.w, selected.y + selected.h] };
    for (const [part, [x, y]] of Object.entries(corners)) {
      if (Math.hypot(point.x - x, point.y - y) <= slack) return { frame: selected, part };
    }
  }
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    const near = point.x >= f.x - slack && point.x <= f.x + f.w + slack && point.y >= f.y - slack && point.y <= f.y + f.h + slack;
    const deep = point.x > f.x + slack && point.x < f.x + f.w - slack && point.y > f.y + slack && point.y < f.y + f.h - slack;
    if (near && !deep) return { frame: f, part: "move" };
  }
  return null;
}

/**
 * The place and size a frame gets when it was `start` ({x, y, w, h}) and a corner (`nw`, `ne`,
 * `sw`, `se`) or the whole frame (`move`) has been dragged by (dx, dy). The corner opposite to a
 * dragged one stays where it is. Sides stay within the limits the file allows, and the frame
 * stays on the sheet.
 */
export function draggedFrame(start, part, dx, dy) {
  const keep = (value) => Math.min(LIMITS.coordinate, Math.max(-LIMITS.coordinate, value));
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { x: start.x, y: start.y, w: start.w, h: start.h };
  if (part === "move") return { x: keep(start.x + dx), y: keep(start.y + dy), w: start.w, h: start.h };
  const side = (from, size, delta, fixedFirst) => {
    // `fixedFirst`: the far end stays and the near end moves; otherwise the near end stays.
    const length = Math.min(FRAME_LIMITS.max, Math.max(FRAME_LIMITS.min, fixedFirst ? size - delta : size + delta));
    return fixedFirst ? [from + size - length, length] : [from, length];
  };
  const [x, w] = side(start.x, start.w, dx, part[1] === "w");
  const [y, h] = side(start.y, start.h, dy, part[0] === "n");
  return { x: keep(x), y: keep(y), w, h };
}

/** A new random id for a frame that is not in `taken`. `random(n)` gives n random bytes. */
export function makeFrameId(taken, random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (let tries = 0; tries < 20; tries++) {
    const id = Array.from(random(8), (byte) => letters[byte % letters.length]).join("");
    if (!taken.includes(id)) return id;
  }
  throw new Error("no free frame id");
}

/** Where a new frame goes: below everything already on the sheet, so it starts on empty paper. */
export function nextFrameRect(canvas) {
  const boxes = [...(canvas.frames || []), ...(canvas.animations || [])];
  const around = boundsOf([...canvas.items, ...boxes.map((f) => ({ tool: "note", x: f.x, y: f.y, w: f.w, h: f.h, color: "ink", text: "" }))]);
  return { x: around ? Math.round(around.minX) : 0, y: around ? Math.round(around.maxY + 40) : 0, w: 480, h: 320 };
}

const cleanFrame = (frame) => ({ id: frame.id, x: frame.x, y: frame.y, w: frame.w, h: frame.h, label: frame.label });

// ---- animations (format 7) ----
// An animation is a box on the sheet with steps that are shown one after another, in the text or
// on the canvas. `background` holds what every step shows (a membrane, labels); each step holds
// what only it shows, and a title and a line of text. The items of the background and the steps
// are stored relative to the box's top-left corner, so moving the box moves every step with it.
// The box has the same id rules and sizes as a frame; the block in the text names it by its id.
export const ANIMATION_LIMITS = { count: 50, steps: 300, title: 120, text: 1_000 };

function validStep(step, tools) {
  if (!isObject(step) || typeof step.id !== "string" || !FRAME_ID.test(step.id)) return false;
  if (typeof step.title !== "string" || step.title.length > ANIMATION_LIMITS.title) return false;
  if (typeof step.text !== "string" || step.text.length > ANIMATION_LIMITS.text) return false;
  return Array.isArray(step.items) && step.items.length <= LIMITS.items && step.items.every((item) => validItem(item, tools, FORMAT));
}

function validAnimation(animation, tools) {
  if (!validFrame(animation)) return false;
  if (!Array.isArray(animation.background) || animation.background.length > LIMITS.items || !animation.background.every((item) => validItem(item, tools, FORMAT))) return false;
  const steps = animation.steps;
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > ANIMATION_LIMITS.steps || !steps.every((step) => validStep(step, tools))) return false;
  return new Set(steps.map((step) => step.id)).size === steps.length;
}

const cleanStep = (step) => ({ id: step.id, title: step.title, text: step.text, items: step.items.map(cleanItem) });
const cleanAnimation = (a) => ({ ...cleanFrame(a), background: a.background.map(cleanItem), steps: a.steps.map(cleanStep) });

// The items of an animation, all steps and the background together, for the limits on the file.
export const animationItems = (animation) => [...animation.background, ...animation.steps.flatMap((step) => step.items)];

// One animation per line block: the box, then the background and each step with one item a line,
// so a change to one stroke is a small change in the file.
function animationText(a) {
  const list = (items) => (items.length ? "\n" + items.map(itemLine).join(",\n") + "\n" : "");
  const head = frameLine(a).slice(0, -1);
  const steps = a.steps.map((step) => `{"id":${JSON.stringify(step.id)},"title":${JSON.stringify(step.title)},"text":${JSON.stringify(step.text)},"items":[${list(step.items)}]}`);
  return `${head},"background":[${list(a.background)}],"steps":[\n${steps.join(",\n")}\n]}`;
}
const frameLine = (frame) => JSON.stringify({ id: frame.id, x: round(frame.x, 1), y: round(frame.y, 1), w: round(frame.w, 1), h: round(frame.h, 1), label: frame.label });

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const inRange = (value) => isNumber(value) && Math.abs(value) <= LIMITS.coordinate;
const validCorner = (corner) => Array.isArray(corner) && corner.length === 2 && corner.every(inRange);
const validWidth = (width) => isNumber(width) && width > 0 && width <= 100;

function validClip(clip) {
  const size = (value) => isNumber(value) && value > 0 && value <= 2 * LIMITS.coordinate;
  return isObject(clip) && (clip.kind === "rect" || clip.kind === "ellipse") && inRange(clip.x) && inRange(clip.y) && size(clip.w) && size(clip.h);
}

function validStroke(item, tools, format) {
  if (!tools.includes(item.tool) || !PEN_COLOURS.includes(item.color) || !validWidth(item.width)) return false;
  // A clip belongs to format 4; in an older file it is not something this version wrote.
  if (item.clip !== undefined && (format < 4 || !validClip(item.clip))) return false;
  const points = item.points;
  if (!Array.isArray(points) || points.length === 0 || points.length > LIMITS.pointsPerStroke) return false;
  return points.every((point) => Array.isArray(point) && point.length === 3 && inRange(point[0]) && inRange(point[1]) && isNumber(point[2]) && point[2] >= 0 && point[2] <= 1);
}

function validShape(item) {
  return SHAPES.includes(item.kind) && PEN_COLOURS.includes(item.color) && validWidth(item.width) && validCorner(item.a) && validCorner(item.b);
}

function validNote(item) {
  const size = (value) => isNumber(value) && value >= LIMITS.noteMin && value <= LIMITS.noteMax;
  return PEN_COLOURS.includes(item.color) && inRange(item.x) && inRange(item.y) && size(item.w) && size(item.h) && typeof item.text === "string" && item.text.length <= LIMITS.noteText;
}

function validItem(item, tools, format) {
  if (!isObject(item)) return false;
  if (item.tool === "shape") return tools.includes("shape") && validShape(item);
  if (item.tool === "note") return tools.includes("note") && validNote(item);
  return validStroke(item, tools, format);
}

// Ink drawn over the text. Points are [x, y, pressure] where x and y are fractions of the block the
// stroke belongs to. A pen goes past the edge of a line of text, and a stroke in the empty space
// below the last block is measured from that block, so a short line can have points hundreds of
// its own heights away. The limit is only there to refuse absurd numbers.
const INK_REACH = 300;
const inkNumber = (value) => isNumber(value) && Math.abs(value) <= INK_REACH;

function validAnchor(anchor) {
  return isObject(anchor) && Number.isInteger(anchor.block) && anchor.block >= 0 && anchor.block < 100_000 && typeof anchor.tag === "string" && anchor.tag.length <= 80;
}

// [width, height, text size] of the block when the ink was drawn (see textink.js).
const validInkSize = (size) => Array.isArray(size) && size.length === 3 && size.every((v) => isNumber(v) && v >= 1 && v <= 100_000);

function validInk(item) {
  if (!isObject(item) || !["pen", "highlighter"].includes(item.tool)) return false;
  if (!PEN_COLOURS.includes(item.color) || !validWidth(item.width) || !validAnchor(item.anchor)) return false;
  // The size of the block when it was drawn, from 0.5.7 on (see textink.js). Optional.
  if (item.size !== undefined && !validInkSize(item.size)) return false;
  // Ink that follows a picture, from 0.6.9 on (see textink.js). Optional.
  if (item.fit !== undefined && item.fit !== true) return false;
  const points = item.points;
  if (!Array.isArray(points) || points.length === 0 || points.length > LIMITS.pointsPerStroke) return false;
  return points.every((point) => Array.isArray(point) && point.length === 3 && inkNumber(point[0]) && inkNumber(point[1]) && isNumber(point[2]) && point[2] >= 0 && point[2] <= 1);
}

function cleanInk(item) {
  return {
    tool: item.tool,
    color: item.color,
    width: item.width,
    anchor: { block: item.anchor.block, tag: item.anchor.tag },
    ...(item.size ? { size: [item.size[0], item.size[1], item.size[2]] } : {}),
    ...(item.fit === true ? { fit: true } : {}),
    points: item.points.map((p) => [p[0], p[1], p[2]]),
  };
}

// Builds a clean copy that holds only the fields the format knows, so nothing else in the file
// (an unknown key, a `__proto__`) is carried into the program.
function cleanItem(item) {
  if (item.tool === "shape") return { tool: "shape", kind: item.kind, color: item.color, width: item.width, a: [...item.a], b: [...item.b] };
  if (item.tool === "note") return { tool: "note", color: item.color, x: item.x, y: item.y, w: item.w, h: item.h, text: item.text };
  const stroke = { tool: item.tool, color: item.color, width: item.width, points: item.points.map((p) => [p[0], p[1], p[2]]) };
  if (item.clip) stroke.clip = { kind: item.clip.kind, x: item.clip.x, y: item.clip.y, w: item.clip.w, h: item.clip.h };
  return stroke;
}

// A ready-made pen: which tool it is, its colour and its line width.
const validPen = (pen) =>
  isObject(pen) && (pen.tool === "pen" || pen.tool === "highlighter") && PEN_COLOURS.includes(pen.color) &&
  Number.isFinite(pen.width) && pen.width >= WIDTH_LIMITS.min && pen.width <= WIDTH_LIMITS.max;
const cleanPen = ({ tool, color, width }) => ({ tool, color, width });

/**
 * Reads the text of a `.canvas.json` file. Returns `{ canvas }` when all of it is understood, or
 * `{ problem }` (a short code) when it is not, in which case nothing may be saved over it.
 */
export function parseCanvas(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { problem: "broken" };
  }
  if (!isObject(data)) return { problem: "broken" };
  if (!Number.isInteger(data.format) || data.format < 1) return { problem: "broken" };
  if (data.format > FORMAT) return { problem: "newer" };
  const old = data.format === 1;
  const list = old ? data.strokes : data.items;
  if (!Array.isArray(list)) return { problem: "broken" };
  if (list.length > LIMITS.items) return { problem: "too-big" };
  const tools = old ? ["pen"] : ["pen", "highlighter", "shape", "note"];
  // The paper and page colour exist from format 3 on. A value this version does not know makes
  // the whole drawing read-only, like a bad item, so it is never saved over.
  // Ink exists from format 5 on. Anything wrong in it makes the whole drawing read-only.
  const inkList = data.format >= 5 && data.ink !== undefined ? data.ink : [];
  if (!Array.isArray(inkList) || inkList.length > LIMITS.items || !inkList.every(validInk)) return { problem: "broken" };
  // Frames exist from format 6 on. A bad or repeated frame makes the whole drawing read-only.
  const frameList = data.format >= 6 && data.frames !== undefined ? data.frames : [];
  if (!Array.isArray(frameList) || frameList.length > FRAME_LIMITS.count || !frameList.every(validFrame)) return { problem: "broken" };
  if (new Set(frameList.map((frame) => frame.id)).size !== frameList.length) return { problem: "broken" };
  // Animations exist from format 7 on. A bad one, or a repeated id, makes the drawing read-only.
  const animationList = data.format >= 7 && data.animations !== undefined ? data.animations : [];
  const fullTools = ["pen", "highlighter", "shape", "note"];
  if (!Array.isArray(animationList) || animationList.length > ANIMATION_LIMITS.count || !animationList.every((a) => validAnimation(a, fullTools))) return { problem: "broken" };
  if (new Set(animationList.map((a) => a.id)).size !== animationList.length) return { problem: "broken" };
  const animationCount = animationList.reduce((sum, a) => sum + animationItems(a).length, 0);
  if (list.length + animationCount > LIMITS.items) return { problem: "too-big" };
  const paper = data.format >= 3 && data.paper !== undefined ? data.paper : "none";
  const page = data.format >= 3 && data.page !== undefined ? data.page : "none";
  if (!PAPERS.includes(paper) || !PAGE_COLOURS.includes(page)) return { problem: "broken" };
  // "none" is the paper's own colour.
  const [lineAcross, lineDown] = LINE_KEYS.map((key) => (data.format >= 8 && data[key] !== undefined ? data[key] : "none"));
  if (![lineAcross, lineDown].every((name) => name === "none" || PEN_COLOURS.includes(name))) return { problem: "broken" };
  const pens = data.format >= 8 && data.pens !== undefined ? data.pens : [];
  if (!Array.isArray(pens) || pens.length > MAX_PENS || !pens.every(validPen)) return { problem: "broken" };
  let total = 0;
  for (const item of list) {
    if (!validItem(item, tools, data.format)) return { problem: "broken" };
    if (item.points) total += item.points.length;
  }
  for (const item of inkList) total += item.points.length;
  for (const a of animationList) for (const item of animationItems(a)) if (item.points) total += item.points.length;
  if (total > LIMITS.totalPoints) return { problem: "too-big" };
  return { canvas: { items: list.map(cleanItem), paper, page, lineAcross, lineDown, pens: pens.map(cleanPen), ink: inkList.map(cleanInk), frames: frameList.map(cleanFrame), animations: animationList.map(cleanAnimation) } };
}

const round = (value, places) => Number(value.toFixed(places));
const corner = ([x, y]) => [round(x, 1), round(y, 1)];

function inkLine(item) {
  const points = item.points.map(([x, y, p]) => [round(x, 4), round(y, 4), round(p, 2)]);
  const size = item.size ? { size: item.size.map((v) => round(v, 1)) } : {};
  const fit = item.fit === true ? { fit: true } : {};
  return JSON.stringify({ tool: item.tool, color: item.color, width: item.width, anchor: { block: item.anchor.block, tag: item.anchor.tag }, ...size, ...fit, points });
}

function itemLine(item) {
  if (item.tool === "shape") return JSON.stringify({ tool: "shape", kind: item.kind, color: item.color, width: item.width, a: corner(item.a), b: corner(item.b) });
  if (item.tool === "note") return JSON.stringify({ tool: "note", color: item.color, x: round(item.x, 1), y: round(item.y, 1), w: round(item.w, 1), h: round(item.h, 1), text: item.text });
  const stroke = { tool: item.tool, color: item.color, width: item.width, points: item.points.map(([x, y, p]) => [round(x, 1), round(y, 1), round(p, 2)]) };
  if (item.clip) stroke.clip = { kind: item.clip.kind, x: round(item.clip.x, 1), y: round(item.clip.y, 1), w: round(item.clip.w, 1), h: round(item.clip.h, 1) };
  return JSON.stringify(stroke);
}

/** The text to write: one item per line, so a change to one item is a small change in the file. */
export function serializeCanvas(canvas) {
  const lines = canvas.items.map(itemLine);
  const body = lines.length ? "\n" + lines.join(",\n") + "\n" : "";
  const paper = canvas.paper && canvas.paper !== "none" ? canvas.paper : null;
  const page = canvas.page && canvas.page !== "none" ? canvas.page : null;
  const clipped = canvas.items.some((item) => item.clip);
  const ink = canvas.ink || [];
  const frames = canvas.frames || [];
  const animations = canvas.animations || [];
  const pens = canvas.pens || [];
  const colours = LINE_KEYS.filter((key) => canvas[key] && canvas[key] !== "none");
  const extra =
    (paper ? `,"paper":${JSON.stringify(paper)}` : "") +
    (page ? `,"page":${JSON.stringify(page)}` : "") +
    colours.map((key) => `,"${key}":${JSON.stringify(canvas[key])}`).join("") +
    (pens.length ? `,"pens":${JSON.stringify(pens.map(cleanPen))}` : "");
  // Line colours and pens need format 8, whatever else the drawing holds.
  const newest = colours.length > 0 || pens.length > 0;
  const format = (needed) => (newest ? 8 : needed);
  if (animations.length) {
    const inkPart = ink.length ? `,"ink":[${"\n" + ink.map(inkLine).join(",\n") + "\n"}]` : "";
    const framePart = frames.length ? `,"frames":[${"\n" + frames.map(frameLine).join(",\n") + "\n"}]` : "";
    return `{"format":${format(7)},"items":[${body}]${inkPart}${framePart},"animations":[\n${animations.map(animationText).join(",\n")}\n]${extra}}\n`;
  }
  if (frames.length) {
    const inkPart = ink.length ? `,"ink":[${"\n" + ink.map(inkLine).join(",\n") + "\n"}]` : "";
    return `{"format":${format(6)},"items":[${body}]${inkPart},"frames":[${"\n" + frames.map(frameLine).join(",\n") + "\n"}]${extra}}\n`;
  }
  if (ink.length) {
    const inkBody = "\n" + ink.map(inkLine).join(",\n") + "\n";
    return `{"format":${format(5)},"items":[${body}],"ink":[${inkBody}]${extra}}\n`;
  }
  if (paper || page || clipped || newest) {
    // Format 3 unless a clip needs 4, so a drawing without clips stays readable by 0.4.5 and 0.4.6.
    return `{"format":${format(clipped ? 4 : 3)},"items":[${body}]${extra}}\n`;
  }
  const penOnly = canvas.items.every((item) => item.tool === "pen");
  return penOnly ? `{"format":1,"strokes":[${body}]}\n` : `{"format":2,"items":[${body}]}\n`;
}

/** The number of stroke points in the whole drawing, to stop a drawing from growing without limit. */
export function totalPoints(canvas) {
  const count = (list) => list.reduce((sum, item) => sum + (item.points ? item.points.length : 0), 0);
  return count(canvas.items) + count(canvas.ink || []) + (canvas.animations || []).reduce((sum, a) => sum + count(animationItems(a)), 0);
}

// The number of items of every kind, for the limit on items in one file.
const itemCount = (canvas) => canvas.items.length + (canvas.ink || []).length + (canvas.animations || []).reduce((sum, a) => sum + animationItems(a).length, 0);

/** True when one more item with `points` stroke points (0 for a shape or note) still fits the limits. */
export function canAddItem(canvas, points = 0) {
  return itemCount(canvas) < LIMITS.items && points <= LIMITS.pointsPerStroke && totalPoints(canvas) + points <= LIMITS.totalPoints;
}

// ---- geometry ----

// Distance from point (px, py) to the segment (ax, ay)-(bx, by).
function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** The line width a stroke is drawn with before pressure: a highlighter is a broad marker. */
export function drawnWidth(item) {
  return item.tool === "highlighter" ? item.width * HIGHLIGHT_FACTOR : item.width;
}

// ---- tidy strokes ----
// A highlighter or pen stroke that covers a figure (a rectangle, an ellipse or a sticky note) and
// only goes a little over its edge is cut off at the edge. From 0.4.7 the cut is saved in the
// stroke (`clip`), so taking the figure away later does not bring the overshoot back.
// A part of the stroke that goes well outside is not cut: it is split off as a stroke of its own.
// So one long fill that strays at the end loses nothing but the stray part's tidiness.

/** Extra distance, in drawing units, a stroke may go outside a figure beyond half its width. */
export const HIGHLIGHT_SLACK = 12;
const HIGHLIGHT_INSIDE = 0.6; // share of the stroke that must lie inside the figure
const HIGHLIGHT_SAMPLES = 64; // enough to judge a stroke; keeps drawing fast with long strokes

/** The figure of an item as `{kind, x, y, w, h}`, or null when it is not a closed figure. */
export function figureOf(item) {
  if (item.tool === "note") return item.w > 0 && item.h > 0 ? { kind: "rect", x: item.x, y: item.y, w: item.w, h: item.h } : null;
  if (item.tool !== "shape" || (item.kind !== "rect" && item.kind !== "ellipse")) return null;
  const { x, y, w, h } = boxOf(item.a, item.b);
  return w > 0 && h > 0 ? { kind: item.kind, x, y, w, h } : null;
}

// How far a point is outside a figure; 0 inside. For an ellipse this is an estimate that is
// close for the small distances that matter here.
export function distanceOutside(figure, px, py) {
  if (figure.kind === "rect") {
    return Math.hypot(Math.max(figure.x - px, 0, px - (figure.x + figure.w)), Math.max(figure.y - py, 0, py - (figure.y + figure.h)));
  }
  const rx = figure.w / 2;
  const ry = figure.h / 2;
  const r = Math.hypot((px - figure.x - rx) / rx, (py - figure.y - ry) / ry);
  return r <= 1 ? 0 : (r - 1) * Math.min(rx, ry);
}

// The figure most of the stroke lies in (the smallest one when several do), or null.
function coveredFigure(stroke, items) {
  const points = stroke.points;
  if (!points.length) return null;
  const step = Math.max(1, Math.ceil(points.length / HIGHLIGHT_SAMPLES));
  let best = null;
  for (const item of items) {
    const figure = figureOf(item);
    if (!figure) continue;
    let inside = 0;
    let total = 0;
    for (let i = 0; i < points.length; i += step) {
      total++;
      if (distanceOutside(figure, points[i][0], points[i][1]) === 0) inside++;
    }
    if (inside / total < HIGHLIGHT_INSIDE) continue;
    if (!best || figure.w * figure.h < best.w * best.h) best = figure;
  }
  return best;
}

const copyPoints = (points) => points.map((p) => [p[0], p[1], p[2]]);

/**
 * Cuts a finished stroke to the figure it covers. Returns the strokes to put in the drawing in
 * place of it: the same stroke when no figure fits, or one stroke with a `clip` for the tidy part
 * plus a plain stroke for every part that strays further than half the line width plus a little.
 * A stray part runs from where the line leaves the figure to where it comes back, so the line
 * stays joined. `items` are the other items of the drawing; the stroke itself is not changed.
 */
export function tidyStroke(stroke, items) {
  const figure = coveredFigure(stroke, items);
  if (!figure) return [stroke];
  const points = stroke.points;
  const allowed = drawnWidth(stroke) / 2 + HIGHLIGHT_SLACK;
  const out = points.map((p) => distanceOutside(figure, p[0], p[1]));
  // Stray parts as [from, to] index pairs, widened to the points where the line is in the figure.
  const strays = [];
  for (let i = 0; i < points.length; i++) {
    if (out[i] <= allowed) continue;
    let from = i;
    while (from > 0 && out[from] > 0) from--;
    let to = i;
    while (to < points.length - 1 && out[to] > 0) to++;
    const last = strays[strays.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else strays.push([from, to]);
    i = to;
  }
  const piece = (from, to, clip) => {
    const copy = { tool: stroke.tool, color: stroke.color, width: stroke.width, points: copyPoints(points.slice(from, to + 1)) };
    if (clip) copy.clip = { ...figure };
    return copy;
  };
  // A pen line that stays on the figure needs no cut; a broad highlight still overflows the edge.
  const needsCut = (from, to) => stroke.tool === "highlighter" || out.slice(from, to + 1).some((d) => d > 0);
  const tidyParts = [];
  let start = 0;
  for (const [from, to] of strays) {
    tidyParts.push([start, from]);
    start = to;
  }
  tidyParts.push([start, points.length - 1]);
  const result = [];
  for (const [from, to] of tidyParts) {
    // A part that never touches the figure is not tidy, it is a stray that was cut off: drop it.
    if (!out.slice(from, to + 1).some((d) => d === 0)) continue;
    result.push(piece(from, to, needsCut(from, to)));
  }
  for (const [from, to] of strays) result.push(piece(from, to, false));
  // Everything is a stray piece or untouched, and nothing needed cutting: keep the original.
  if (result.length === 1 && !result[0].clip && strays.length === 0) return [stroke];
  return result.length ? result : [stroke];
}

/** The corner and size of the box between two corners, whichever way they were dragged. */
export function boxOf(a, b) {
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
}

/** The outline of an ellipse in the box between two corners, as a closed list of points. */
export function ellipseOutline(a, b, steps = 48) {
  const { x, y, w, h } = boxOf(a, b);
  const points = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    points.push([x + w / 2 + (w / 2) * Math.cos(angle), y + h / 2 + (h / 2) * Math.sin(angle)]);
  }
  return points;
}

// The line pieces that make up the outline of a shape, as [x1, y1, x2, y2].
function shapeSegments(item) {
  const [ax, ay] = item.a;
  const [bx, by] = item.b;
  if (item.kind === "line" || item.kind === "arrow") return [[ax, ay, bx, by]];
  if (item.kind === "rect") return [[ax, ay, bx, ay], [bx, ay, bx, by], [bx, by, ax, by], [ax, by, ax, ay]];
  const outline = ellipseOutline(item.a, item.b);
  return outline.map((point, i) => [point[0], point[1], outline[(i + 1) % outline.length][0], outline[(i + 1) % outline.length][1]]);
}

/** The two short lines that make the head of an arrow ending at `b`. */
export function arrowHead(a, b, size) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const spread = Math.PI / 7;
  return [angle + Math.PI - spread, angle + Math.PI + spread].map((turn) => [b[0] + size * Math.cos(turn), b[1] + size * Math.sin(turn)]);
}

/** Whether the eraser circle (centre x, y, radius) touches the stroke. */
export function strokeTouched(stroke, x, y, radius) {
  const reach = radius + drawnWidth(stroke) / 2;
  const points = stroke.points;
  if (points.length === 1) return Math.hypot(x - points[0][0], y - points[0][1]) <= reach;
  for (let i = 1; i < points.length; i++) {
    if (distanceToSegment(x, y, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]) <= reach) return true;
  }
  return false;
}

/** Whether the eraser circle touches an item of any kind. */
export function itemTouched(item, x, y, radius) {
  if (item.tool === "shape") {
    const reach = radius + item.width / 2;
    return shapeSegments(item).some(([ax, ay, bx, by]) => distanceToSegment(x, y, ax, ay, bx, by) <= reach);
  }
  if (item.tool === "note") return x >= item.x - radius && x <= item.x + item.w + radius && y >= item.y - radius && y <= item.y + item.h + radius;
  return strokeTouched(item, x, y, radius);
}

/** The indexes of the items the eraser circle touches. */
export function itemsTouched(canvas, x, y, radius) {
  const hit = [];
  canvas.items.forEach((item, index) => {
    if (itemTouched(item, x, y, radius)) hit.push(index);
  });
  return hit;
}

/** The smallest box around an item, with half the line width added. Returns { minX, minY, maxX, maxY }. */
export function itemBounds(item) {
  if (item.tool === "note") return { minX: item.x, minY: item.y, maxX: item.x + item.w, maxY: item.y + item.h };
  const half = (item.tool === "shape" ? item.width : drawnWidth(item)) / 2;
  const points = item.tool === "shape" ? [item.a, item.b] : item.points;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { minX: minX - half, minY: minY - half, maxX: maxX + half, maxY: maxY + half };
}

/** The box around several items. Returns null when there are none. */
export function boundsOf(items) {
  if (!items.length) return null;
  const all = items.map(itemBounds);
  return {
    minX: Math.min(...all.map((b) => b.minX)),
    minY: Math.min(...all.map((b) => b.minY)),
    maxX: Math.max(...all.map((b) => b.maxX)),
    maxY: Math.max(...all.map((b) => b.maxY)),
  };
}

// A few points that stand for an item when asking whether a loop encloses it. A long stroke is
// sampled, so selecting stays fast with thousands of points.
function samples(item) {
  if (item.tool === "note") {
    const { x, y, w, h } = item;
    return [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]];
  }
  if (item.tool === "shape") {
    const [ax, ay] = item.a;
    const [bx, by] = item.b;
    if (item.kind === "line" || item.kind === "arrow") return [[ax, ay], [bx, by], [(ax + bx) / 2, (ay + by) / 2]];
    const { x, y, w, h } = boxOf(item.a, item.b);
    if (item.kind === "rect") return [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]];
    return [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2], [x + w / 2, y + h / 2]];
  }
  const step = Math.max(1, Math.ceil(item.points.length / 100));
  const picked = [];
  for (let i = 0; i < item.points.length; i += step) picked.push(item.points[i]);
  picked.push(item.points[item.points.length - 1]);
  return picked;
}

/** Whether point (x, y) lies inside the closed loop of [x, y] points. */
export function pointInLoop(x, y, loop) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The indexes of the items a loop selects: those with at least half of their points inside it.
 * Half, not all, because a loop drawn by hand rarely encloses every last point of a line.
 */
export function itemsInLoop(canvas, loop) {
  if (loop.length < 3) return [];
  const chosen = [];
  canvas.items.forEach((item, index) => {
    const points = samples(item);
    const inside = points.filter(([x, y]) => pointInLoop(x, y, loop)).length;
    if (inside * 2 >= points.length) chosen.push(index);
  });
  return chosen;
}

/** Moves an item by (dx, dy), in place. */
export function moveItem(item, dx, dy) {
  if (item.tool === "note") {
    item.x += dx;
    item.y += dy;
  } else if (item.tool === "shape") {
    item.a = [item.a[0] + dx, item.a[1] + dy];
    item.b = [item.b[0] + dx, item.b[1] + dy];
  } else {
    for (const point of item.points) {
      point[0] += dx;
      point[1] += dy;
    }
    if (item.clip) item.clip = { ...item.clip, x: item.clip.x + dx, y: item.clip.y + dy };
  }
}

/** True when moving the items by (dx, dy) keeps every one of them inside the allowed coordinates. */
export function canMove(items, dx, dy) {
  const box = boundsOf(items);
  if (!box) return false;
  const limit = LIMITS.coordinate;
  return box.minX + dx >= -limit && box.maxX + dx <= limit && box.minY + dy >= -limit && box.maxY + dy <= limit;
}

/**
 * The pen's line width at a point: thinner for a light touch and thicker for a firm one. A mouse
 * reports a fixed 0.5, which gives exactly the plain width.
 */
export function widthAt(base, pressure) {
  return base * (0.4 + 1.2 * pressure);
}

/**
 * Splits a pen line into runs to paint, each one path of one width. Painting every piece of a
 * line on its own (the width changes with the pressure) took one paint call per point: 65,000 on
 * a full page, which made panning lag. Pieces whose widths round to the same half pixel on the
 * screen are joined, and points closer than a pixel to the last one are left out, so a line that
 * is small on the screen becomes a few paths. `pixels` is how many screen pixels one drawing unit
 * is. Each run is { width, points }, and the next run starts where the last one ended.
 */
export function strokeRuns(points, base, pixels) {
  const scale = pixels > 0 && Number.isFinite(pixels) ? pixels : 1;
  const step = 0.75 / scale;
  const quantum = 0.5 / scale;
  const runs = [];
  let run = null;
  let last = points[0];
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    const final = i === points.length - 1;
    if (!final && Math.abs(point[0] - last[0]) < step && Math.abs(point[1] - last[1]) < step) continue;
    const exact = widthAt(base, (last[2] + point[2]) / 2);
    const width = Math.max(quantum, Math.round(exact / quantum) * quantum);
    if (!run || run.width !== width) {
      run = { width, points: [last] };
      runs.push(run);
    }
    run.points.push(point);
    last = point;
  }
  return runs;
}

/**
 * Breaks note text into lines that fit `maxWidth`. `measure(text)` gives the width of a piece of
 * text; it is passed in so this needs no screen. A new line in the text is kept; a word wider
 * than the line is cut where it no longer fits.
 */
export function wrapText(text, maxWidth, measure) {
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const tryLine = line ? `${line} ${word}` : word;
      if (measure(tryLine) <= maxWidth) {
        line = tryLine;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      let rest = word;
      while (measure(rest) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

/** The height a note needs for its text: at least the minimum, plus padding around the lines. */
// The height the text itself needs. A note is never shorter than this, so no text is hidden,
// but it may be taller: its size is what the person drew or dragged it to.
export function noteTextHeight(lineCount) {
  return lineCount * NOTE.lineHeight + 2 * NOTE.padding;
}

// Takes an item out by identity. A missing item is ignored: splice(-1, 1) would remove the last one.
function removeItem(canvas, item) {
  const index = canvas.items.indexOf(item);
  if (index >= 0) canvas.items.splice(index, 1);
}

/**
 * Undo and redo for a drawing. Each entry is one whole gesture and is one of:
 *   { add: item }                          one item drawn
 *   { remove: [{ index, item }] }          items erased or deleted, with their places
 *   { move: { items, dx, dy } }            items moved
 *   { edit: { item, before, after } }      some fields of one item changed (a note's text)
 *   { frames: [{ frame, before, after }] } a frame moved or resized
 *   { frameRemove: { index, frame } }      a frame deleted, with its place in the list
 */
export class DrawingHistory {
  constructor(limit = 200) {
    this.limit = limit;
    this.undoList = [];
    this.redoList = [];
  }

  record(entry) {
    this.undoList.push(entry);
    if (this.undoList.length > this.limit) this.undoList.shift();
    this.redoList = [];
  }

  /** Reverses the last gesture on `canvas`. Returns false when there is nothing to undo. */
  undo(canvas) {
    const entry = this.undoList.pop();
    if (!entry) return false;
    for (const item of [].concat(entry.add || [])) removeItem(canvas, item);
    // Items go back at their old places, lowest index first, so every index is right again.
    for (const { index, item } of [...(entry.remove || [])].sort((a, b) => a.index - b.index)) canvas.items.splice(index, 0, item);
    if (entry.move) for (const item of entry.move.items) moveItem(item, -entry.move.dx, -entry.move.dy);
    for (const edit of [].concat(entry.edit || [])) Object.assign(edit.item, edit.before);
    for (const one of [].concat(entry.frames || [])) Object.assign(one.frame, one.before);
    if (entry.frameRemove) canvas.frames.splice(entry.frameRemove.index, 0, entry.frameRemove.frame);
    if (entry.setting) canvas[entry.setting.key] = entry.setting.before;
    // An animation changed as a whole (its steps, background or box; animrules.js): its fields
    // are put back as they were. The step lists are replaced, never changed in place, so the
    // lists kept here stay as they were.
    for (const one of [].concat(entry.animations || [])) Object.assign(one.animation, one.before);
    if (entry.animationAdd) canvas.animations.splice(canvas.animations.indexOf(entry.animationAdd), 1);
    if (entry.animationRemove) canvas.animations.splice(entry.animationRemove.index, 0, entry.animationRemove.animation);
    this.redoList.push(entry);
    return true;
  }

  redo(canvas) {
    const entry = this.redoList.pop();
    if (!entry) return false;
    for (const item of [].concat(entry.add || [])) canvas.items.push(item);
    for (const { item } of entry.remove || []) removeItem(canvas, item);
    if (entry.move) for (const item of entry.move.items) moveItem(item, entry.move.dx, entry.move.dy);
    for (const edit of [].concat(entry.edit || [])) Object.assign(edit.item, edit.after);
    for (const one of [].concat(entry.frames || [])) Object.assign(one.frame, one.after);
    if (entry.frameRemove) {
      const at = canvas.frames.indexOf(entry.frameRemove.frame);
      if (at >= 0) canvas.frames.splice(at, 1);
    }
    if (entry.setting) canvas[entry.setting.key] = entry.setting.after;
    for (const one of [].concat(entry.animations || [])) Object.assign(one.animation, one.after);
    if (entry.animationAdd) canvas.animations.push(entry.animationAdd);
    if (entry.animationRemove) {
      const at = canvas.animations.indexOf(entry.animationRemove.animation);
      if (at >= 0) canvas.animations.splice(at, 1);
    }
    this.undoList.push(entry);
    return true;
  }

  get canUndo() {
    return this.undoList.length > 0;
  }

  get canRedo() {
    return this.redoList.length > 0;
  }
}

// Shapes can snap to a grid so that two shapes drawn at different times line up exactly,
// instead of one edge missing the other by a pixel. The grid is in drawing space (not screen
// pixels), so it is the same at every zoom level and in every session.
export const SHAPE_GRID = 20;
export function snapToGrid(value, step = SHAPE_GRID) {
  return Math.round(value / step) * step;
}

// Moving a selection with the loop tool snaps too. One corner of the first shape or note in the
// selection (the "anchor") is put on the grid, and everything else in the selection moves by the
// same amount, so the picture keeps its shape. Pen lines are not on the grid and just follow.
export function moveAnchor(items) {
  const item = items.find((one) => one.tool === "shape" || one.tool === "note");
  if (!item) return null;
  return item.tool === "note" ? [item.x, item.y] : [item.a[0], item.a[1]];
}

/** How far to move so that an anchor that was dragged by (dx, dy) ends up exactly on the grid. */
export function snappedShift(anchor, dx, dy, step = SHAPE_GRID) {
  return [snapToGrid(anchor[0] + dx, step) - anchor[0], snapToGrid(anchor[1] + dy, step) - anchor[1]];
}
