// Turning what is on a page into pictures a model can look at.

import { createPainter, readEnv } from "../canvaspaint.js";
import { parseCanvas } from "../canvasrules.js";
import { drawingBounds } from "./rules.js";

const MAX_SIDE = 1024;

function sheet(width, height, background) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

// The drawing of a page as { picture, notes }: an image of it (or null) and the words of its
// sticky notes, which are sent as text so even a model without eyes can read them.
export function seeDrawing(text) {
  const read = parseCanvas(text);
  const items = read.canvas?.items || [];
  const notes = items.filter((i) => i.tool === "note" && i.text.trim()).map((i) => i.text.trim()).join("\n");
  const box = drawingBounds(items);
  if (!box) return { picture: null, notes };
  const env = {};
  readEnv(env);
  env.pageFill = null;
  const scale = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
  const { canvas, ctx } = sheet(box.w * scale, box.h * scale, env.background);
  ctx.scale(scale, scale);
  ctx.translate(-box.x, -box.y);
  createPainter(ctx, env).items(items);
  return { picture: canvas.toDataURL("image/png"), notes };
}

// A picture from the page, made small enough to send. Null when it cannot be drawn.
export function shrinkPicture(address) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      const { canvas, ctx } = sheet(image.naturalWidth * scale, image.naturalHeight * scale, "#fff");
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    image.onerror = () => resolve(null);
    image.src = address;
  });
}
