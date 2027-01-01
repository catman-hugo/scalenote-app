// Runs the model test: one model after another, each question once, and the report about it. The asking,
// downloading and drawing are given to it, so it can be tried without a window.

import { strings } from "../strings.js";
import { gigabytes, buildMessages, hasMaterial } from "./rules.js";
import { mark, PARTS, totals } from "./testquestions.js";

const t = strings.assistant;
const w = t.test;
// A model that takes longer than this for one answer is stopped: the question counts as wrong.
export const LONGEST = 4 * 60 * 1000;
export const LONGEST_THINKING = 10 * 60 * 1000;

/** The questions of ScaleNote's own, in the same shape as a file of one's own (testpack.js). */
export const EVERYDAY = { id: "", name: w.everyday, parts: PARTS.map((p) => ({ ...p, name: w.parts[p.id] })) };

/** What is sent for a question: the same as the panel sends for it. `history` is what was said before it. */
export function requestFor(question, { pictures = [], think = false, asked = question.question, history = [], large = false } = {}) {
  const context = { title: question.title, page: question.page, images: pictures };
  const system = [question.change ? `${t.system} ${t.systemChange} ${t.systemShape}` : hasMaterial(context) ? t.system : t.systemPlain, question.tutor && t.systemTutor, question.cards && t.systemCards].filter(Boolean).join("\n\n");
  return { vision: pictures.length > 0, think, propose: Boolean(question.change), messages: buildMessages({ system, question: asked, history, context, large }).messages };
}

/** What a model is asked: [{ part, question, think }]. Pictures come last, since the model is loaded again for them. */
export function planFor(model, thinkToo, test = EVERYDAY) {
  const plan = test.parts.filter((p) => p.needs !== "vision" || model.vision_size > 0).flatMap((p) => p.questions.map((question) => ({ part: p.id, question, think: false })));
  if (thinkToo && model.think) plan.splice(plan.findIndex((q) => q.part === "pictures") >>> 0, 0, ...test.parts.filter((p) => p.thinks).flatMap((p) => p.questions.map((question) => ({ part: p.id, question, think: true }))));
  return plan;
}

/**
 * Asks one model everything. `deps`: ask(request) -> { text, speed, cut_off }, stop(), draw(name) -> picture,
 * now(), stopped(). `step(done, all)` hears each answer. Returns null when it was stopped halfway.
 */
/** So many failed questions in a row mean that nothing works any more. */
export const TROUBLE = 12;
const isTrouble = (a) => Boolean(a.failed && a.failed !== "too_slow");

/** The answers up to where nothing worked any more. */
export function withoutTrouble(answers) {
  let end = answers.length;
  while (end && isTrouble(answers[end - 1])) end--;
  return answers.slice(0, end);
}

export async function testModel(model, thinkToo, deps, step = () => {}, test = EVERYDAY) {
  const plan = planFor(model, thinkToo, test);
  const seeing = new Set(test.parts.filter((p) => p.needs === "vision").map((p) => p.id));
  // What an earlier, stopped run already asked is not asked again.
  const answers = (deps.before || []).slice(0, plan.length);
  if (answers.some((a, i) => a.id !== plan[i].question.id || a.think !== plan[i].think)) answers.length = 0;
  const first = answers.length;
  let stopHere = false;
  for (const [at, { part, question, think }] of plan.entries()) {
    if (at < first) continue;
    if (deps.stopped()) return null;
    step(at, plan.length, answers.at(-1)?.speed || 0);
    const pictures = question.picture ? [deps.draw(question.picture)] : question.images || [];
    // Some questions go on after the first answer, like someone who is being helped.
    const turns = [question.question, ...(question.turns || [])];
    const history = [];
    const began = deps.now();
    let late = false;
    const clock = setTimeout(() => {
      late = true;
      deps.stop();
    }, think ? LONGEST_THINKING : LONGEST);
    let answer = { text: "", speed: 0, cut_off: false };
    let failed = "";
    try {
      for (const asked of turns) {
        answer = await deps.ask({ model: model.id, ...requestFor(question, { pictures, think, asked, history, large: deps.large }) });
        history.push({ role: "user", text: asked }, { role: "assistant", text: answer.text });
      }
    } catch (error) {
      failed = late ? "too_slow" : error?.code || "unknown";
    }
    clearTimeout(clock);
    if (deps.stopped()) return null;
    // A model that cannot start fails every question the same way, so its first three decide. Later on a
    // question that fails counts as wrong and the rest goes on: one thing a model cannot do must not cost
    // everything it did before. Only the pictures stop after three, since the model is loaded for them again.
    const row = [...answers.slice(-2), { part, failed }];
    if (row.length === 3 && row.every(isTrouble)) {
      if (answers.every(isTrouble)) throw Object.assign(new Error(failed), { code: failed });
      if (seeing.has(part) && row.every((a) => a.part === part)) stopHere = true;
    }
    // A long row is trouble with the app or the computer (a full disk, a lock), and no answer of the model.
    // Counting the rest as wrong would say something untrue about it, so only the real answers are kept.
    const real = withoutTrouble(answers);
    if (row.every(isTrouble) && answers.length - real.length + 1 >= TROUBLE) {
      deps.asked?.(real);
      throw Object.assign(new Error(failed), { code: failed });
    }
    const said = history.filter((m) => m.role === "assistant").map((m) => m.text);
    answers.push({ part, id: question.id, think, mark: failed ? 0 : mark(question, turns.length > 1 ? said : answer.text), points: question.points || 1, text: (turns.length > 1 ? said.map((s, i) => `${i ? `[${turns[i]}] ` : ""}${s}`).join("\n\n") : answer.text).slice(0, 2500), speed: answer.speed, seconds: (deps.now() - began) / 1000, cut: answer.cut_off, failed });
    deps.asked?.(answers);
    if (stopHere) break;
  }
  return { id: model.id, label: model.label, size: model.size + model.vision_size, answers };
}

const middle = (numbers) => {
  const sorted = numbers.filter((n) => n > 0).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

/** One line of the table for a result of `testModel`. */
export function summary(result, test = EVERYDAY) {
  const { parts, total } = totals(result.answers, test.parts);
  const thought = result.answers.filter((a) => a.think);
  const same = result.answers.filter((a) => !a.think && thought.some((x) => x.id === a.id));
  const share = (list) => (list.length ? Math.round((100 * list.reduce((n, a) => n + a.mark, 0)) / list.length) : null);
  const quick = result.answers.filter((a) => !a.think);
  return { id: result.id, label: result.label, size: result.size, parts, total, speed: middle(quick.map((a) => a.speed)), seconds: middle(quick.map((a) => a.seconds)), first: result.answers[0]?.seconds || 0, withoutThinking: share(same), withThinking: share(thought), thinkSeconds: middle(thought.map((a) => a.seconds)) };
}

// From this score on a model is called good at something, and under the other one weak.
const GOOD = 80;
const WEAK = 50;
/** One model in words: what it is good and weak at, and how long one waits. */
function inWords(m, test) {
  const names = (which) => test.parts.filter((p) => m.parts[p.id] !== null && which(m.parts[p.id])).map((p) => p.name).join(", ");
  const good = names((n) => n >= GOOD);
  const weak = names((n) => n < WEAK);
  return [`**${m.label}**: ${w.outOf.replace("{total}", m.total)}`, "", ...[good && `- ${w.goodAt}: ${good}`, weak && `- ${w.weakAt}: ${weak}`].filter(Boolean), `- ${w.waitFor.replace("{seconds}", Math.max(1, Math.round(m.seconds)))}`];
}

/** The scores as [heads, rows]: a line for each thing one can ask, and a column for each model, the best first. */
export function scoreTable(all, test = EVERYDAY) {
  const short = (n) => n.toFixed(n < 10 ? 1 : 0);
  const line = (name, of) => [name, ...all.map(of)];
  return [["", ...all.map((m) => m.label)], [
    line(w.total, (m) => cell(m.total)),
    ...test.parts.map((p) => line(p.name, (m) => cell(m.parts[p.id]))),
    line(w.wait, (m) => short(m.seconds)),
    line(w.tokens, (m) => short(m.speed)),
    line("GB", (m) => gigabytes(m.size)),
  ]];
}

const cell = (n) => (n === null ? "-" : String(n));
const oneLine = (text) => String(text).replace(/\s+/g, " ").replace(/[|<>`]/g, " ").trim();

/** The report as a page: the scores, what thinking longer changes, and every question. */
export function report(results, { computer, date, failures = [], test = EVERYDAY }) {
  const all = results.map((r) => summary(r, test)).sort((a, b) => b.total - a.total);
  const table = (heads, rows) => [`| ${heads.join(" | ")} |`, `| ${heads.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
  const out = [`${date}. ${computer}`, "", w.reportHow, "", `## ${w.inShort}`, "", ...all.flatMap((m) => [...inWords(m, test), ""]), `## ${w.scores}`, ""];
  out.push(table(...scoreTable(all, test)));
  const thinkers = all.filter((m) => m.withThinking !== null);
  if (thinkers.length) out.push("", `## ${w.thinking}`, "", w.thinkingHow, "", table([w.model, w.without, w.with, w.wait], thinkers.map((m) => [m.label, cell(m.withoutThinking), cell(m.withThinking), m.thinkSeconds.toFixed(0)])));
  if (failures.length) out.push("", `## ${w.failed}`, "", ...failures.map((f) => `- ${f.label}: ${f.why}`));
  out.push("", `## ${w.perQuestion}`, "");
  const rows = test.parts.flatMap((p) => p.questions.map((q) => [p.name, oneLine(q.question.split("\n")[0]).slice(0, 90), ...all.map((m) => {
    const got = results.find((r) => r.id === m.id).answers.find((a) => a.id === q.id && a.part === p.id && !a.think);
    return got ? String(Math.round(got.mark * 100)) : "-";
  })]));
  out.push(table([w.part, w.question, ...all.map((m) => m.label)], rows));
  return `${out.join("\n")}\n`;
}

// One answer as it is shown to a person: what was asked, what is right, what was said and its mark.
const shown = (question, got) => {
  const why = got.failed ? (got.failed === "too_slow" ? w.tooSlow : t.errors[got.failed] || strings.errors[got.failed] || t.errors.unknown) : "";
  return [`**${oneLine(question.question).slice(0, 300)}**${got.think ? ` (${w.with})` : ""}`, "", `- ${w.right}: ${oneLine(question.right)}`, `- ${w.said}: ${why || oneLine(got.text) || w.nothing}${got.cut ? ` (${w.cut})` : ""}`, `- ${w.mark}: ${Math.round(got.mark * 100)}`, ""];
};
const answersOf = (result, part, question) => result.answers.filter((a) => a.part === part.id && a.id === question.id);

/** The answers that did not get full marks, so a person can see whether the marking was fair. */
export function mistakes(results, test = EVERYDAY) {
  const out = [w.mistakesHow, ""];
  for (const result of results) {
    out.push(`## ${result.label}`, "");
    for (const part of test.parts) for (const question of part.questions) for (const got of answersOf(result, part, question)) if (got.mark < 1) out.push(...shown(question, got));
  }
  return `${out.join("\n")}\n`;
}

/** Everything one model said, the right answers too: a rule can also be fooled by a wrong answer with the right words. */
export function everything(result, test = EVERYDAY) {
  const out = [w.allHow, ""];
  for (const part of test.parts) {
    const said = part.questions.flatMap((question) => answersOf(result, part, question).flatMap((got) => shown(question, got)));
    if (said.length) out.push(`## ${part.name}`, "", ...said);
  }
  return `${out.join("\n")}\n`;
}
