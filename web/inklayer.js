// Drawing over the text of a page: a see-through sheet laid over the text view, and the small pen
// bar above it. What the ink is and how it is stored is in textink.js and canvasrules.js; saving
// is done by main.js (this file only says "something changed").
//
// How it works, and why:
// - The sheet is exactly as big as the visible part of the text box and is redrawn on every
//   scroll, so it never needs a size that grows with the page (a very long page would run into
//   the limits of a canvas).
// - Every stroke belongs to one block of the text and is stored as fractions of that block, so
//   it stays on its words when the window changes width (see textink.js).
// - Like the canvas view, a pen or a mouse draws and a finger scrolls the page, unless "Finger
//   draws" is on. The bar sits above the text instead of floating over it, so it never covers
//   the first lines, and it looks and works like the toolbar of the canvas.
import { heldTool, penPressure, tipOnly } from "./penbridge.js";
import { toggledTool } from "./penkeys.js";
import { holdTouches } from "./touchhold.js";
import { DEFAULT_PEN_WIDTH, DrawingHistory, LIMITS, PEN_COLOURS, PEN_WIDTHS, canAddItem, drawnWidth, nearestWidthStop, pointInLoop, readableInk, strokeRuns, widthAt } from "./canvasrules.js";
import { blockTag, findBlock, inkFromScreen, inkToScreen, insideBox, lineTouched, splitByBlock } from "./textink.js";
import { ERASER_SIZES, eraserPixels, eraserStop, setEraserStop } from "./erasersize.js";
import { icon } from "./icons.js";
import { strings } from "./strings.js";

// How see-through a highlighter line is (the same as on the canvas).
const HIGHLIGHT_ALPHA = 0.35;
// The eraser is this many screen pixels wide, plus half the line it touches.
// A new point closer than this many screen pixels to the last one adds nothing visible.
const MIN_STEP_PIXELS = 0.8;
// Limits for the pictures made for printing: pixels in one, longest side of one, text length of all.
const PRINT_PIXELS = 4_000_000;
const PRINT_SIDE = 8000;
const PRINT_CHARS = 40_000_000;
const TOOLS = ["select", "pen", "highlighter", "eraser"];
// The tool button of "select" shows the loop icon (the same one the canvas toolbar uses).
const TOOL_ICONS = { select: "lasso" };
// A move shorter than this many screen pixels is a tap that was not meant to move anything.
const MIN_MOVE_PIXELS = 3;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function toggleButton(label, onClick) {
  const button = make("button", "canvas-tool");
  button.type = "button";
  button.setAttribute("aria-pressed", "false");
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

function plainButton(label, iconName, onClick) {
  const button = make("button", "canvas-tool");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(iconName));
  button.addEventListener("click", onClick);
  return button;
}

// The blocks of the text are the children of the editor's root element, except the helper
// elements the editor adds for itself (cursor markers and so on).
const isBlock = (node) => node.nodeType === 1 && !/ProseMirror-/.test(node.className || "");
const kindOf = (node) => node.tagName.toLowerCase() + (node.dataset && node.dataset.type ? `.${node.dataset.type}` : "");
// A block the editor draws itself (a PDF, a canvas region) shows text that depends on the moment:
// a page count once the PDF is read, the words of the PDF pages near the screen, a region's label
// once the drawing is loaded. Fingerprinting that text tied the ink to what one device happened to
// show, so another device (or the same one a minute later) did not find the block. Such blocks
// give a fixed text (their file or id) in `data-ink-text` instead.
const fixedText = (node) => (node.dataset && node.dataset.inkText !== undefined ? node.dataset.inkText : null);

/**
 * `scroller` is the box the text scrolls in, `panes` holds it (the bar goes in front of it),
 * `body()` gives the editor's root element, `drawing()` gives `{ canvas, readOnly }` for the open
 * page or null when none is loaded. `pictureColours()` says whether ink on a picture keeps the
 * colours of a light page in a dark theme (a setting, off by default). `penButton()` and `penEraser()`
 * say what the pen's buttons do while held, as on the canvas.
 */
export function createInkLayer({ scroller, panes, body, drawing, onChange, onNotice, pictureColours = () => false, penButton = () => "erase", penEraser = () => "erase" }) {
  const t = strings.canvas;
  const s = strings.ink;
  const state = {
    active: false,
    visible: false,
    tool: "pen",
    toolBefore: null,
    colour: "ink",
    width: DEFAULT_PEN_WIDTH,
    fingerDraws: false,
    history: new DrawingHistory(),
    gesture: null,
    // The pieces of ink the loop has picked (the same objects as in the drawing's ink list).
    selection: [],
    frame: 0,
    tagsDirty: true,
    tags: [],
    fixed: [],
    colours: {},
    // The colours on a picture (a page of a PDF is white): as on a light page.
    pictureInk: {},
  };

  // A sticky box at the top of the scrolling text, with the sheet inside. Its own height is zero, so
  // it takes no room from the text. The sheet is placed by measuring, not by where this box is,
  // because before the first scroll this box sits below the top padding of the text box.
  const layer = make("div", "ink-layer");
  layer.hidden = true;
  const surface = make("canvas", "ink-surface");
  surface.tabIndex = -1;
  surface.setAttribute("aria-label", s.surface);
  layer.append(surface);
  scroller.prepend(layer);
  const surfaceContext = surface.getContext("2d");
  const context = surfaceContext;

  // ---- the bar ----
  const bar = make("div", "ink-bar");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", s.toolbar);
  bar.hidden = true;
  const menuHost = make("div", "ink-menus");
  const menus = {};
  let openMenu = null;
  function makeMenu(name, label, button, items) {
    const panel = make("div", "canvas-menu");
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", label);
    panel.hidden = true;
    // Not `data-menu`: the sheet's toolbar has menus of the same names, and the two must not be mixed up.
    panel.dataset.inkMenu = name;
    panel.append(...items);
    button.setAttribute("aria-haspopup", "true");
    button.setAttribute("aria-expanded", "false");
    menus[name] = { name, button, panel };
    menuHost.append(panel);
  }
  function closeMenu() {
    if (!openMenu) return;
    openMenu.panel.hidden = true;
    openMenu.button.setAttribute("aria-expanded", "false");
    openMenu = null;
  }
  function toggleMenu(name) {
    const wasOpen = openMenu && openMenu.name === name;
    closeMenu();
    if (wasOpen) return;
    const menu = menus[name];
    menu.panel.hidden = false;
    menu.button.setAttribute("aria-expanded", "true");
    const hostBox = panes.getBoundingClientRect();
    const buttonBox = menu.button.getBoundingClientRect();
    const left = Math.max(4, Math.min(buttonBox.left - hostBox.left, hostBox.width - menu.panel.offsetWidth - 4));
    menu.panel.style.left = `${left}px`;
    menu.panel.style.top = `${buttonBox.bottom - hostBox.top + 4}px`;
    openMenu = menu;
  }
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (openMenu && !openMenu.panel.contains(event.target) && !openMenu.button.contains(event.target)) closeMenu();
    },
    true,
  );
  bar.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openMenu) {
      const button = openMenu.button;
      closeMenu();
      button.focus();
    }
  });
  function menuButton(label, show) {
    const button = make("button", "canvas-tool canvas-menu-button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.show = () => {
      const arrow = icon("chevronDown");
      arrow.classList.add("canvas-arrow");
      button.replaceChildren(show(), arrow);
    };
    return button;
  }

  const toolButtons = {};
  for (const name of TOOLS) {
    const button = toggleButton(t.tools[name], () => setTool(name));
    button.dataset.tool = name;
    button.append(icon(TOOL_ICONS[name] || name));
    toolButtons[name] = button;
  }
  bar.append(...Object.values(toolButtons), make("span", "canvas-gap"));

  const colourButtons = {};
  const colourButton = menuButton(t.colour, () => make("span", `canvas-swatch pen-${state.colour}`));
  colourButton.addEventListener("click", () => toggleMenu("colour"));
  makeMenu("colour", t.colour, colourButton, PEN_COLOURS.map((name) => {
    const button = toggleButton(t.colours[name], () => setColour(name));
    button.classList.add("ink-colour");
    button.dataset.colour = name;
    button.append(make("span", `canvas-swatch pen-${name}`));
    colourButtons[name] = button;
    return button;
  }));

  // With the eraser in hand, the width menu sets the eraser's size instead (0.7.8).
  const widthButton = menuButton(t.width, () => {
    const erasing = state.tool === "eraser";
    const mark = make("span", erasing ? "canvas-eraser-size" : "canvas-line");
    mark.dataset.size = String(erasing ? eraserStop() : nearestWidthStop(state.width));
    return mark;
  });
  widthButton.addEventListener("click", () => toggleMenu("width"));
  const widthSlider = make("input", "canvas-slider");
  widthSlider.type = "range";
  widthSlider.min = "0";
  widthSlider.max = String(PEN_WIDTHS.length - 1);
  widthSlider.step = "1";
  widthSlider.setAttribute("aria-label", t.width);
  const widthPreview = make("span", "canvas-line");
  widthSlider.addEventListener("input", () => {
    if (state.tool === "eraser") {
      setEraserStop(Number(widthSlider.value));
      drawBar();
    } else setWidth(PEN_WIDTHS[Number(widthSlider.value)], true);
  });
  makeMenu("width", t.width, widthButton, [widthPreview, widthSlider]);
  menus.width.panel.classList.add("canvas-menu-slider");
  bar.append(colourButton, widthButton, make("span", "canvas-gap"));

  const deleteButton = plainButton(t.deleteSelection, "trash", () => deleteSelection());
  const undoButton = plainButton(t.undo, "undo", () => undoRedo("undo"));
  const redoButton = plainButton(t.redo, "redo", () => undoRedo("redo"));
  const fingerButton = toggleButton(t.finger, () => {
    state.fingerDraws = !state.fingerDraws;
    drawBar();
  });
  fingerButton.dataset.action = "finger";
  fingerButton.append(icon("hand"));
  bar.append(deleteButton, undoButton, redoButton, fingerButton);
  panes.prepend(bar, menuHost);

  function drawBar() {
    // The loop tool was borrowed by the pen's button, and nothing is selected any more.
    if (state.returnTo && !state.selection.length) {
      state.tool = state.returnTo;
      state.returnTo = null;
    }
    for (const [name, button] of Object.entries(toolButtons)) button.setAttribute("aria-pressed", String(state.tool === name));
    for (const [name, button] of Object.entries(colourButtons)) button.setAttribute("aria-pressed", String(state.colour === name));
    colourButton.show();
    widthButton.show();
    const erasing = state.tool === "eraser";
    const stop = erasing ? eraserStop() : nearestWidthStop(state.width);
    widthSlider.max = String((erasing ? ERASER_SIZES : PEN_WIDTHS).length - 1);
    widthSlider.value = String(stop);
    widthSlider.setAttribute("aria-label", erasing ? t.eraserSize : t.width);
    widthSlider.setAttribute("aria-valuetext", erasing ? t.eraserSizes[stop] : t.widths[stop]);
    widthButton.setAttribute("aria-label", erasing ? t.eraserSize : t.width);
    widthButton.title = erasing ? t.eraserSize : t.width;
    widthPreview.className = erasing ? "canvas-eraser-size" : "canvas-line";
    widthPreview.dataset.size = String(stop);
    fingerButton.setAttribute("aria-pressed", String(state.fingerDraws));
    const locked = isLocked();
    for (const button of [...Object.values(toolButtons), ...Object.values(colourButtons), colourButton, widthButton, widthSlider, fingerButton]) button.disabled = locked;
    deleteButton.disabled = locked || !state.selection.length;
    undoButton.disabled = locked || !state.history.canUndo;
    redoButton.disabled = locked || !state.history.canRedo;
    if (locked) closeMenu();
  }
  function setTool(name) {
    state.tool = name;
    state.returnTo = null;
    if (name !== "select") state.selection = [];
    closeMenu();
    scheduleDraw();
    drawBar();
  }
  // Picking a colour while the eraser is in hand goes back to the pen. (The width menu sets the
  // eraser's size while the eraser is in hand, so setWidth only runs for the pen and highlighter.)
  // With the loop tool and something selected, the colour is given to what is selected instead.
  function setColour(name) {
    state.colour = name;
    if (state.tool === "select" && state.selection.length) {
      restyleSelection({ color: name });
    } else if (state.tool === "eraser" || state.tool === "select") {
      setTool("pen");
    }
    closeMenu();
    drawBar();
  }
  function setWidth(value, keepMenu = false) {
    state.width = value;
    if (state.tool === "eraser" || state.tool === "select") {
      state.tool = "pen";
      state.selection = [];
    }
    if (!keepMenu) closeMenu();
    drawBar();
  }
  const isLocked = () => {
    const d = drawing();
    return !d || d.readOnly;
  };

  // ---- the blocks of the text ----
  function blocks() {
    const root = body();
    return root ? [...root.children].filter(isBlock) : [];
  }
  // Fingerprints are only worked out again after the text changed, not on every scroll.
  function tags() {
    if (state.tagsDirty) {
      const nodes = blocks();
      state.tags = nodes.map((node) => blockTag(kindOf(node), fixedText(node) ?? node.textContent));
      state.fixed = nodes.map((node) => fixedText(node) !== null);
      state.tagsDirty = false;
    }
    return state.tags;
  }
  function sheetBox() {
    return surface.getBoundingClientRect();
  }
  // A block's box in sheet pixels (the sheet's top left corner is 0, 0).
  // `em` is the text size of the block, so ink keeps its size next to the text (textink.js).
  function blockRect(node, sheet) {
    const box = node.getBoundingClientRect();
    const em = parseFloat(getComputedStyle(node).fontSize) || 16;
    return { left: box.left - sheet.left, top: box.top - sheet.top, width: box.width, height: box.height, bottom: box.bottom - sheet.top, em };
  }
  // The picture of a picture block (the box exactly around it), or null for other blocks.
  const pictureOf = (node) => node.querySelector(":scope .image-sizer");
  // The box of the picture in a block, in sheet pixels, or null when the block has none.
  function pictureRect(node, sheet) {
    const picture = pictureOf(node);
    if (!picture) return null;
    const box = picture.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return null;
    const em = parseFloat(getComputedStyle(node).fontSize) || 16;
    return { left: box.left - sheet.left, top: box.top - sheet.top, width: box.width, height: box.height, bottom: box.bottom - sheet.top, em };
  }

  // ---- painting ----
  function readColours() {
    const style = getComputedStyle(document.documentElement);
    const background = style.getPropertyValue("--bg").trim() || "#fff";
    for (const name of PEN_COLOURS) {
      // A pen colour too dark to see on a dark theme is drawn lighter (readableInk).
      state.colours[name] = readableInk(style.getPropertyValue(name === "ink" ? "--text" : `--pen-${name}`).trim() || "#000", background);
      // On a picture: the pen's own colour, and black for the colour of the text, as on paper.
      state.pictureInk[name] = name === "ink" ? "#000000" : style.getPropertyValue(`--pen-${name}`).trim() || "#000";
    }
  }
  function paintLine(stroke, points, context = surfaceContext, colours = state.colours) {
    const colour = colours[stroke.color] || "#000";
    context.strokeStyle = colour;
    context.fillStyle = colour;
    context.lineCap = "round";
    context.lineJoin = "round";
    if (stroke.tool === "highlighter") {
      // One path with one width: drawn in pieces, the see-through ends would overlap into dark dots.
      context.save();
      context.globalAlpha = HIGHLIGHT_ALPHA;
      context.lineWidth = drawnWidth(stroke);
      context.beginPath();
      context.moveTo(points[0][0], points[0][1]);
      if (points.length === 1) context.lineTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) context.lineTo(points[i][0], points[i][1]);
      context.stroke();
      context.restore();
      return;
    }
    if (points.length === 1) {
      context.beginPath();
      context.arc(points[0][0], points[0][1], widthAt(stroke.width, points[0][2]) / 2, 0, Math.PI * 2);
      context.fill();
      return;
    }
    // In runs of one width, as on the canvas (strokeRuns in canvasrules.js).
    const matrix = context.getTransform();
    for (const run of strokeRuns(points, stroke.width, Math.hypot(matrix.a, matrix.b))) {
      context.lineWidth = run.width;
      context.beginPath();
      context.moveTo(run.points[0][0], run.points[0][1]);
      for (let i = 1; i < run.points.length; i++) context.lineTo(run.points[i][0], run.points[i][1]);
      context.stroke();
    }
  }

  // The screen positions of every piece of ink that has a block to sit on (a piece whose text is gone
  // is kept in the file but not drawn). Rectangles are measured once per block per call.
  function inkOnScreen(sheet) {
    const d = drawing();
    if (!d || !d.canvas.ink.length) return [];
    const nodes = blocks();
    const known = tags();
    const rects = new Map();
    const pictures = new Map();
    const out = [];
    for (const item of d.canvas.ink) {
      const at = findBlock(known, item.anchor, state.fixed);
      if (at < 0 || !nodes[at]) continue;
      if (!rects.has(at)) rects.set(at, blockRect(nodes[at], sheet));
      if (!pictures.has(at)) pictures.set(at, pictureRect(nodes[at], sheet));
      const picture = pictures.get(at);
      // Ink that follows a picture whose picture is not drawn yet waits for it.
      if (item.fit && !picture) continue;
      out.push({ item, points: inkToScreen(item, item.fit ? picture : rects.get(at)), picture: Boolean(picture) });
    }
    return out;
  }

  // The layer sits inside the scroll box's padding, so before the first scroll it starts below and
  // right of the box's corner. The sheet is moved back by exactly that much, so it covers the whole
  // visible box, padding included. Otherwise a pen starting in the margin would hit the box
  // underneath and scroll the page instead of drawing.
  function placeSurface() {
    const box = scroller.getBoundingClientRect();
    const at = layer.getBoundingClientRect();
    surface.style.left = `${box.left + scroller.clientLeft - at.left}px`;
    surface.style.top = `${box.top + scroller.clientTop - at.top}px`;
  }

  function draw() {
    state.frame = 0;
    if (!state.visible) return;
    placeSurface();
    const ratio = window.devicePixelRatio || 1;
    const width = scroller.clientWidth;
    const height = scroller.clientHeight;
    if (surface.width !== Math.round(width * ratio) || surface.height !== Math.round(height * ratio)) {
      surface.width = Math.round(width * ratio);
      surface.height = Math.round(height * ratio);
      surface.style.width = `${width}px`;
      surface.style.height = `${height}px`;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    readColours();
    const sheet = sheetBox();
    const g = state.gesture;
    const hidden = g && g.kind === "erase" ? g.hit : null;
    const onPictures = pictureColours();
    const chosen = new Set(state.selection);
    // While the selection is being dragged it is drawn at the new place (it is stored only on release).
    const [dx, dy] = g && g.kind === "move" ? [g.dx, g.dy] : [0, 0];
    const selected = [];
    for (const { item, points, picture } of inkOnScreen(sheet)) {
      if (hidden && hidden.has(item)) continue;
      const shown = chosen.has(item) && (dx || dy) ? points.map(([x, y, pressure]) => [x + dx, y + dy, pressure]) : points;
      if (chosen.has(item)) selected.push({ item, points: shown });
      paintLine(item, shown, surfaceContext, onPictures && picture ? state.pictureInk : state.colours);
    }
    if (g && g.kind === "pen" && g.stroke.points.length) paintLine(g.stroke, g.stroke.points);
    paintSelection(selected, g && g.kind === "lasso" ? g.points : null);
  }
  // The dashed box around what is selected, and the loop while it is being drawn. Both in the
  // accent colour, so they never look like ink.
  function paintSelection(selected, loop) {
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#805c29";
    context.save();
    context.strokeStyle = accent;
    context.lineWidth = 1.5;
    context.setLineDash([6, 4]);
    const box = boxOf(selected);
    if (box) context.strokeRect(box.left, box.top, box.width, box.height);
    if (loop && loop.length > 1) {
      context.beginPath();
      context.moveTo(loop[0][0], loop[0][1]);
      for (let i = 1; i < loop.length; i++) context.lineTo(loop[i][0], loop[i][1]);
      context.stroke();
    }
    context.restore();
  }
  // The box around pieces of ink, a little bigger than the lines themselves; null when there are none.
  function boxOf(entries) {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const { item, points } of entries) {
      const pad = drawnWidth(item) / 2 + 4;
      for (const [x, y] of points) {
        left = Math.min(left, x - pad);
        top = Math.min(top, y - pad);
        right = Math.max(right, x + pad);
        bottom = Math.max(bottom, y + pad);
      }
    }
    return left === Infinity ? null : { left, top, width: right - left, height: bottom - top };
  }
  function scheduleDraw() {
    if (!state.frame) state.frame = requestAnimationFrame(draw);
  }

  // ---- printing ----
  // On paper the sheet over the text is not used (it is as big as the screen). Instead the ink of
  // each block is drawn once into a picture as big as that block, and the picture becomes the
  // background of the block (style rules for printing only, added with insertRule, which the
  // page policy allows and which leaves the editor's own elements alone). Ink is stored as shares
  // of its block, so the picture is stretched with the block to the width of the paper and the
  // ink stays on its words; a block that gets much taller or wider on paper stretches its ink a
  // little with it.
  let printSheet = null;
  function printPrepare() {
    printClear();
    const d = drawing();
    if (!d || !d.canvas.ink.length) return { drawn: 0, skipped: 0 };
    const root = body();
    const nodes = blocks();
    const known = tags();
    const groups = new Map();
    for (const item of d.canvas.ink) {
      const at = findBlock(known, item.anchor, state.fixed);
      if (at < 0 || !nodes[at]) continue;
      if (!groups.has(at)) groups.set(at, []);
      groups.get(at).push(item);
    }
    // The rules go at the end of the app's own style sheet, and are cut off again afterwards. (A
    // style element made from script is refused by the page policy, but rules added through the
    // sheet's own methods are not.)
    const sheet = [...document.styleSheets].find((candidate) => candidate.ownerNode && candidate.ownerNode.tagName === "LINK");
    if (!sheet) return { drawn: 0, skipped: 0 };
    const start = sheet.cssRules.length;
    let chars = 0;
    let drawn = 0;
    let skipped = 0;
    const colours = {};
    for (const name of PEN_COLOURS) {
      colours[name] = name === "ink" ? "#000000" : getComputedStyle(document.documentElement).getPropertyValue(`--pen-${name}`).trim() || "#000";
    }
    for (const [at, items] of groups) {
      const node = nodes[at];
      const box = node.getBoundingClientRect();
      const width = Math.max(1, Math.round(box.width));
      const height = Math.max(1, Math.round(box.height));
      // At most this many pixels per picture and in all, so a long page of ink cannot use all the memory.
      const scale = Math.min(2, Math.sqrt(PRINT_PIXELS / (width * height)), PRINT_SIDE / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const rect = { left: 0, top: 0, width, height, bottom: height, em: parseFloat(getComputedStyle(node).fontSize) || 16 };
      // Ink that follows a picture is placed on the picture's box inside the block.
      const picture = pictureRect(node, box);
      for (const item of items) {
        if (item.fit && !picture) continue;
        paintLine(item, inkToScreen(item, item.fit ? picture : rect), ctx, colours);
      }
      const url = canvas.toDataURL("image/png");
      canvas.width = 0;
      canvas.height = 0;
      if (chars + url.length > PRINT_CHARS) {
        skipped++;
        continue;
      }
      chars += url.length;
      const index = [...root.children].indexOf(node) + 1;
      sheet.insertRule(
        `@media print { #editor .ProseMirror > :nth-child(${index}) { background-image: url("${url}"); background-size: 100% 100%; background-repeat: no-repeat; print-color-adjust: exact; -webkit-print-color-adjust: exact; } }`,
        sheet.cssRules.length,
      );
      drawn++;
    }
    printSheet = { sheet, start };
    return { drawn, skipped };
  }
  function printClear() {
    if (!printSheet) return;
    const { sheet, start } = printSheet;
    printSheet = null;
    while (sheet.cssRules.length > start) sheet.deleteRule(sheet.cssRules.length - 1);
  }
  scroller.addEventListener("scroll", scheduleDraw, { passive: true });
  new ResizeObserver(scheduleDraw).observe(scroller);

  // ---- drawing with the pointer ----
  const sheetPoint = (event) => {
    const box = sheetBox();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const changed = () => {
    drawBar();
    scheduleDraw();
    onChange();
  };

  // Keeps the pointer's events coming to the sheet when it leaves it. A pointer that is already gone
  // (a quick tap) makes this throw, and then drawing simply goes on without it.
  function capture(event) {
    try {
      surface.setPointerCapture(event.pointerId);
    } catch {
      // Nothing to capture.
    }
  }

  // With Finger draws on, two fingers scroll the page instead of drawing (as on the canvas);
  // the line the first finger began a moment before was not meant and is dropped. Scrolling
  // goes on until every finger is lifted. `fingers` maps each finger on the sheet to its height.
  const fingers = new Map();
  const middleY = () => [...fingers.values()].reduce((sum, y) => sum + y, 0) / Math.max(1, fingers.size);

  function onDown(event) {
    if (!state.active) return;
    if (event.pointerType === "touch" && state.fingerDraws) {
      fingers.set(event.pointerId, event.clientY);
      if (fingers.size >= 2 || (state.gesture && state.gesture.kind === "fingers")) {
        capture(event);
        state.gesture = { kind: "fingers", lastY: middleY() };
        scheduleDraw();
        return;
      }
    }
    if (state.gesture) return;
    placeSurface();
    const touch = event.pointerType === "touch";
    if (touch && !state.fingerDraws) {
      // A finger moves the page, so a hand resting on the screen never leaves a mark.
      state.gesture = { kind: "scroll", id: event.pointerId, lastY: event.clientY };
      capture(event);
      return;
    }
    if (isLocked()) {
      const d = drawing();
      onNotice(d ? t.problems.broken : s.noText);
      return;
    }
    event.preventDefault();
    closeMenu();
    capture(event);
    // A pen's side button and eraser do what Settings says for as long as they are held.
    const tool = heldTool(event, { side: penButton, eraser: penEraser }) || state.tool;
    if (tool === "eraser") {
      state.gesture = { kind: "erase", id: event.pointerId, hit: new Set() };
      eraseAt(sheetPoint(event));
    } else if (tool === "select") {
      startSelecting(event);
    } else {
      const stroke = { tool, color: state.colour, width: state.width, points: [] };
      state.gesture = { kind: "pen", id: event.pointerId, stroke, last: null };
      addPoint(event);
    }
    scheduleDraw();
  }

  // The loop tool: a press inside the box around the selection drags it, a press anywhere else
  // starts a new loop (and lets go of the old selection).
  function startSelecting(event) {
    const p = sheetPoint(event);
    const box = boxOf(selectedOnScreen());
    if (box && insideBox(p.x, p.y, box)) {
      state.gesture = { kind: "move", id: event.pointerId, start: p, dx: 0, dy: 0 };
      return;
    }
    state.selection = [];
    drawBar();
    state.gesture = { kind: "lasso", id: event.pointerId, points: [[p.x, p.y]] };
  }
  const selectedOnScreen = () => {
    const chosen = new Set(state.selection);
    return inkOnScreen(sheetBox()).filter(({ item }) => chosen.has(item));
  };
  // The ink that has at least half of its points inside the loop (a loop drawn by hand rarely
  // encloses every last point of a line, as on the canvas).
  function inkInLoop(loop) {
    if (loop.length < 3) return [];
    const picked = [];
    for (const { item, points } of inkOnScreen(sheetBox())) {
      const inside = points.filter(([x, y]) => pointInLoop(x, y, loop)).length;
      if (inside * 2 >= points.length) picked.push(item);
    }
    return picked;
  }

  function addPoint(event) {
    const g = state.gesture;
    const p = sheetPoint(event);
    const points = g.stroke.points;
    if (g.last && Math.hypot(p.x - g.last.x, p.y - g.last.y) < MIN_STEP_PIXELS) return;
    if (points.length >= LIMITS.pointsPerStroke) return;
    // A mouse reports a fixed 0.5, so it draws the plain width. A highlighter ignores pressure.
    const own = penPressure(event);
    const pressure = g.stroke.tool === "highlighter" ? 0.5 : own > 0 ? Math.min(1, own) : 0.5;
    points.push([p.x, p.y, pressure]);
    g.last = p;
  }

  function eraseAt(point) {
    const g = state.gesture;
    for (const { item, points } of inkOnScreen(sheetBox())) {
      if (g.hit.has(item)) continue;
      if (lineTouched(points, point.x, point.y, eraserPixels() + drawnWidth(item) / 2)) g.hit.add(item);
    }
  }

  function addLoopPoint(g, p) {
    const last = g.points[g.points.length - 1];
    if (Math.hypot(p.x - last[0], p.y - last[1]) < MIN_STEP_PIXELS || g.points.length >= LIMITS.pointsPerStroke) return;
    g.points.push([p.x, p.y]);
  }

  function onMove(event) {
    const g = state.gesture;
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, event.clientY);
    if (g && g.kind === "fingers") {
      if (!fingers.has(event.pointerId)) return;
      const y = middleY();
      scroller.scrollTop -= y - g.lastY;
      g.lastY = y;
      return;
    }
    if (!g || g.id !== event.pointerId) return;
    if (g.kind === "scroll") {
      scroller.scrollTop -= event.clientY - g.lastY;
      g.lastY = event.clientY;
      return;
    }
    // A pen reports many positions between two frames; the coalesced ones keep the line smooth.
    const events = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
    if (g.kind === "pen") for (const e of events.length ? events : [event]) addPoint(e);
    else if (g.kind === "lasso") addLoopPoint(g, sheetPoint(event));
    else if (g.kind === "move") {
      const p = sheetPoint(event);
      g.dx = p.x - g.start.x;
      g.dy = p.y - g.start.y;
    } else eraseAt(sheetPoint(event));
    scheduleDraw();
  }

  // A piece that starts on a picture follows the picture (textink.js).
  function pictureUnder(nodes, sheet, piece) {
    const picture = pictureRect(nodes[piece.block], sheet);
    return picture && insideBox(piece.points[0][0], piece.points[0][1], picture) ? picture : null;
  }

  // Dropping the selection somewhere else: every piece is put on the block it now lies over, the
  // same way a new line is (it may be cut where it crosses into the next block). The old pieces
  // are removed and the new ones added in one step, so one undo puts everything back.
  function finishMove(d, g) {
    if (Math.hypot(g.dx, g.dy) < MIN_MOVE_PIXELS) return scheduleDraw();
    const nodes = blocks();
    if (!nodes.length) {
      onNotice(s.noText);
      return scheduleDraw();
    }
    const sheet = sheetBox();
    const rects = nodes.map((node) => blockRect(node, sheet));
    const known = tags();
    const chosen = new Set(state.selection);
    const old = new Set();
    const added = [];
    let pointCount = 0;
    for (const { item, points } of inkOnScreen(sheet)) {
      if (!chosen.has(item)) continue;
      const moved = points.map(([x, y, pressure]) => [x + g.dx, y + g.dy, pressure]);
      const pieces = splitByBlock(moved, rects);
      if (!pieces.length) {
        onNotice(s.noText);
        return scheduleDraw();
      }
      for (const piece of pieces) {
        const picture = pictureUnder(nodes, sheet, piece);
        const stroke = { tool: item.tool, color: item.color, width: item.width, points: piece.points };
        added.push(inkFromScreen(stroke, picture || rects[piece.block], { block: piece.block, tag: known[piece.block] }, Boolean(picture)));
      }
      pointCount += moved.length + pieces.length;
      old.add(item);
    }
    if (!old.size) return scheduleDraw();
    // The old pieces go, so only the difference has to fit.
    if (!canAddItem(d.canvas, pointCount) || d.canvas.items.length + d.canvas.ink.length - old.size + added.length > LIMITS.items) {
      onNotice(t.full);
      return scheduleDraw();
    }
    const removed = [];
    d.canvas.ink.forEach((item, index) => {
      if (old.has(item)) removed.push({ index, item });
    });
    d.canvas.ink = d.canvas.ink.filter((item) => !old.has(item));
    d.canvas.ink.push(...added);
    historyOf(d).record({ remove: removed, add: added });
    state.selection = added;
    changed();
  }

  function deleteSelection() {
    const d = drawing();
    if (!d || d.readOnly || state.gesture || !state.selection.length) return;
    const chosen = new Set(state.selection);
    const removed = [];
    d.canvas.ink.forEach((item, index) => {
      if (chosen.has(item)) removed.push({ index, item });
    });
    state.selection = [];
    if (!removed.length) return drawBar();
    d.canvas.ink = d.canvas.ink.filter((item) => !chosen.has(item));
    historyOf(d).record({ remove: removed });
    changed();
  }

  // Changes the colour of what is selected, as one step of the history.
  function restyleSelection(patch) {
    const d = drawing();
    if (!d || d.readOnly || !state.selection.length) return;
    const edits = [];
    for (const item of state.selection) {
      const before = {};
      for (const key of Object.keys(patch)) before[key] = item[key];
      if (Object.keys(patch).some((key) => item[key] !== patch[key])) edits.push({ item, before, after: { ...patch } });
    }
    if (!edits.length) return;
    for (const edit of edits) Object.assign(edit.item, edit.after);
    historyOf(d).record({ edit: edits });
    changed();
  }

  function finish(cancelled) {
    const g = state.gesture;
    state.gesture = null;
    if (!g || g.kind === "scroll" || g.kind === "fingers") return;
    const d = drawing();
    if (!d || cancelled) return scheduleDraw();
    if (g.kind === "erase") {
      if (!g.hit.size) return scheduleDraw();
      const removed = [];
      d.canvas.ink.forEach((item, index) => {
        if (g.hit.has(item)) removed.push({ index, item });
      });
      d.canvas.ink = d.canvas.ink.filter((item) => !g.hit.has(item));
      state.selection = state.selection.filter((item) => !g.hit.has(item));
      historyOf(d).record({ remove: removed });
      return changed();
    }
    if (g.kind === "lasso") {
      state.selection = inkInLoop(g.points);
      // Drawn with the pen's button held: the loop tool stays for as long as something is selected.
      if (state.selection.length && state.tool !== "select") {
        state.returnTo = state.tool;
        state.tool = "select";
      }
      drawBar();
      return scheduleDraw();
    }
    if (g.kind === "move") return finishMove(d, g);
    const points = g.stroke.points;
    if (!points.length) return scheduleDraw();
    const nodes = blocks();
    if (!nodes.length) {
      onNotice(s.noText);
      return scheduleDraw();
    }
    const sheet = sheetBox();
    const rects = nodes.map((node) => blockRect(node, sheet));
    const pieces = splitByBlock(points, rects);
    const onPicture = (piece) => pictureUnder(nodes, sheet, piece);
    if (!canAddItem(d.canvas, points.length + pieces.length) || d.canvas.items.length + d.canvas.ink.length + pieces.length > LIMITS.items) {
      onNotice(t.full);
      return scheduleDraw();
    }
    const known = tags();
    const added = pieces.map((piece) => {
      const picture = onPicture(piece);
      return inkFromScreen({ ...g.stroke, points: piece.points }, picture || rects[piece.block], { block: piece.block, tag: known[piece.block] }, Boolean(picture));
    });
    d.canvas.ink.push(...added);
    historyOf(d).record({ add: added });
    changed();
  }
  // While drawing over the text the layer moves the page itself for a finger (see onDown), so
  // the web view's own scrolling and zooming must not run as well. When the layer is off it
  // takes no touches at all.
  holdTouches(surface, () => state.active);
  // A finger lifted from a two-finger scroll only ends it when it was the last one; any other
  // pointer that is not the one drawing changes nothing.
  const onUp = (cancelled) => (event) => {
    const g = state.gesture;
    fingers.delete(event.pointerId);
    if (g && g.kind === "fingers") {
      if (fingers.size === 0) state.gesture = null;
      else g.lastY = middleY();
      return;
    }
    if (g && g.id !== undefined && g.id !== event.pointerId) return;
    finish(cancelled);
  };
  const pen = tipOnly({ down: onDown, move: onMove, up: onUp(false), cancel: onUp(true) });
  surface.addEventListener("pointerdown", pen.down);
  surface.addEventListener("pointermove", pen.move);
  surface.addEventListener("pointerup", pen.up);
  surface.addEventListener("pointercancel", pen.cancel);
  // A page that is not a place to be drawn on (a long press, a context menu) must not start a gesture.
  surface.addEventListener("contextmenu", (event) => event.preventDefault());

  // The history works on a canvas-shaped object whose `items` are the ink, so the undo and redo
  // of the sheet are used as they are. The ink list is replaced when erasing, so the wrapper
  // looks at the current one each time.
  const wrapper = { items: [] };
  function historyOf(d) {
    wrapper.items = d.canvas.ink;
    return state.history;
  }
  function undoRedo(which) {
    const d = drawing();
    if (!d || d.readOnly || state.gesture) return;
    historyOf(d);
    if (state.history[which](wrapper)) {
      d.canvas.ink = wrapper.items;
      // What was selected may be gone or back in a different place now.
      state.selection = [];
      changed();
    }
  }
  surface.addEventListener("keydown", (event) => {
    if (state.selection.length && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (state.selection.length && event.key === "Escape") {
      state.selection = [];
      drawBar();
      scheduleDraw();
      return;
    }
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z") {
      event.preventDefault();
      undoRedo(event.shiftKey ? "redo" : "undo");
    } else if (key === "y") {
      event.preventDefault();
      undoRedo("redo");
    }
  });

  function applyVisibility() {
    layer.hidden = !state.visible;
    bar.hidden = !state.active;
    menuHost.hidden = !state.active;
    surface.classList.toggle("ink-drawing", state.active);
    if (!state.active) closeMenu();
    drawBar();
    scheduleDraw();
  }

  return {
    /**
     * Does the job of a pen button that sends a key (penkeys.js) while drawing over the text.
     * Returns whether it was done; outside drawing the key keeps its normal job.
     */
    penKey(action) {
      if (!state.active) return false;
      if (action === "eraser") {
        const next = toggledTool(state.tool, state.toolBefore);
        state.toolBefore = state.tool;
        setTool(next);
        return true;
      }
      if (action === "undo" || action === "redo") {
        undoRedo(action);
        return true;
      }
      return false;
    },
    /** Shows the ink of the open page over the text (looking only, until `start`). */
    show() {
      state.visible = true;
      state.tagsDirty = true;
      applyVisibility();
    },
    /** Takes the ink away from the screen (the page was closed). */
    hide() {
      state.visible = false;
      state.active = false;
      state.gesture = null;
      state.selection = [];
      state.history = new DrawingHistory();
      applyVisibility();
    },
    /** Starts drawing: the sheet takes the pen, the bar appears. */
    start() {
      state.visible = true;
      state.active = true;
      state.tagsDirty = true;
      state.selection = [];
      state.history = new DrawingHistory();
      applyVisibility();
      // Placed and sized right now, not on the next frame, so the very first touch already
      // lands on a sheet that covers the whole text box.
      draw();
      surface.focus({ preventScroll: true });
    },
    /** Stops drawing; the ink stays on the text. */
    stop() {
      state.active = false;
      state.gesture = null;
      state.selection = [];
      applyVisibility();
    },
    /** Says the text changed, so the blocks are measured and fingerprinted again. */
    refresh() {
      state.tagsDirty = true;
      if (state.visible) scheduleDraw();
    },
    /** Gets the ink ready for printing (see above). Resolves to `{ drawn, skipped }` block counts. */
    printPrepare,
    /** Takes the printing rules away again. */
    printClear,
    /** Redraws, for example after a different drawing was loaded. */
    redraw() {
      state.selection = [];
      state.history = new DrawingHistory();
      drawBar();
      scheduleDraw();
    },
    get active() {
      return state.active;
    },
    get visible() {
      return state.visible;
    },
  };
}
