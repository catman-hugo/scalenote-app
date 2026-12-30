// A sideways swipe with one finger, for turning to the next or previous week or month (1.0.8).

// Far enough to be meant, much more sideways than up or down, and quick: slower is reading along.
const FAR = 60;
const STRAIGHT = 2;
const QUICK_MS = 700;
// The edges of the screen belong to the system (its own Back swipe).
const EDGE = 24;

/** -1 for a swipe to the right (back), 1 for one to the left (on), 0 for anything else. */
export function swipeStep({ dx, dy, ms }) {
  if (ms > QUICK_MS || Math.abs(dx) < FAR || Math.abs(dx) < STRAIGHT * Math.abs(dy)) return 0;
  return dx > 0 ? -1 : 1;
}

/** Calls `turn(step)` after a swipe on `area`. `busy()` says that something is being dragged. Returns what stops it. */
export function onSwipe(area, turn, busy) {
  let from = null;
  const start = (event) => {
    const [touch] = event.touches;
    const edge = touch.clientX < EDGE || touch.clientX > window.innerWidth - EDGE;
    from = event.touches.length === 1 && !edge ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null;
  };
  const move = () => {
    if (from && busy()) from = null;
  };
  const end = (event) => {
    if (!from || event.touches.length > 0) return;
    const [touch] = event.changedTouches;
    const step = swipeStep({ dx: touch.clientX - from.x, dy: touch.clientY - from.y, ms: event.timeStamp - from.at });
    from = null;
    if (step && !busy()) turn(step);
  };
  const cancel = () => (from = null);
  const all = { touchstart: start, touchmove: move, touchend: end, touchcancel: cancel };
  for (const [name, run] of Object.entries(all)) area.addEventListener(name, run, { passive: true });
  return () => {
    for (const [name, run] of Object.entries(all)) area.removeEventListener(name, run);
  };
}
