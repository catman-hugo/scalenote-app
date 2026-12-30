// Flashcards (0.9.0), without any screen code, so the tests can load it.
//
// Cards are written in ordinary pages, so they stay plain markdown that Obsidian opens too. A page
// holds cards when its properties say `cards: true`. In such a page:
//
//   Question :: Answer          a card, shown front to back
//   Question ::: Answer         a card that is asked both ways
//   Several lines of question   a card over several lines (pictures work):
//   ?                           a line with only a question mark splits question and answer,
//   Several lines of answer     and a blank line ends the card
//
// Lines inside code blocks, headings and the properties block are never cards. How well each card
// is known is not in the page: it is kept in one small file (the study file), keyed by a short
// code of the page and the question, so editing an answer keeps the progress and editing the
// question starts a new card.

import { splitFrontmatter } from "./blocks.js";
import { readProperty } from "./propertyrules.js";

export const MAX_CARDS_PER_PAGE = 500;
export const MAX_SIDE_CHARS = 2000;
// The days a card waits after the first correct answers, then the interval grows by its ease.
const FIRST_STEPS = [1, 3];
const MIN_EASE = 130;
const MAX_EASE = 300;
const START_EASE = 250;
const MAX_INTERVAL = 3650;
export const GRADES = ["again", "hard", "good", "easy"];

const FENCE = /^ {0,3}(```|~~~)/;
const SKIP_LINE = /^#{1,6}[ \t]/;

/** True when the page's properties switch cards on. */
export function holdsCards(text) {
  return readProperty(splitFrontmatter(text).front, "cards") === "true";
}

// A short stable code, so progress can be kept without writing anything into the page (FNV-1a).
function codeOf(text) {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

const clip = (text) => text.slice(0, MAX_SIDE_CHARS);

/**
 * The cards of one page: [{ id, question, answer, back }]. `back` marks the reversed side of a
 * two-way card (its id differs, so each way has its own progress).
 */
export function parseCards(path, text) {
  if (typeof text !== "string" || !holdsCards(text)) return [];
  const { body } = splitFrontmatter(text);
  const cards = [];
  const seen = new Set();
  const add = (question, answer, back) => {
    question = clip(question.trim());
    answer = clip(answer.trim());
    if (!question || !answer || cards.length >= MAX_CARDS_PER_PAGE) return;
    const id = `${codeOf(`${path}\n${back ? "<" : ">"}${question}`)}`;
    if (seen.has(id)) return;
    seen.add(id);
    cards.push({ id, question, answer, back });
  };
  let fenced = false;
  let block = [];
  const flush = () => {
    const split = block.indexOf("?");
    if (split > 0 && split < block.length - 1) add(block.slice(0, split).join("\n"), block.slice(split + 1).join("\n"), false);
    block = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    if (FENCE.test(raw)) {
      flush();
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const line = raw.trimEnd();
    if (line.trim() === "") {
      flush();
      continue;
    }
    if (SKIP_LINE.test(line)) {
      flush();
      continue;
    }
    // One-line cards. ":::" first, since "::" is part of it.
    const both = line.indexOf(" ::: ");
    const one = line.indexOf(" :: ");
    if (block.length === 0 && both > 0) {
      const front = line.slice(0, both);
      const back = line.slice(both + 5);
      add(front, back, false);
      add(back, front, true);
      continue;
    }
    if (block.length === 0 && one > 0) {
      add(line.slice(0, one), line.slice(one + 4), false);
      continue;
    }
    block.push(line.trim() === "?" ? "?" : line);
  }
  flush();
  return cards;
}

// ---------- the study file ----------

export const EMPTY_STUDY = { format: 1, cards: {} };

const dayNumber = (iso) => Math.floor(Date.parse(`${iso}T12:00:00Z`) / 86400000);
const isoOfDay = (number) => new Date(number * 86400000 + 43200000).toISOString().slice(0, 10);

/** Adds days to a date "YYYY-MM-DD". */
export function addDaysIso(iso, days) {
  return isoOfDay(dayNumber(iso) + days);
}

const isIso = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`));
const whole = (value, low, high, fallback) => (Number.isInteger(value) && value >= low && value <= high ? value : fallback);

/** Reads the study file's text (untrusted). Anything wrong with one card drops that card only. */
export function parseStudy(text) {
  let raw = null;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  const out = { format: 1, cards: {} };
  const source = raw && typeof raw === "object" && raw.cards && typeof raw.cards === "object" ? raw.cards : {};
  for (const [id, entry] of Object.entries(source).slice(0, 50000)) {
    if (!/^[a-z0-9]{1,12}$/.test(id) || !entry || typeof entry !== "object" || !isIso(entry.due)) continue;
    out.cards[id] = {
      due: entry.due,
      interval: whole(entry.interval, 0, MAX_INTERVAL, 0),
      ease: whole(entry.ease, MIN_EASE, MAX_EASE, START_EASE),
      reps: whole(entry.reps, 0, 10000, 0),
      lapses: whole(entry.lapses, 0, 10000, 0),
    };
    // When it was answered (1.0.5), so two devices can tell which state is the newer one.
    if (Number.isSafeInteger(entry.at) && entry.at > 0) out.cards[id].at = entry.at;
  }
  return out;
}

export const studyText = (study) => JSON.stringify({ format: 1, cards: study.cards });

/**
 * Both study files' cards, the newer state of each (the same rule as sync, studysync.rs). Used
 * when the file changed on disk while cards were being answered.
 */
export function joinStudy(mine, theirs) {
  const age = (card) => [card.at || 0, card.reps + card.lapses, card.due];
  const newer = (a, b) => {
    const [x, y] = [age(a), age(b)];
    const at = x.findIndex((value, i) => value !== y[i]);
    return at >= 0 && x[at] > y[at];
  };
  const out = { format: 1, cards: { ...mine.cards } };
  for (const [id, card] of Object.entries(theirs.cards)) if (!out.cards[id] || newer(card, out.cards[id])) out.cards[id] = card;
  return out;
}

/**
 * What a card's state becomes after an answer. `state` is null for a card seen the first time.
 * `at` is the time of the answer in milliseconds.
 */
export function grade(state, answer, today, at = Date.now()) {
  const now = state || { due: today, interval: 0, ease: START_EASE, reps: 0, lapses: 0 };
  let { interval, ease, reps, lapses } = now;
  if (answer === "again") {
    // Back today, and the card is a little harder from now on.
    return { due: today, interval: 0, ease: Math.max(MIN_EASE, ease - 20), reps: 0, lapses: Math.min(10000, lapses + 1), at };
  }
  if (answer === "hard") {
    interval = Math.max(1, Math.round(Math.max(interval, 1) * 1.2));
    ease = Math.max(MIN_EASE, ease - 15);
  } else if (answer === "easy") {
    interval = reps < FIRST_STEPS.length ? FIRST_STEPS[reps] + 2 : Math.round(interval * (ease / 100) * 1.3);
    ease = Math.min(MAX_EASE, ease + 15);
  } else {
    interval = reps < FIRST_STEPS.length ? FIRST_STEPS[reps] : Math.round(interval * (ease / 100));
  }
  interval = Math.max(1, Math.min(MAX_INTERVAL, interval));
  return { due: addDaysIso(today, interval), interval, ease, reps: Math.min(10000, reps + 1), lapses, at };
}

/** New (never studied), due today or before, and later. */
export function stateOf(study, id, today) {
  const card = study.cards[id];
  if (!card) return "new";
  return card.due <= today ? "due" : "later";
}

/** The counts for one page's cards: { total, fresh, due }. */
export function counts(cards, study, today) {
  let fresh = 0;
  let due = 0;
  for (const card of cards) {
    const state = stateOf(study, card.id, today);
    if (state === "new") fresh += 1;
    else if (state === "due") due += 1;
  }
  return { total: cards.length, fresh, due };
}

export const NEW_PER_SESSION = 20;

/**
 * The cards to go through now: those that are due (the most overdue first), then new ones up to
 * `newLimit`. Pass `all` to take every card, as in a practice before an exam.
 */
export function sessionCards(cards, study, today, { newLimit = NEW_PER_SESSION, all = false } = {}) {
  if (all) return [...cards];
  const due = cards.filter((card) => stateOf(study, card.id, today) === "due").sort((a, b) => study.cards[a.id].due.localeCompare(study.cards[b.id].due) || a.id.localeCompare(b.id));
  const fresh = cards.filter((card) => stateOf(study, card.id, today) === "new").slice(0, newLimit);
  return [...due, ...fresh];
}

/** A fair shuffle. `random` returns a number from 0 up to (not including) 1. */
export function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const PICTURE = /!\[[^\]]*\]\([^)]*\)|!\[\[[^\]]*\]\]/;
export const hasPicture = (text) => PICTURE.test(text);

/**
 * A quiz: every card once in random order. A card whose answer is a short line of words gets
 * choices (its answer and up to three others from the same page); the rest are marked by the
 * person. Choices are in random order too.
 */
export function buildQuiz(cards, random = Math.random) {
  const plain = (card) => !hasPicture(card.answer) && !card.answer.includes("\n") && card.answer.length <= 120;
  const answers = [...new Set(cards.filter(plain).map((card) => card.answer))];
  return shuffled(cards, random).map((card) => {
    if (!plain(card) || answers.length < 4) return { card, choices: null };
    const others = shuffled(answers.filter((answer) => answer !== card.answer), random).slice(0, 3);
    return { card, choices: shuffled([card.answer, ...others], random) };
  });
}

/** Marks a finished quiz: `results` is [{ card, right }]. */
export function quizScore(results) {
  const right = results.filter((item) => item.right).length;
  return { right, total: results.length, percent: results.length ? Math.round((right / results.length) * 100) : 0 };
}

/** The study file after a quiz: only the cards that were wrong are asked again soon. */
export function afterQuiz(study, results, today) {
  const next = { format: 1, cards: { ...study.cards } };
  for (const item of results) if (!item.right) next.cards[item.card.id] = grade(next.cards[item.card.id] || null, "again", today);
  return next;
}
