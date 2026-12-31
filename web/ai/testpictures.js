// Draws the pictures of the model test, so none have to be shipped or downloaded.

import { PICTURES } from "./testquestions.js";

const WIDTH = 800;
const HEIGHT = 520;

export function drawTestPicture(name) {
  const what = PICTURES[name];
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = ctx.strokeStyle = "#1a1a1a";
  ctx.lineWidth = 3;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const write = (text, x, y, size = 28) => {
    ctx.font = `${size}px sans-serif`;
    ctx.fillText(text, x, y);
  };
  const line = (...points) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  ({
    text() {
      ctx.strokeRect(80, 120, WIDTH - 160, 280);
      what.lines.forEach((text, i) => write(text, WIDTH / 2, 210 + i * 100, 52));
    },
    bars() {
      line([70, 30], [70, 450], [770, 450]);
      what.bars.forEach(([day, high], i) => {
        const x = 110 + i * 130;
        ctx.fillStyle = "#3b6ea5";
        ctx.fillRect(x, 450 - high * 32, 80, high * 32);
        ctx.fillStyle = "#1a1a1a";
        write(day, x + 40, 485);
      });
    },
    shapes() {
      // Fixed places on a grid, circles and squares mixed.
      const all = ["o", "s", "o", "o", "o", "s", "o", "s", "o", "s", "o"];
      if (all.filter((s) => s === "o").length !== what.circles || all.filter((s) => s === "s").length !== what.squares) throw new Error("shapes");
      all.forEach((shape, i) => {
        const x = 110 + (i % 4) * 190;
        const y = 95 + Math.floor(i / 4) * 160;
        ctx.beginPath();
        if (shape === "o") ctx.arc(x, y, 45, 0, 2 * Math.PI);
        else ctx.rect(x - 42, y - 42, 84, 84);
        ctx.stroke();
      });
    },
    steps() {
      what.steps.forEach((step, i) => {
        // Down the left, then across: the order is in the arrows, not only in the reading order.
        const [x, y] = [[130, 110], [400, 110], [670, 110], [670, 390], [400, 390]][i];
        ctx.strokeRect(x - 90, y - 45, 180, 90);
        write(step, x, y, 32);
      });
      const arrow = (from, to) => {
        line(from, to);
        const a = Math.atan2(to[1] - from[1], to[0] - from[0]);
        line([to[0] - 18 * Math.cos(a - 0.5), to[1] - 18 * Math.sin(a - 0.5)], to, [to[0] - 18 * Math.cos(a + 0.5), to[1] - 18 * Math.sin(a + 0.5)]);
      };
      arrow([222, 110], [306, 110]);
      arrow([492, 110], [576, 110]);
      arrow([670, 157], [670, 341]);
      arrow([578, 390], [494, 390]);
    },
    table() {
      what.rows.forEach((cells, r) => cells.forEach((text, c) => {
        ctx.strokeRect(85 + c * 210, 50 + r * 82, 210, 82);
        write(text, 190 + c * 210, 91 + r * 82, 32);
      }));
    },
    line() {
      line([90, 30], [90, 430], [770, 430]);
      const at = (value, i) => [130 + i * 75, 430 - value * 21];
      line(...what.points.map(at));
      what.points.forEach((value, i) => {
        ctx.beginPath();
        ctx.arc(...at(value, i), 6, 0, 2 * Math.PI);
        ctx.fill();
        write(String(i), 130 + i * 75, 458, 26);
      });
      write(what.x, 430, 495);
      write(what.y, 45, 60, 24);
    },
  })[what.kind]();
  return canvas.toDataURL("image/png");
}
