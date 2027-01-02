// "Test the models" on Settings > Assistant: picks the models, runs testrun.js and writes the report as two
// pages in the notes. Only in the test build that is made to compare the models. The test goes on when
// Settings is closed, so what it is doing is kept here and not on the screen.

import { backend } from "../backend.js";
import { strings } from "../strings.js";
import { row, section, segments, toggle } from "../settingparts.js";
import { gigabytes } from "./rules.js";
import { button, fill, make, sentence } from "./parts.js";
import { isLarge } from "./rules.js";
import { EVERYDAY, everything, mistakes, report, scoreTable, summary, testModel, TROUBLE, withoutTrouble } from "./testrun.js";
import { drawTestPicture } from "./testpictures.js";
import { MAX_FILE, readPack } from "./testpack.js";
import { ensureFolder } from "../daynotes.js";

const t = strings.assistant;
const w = t.test;
const KEPT = "scalenote-model-test";
// Room that stays free on the disk besides the models.
const SPARE = 5e9;
const countOf = (test) => test.parts.reduce((n, p) => n + p.questions.length, 0);
// The results of a file of questions are kept beside those of the everyday ones.
const keyOf = (test) => (test.id ? `${KEPT}:${test.id}` : KEPT);

// A model that was stopped halfway goes on where it was.
const halfOf = (test, model) => `${keyOf(test)}:half:${model}`;
function readHalf(test, model) {
  try {
    const half = JSON.parse(localStorage.getItem(halfOf(test, model)));
    return Array.isArray(half) ? half : [];
  } catch {
    return [];
  }
}
// This storage holds about five megabytes. When it is full, the results of other files of questions make room:
// those are pages in the notes already. Only when even that is not enough, nothing is kept.
function store(test, key, value) {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(key, text);
  } catch {
    for (const other of Object.keys(localStorage)) {
      if (other.startsWith(KEPT) && other !== keyOf(test) && !other.startsWith(`${keyOf(test)}:half:`)) localStorage.removeItem(other);
    }
    localStorage.setItem(key, text);
  }
}
function keepHalf(test, model, answers) {
  try {
    if (answers) store(test, halfOf(test, model), answers);
    else localStorage.removeItem(halfOf(test, model));
  } catch {
    // Then it starts again from the first question.
  }
}

// The finished models are kept in the app's own storage, so a night's work is not lost when it closes.
function readKept(test) {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(test)));
    if (!Array.isArray(kept)) return [];
    // An earlier test version counted questions as wrong while the app itself could not work. Such a model goes
    // on from its last real answer.
    return kept.filter((result) => {
      const real = withoutTrouble(result.answers);
      if (result.answers.length - real.length < TROUBLE) return true;
      keepHalf(test, result.id, real);
      return false;
    });
  } catch {
    return [];
  }
}
function keep(test, results) {
  try {
    store(test, keyOf(test), results);
  } catch {
    // The report in the notes is what counts.
  }
}

/** `deps.changed()` hears that pages were written; `modelsChanged()` that a model was downloaded. */
export function createModelTest(deps, modelsChanged) {
  let host = null;
  let status = null;
  let test = EVERYDAY;
  let pack = null; // the opened file with questions
  let results = readKept(test);
  let failures = [];
  let picked = null;
  let thinkToo = false;
  let again = false;
  let running = false;
  let stopped = false;
  let said = "";
  let why = ""; // what went wrong with the last save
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
      const hint = [isHere(m) ? w.here : fill(w.toDownload, { size: gigabytes(sizeOf(m)) }), t.verdicts[verdictOf(m)].replace(/\.$/, ""), old && fill(w.done, { total: summary(old, test).total })].filter(Boolean).join(". ");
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
    const which = segments(w.which, [["", EVERYDAY.name], ...(pack ? [[pack.id, pack.name]] : [])], test.id, (id) => show(id ? pack : EVERYDAY), { id: "aiTestWhich" });
    const file = make("input");
    file.type = "file";
    file.id = "aiTestFile";
    file.accept = ".json,application/json";
    file.hidden = true;
    file.addEventListener("change", () => void open(file.files[0]));
    const all = section(w.heading, [
      which,
      row(w.openFile, [button(w.choose, () => file.click())], { hint: w.whichHint }),
      ...rows,
      row(fill(w.toDownload, { size: gigabytes(need) }), [button(w.allFit, set(() => (picked = null))), button(w.none, set(() => (picked = new Set())))]),
      toggle(w.thinkToo, thinkToo, (on) => (thinkToo = on), { hint: w.thinkHint, id: "aiTestThink" }),
      results.length ? toggle(w.again, again, (on) => (again = on), { id: "aiTestAgain" }) : null,
    ], { lead: fill(w.lead, { count: countOf(test) }), id: "aiTest" });
    file.disabled = running;
    for (const box of all.querySelectorAll("input, .setting-row button")) box.disabled = running;
    const actions = make("div", "setting-actions");
    actions.append(start);
    if (results.length && !running) actions.append(button(w.save, () => void save().then((ok) => tell(ok ? names(w.finished) : notSaved()))));
    host.append(all, file, actions, says);
    if (results.length) host.append(scores());
  }

  // Another set of questions, with its own results.
  function show(next) {
    test = next;
    results = readKept(test);
    failures = [];
    said = "";
    draw();
  }

  async function open(file) {
    const read = file && file.size <= MAX_FILE ? readPack(await file.text()) : null;
    if (!read) return tell(w.badFile);
    pack = read;
    show(pack);
  }

  const reportName = () => (test.id ? fill(w.reportOf, { test: test.name }) : w.reportPage);
  const mistakesName = () => (test.id ? fill(w.mistakesOf, { test: test.name }) : w.mistakesPage);
  const names = (text) => fill(text, { report: reportName(), mistakes: mistakesName() });

  function scores() {
    const [heads, rows] = scoreTable(results.map((r) => summary(r, test)).sort((a, b) => b.total - a.total), test);
    const table = make("table", "ai-scores");
    const head = table.createTHead().insertRow();
    for (const name of heads) head.append(make("th", "", name));
    const body = table.createTBody();
    for (const values of rows) {
      const line = body.insertRow();
      for (const value of values) line.insertCell().textContent = value;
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
  // `only`: the answers of one model, the others have their page already.
  const notSaved = () => `${w.notSaved} (${strings.errors[why] || why})`;

  async function save(only = "") {
    const computer = `${t.computer} ${[fill(t.memory, { size: gigabytes(status.total_ram) }), fill(t.cores, { count: status.cores }), status.vram ? fill(t.graphics, { name: status.gpu, size: gigabytes(status.vram) }) : t.noGraphics].join(", ")}`;
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    try {
      const folder = await ensureFolder(backend, (await backend.tree()).entries, w.allFolder);
      const pages = [["", reportName(), report(results, { computer, date, failures, test })], ["", mistakesName(), mistakes(results, test)]];
      for (const result of only ? results.filter((r) => r.id === only) : results) pages.push([folder, fill(w.allPage, { test: test.name, model: result.label }), everything(result, test)]);
      for (const [parent, name, text] of pages) {
        const { entries } = await backend.tree();
        const path = entries.find((e) => e.kind === "note" && e.path === `${parent ? `${parent}/` : ""}${name}.md`)?.path || (await backend.createNote(parent, name));
        const note = await backend.readNote(path);
        await backend.writeNote(path, text, note.version);
      }
      await deps.changed();
      why = "";
      return true;
    } catch (error) {
      why = error?.code || String(error);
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
        const result = await testModel(model, thinkToo, { before: readHalf(test, model.id), asked: (answers) => keepHalf(test, model.id, answers), large: isLarge(status), ask: backend.aiAsk, stop: () => backend.aiCancel(), draw: drawTestPicture, now: () => Date.now(), stopped: () => stopped }, (at, questions, speed) => tell(`${fill(w.asking, { ...place, question: at + 1, questions })}${speed ? fill(w.speed, { speed: Math.round(speed) }) : ""}`), test);
        if (!result) break;
        keepHalf(test, model.id);
        results = [...results.filter((r) => r.id !== model.id), result];
        finished++;
        keep(test, results);
        saved = await save(model.id);
        draw();
      } catch (error) {
        loading = null;
        // One model that does not download or start must not end the night.
        if (!stopped) failures.push({ label: model.label, why: error?.code ? t.errors[error.code] || strings.errors[error.code] || t.errors.unknown : sentence(error) });
      }
    }
    if (results.length && failures.length) saved = await save();
    running = false;
    // The last model would keep the graphics memory for minutes.
    backend.aiOff();
    const trouble = failures.map((f) => `${f.label}: ${f.why}`).join(" ");
    tell(`${!saved ? notSaved() : stopped ? (finished ? names(w.stopped) : w.stoppedEmpty) : results.length ? names(w.finished) : ""} ${trouble}`.trim());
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
