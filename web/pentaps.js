// Three quick taps of a pen in one place count as a right click, so a tablet can open the same
// menu a mouse opens (0.8.9). This only decides when a run of taps is "three in a row"; what
// follows is up to the sheet. A tap is a press that was short and hardly moved.

const COUNT = 3;
const WITHIN_MS = 900; // from the first tap to the last
const NEAR_PX = 30; // every tap near the first
const MAX_MOVE_PX = 8; // a press that moves further is a stroke, not a tap
const MAX_HOLD_MS = 400; // a press held longer is a stroke too

export function isTap(down, up) {
  return up.time - down.time <= MAX_HOLD_MS && Math.hypot(up.x - down.x, up.y - down.y) <= MAX_MOVE_PX;
}

/** Remembers recent taps. `tap(point)` is called with each finished tap and returns true when it was the third. */
export function createTapCounter() {
  let taps = [];
  let lastAdded = [];
  return {
    tap(point) {
      const first = taps[0];
      if (first && (point.time - first.time > WITHIN_MS || Math.hypot(point.x - first.x, point.y - first.y) > NEAR_PX)) taps = [];
      taps.push(point);
      if (taps.length < COUNT) return false;
      lastAdded = taps.map((tap) => tap.added || 0);
      taps = [];
      return true;
    },
    // How many items each tap of the last triple added, so the sheet can take those back.
    lastAdded: () => lastAdded,
    reset() {
      taps = [];
    },
  };
}
