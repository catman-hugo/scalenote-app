import test from "node:test";
import assert from "node:assert/strict";
import { Autosave } from "../web/autosave.js";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("typing on without a pause is saved in between, and once more after it stops", async () => {
  let saves = 0;
  const auto = new Autosave({ delayMs: 60, maxWaitMs: 200, save: async () => { saves++; }, onStatus: () => {} });
  const end = performance.now() + 700;
  while (performance.now() < end) { auto.touch(); await wait(10); }
  const during = saves;
  assert.ok(during >= 2 && during <= 4, `${during} saves while typing`);
  await wait(150);
  assert.equal(saves, during + 1);
  await wait(150);
  assert.equal(saves, during + 1, "nothing more when nothing changed");
});

test("a pause saves after the short delay, and cancel drops what was waiting", async () => {
  let saves = 0;
  const auto = new Autosave({ delayMs: 40, maxWaitMs: 5000, save: async () => { saves++; }, onStatus: () => {} });
  auto.touch();
  await wait(100);
  assert.equal(saves, 1);
  auto.touch();
  auto.cancel();
  await wait(100);
  assert.equal(saves, 1);
});
