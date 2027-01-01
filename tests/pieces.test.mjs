import { test } from "node:test";
import assert from "node:assert/strict";
import { GAP, pickPieces, splitText, subjectWords } from "../web/ai/pieces.js";
import { buildMessages, isLarge, TEXT_BUDGET } from "../web/ai/rules.js";

const filler = (from, to) => Array.from({ length: to - from }, (_, at) => at + from).map((i) => `## Lesson ${i + 1}\n\n${`Plants take up water through their roots and lose it through their leaves, part ${i + 1}. `.repeat(6)}`).join("\n\n");
const LONG = `# Course\n\n${filler(0, 20)}\n\n## Enzymes\n\nRubisco binds carbon dioxide in the Calvin cycle.\n\n${filler(20, 40)}`;
const sent = (context, question, more = {}) => {
  const made = buildMessages({ system: "s", question, context: { title: "T", ...context }, ...more });
  return { ...made, text: made.messages.at(-1).text };
};

test("the part that fits the question is sent, wherever it stands on the page", () => {
  assert.ok(LONG.indexOf("Rubisco") > TEXT_BUDGET.plain);
  const { text, cut } = sent({ page: LONG }, "What does rubisco bind?");
  assert.ok(cut && text.includes("Rubisco binds carbon dioxide in the Calvin cycle.") && text.includes("## Enzymes") && text.includes(GAP));
  assert.ok(text.length < TEXT_BUDGET.plain + 200);
  // Another form of the word finds it too, and a follow-up question goes by what was asked before it.
  assert.ok(sent({ page: LONG }, "Which enzyme is this?").text.includes("Rubisco"));
  assert.ok(sent({ page: LONG }, "And why is that?", { history: [{ role: "user", text: "Tell me about rubisco" }, { role: "assistant", text: "It binds." }] }).text.includes("Rubisco"));
});

test("a number in the question finds its own line", () => {
  const diary = Array.from({ length: 400 }, (_, i) => `- Day ${i + 1}: ${100 + i * 3} seedlings counted in the morning`).join("\n");
  assert.ok(sent({ page: diary }, "How many seedlings were there on day 317?").text.includes("- Day 317: 1048 seedlings"));
});

test("every piece is word for word, in the order of the page", () => {
  for (const question of ["rubisco", "Summarise this page", ""]) {
    const { text, cut } = pickPieces(LONG, question, 5000);
    assert.ok(cut && text.length <= 5000, question);
    const found = text.split(GAP).map((part) => part.trim()).filter(Boolean).map((part) => LONG.indexOf(part.replace(/^## .*\n\n/, "").slice(0, 200)));
    assert.ok(found.every((at) => at >= 0), question);
    assert.deepEqual(found, [...found].sort((a, b) => a - b));
  }
  assert.equal(splitText(LONG).map((p) => p.text).join("\n\n").replace(/\s+/g, " "), LONG.replace(/\s+/g, " "));
});

test("without a word to go by, pieces from all over the page are taken", () => {
  const { text } = pickPieces(LONG, "Summarise this page", 5000);
  assert.ok(text.startsWith("# Course") && text.includes("Lesson 2") && /## Lesson 3[5-9]|## Lesson 40/.test(text));
});

test("other pages keep their room next to a long page, and only what was sent is named", () => {
  const related = [{ title: "Lecture 3", excerpt: `${"Something else. ".repeat(300)}\n\nRubisco is the most common protein.` }, { title: "Empty", excerpt: " " }];
  const { text, read } = sent({ page: LONG, related }, "What is rubisco?");
  assert.ok(text.includes("Rubisco is the most common protein.") && text.includes("Rubisco binds carbon dioxide"));
  assert.deepEqual(read, ["Lecture 3"]);
  assert.deepEqual(sent({ page: LONG }, "x").read, []);
});

test("a long talk leaves room for the page and begins with the person", () => {
  const history = Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `${i} `.repeat(800) }));
  const { messages } = buildMessages({ system: "s", question: "rubisco?", history, context: { page: LONG } });
  assert.equal(messages[1].role, "user");
  assert.ok(messages.at(-1).text.includes("Rubisco binds"));
  assert.ok(messages.slice(1).reduce((n, m) => n + m.text.length, 0) < TEXT_BUDGET.plain + 200);
});

test("empty, huge and odd texts do no harm", () => {
  assert.deepEqual(pickPieces("", "x", 100), { text: "", cut: false });
  assert.deepEqual(subjectWords("the and of"), []);
  const started = Date.now();
  for (const odd of ["x".repeat(2e6), "😀".repeat(5e5), "a\n\n".repeat(3e5), "# a\n".repeat(3e5)]) {
    const { text } = pickPieces(odd, "x 😀 a", 6000);
    assert.ok(text.length <= 6000 && text.length > 0 && text.isWellFormed());
  }
  assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
  assert.ok(pickPieces("a".repeat(10), "a", 0).cut);
});

test("only a computer with the memory and a graphics card gets more text", () => {
  assert.equal(isLarge({ context: 8192, vram: 6e9 }), true);
  for (const status of [{ context: 4096, vram: 6e9 }, { context: 8192, vram: 0 }, { phone: true, context: 8192, vram: 6e9 }]) assert.equal(isLarge(status), false);
  assert.ok(sent({ page: LONG }, "rubisco", { large: true }).text.length > TEXT_BUDGET.plain + 2000);
});
