import test from "node:test";
import assert from "node:assert/strict";
import { heldTool, nativePen, penPressure, tipOnly } from "../web/penbridge.js";

// The event a Linux web view gives for any pointer: always a "mouse".
const mouse = (buttons) => ({ pointerType: "mouse", buttons });
const as = (kind, run) => {
  globalThis.scalenoteNativePen = kind;
  try {
    return run();
  } finally {
    delete globalThis.scalenoteNativePen;
  }
};

test("a mouse stays a mouse, and so does anything without the Linux report", () => {
  assert.equal(nativePen(mouse(1)), null);
  assert.equal(as("mouse", () => nativePen(mouse(1))), null);
  assert.equal(as("eraser", () => nativePen({ pointerType: "touch", buttons: 1 })), null);
  assert.equal(as("<script>", () => nativePen(mouse(1))), null);
});

test("a Linux pen gets the button numbers of a real pen", () => {
  as("pen", () => {
    assert.equal(nativePen(mouse(1)).buttons, 1);
    assert.equal(nativePen(mouse(5)).buttons, 3); // side button as a middle press
    assert.equal(nativePen(mouse(3)).buttons, 3); // side button as a right press
    assert.equal(nativePen(mouse(4)).tip, false);
  });
  as("eraser", () => {
    assert.equal(nativePen(mouse(1)).buttons, 33);
    assert.equal(nativePen(mouse(0)).buttons, 0);
  });
});

test("only the tip of a Linux pen starts and ends a line", () => {
  const calls = [];
  const note = (name) => () => calls.push(name);
  const pen = tipOnly({ down: note("down"), move: note("move"), up: note("up"), cancel: note("cancel") });
  as("pen", () => {
    pen.down(mouse(4)); // side button pressed in the air
    assert.deepEqual(calls, []);
    pen.move(mouse(5)); // the tip touches while it is held
    pen.up(mouse(1)); // the side button is let go, the tip stays
    pen.move(mouse(1));
    pen.move(mouse(0)); // the tip lifts
    pen.up(mouse(0));
    pen.down(mouse(1));
    pen.cancel(mouse(0));
  });
  assert.deepEqual(calls, ["down", "move", "up", "down", "cancel"]);
});

test("without a Linux pen every event goes straight through", () => {
  const calls = [];
  const note = (name) => () => calls.push(name);
  const pen = tipOnly({ down: note("down"), move: note("move"), up: note("up") });
  pen.down(mouse(4));
  pen.move(mouse(4));
  pen.up(mouse(0));
  assert.deepEqual(calls, ["down", "move", "up"]);
});

test("a Linux pen presses as hard as the system says; anything else keeps its own value", () => {
  globalThis.scalenoteNativePressure = 0.8;
  try {
    assert.equal(as("pen", () => penPressure({ ...mouse(1), pressure: 0.5 })), 0.8);
    assert.equal(penPressure({ ...mouse(1), pressure: 0.5 }), 0.5);
    globalThis.scalenoteNativePressure = null;
    assert.equal(as("pen", () => penPressure({ ...mouse(1), pressure: 0.5 })), 0.5);
  } finally {
    delete globalThis.scalenoteNativePressure;
  }
});

test("a held pen button gives the tool chosen for it, on every system", () => {
  const settings = (side, eraser) => ({ side: () => side, eraser: () => eraser });
  const pen = (buttons) => ({ pointerType: "pen", buttons });
  assert.equal(heldTool(pen(1), settings("erase", "erase")), null);
  assert.equal(heldTool(pen(3), settings("select", "erase")), "select");
  assert.equal(heldTool(pen(33), settings("select", "erase")), "eraser");
  assert.equal(heldTool(pen(33), settings("erase", "select")), "select");
  assert.equal(heldTool(pen(33), settings("erase", "none")), null);
  assert.equal(heldTool(pen(3), settings("none", "erase")), null);
  // A right press of a mouse, and a finger, are not pens.
  assert.equal(heldTool({ pointerType: "mouse", buttons: 3 }, settings("erase", "erase")), null);
  assert.equal(heldTool({ pointerType: "touch", buttons: 1 }, settings("erase", "erase")), null);
  assert.equal(as("pen", () => heldTool(mouse(5), settings("select", "erase"))), "select");
  assert.equal(as("eraser", () => heldTool(mouse(1), settings("select", "select"))), "select");
});
