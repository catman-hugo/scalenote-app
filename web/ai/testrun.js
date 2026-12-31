// Runs the model test: one model after another, each question once, and the report about it. The asking,
// downloading and drawing are given to it, so it can be tried without a window.

import { strings } from "../strings.js";
import { gigabytes, buildMessages } from "./rules.js";
import { mark, PARTS, totals } from "./testquestions.js";

const t = strings.assistant;
const w = t.test;
// A model that takes longer than this for one answer is stopped: the question counts as wrong.
export const LONGEST = 4 * 60 * 1000;
export const LONGEST_THINKING = 10 * 60 * 1000;

/** What is sent for a question: the same as the panel sends for it. */
export function requestFor(question, { picture = null, think = false } = {}) {
  const system = [question.change ? `${t.system} ${t.systemChange}` : t.system, question.cards && t.systemCards].filter(Boolean).join("\n\n");
  const context = { title: question.title, page: question.page, images: picture ? [picture] : [] };
  return { vision: Boolean(picture), think, propose: Boolean(question.change), messages: buildMessages({ system, question: question.question, context }).messages };
}

/** What a model is asked: [{ part, question, think }]. Pictures come last, since the model is loaded again for them. */
export function planFor(model, thinkToo) {
  const plan = PARTS.filter((p) => p.needs !== "vision" || model.vision_size > 0).flatMap((p) => p.questions.map((question) => ({ part: p.id, question, think: false })));
  if (thinkToo && model.think) plan.splice(plan.findIndex((q) => q.part === "pictures") >>> 0, 0, ...PARTS.filter((p) => p.thinks).flatMap((p) => p.questions.map((question) => ({ part: p.id, question, think: true }))));
  return plan;
}

/**
 * Asks one model everything. `deps`: ask(request) -> { text, speed, cut_off }, stop(), draw(name) -> picture,
 * now(), stopped(). `step(done, all)` hears each answer. Returns null when it was stopped halfway.
 */
export async function testModel(model, thinkToo, deps, step = () => {}) {
  const plan = planFor(model, thinkToo);
  const answers = [];
  const tooLong = [];
  for (const [at, { part, question, think }] of plan.entries()) {
    if (deps.stopped()) return null;
    step(at, plan.length);
    const picture = question.picture ? deps.draw(question.picture) : null;
    const request = { model: model.id, ...requestFor(question, { picture, think }) };
    const began = deps.now();
    let late = false;
    const clock = setTimeout(() => {
      late = true;
      deps.stop();
    }, think ? LONGEST_THINKING : LONGEST);
    let answer = { text: "", speed: 0, cut_off: false };
    let failed = "";
    try {
      answer = await deps.ask(request);
    } catch (error) {
      failed = late ? "too_slow" : error?.code || "unknown";
    }
    clearTimeout(clock);
    if (deps.stopped()) return null;
    if (failed === "too_slow") tooLong.push(question.id);
    // A model that cannot start would fail every question the same way.
    if (failed && failed !== "too_slow" && (at === 0 || answers.slice(-2).filter((a) => a.failed && a.failed !== "too_slow").length === 2)) {
      throw Object.assign(new Error(failed), { code: failed });
    }
    answers.push({ part, id: question.id, think, mark: failed ? 0 : mark(question, answer.text), text: answer.text.slice(0, 1500), speed: answer.speed, seconds: (deps.now() - began) / 1000, cut: answer.cut_off, failed });
  }
  return { id: model.id, label: model.label, size: model.size + model.vision_size, answers };
}

const middle = (numbers) => {
  const sorted = numbers.filter((n) => n > 0).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

/** One line of the table for a result of `testModel`. */
export function summary(result) {
  const { parts, total } = totals(result.answers);
  const thought = result.answers.filter((a) => a.think);
  const same = result.answers.filter((a) => !a.think && thought.some((x) => x.id === a.id));
  const share = (list) => (list.length ? Math.round((100 * list.reduce((n, a) => n + a.mark, 0)) / list.length) : null);
  const quick = result.answers.filter((a) => !a.think);
  return { id: result.id, label: result.label, size: result.size, parts, total, speed: middle(quick.map((a) => a.speed)), seconds: middle(quick.map((a) => a.seconds)), first: result.answers[0]?.seconds || 0, withoutThinking: share(same), withThinking: share(thought), thinkSeconds: middle(thought.map((a) => a.seconds)) };
}

const cell = (n) => (n === null ? "-" : String(n));
const oneLine = (text) => String(text).replace(/\s+/g, " ").replace(/[|<>`]/g, " ").trim();

/** The report as a page: the scores, what thinking longer changes, and every question. */
export function report(results, { computer, date, failures = [] }) {
  const all = results.map(summary).sort((a, b) => b.total - a.total);
  const table = (heads, rows) => [`| ${heads.join(" | ")} |`, `| ${heads.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
  const out = [`${date}. ${computer}`, "", w.reportHow, "", `## ${w.scores}`, ""];
  out.push(table([w.model, w.total, ...PARTS.map((p) => w.parts[p.id]), w.tokens, w.wait, "GB"], all.map((m) => [m.label, cell(m.total), ...PARTS.map((p) => cell(m.parts[p.id])), m.speed.toFixed(m.speed < 10 ? 1 : 0), m.seconds.toFixed(m.seconds < 10 ? 1 : 0), gigabytes(m.size)])));
  const thinkers = all.filter((m) => m.withThinking !== null);
  if (thinkers.length) out.push("", `## ${w.thinking}`, "", w.thinkingHow, "", table([w.model, w.without, w.with, w.wait], thinkers.map((m) => [m.label, cell(m.withoutThinking), cell(m.withThinking), m.thinkSeconds.toFixed(0)])));
  if (failures.length) out.push("", `## ${w.failed}`, "", ...failures.map((f) => `- ${f.label}: ${f.why}`));
  out.push("", `## ${w.perQuestion}`, "");
  const rows = PARTS.flatMap((p) => p.questions.map((q) => [w.parts[p.id], oneLine(q.question.split("\n")[0]).slice(0, 90), ...all.map((m) => {
    const got = results.find((r) => r.id === m.id).answers.find((a) => a.id === q.id && a.part === p.id && !a.think);
    return got ? String(Math.round(got.mark * 100)) : "-";
  })]));
  out.push(table([w.part, w.question, ...all.map((m) => m.label)], rows));
  return `${out.join("\n")}\n`;
}

/** The answers that did not get full marks, so a person can see whether the marking was fair. */
export function mistakes(results) {
  const out = [w.mistakesHow, ""];
  for (const result of results) {
    out.push(`## ${result.label}`, "");
    for (const part of PARTS) {
      for (const question of part.questions) {
        for (const got of result.answers.filter((a) => a.part === part.id && a.id === question.id && a.mark < 1)) {
          const why = got.failed ? (got.failed === "too_slow" ? w.tooSlow : t.errors[got.failed] || t.errors.unknown) : "";
          out.push(`**${oneLine(question.question).slice(0, 160)}**${got.think ? ` (${w.with})` : ""}`, "", `- ${w.right}: ${oneLine(question.right)}`, `- ${w.said}: ${why || oneLine(got.text).slice(0, 500) || w.nothing}${got.cut ? ` (${w.cut})` : ""}`, `- ${w.mark}: ${Math.round(got.mark * 100)}`, "");
        }
      }
    }
  }
  return `${out.join("\n")}\n`;
}
