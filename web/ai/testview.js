// "Test the models" on Settings > Assistant: picks the models, runs testrun.js and writes the report as two
// pages in the notes. Only in the test build that is made to compare the models. The test goes on when
// Settings is closed, so what it is doing is kept here and not on the screen.

import { backend } from "../backend.js";
import { strings } from "../strings.js";
import { row, section, toggle } from "../settingparts.js";
import { gigabytes } from "./rules.js";
import { button, fill, make, sentence } from "./parts.js";
import { mistakes, report, summary, testModel } from "./testrun.js";
import { drawTestPicture } from "./testpictures.js";
import { PARTS } from "./testquestions.js";

const t = strings.assistant;
const w = t.test;
const KEPT = "scalenote-model-test";
// Room that stays free on the disk besides the models.
const SPARE = 5e9;
const COUNT = PARTS.reduce((n, p) => n + p.questions.length, 0);

// The finished models are kept in the app's own storage, so a night's work is not lost when it closes.
function readKept() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT));
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}
function keep(results) {
  try {
    localStorage.setItem(KEPT, JSON.stringify(results));
  } catch {
    // The report in the notes is what counts.
  }
}

/** `deps.changed()` hears that pages were written; `modelsChanged()` that a model was downloaded. */
export function createModelTest(deps, modelsChanged) {
  let host = null;
  let status = null;
  let results = readKept();
  let failures = [];
  let picked = null;
  let thinkToo = false;
  let again = false;
  let running = false;
  let stopped = false;
  let said = "";
  let loading = null; // the model that is being downloaded
  const listening = backend.onAiProgress(({ done, total }) => {
    if (loading) tell(fill(w.downloading, { ...loading, done: gigabytes(done), total: gigabytes(total) }));
  });

  const isHere = (m) => m.downloaded && (!m.vision_size || m.vision_downloaded || m.own) && status.engine_ready;
  const verdictOf = (m) => (m.vision_size > 0 ? m.verdict_vision : m.verdict);
  const sizeOf = (m) => m.size + m.vision_size;
  const known = () => status.models.filter((m) => m.downloaded || (!m.repo && !m.own)).sort((a, b) => sizeOf(a) - sizeOf(b));

  function tell(text) {
    said = text;
    const line = host?.querySelector("#aiTestSays");
    if (line) line.textContent = text;
  }

  function draw() {
    if (!host) return;
    host.replaceChildren();
    if (!status?.supported || status.phone) return;
    const models = known();
    picked ||= new Set(models.filter((m) => ["good", "slow"].includes(verdictOf(m))).map((m) => m.id));
    const set = (change) => () => {
      change();
      draw();
    };
    const rows = models.map((m) => {
      const old = results.find((r) => r.id === m.id);
      const hint = [isHere(m) ? w.here : fill(w.toDownload, { size: gigabytes(sizeOf(m)) }), t.verdicts[verdictOf(m)].replace(/\.$/, ""), old && fill(w.done, { total: summary(old).total })].filter(Boolean).join(". ");
      const line = toggle(m.label, picked.has(m.id), (on) => set(() => (on ? picked.add(m.id) : picked.delete(m.id)))(), { hint });
      line.dataset.test = m.id;
      return line;
    });
    const start = button(running ? (stopped ? w.stopping : w.stop) : w.start, running ? stop : () => void run(), running ? "" : "primary");
    start.id = "aiTestStart";
    const need = models.filter((m) => picked.has(m.id) && !isHere(m)).reduce((n, m) => n + sizeOf(m), 0);
    const tooMuch = status.free_disk > 0 && need + SPARE > status.free_disk;
    start.disabled = running ? stopped : !picked.size || tooMuch;
    const says = make("p", "setting-hint", tooMuch && !running ? w.noRoom : said);
    says.id = "aiTestSays";
    says.setAttribute("role", "status");
    const all = section(w.heading, [
      ...rows,
      row(fill(w.toDownload, { size: gigabytes(need) }), [button(w.allFit, set(() => (picked = null))), button(w.none, set(() => (picked = new Set())))]),
      toggle(w.thinkToo, thinkToo, (on) => (thinkToo = on), { hint: w.thinkHint, id: "aiTestThink" }),
      results.length ? toggle(w.again, again, (on) => (again = on), { id: "aiTestAgain" }) : null,
    ], { lead: fill(w.lead, { count: COUNT }), id: "aiTest" });
    for (const box of all.querySelectorAll("input, .setting-row button")) box.disabled = running;
    const actions = make("div", "setting-actions");
    actions.append(start);
    if (results.length && !running) actions.append(button(w.save, () => void save().then((ok) => tell(ok ? names(w.finished) : w.notSaved))));
    host.append(all, actions, says);
    if (results.length) host.append(scores());
  }

  const names = (text) => fill(text, { report: w.reportPage, mistakes: w.mistakesPage });

  function scores() {
    const table = make("table", "ai-scores");
    const head = table.createTHead().insertRow();
    for (const name of [w.model, w.total, ...PARTS.map((p) => w.parts[p.id]), w.tokens]) head.append(make("th", "", name));
    const body = table.createTBody();
    for (const m of results.map(summary).sort((a, b) => b.total - a.total)) {
      const line = body.insertRow();
      for (const value of [m.label, m.total, ...PARTS.map((p) => m.parts[p.id] ?? "-"), m.speed.toFixed(m.speed < 10 ? 1 : 0)]) line.insertCell().textContent = value;
    }
    const box = make("div", "ai-scores-box");
    box.tabIndex = 0;
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", w.scores);
    box.append(table);
    return box;
  }

  function stop() {
    stopped = true;
    backend.aiCancel();
    tell(w.stopping);
    draw();
  }

  // The two pages are written over when they are there already: they are the test's own. The old ones stay in the page history.
  async function save() {
    const computer = `${t.computer} ${[fill(t.memory, { size: gigabytes(status.total_ram) }), fill(t.cores, { count: status.cores }), status.vram ? fill(t.graphics, { name: status.gpu, size: gigabytes(status.vram) }) : t.noGraphics].join(", ")}`;
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    try {
      for (const [name, text] of [[w.reportPage, report(results, { computer, date, failures })], [w.mistakesPage, mistakes(results)]]) {
        const { entries } = await backend.tree();
        const path = entries.find((e) => e.kind === "note" && e.path === `${name}.md`)?.path || (await backend.createNote("", name));
        const note = await backend.readNote(path);
        await backend.writeNote(path, text, note.version);
      }
      await deps.changed();
      return true;
    } catch {
      return false;
    }
  }

  async function run() {
    running = true;
    stopped = false;
    failures = [];
    tell("");
    draw();
    const queue = known().filter((m) => picked.has(m.id) && (again || !results.some((r) => r.id === m.id)));
    let finished = 0;
    let saved = true;
    for (const [i, model] of queue.entries()) {
      if (stopped) break;
      const place = { at: i + 1, all: queue.length, name: model.label };
      try {
        if (!isHere(model)) {
          loading = place;
          tell(fill(w.downloading, { ...place, done: "0", total: gigabytes(sizeOf(model)) }));
          await backend.aiDownload(model.id, model.vision_size > 0);
          loading = null;
          status = await backend.aiStatus();
          modelsChanged();
        }
        if (stopped) break;
        const result = await testModel(model, thinkToo, { ask: backend.aiAsk, stop: () => backend.aiCancel(), draw: drawTestPicture, now: () => Date.now(), stopped: () => stopped }, (at, questions) => tell(fill(w.asking, { ...place, question: at + 1, questions })));
        if (!result) break;
        results = [...results.filter((r) => r.id !== model.id), result];
        finished++;
        keep(results);
        saved = await save();
        draw();
      } catch (error) {
        loading = null;
        // One model that does not download or start must not end the night.
        if (!stopped) failures.push({ label: model.label, why: error?.code ? t.errors[error.code] || t.errors.unknown : sentence(error) });
      }
    }
    if (results.length && failures.length) saved = await save();
    running = false;
    const trouble = failures.map((f) => `${f.label}: ${f.why}`).join(" ");
    tell(`${!saved ? w.notSaved : stopped ? (finished ? names(w.stopped) : w.stoppedEmpty) : results.length ? names(w.finished) : ""} ${trouble}`.trim());
    draw();
  }

  return {
    async mount(element) {
      host = element;
      if (!running) status = await backend.aiStatus().catch(() => null);
      draw();
    },
    destroy() {
      if (running) stop();
      Promise.resolve(listening).then((off) => typeof off === "function" && off());
      host = null;
    },
  };
}
