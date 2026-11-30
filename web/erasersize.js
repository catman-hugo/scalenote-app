// How big the eraser is (0.7.8). One size for the canvas and for writing over the text, so the
// eraser feels the same everywhere; remembered on this device. The width menu sets it while the
// eraser is in hand. Sizes are screen pixels, so the eraser covers the same part of the screen
// at any zoom.

export const ERASER_SIZES = [6, 10, 16, 24, 36];
const DEFAULT_STOP = 1;
const KEY = "scalenote.eraserSize";

let stop = DEFAULT_STOP;
try {
  const text = window.localStorage.getItem(KEY);
  const saved = text === null ? NaN : Number(text);
  if (Number.isInteger(saved) && saved >= 0 && saved < ERASER_SIZES.length) stop = saved;
} catch {
  // Storage can be missing or blocked; the eraser then starts at the normal size.
}

/** The chosen stop, 0 to 4. */
export const eraserStop = () => stop;
/** The radius of the eraser in screen pixels. */
export const eraserPixels = () => ERASER_SIZES[stop];

export function setEraserStop(value) {
  if (!Number.isInteger(value) || value < 0 || value >= ERASER_SIZES.length) return;
  stop = value;
  try {
    window.localStorage.setItem(KEY, String(value));
  } catch {
    // Not remembered, but still used for now.
  }
}
