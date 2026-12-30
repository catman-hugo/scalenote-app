// Painting the items of a drawing (pen lines, highlights, shapes, sticky notes and the paper) onto a
// 2D canvas context. The full canvas view and the canvas block in the text both use it, so the
// same drawing looks the same in both places.
//
// `env` is read each time something is painted, so it can change between frames:
//   colours   the colour of each pen name, as the page shows it now
//   pageFill  the colour of the page
//   font      the font family for sticky notes
//   wrapped   a WeakMap used to remember how a note's text was cut into lines
import { NOTE, MARGIN_X, PEN_COLOURS, readableInk, arrowHead, boxOf, drawnWidth, ellipseOutline, itemBounds, paperInks, paperLayout, strokeRuns, tidyStroke, widthAt, wrapText } from "./canvasrules.js";

export const HIGHLIGHT_ALPHA = 0.35;
export const NOTE_FILL_ALPHA = 0.22;

/** Fills `env` with the colours, background and font the page shows now. */
export function readEnv(env) {
  const style = getComputedStyle(document.documentElement);
  env.colours = env.colours || {};
  for (const name of PEN_COLOURS) {
    // Ink follows the theme (black on light, white on dark); the others are fixed colours.
    env.colours[name] = style.getPropertyValue(name === "ink" ? "--text" : `--pen-${name}`).trim() || "#000";
  }
  env.background = style.getPropertyValue("--bg").trim() || "#fff";
  env.accent = style.getPropertyValue("--accent").trim() || "#06c";
  env.font = getComputedStyle(document.body).fontFamily || "sans-serif";
}

// Only the items that reach into `frame` ({x, y, w, h}, in drawing space) are painted: the part of
// the sheet on the screen, or a canvas block's region. Painting the whole page every time made
// drawing slow on a full page.
// The box of each item is remembered, with what it was worked out from: items are moved in place
// (moveItem), so a moved item gets a new box.
const boxes = new WeakMap();
export function itemsInside(items, frame) {
  return items.filter((item) => {
    // A note's text can reach below its box while it is typed; notes are few, so they always stay.
    if (item.tool === "note") return true;
    const from = item.tool === "shape" ? `${item.a},${item.b},${item.width}` : `${item.points.length},${item.points[0]},${item.points[item.points.length - 1]},${item.width}`;
    let known = boxes.get(item);
    if (!known || known.from !== from) {
      known = { from, box: itemBounds(item) };
      boxes.set(item, known);
    }
    const b = known.box;
    return b.maxX >= frame.x && b.minX <= frame.x + frame.w && b.maxY >= frame.y && b.minY <= frame.y + frame.h;
  });
}

export function createPainter(ctx, env) {
  // The colour of a pen name on this page, made lighter on a dark page if it would vanish there.
  const inkOf = (name) => readableInk(env.colours[name] || "#000", env.pageFill || env.background);
  function stroke_(stroke) {
    const colour = inkOf(stroke.color);
    const points = stroke.points;
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (stroke.tool === "highlighter") {
      // One path with one width: drawn in pieces, the see-through ends of each piece would
      // overlap and show as dark dots along the line.
      ctx.save();
      ctx.globalAlpha = HIGHLIGHT_ALPHA;
      ctx.lineWidth = drawnWidth(stroke);
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      if (points.length === 1) ctx.lineTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (points.length === 1) {
      ctx.beginPath();
      ctx.arc(points[0][0], points[0][1], widthAt(stroke.width, points[0][2]) / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    // The width changes with the pressure along the way, so the line is painted in runs of one
    // width each (strokeRuns). The size on the screen decides how finely it is split.
    const matrix = ctx.getTransform();
    const pixels = Math.hypot(matrix.a, matrix.b);
    for (const run of strokeRuns(points, stroke.width, pixels)) {
      ctx.lineWidth = run.width;
      ctx.beginPath();
      ctx.moveTo(run.points[0][0], run.points[0][1]);
      for (let i = 1; i < run.points.length; i++) ctx.lineTo(run.points[i][0], run.points[i][1]);
      ctx.stroke();
    }
  }

  function shape(shape) {
    ctx.strokeStyle = inkOf(shape.color);
    ctx.lineWidth = shape.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const [ax, ay] = shape.a;
    const [bx, by] = shape.b;
    ctx.beginPath();
    if (shape.kind === "rect") {
      const box = boxOf(shape.a, shape.b);
      ctx.rect(box.x, box.y, box.w, box.h);
    } else if (shape.kind === "ellipse") {
      const outline = ellipseOutline(shape.a, shape.b, 64);
      outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    } else {
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      if (shape.kind === "arrow") {
        const head = arrowHead(shape.a, shape.b, Math.max(10, shape.width * 4));
        ctx.moveTo(head[0][0], head[0][1]);
        ctx.lineTo(bx, by);
        ctx.lineTo(head[1][0], head[1][1]);
      }
    }
    ctx.stroke();
  }

  // The lines of a note, cut to fit its width. Cached, because redrawing happens on every frame.
  function linesOf(note) {
    const cached = env.wrapped.get(note);
    if (cached && cached.text === note.text && cached.w === note.w) return cached.lines;
    ctx.font = `${NOTE.fontSize}px ${env.font}`;
    const lines = wrapText(note.text, note.w - 2 * NOTE.padding, (text) => ctx.measureText(text).width);
    env.wrapped.set(note, { text: note.text, w: note.w, lines });
    return lines;
  }

  // The box of a note (its fill and edge). The text is painted later, on top of everything else.
  function note_(note, box) {
    const colour = inkOf(note.color);
    ctx.fillStyle = env.pageFill;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.save();
    ctx.globalAlpha = NOTE_FILL_ALPHA;
    ctx.fillStyle = colour;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.restore();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
  }

  function noteText(note, box) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.fillStyle = env.colours.ink;
    ctx.font = `${NOTE.fontSize}px ${env.font}`;
    ctx.textBaseline = "top";
    linesOf(note).forEach((line, i) => ctx.fillText(line, box.x + NOTE.padding, box.y + NOTE.padding + i * NOTE.lineHeight));
    ctx.restore();
  }

  // A stroke with a clip (saved when it was drawn) only shows inside its figure.
  function clipped(stroke) {
    const figure = stroke.clip;
    if (!figure) return stroke_(stroke);
    ctx.save();
    ctx.beginPath();
    if (figure.kind === "rect") ctx.rect(figure.x, figure.y, figure.w, figure.h);
    else {
      ellipseOutline([figure.x, figure.y], [figure.x + figure.w, figure.y + figure.h], 64).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    }
    ctx.clip();
    stroke_(stroke);
    ctx.restore();
  }

  // The layers, back to front: sticky note boxes, highlights (also over a note), then shapes and
  // pen lines, then the text of notes. So ink and text are never hidden by a highlight.
  // `options.live` is a highlighter stroke being drawn, `noteBox(note)` gives a note's box (it can
  // be taller while it is edited) and `hideText(note)` says a note's text is shown by something else.
  function items(list, options = {}) {
    const { live = null, noteBox = (note) => note, hideText = () => false } = options;
    const notes = list.filter((item) => item.tool === "note");
    for (const note of notes) note_(note, noteBox(note));
    for (const item of list) if (item.tool === "highlighter") clipped(item);
    // The stroke being drawn is shown as it will look once the pen is lifted.
    if (live) for (const part of tidyStroke(live, list)) clipped(part);
    for (const item of list) {
      if (item.tool === "shape") shape(item);
      else if (item.tool !== "note" && item.tool !== "highlighter") clipped(item);
    }
    for (const note of notes) if (!hideText(note)) noteText(note, noteBox(note));
  }

  // The lines of the paper, in drawing space, only the part that is on the screen. Lines closer
  // together than a few pixels would only turn the sheet into a smear, so they are left out when
  // zoomed far out.
  const MIN_PAPER_PIXELS = 6;
  const FADE_PAPER_PIXELS = 12;
  // How thick a line is, in screen pixels, and how strongly it is painted. Zoomed in it stays a
  // thin line. Zoomed out it gets thinner along with the drawing: with one width at any zoom the
  // lines, being closer together, took over the sheet and looked thicker (1.0.6). Thinner than a
  // pixel cannot be drawn, so from there a line gets paler instead, and it fades away before the
  // lines are too close together, where it used to vanish at once.
  function paperLine(step, scale, ratio) {
    const full = Math.max(1, Math.round(1.3 * ratio));
    const wanted = full * Math.min(1, scale);
    const thick = Math.max(1, Math.ceil(wanted - 0.001));
    const fade = Math.min(1, (step * scale - MIN_PAPER_PIXELS) / (FADE_PAPER_PIXELS - MIN_PAPER_PIXELS));
    return { thick, alpha: Math.min(1, wanted / thick) * fade };
  }
  function paper(name, view, screen, lines = {}) {
    const layout = paperLayout(name);
    const { x, y, scale } = view;
    if (!layout || layout.step * scale <= MIN_PAPER_PIXELS) return;
    const left = -x / scale;
    const right = (screen.width - x) / scale;
    const top = -y / scale;
    const bottom = (screen.height - y) / scale;
    // A chosen line colour is treated like a pen line, so a dark one stays visible on a dark page.
    const own = paperInks(env.pageFill);
    const chosen = (colour, fallback) => (colour && colour !== "none" ? inkOf(colour) : fallback);
    const inks = { across: chosen(lines.lineAcross, own.line), down: chosen(lines.lineDown, own.line), margin: chosen(lines.lineDown, own.margin) };
    // The lines are filled in screen pixels, on whole pixels. Drawn as thin strokes they fell
    // between two pixels on screens scaled to 125% or so, and each came out as a faint smear.
    const matrix = ctx.getTransform();
    const ratio = matrix.a / scale;
    const { thick, alpha } = paperLine(layout.step, scale, ratio);
    const size = { width: ctx.canvas.width, height: ctx.canvas.height };
    const across = (at) => ctx.fillRect(0, Math.round(at * matrix.d + matrix.f - thick / 2), size.width, thick);
    const down = (at) => ctx.fillRect(Math.round(at * matrix.a + matrix.e - thick / 2), 0, thick, size.height);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = inks.across;
    for (let at = Math.ceil(top / layout.step) * layout.step; at <= bottom; at += layout.step) across(at);
    if (layout.kind === "grid") {
      ctx.fillStyle = inks.down;
      for (let at = Math.ceil(left / layout.step) * layout.step; at <= right; at += layout.step) down(at);
    }
    if (layout.kind === "rule" && MARGIN_X >= left && MARGIN_X <= right) {
      ctx.fillStyle = inks.margin;
      down(MARGIN_X);
    }
    ctx.restore();
  }

  // The outline and name of each frame (a region a canvas block in the text shows), for the full sheet.
  function frames(list, scale) {
    if (!list || !list.length) return;
    ctx.save();
    ctx.strokeStyle = env.accent;
    ctx.fillStyle = env.accent;
    ctx.lineWidth = 1.5 / scale;
    ctx.setLineDash([8 / scale, 5 / scale]);
    ctx.font = `${12 / scale}px ${env.font}`;
    ctx.textBaseline = "bottom";
    for (const frame of list) {
      ctx.strokeRect(frame.x, frame.y, frame.w, frame.h);
      if (frame.label) ctx.fillText(frame.label, frame.x, frame.y - 3 / scale);
    }
    ctx.restore();
  }

  return { frames, stroke: stroke_, shape, note: note_, noteText, clipped, items, paper };
}
