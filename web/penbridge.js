// Pens on Linux. The Linux web view (WebKitGTK) calls every pen a mouse: it never reports a
// pen, its eraser or its buttons as such. The app's Rust side asks the system which device each
// event came from and leaves the answer here (src-tauri/src/penbridge.rs). Everywhere else the
// values are never set and these functions change nothing.

/** What a "mouse" event from a Linux pen really is, or null when it is not one. */
export function nativePen(event) {
  const kind = globalThis.scalenoteNativePen;
  if (event.pointerType !== "mouse" || (kind !== "pen" && kind !== "eraser")) return null;
  const tip = (event.buttons & 1) !== 0;
  const eraser = kind === "eraser";
  // The pen's side button arrives as a middle or right button.
  const barrel = (event.buttons & 6) !== 0;
  // The same numbers a real pen event uses: 1 tip, 2 side button, 32 eraser.
  return { tip, eraser, buttons: (tip ? 1 : 0) | (barrel ? 2 : 0) | (eraser && tip ? 32 : 0) };
}

const HELD = { erase: "eraser", select: "select" };

/**
 * The tool a pen's button asks for while it is held, or null for the tool that is chosen. `side` and
 * `eraser` give the settings ("erase", "select" or "none") for the side button and for the eraser, which
 * is a second button on some pens and the other end on others.
 */
export function heldTool(event, { side, eraser }) {
  const linuxPen = nativePen(event);
  if (!linuxPen && event.pointerType !== "pen") return null;
  const buttons = linuxPen ? linuxPen.buttons : event.buttons;
  if (buttons & 32) return HELD[eraser()] || null;
  if (buttons & 2) return HELD[side()] || null;
  return null;
}

/** How hard the pen of this event presses: Linux's own value for a Linux pen. */
export function penPressure(event) {
  const own = globalThis.scalenoteNativePressure;
  return nativePen(event) && Number.isFinite(own) ? own : event.pressure;
}

/**
 * Two fingers (or a touchpad) pinching on Linux, over `element`, as the system saw it. For a
 * web view that does not pass the pinch on to the page; the caller ignores it when it does. `start(point)` and `change(point, factor)` get the point
 * between the fingers in the window, and how much they spread since the pinch started.
 */
export function onPinch(element, { start, change }) {
  let first = 0;
  window.addEventListener("scalenote-pinch", (event) => {
    const { step, scale, x, y, width } = event.detail || {};
    if (![scale, x, y, width].every(Number.isFinite) || scale <= 0 || width <= 0) return;
    const unit = window.innerWidth / width;
    const point = { x: x * unit, y: y * unit };
    if (step === "start") {
      first = element.contains(document.elementFromPoint(point.x, point.y)) ? scale : 0;
      if (first) start(point);
    } else if (step === "change" && first) {
      change(point, scale / first);
    }
  });
}

/**
 * Wraps a drawing surface's handlers so that for a Linux pen only the tip starts and ends a
 * line. A side button pressed in the air is a button press to the web view, and would
 * otherwise move the sheet as a mouse's middle button does.
 */
export function tipOnly({ down, move, up, cancel = up }) {
  let touching = false;
  const press = (event) => {
    if (touching) return;
    touching = true;
    down(event);
  };
  const release = (event) => {
    if (!touching) return;
    touching = false;
    up(event);
  };
  return {
    down(event) {
      const pen = nativePen(event);
      if (!pen) return down(event);
      if (pen.tip) press(event);
    },
    move(event) {
      const pen = nativePen(event);
      if (!pen) return move(event);
      // Tip down or up while the side button is held arrives as a move, not as down or up.
      if (pen.tip && !touching) return press(event);
      if (!pen.tip && touching) return release(event);
      move(event);
    },
    up(event) {
      if (!nativePen(event)) {
        touching = false;
        return up(event);
      }
      // Letting go of the side button while the tip stays down does not end the line.
      if (!nativePen(event).tip) release(event);
    },
    cancel(event) {
      touching = false;
      cancel(event);
    },
  };
}
