// Calls the real functions with a stand-in for the object the Android app gives the page.
import test from "node:test";
import assert from "node:assert/strict";
import { askPhone, phoneBridge, cancelPhone } from "../web/ai/phone.js";

const stand = () => {
  const win = { sent: [], cancelled: 0 };
  win.ScaleNoteAssistant = { ask: (json) => win.sent.push(JSON.parse(json)), cancel: () => (win.cancelled += 1) };
  return win;
};
const question = { path: "/data/x/model.litertlm", gpu: true, messages: [{ role: "user", text: "hi", images: ["data:image/png;base64,AAAA"] }] };

test("a browser without the app has no engine", async () => {
  assert.equal(phoneBridge({}), null);
  assert.equal(phoneBridge(undefined), null);
  await assert.rejects(askPhone(question, () => {}, {}), { code: "ai_unsupported" });
});

test("the pieces make the answer; words are sent, and the pictures of the question only", async () => {
  const win = stand();
  const seen = [];
  const answer = askPhone(question, (words) => seen.push(words), win);
  assert.deepEqual(win.sent[0], { path: question.path, gpu: true, messages: [{ role: "user", text: "hi" }], pictures: ["data:image/png;base64,AAAA"] });
  win.__scalenoteAssistant("piece", "Hel");
  win.__scalenoteAssistant("piece", "lo");
  win.__scalenoteAssistant("done", "");
  assert.equal((await answer).text, "Hello");
  assert.deepEqual(seen, ["Hel", "lo"]);
  assert.equal(win.__scalenoteAssistant, undefined);
});

test("stopping keeps what had arrived; a closed engine is an error", async () => {
  const win = stand();
  const stopped = askPhone(question, () => {}, win);
  cancelPhone(win);
  win.__scalenoteAssistant("piece", "half");
  win.__scalenoteAssistant("failed", "ai_stopped");
  assert.equal((await stopped).text, "half");
  assert.equal(win.cancelled, 1);
  const closed = askPhone(question, () => {}, win);
  win.__scalenoteAssistant("failed", "ai_memory");
  await assert.rejects(closed, { code: "ai_memory" });
});
