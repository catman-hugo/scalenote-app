import assert from "node:assert/strict";
import test from "node:test";
import { addDaysIso, afterQuiz, buildQuiz, counts, grade, holdsCards, parseCards, parseStudy, quizScore, sessionCards, shuffled, studyText, joinStudy } from "../web/cardrules.js";

const page = (body, front = "cards: true") => `---\n${front}\n---\n\n${body}`;
const TODAY = "2026-12-17";

test("only pages that say cards: true hold cards", () => {
  assert.equal(holdsCards(page("a :: b")), true);
  assert.equal(holdsCards(page("a :: b", "cards: false")), false);
  assert.equal(holdsCards("a :: b"), false);
  assert.deepEqual(parseCards("A.md", "a :: b"), []);
  assert.deepEqual(parseCards("A.md", null), []);
});

test("one-line, two-way and several-line cards", () => {
  const cards = parseCards("Bio.md", page("Powerhouse of the cell :: Mitochondrion\nDNA ::: Deoxyribonucleic acid\n\nWhat is shown?\n![x](attachments/cell.png)\n?\nA plant cell\nwith a wall\n"));
  assert.deepEqual(cards.map((c) => [c.question, c.answer, c.back]), [
    ["Powerhouse of the cell", "Mitochondrion", false],
    ["DNA", "Deoxyribonucleic acid", false],
    ["Deoxyribonucleic acid", "DNA", true],
    ["What is shown?\n![x](attachments/cell.png)", "A plant cell\nwith a wall", false],
  ]);
  assert.equal(new Set(cards.map((c) => c.id)).size, 4, "each way has its own progress");
});

test("code blocks, headings and plain text are not cards; the same card twice counts once", () => {
  const cards = parseCards("A.md", page("# Title :: not a card\n\n```\nx :: y\n```\n\nJust a sentence about :: nothing? no\nreal :: card\nreal :: card\nonly a question\n?\n"));
  assert.equal(cards.filter((c) => c.question === "real").length, 1);
  assert.ok(!cards.some((c) => c.question.includes("Title") || c.question === "x"));
  assert.ok(!cards.some((c) => c.question === "only a question"), "an empty answer is no card");
});

test("progress follows the question: a new answer keeps the id, a new question changes it", () => {
  const a = parseCards("A.md", page("q :: first"))[0];
  assert.equal(parseCards("A.md", page("q :: second"))[0].id, a.id);
  assert.notEqual(parseCards("A.md", page("q2 :: first"))[0].id, a.id);
  assert.notEqual(parseCards("B.md", page("q :: first"))[0].id, a.id, "same question on another page is another card");
});

test("huge input is cut, not trusted", () => {
  const many = Array.from({ length: 2000 }, (_, i) => `q${i} :: a${i}`).join("\n");
  assert.equal(parseCards("A.md", page(many)).length, 500);
  const long = parseCards("A.md", page(`q :: ${"x".repeat(100000)}`))[0];
  assert.equal(long.answer.length, 2000);
});

test("grading: a right answer waits longer each time, a wrong one comes back today", () => {
  let state = grade(null, "good", TODAY);
  assert.deepEqual([state.due, state.interval, state.reps], ["2026-12-18", 1, 1]);
  state = grade(state, "good", "2026-12-18");
  assert.deepEqual([state.due, state.interval], ["2026-12-21", 3]);
  state = grade(state, "good", "2026-12-21");
  assert.equal(state.interval, 8, "3 days times the ease of 2.5, rounded");
  const lapsed = grade(state, "again", "2026-12-29");
  assert.deepEqual([lapsed.due, lapsed.interval, lapsed.reps, lapsed.lapses, lapsed.ease], ["2026-12-29", 0, 0, 1, 230]);
  assert.ok(grade(state, "hard", "2026-12-29").interval < state.interval * 2.5);
  assert.ok(grade(state, "easy", "2026-12-29").interval > grade(state, "good", "2026-12-29").interval);
  // Ease and interval stay inside their limits however often.
  let hard = state;
  for (let i = 0; i < 200; i += 1) hard = grade(hard, "hard", TODAY);
  assert.equal(hard.ease, 130);
  let easy = state;
  for (let i = 0; i < 200; i += 1) easy = grade(easy, "easy", TODAY);
  assert.ok(easy.interval <= 3650 && easy.ease <= 300);
});

test("dates across a month and year end", () => {
  assert.equal(addDaysIso("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysIso("2028-02-28", 1), "2028-02-29");
});

test("the study file: round trip, and damaged parts are dropped", () => {
  const state = grade(null, "good", TODAY);
  const back = parseStudy(studyText({ cards: { abc: state } }));
  assert.deepEqual(back.cards.abc, state);
  assert.deepEqual(parseStudy("not json").cards, {});
  assert.deepEqual(parseStudy(null).cards, {});
  const bad = parseStudy(JSON.stringify({ cards: { ok: { due: TODAY }, "BAD ID": { due: TODAY }, nodate: { interval: 3 }, evil: { due: "2026-13-45" }, odd: { due: TODAY, ease: 9999, interval: -4, reps: "x" } } }));
  assert.deepEqual(Object.keys(bad.cards).sort(), ["odd", "ok"]);
  assert.deepEqual([bad.cards.odd.ease, bad.cards.odd.interval, bad.cards.odd.reps], [250, 0, 0]);
});

test("a session: due cards first (most overdue first), then a limited number of new ones", () => {
  const cards = parseCards("A.md", page(Array.from({ length: 30 }, (_, i) => `q${i} :: a${i}`).join("\n")));
  const study = { cards: { [cards[3].id]: { due: "2026-12-10", interval: 1, ease: 250, reps: 1, lapses: 0 }, [cards[4].id]: { due: "2026-12-01", interval: 1, ease: 250, reps: 1, lapses: 0 }, [cards[5].id]: { due: "2027-01-30", interval: 40, ease: 250, reps: 5, lapses: 0 } } };
  const list = sessionCards(cards, study, TODAY, { newLimit: 3 });
  assert.deepEqual(list.slice(0, 2).map((c) => c.question), ["q4", "q3"]);
  assert.equal(list.length, 5);
  assert.ok(!list.some((c) => c.question === "q5"), "not due yet");
  assert.deepEqual(counts(cards, study, TODAY), { total: 30, fresh: 27, due: 2 });
  assert.equal(sessionCards(cards, study, TODAY, { all: true }).length, 30);
});

test("shuffling keeps every item once", () => {
  const list = [1, 2, 3, 4, 5, 6, 7, 8];
  const out = shuffled(list, () => 0.37);
  assert.deepEqual([...out].sort(), list);
  assert.deepEqual(list, [1, 2, 3, 4, 5, 6, 7, 8], "the original is not changed");
});

test("a quiz: choices when there are enough short answers, otherwise self-marked; the score and what is asked sooner", () => {
  const cards = parseCards("A.md", page("a :: one\nb :: two\nc :: three\nd :: four\ne :: five\nPicture\n![p](attachments/p.png)\n?\nlooks like a cell\n\nExplain\n?\nfirst\nsecond"));
  const quiz = buildQuiz(cards, () => 0.5);
  assert.equal(quiz.length, 7);
  for (const item of quiz) {
    if (item.card.question === "Explain") assert.equal(item.choices, null, "an answer of several lines is marked by the person");
    else {
      assert.equal(item.choices.length, 4);
      assert.ok(item.choices.includes(item.card.answer));
      assert.equal(new Set(item.choices).size, 4);
    }
  }
  assert.equal(buildQuiz(cards.slice(0, 3), () => 0.5).every((item) => item.choices === null), true, "too few answers for choices");
  const results = [{ card: cards[0], right: true }, { card: cards[1], right: false }, { card: cards[2], right: false }];
  assert.deepEqual(quizScore(results), { right: 1, total: 3, percent: 33 });
  assert.deepEqual(quizScore([]), { right: 0, total: 0, percent: 0 });
  const next = afterQuiz({ format: 1, cards: {} }, results, TODAY);
  assert.deepEqual(Object.keys(next.cards).sort(), [cards[1].id, cards[2].id].sort());
  assert.equal(next.cards[cards[1].id].due, TODAY);
});

test("two study files join card by card, the newest answer of each", () => {
  const state = (due, at, reps = 1) => ({ due, interval: 1, ease: 250, reps, lapses: 0, at });
  const mine = { format: 1, cards: { a: state("2026-01-02", 100), b: state("2026-01-05", 500) } };
  const theirs = { format: 1, cards: { a: state("2026-01-09", 200), b: state("2026-01-03", 400), c: state("2026-01-04", 1) } };
  const joined = joinStudy(mine, theirs);
  assert.deepEqual(Object.fromEntries(Object.entries(joined.cards).map(([id, card]) => [id, card.due])), { a: "2026-01-09", b: "2026-01-05", c: "2026-01-04" });
  assert.equal(parseStudy(studyText(joined)).cards.a.at, 200);
});
