// Choosing and downloading a model, on Settings > Assistant. Two lists: ScaleNote's own, copied
// into the project's releases, and a search of Hugging Face. Loaded with the
// assistant, so none of it exists while the assistant is off.
//
// The box is drawn again each time Settings opens, so what was typed, found or downloading is
// kept here and not on the screen.

import { backend } from "../backend.js";
import { strings } from "../strings.js";
import { downloadMeter, gigabytes, suggestModels } from "./rules.js";
import { button, check, fill, make, sentence } from "./parts.js";

const t = strings.assistant;
// A phone model up to this size answers at a pace one waits for.
const PHONE_QUICK = 3e9;

// `deps` is the panel's: settings(), save(), pickFile(). `changed()` hears that the models or
// the chosen one are different.
export function createModels(deps, changed) {
  const choice = () => deps.settings().assistant;
  let host = null;
  let status = null;
  let source = "own";
  let busy = false;
  let problem = "";
  let progress = null;
  let meter = downloadMeter();
  let pace = null;
  let words = "";
  let found = null; // search results
  let opened = null; // the repository whose files are shown
  let withEyes = true;
  let looking = false;

  const listening = backend.onAiProgress(({ done, total }) => {
    progress = { done, total };
    pace = meter(done, total, Date.now());
    showProgress();
  });

  async function load() {
    try {
      status = await backend.aiStatus();
    } catch (error) {
      problem = sentence(error);
    }
  }

  function showProgress() {
    const bar = host?.querySelector(".ai-progress");
    if (!bar || !progress) return;
    bar.hidden = false;
    bar.max = progress.total;
    bar.value = progress.done;
    const parts = [fill(t.progress, { done: gigabytes(progress.done), total: gigabytes(progress.total) })];
    if (pace?.speed) parts.push(fill(t.downloadSpeed, { speed: (pace.speed / 1e6).toFixed(pace.speed < 1e7 ? 1 : 0) }), timeLeft(pace.left));
    host.querySelector(".ai-progress-text").textContent = parts.join(" · ");
  }

  function timeLeft(seconds) {
    if (seconds < 60) return t.underAMinute;
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? fill(t.minutesLeft, { minutes }) : fill(t.hoursLeft, { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  }

  function draw() {
    if (!host) return;
    host.replaceChildren();
    if (problem) host.append(make("p", "ai-problem", problem));
    if (!status) return;
    if (!status.supported) return void host.append(make("p", "setting-hint", t.errors.ai_unsupported));
    // A phone's memory and space are what decide; it has no card to report and no search yet.
    const facts = status.phone ? [
      fill(t.memory, { size: status.total_ram ? gigabytes(status.total_ram) : "?" }),
      fill(t.disk, { size: status.free_disk ? gigabytes(status.free_disk) : "?" }),
    ] : [
      fill(t.memory, { size: status.total_ram ? gigabytes(status.total_ram) : "?" }),
      fill(t.cores, { count: status.cores }),
      status.vram ? fill(t.graphics, { name: status.gpu, size: gigabytes(status.vram) }) : status.engine_ready ? t.noGraphics : t.graphicsUnknown,
      fill(t.disk, { size: status.free_disk ? gigabytes(status.free_disk) : "?" }),
    ];
    host.append(make("p", "setting-hint", `${status.phone ? t.phone : t.computer} ${facts.join(", ")}.`));

    const sources = make("div", "setting-actions ai-sources");
    for (const id of ["own", "hub"]) {
      const pick = button(t.sources[id], () => {
        source = id;
        problem = "";
        draw();
      }, source === id ? "primary" : "");
      pick.dataset.source = id;
      pick.setAttribute("aria-pressed", String(source === id));
      sources.append(pick);
    }
    host.append(sources);

    const bar = make("progress", "ai-progress");
    bar.hidden = true;
    const row = make("div", "ai-progress-row");
    row.append(bar, make("span", "ai-progress-text setting-hint"));
    if (busy) row.append(button(t.stop, () => backend.aiCancel()));
    host.append(row);
    showProgress();

    if (source === "hub") drawHub();
    else if (status.phone) drawPhone();
    else drawOwn();
  }

  // ---------- a phone's list: its own models ----------

  function drawPhone() {
    const list = make("ul", "ai-models");
    const models = suggestModels(status.models.filter((m) => !m.repo), { language: "both" });
    // The largest that runs well is not the one to start with when it is slow to answer.
    const best = models.find((m) => m.shownVerdict === "good" && m.size <= PHONE_QUICK) ?? null;
    models.forEach((model) => list.append(modelRow(model, false, model === best)));
    host.append(list, make("p", "setting-hint", t.phoneHint));
  }

  // ---------- ScaleNote's own list ----------

  function drawOwn() {
    const need = choice().need;
    const language = make("select");
    language.id = "aiLanguage";
    for (const value of ["both", "en", "nl"]) {
      const item = make("option", "", t.languages[value]);
      item.value = value;
      language.append(item);
    }
    language.value = need.language;
    const set = (key, value) => {
      need[key] = value;
      deps.save();
      draw();
    };
    language.addEventListener("change", () => set("language", language.value));
    const languageRow = make("label", "ai-check");
    languageRow.append(make("span", "", t.language), language);
    host.append(languageRow, check(t.needVision, need.vision, (v) => set("vision", v)), check(t.needThink, need.think, (v) => set("think", v)));

    const list = make("ul", "ai-models");
    suggestModels(status.models.filter((m) => !m.repo), need).forEach((model, index) =>
      list.append(modelRow(model, need.vision, index === 0 && model.shownVerdict !== "cannot")),
    );
    host.append(list, button(t.addFile, addFile), make("p", "setting-hint", t.addFileHint));
  }

  // A model in either list: what it needs, how it will do, and the buttons for it.
  function modelRow(model, vision, suggested) {
    const row = make("li", "ai-model");
    row.dataset.model = model.id;
    const name = make("div", "ai-model-name", model.label);
    if (suggested) name.append(make("span", "ai-tag", t.suggested));
    if (model.good_for === "code") name.append(make("span", "ai-tag", t.goodForCode));
    if (model.sees) name.append(make("span", "ai-tag", t.seesPictures));
    const download = model.size + (vision ? model.vision_size : 0);
    const verdict = model.shownVerdict || (vision ? model.verdict_vision : model.verdict);
    const needed = model.shownNeeded || (vision ? model.needed_vision : model.needed);
    row.append(name);
    if (model.repo) row.append(make("p", "setting-hint", model.repo));
    row.append(make("p", "setting-hint", fill(t.sizes, { download: gigabytes(download), memory: gigabytes(needed), licence: model.licence || t.noLicence })));
    row.append(make("p", `ai-verdict is-${verdict}`, (status.phone ? t.phoneVerdicts : t.verdicts)[verdict]));
    if (status.phone && model.size > PHONE_QUICK) row.append(make("p", "setting-hint", t.phoneBig));
    const actions = make("div", "setting-actions");
    const ready = model.downloaded && (!vision || model.vision_downloaded) && status.engine_ready;
    if (ready) {
      const inUse = choice().model === model.id;
      const use = button(inUse ? t.inUse : t.use, () => {
        choice().model = model.id;
        deps.save();
        draw();
        changed();
      }, "primary");
      use.disabled = busy || inUse;
      actions.append(use);
    } else {
      actions.append(downloadButton(verdict, () => run(async () => {
        await backend.aiDownload(model.id, vision);
        use_(model.id);
      })));
    }
    // A half download from Hugging Face is listed too, so it can be taken away again.
    if (model.downloaded || model.repo) {
      const remove = button(t.remove, () => run(() => backend.aiRemove(model.id)));
      remove.disabled = busy;
      actions.append(remove);
    }
    row.append(actions);
    return row;
  }

  // A model this computer struggles with takes a second press.
  function downloadButton(verdict, start) {
    const hard = verdict === "cannot" || verdict === "very_slow" || verdict === "tight";
    let sure = false;
    const get = button(t.download, () => {
      if (hard && !sure) {
        sure = true;
        get.textContent = t.downloadAnyway;
        return;
      }
      start();
    });
    get.disabled = busy;
    return get;
  }

  function use_(id) {
    choice().model = id;
    deps.save();
  }

  // ---------- Hugging Face ----------

  function drawHub() {
    host.append(make("p", "ai-warning", t.hubWarning));
    drawAccount();
    const mine = status.models.filter((m) => m.repo);
    if (mine.length) {
      const list = make("ul", "ai-models");
      for (const model of mine) list.append(modelRow(model, model.vision_size > 0, false));
      host.append(make("h3", "", t.yourModels), list);
    }

    const form = make("form", "ai-search");
    const input = make("input");
    input.type = "search";
    input.id = "aiSearch";
    input.maxLength = 100;
    input.value = words;
    input.placeholder = t.searchHint;
    input.setAttribute("aria-label", t.searchHint);
    input.addEventListener("input", () => (words = input.value));
    const go = make("button", "", t.search);
    go.type = "submit";
    go.disabled = looking;
    form.append(input, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!words.trim() || looking) return;
      look(async () => {
        opened = null;
        found = await backend.aiSearch(words.trim());
      });
    });
    host.append(form);
    if (looking) return void host.append(make("p", "setting-hint", t.looking));
    if (opened) return void drawRepo();
    if (!found) return;
    if (!found.length) return void host.append(make("p", "setting-hint", t.nothingFound));
    const list = make("ul", "ai-models");
    for (const result of found) {
      const row = make("li", "ai-model");
      row.dataset.repo = result.repo;
      row.append(make("div", "ai-model-name", result.repo));
      row.append(make("p", "setting-hint", fill(t.result, { count: result.downloads.toLocaleString("en"), licence: result.licence || t.noLicence })));
      const actions = make("div", "setting-actions");
      actions.append(button(t.showFiles, () => look(async () => {
        opened = await backend.aiRepo(result.repo);
        withEyes = opened.vision_size > 0;
      })));
      row.append(actions);
      list.append(row);
    }
    host.append(list);
  }

  // The Hugging Face sign-in. The token is handed to the app once and never comes back.
  function drawAccount() {
    if (status.account) {
      const row = make("div", "setting-actions");
      row.append(make("span", "setting-hint", fill(t.signedIn, { name: status.account })), button(t.signOut, () => run(() => backend.aiSignOut())));
      return void host.append(row);
    }
    const form = make("form", "ai-search");
    const input = make("input");
    input.type = "password";
    input.id = "aiToken";
    input.maxLength = 210;
    input.autocomplete = "off";
    input.placeholder = t.tokenField;
    input.setAttribute("aria-label", t.tokenField);
    const go = make("button", "", t.signIn);
    go.type = "submit";
    go.disabled = busy;
    form.append(input, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const token = input.value.trim();
      input.value = "";
      if (token && !busy) run(() => backend.aiSignIn(token));
    });
    host.append(form, make("p", "setting-hint", t.tokenHint));
  }

  function drawRepo() {
    const back = button(t.back, () => {
      opened = null;
      draw();
    });
    host.append(back, make("h3", "", opened.repo));
    host.append(make("p", "setting-hint", fill(t.licenceLine, { licence: opened.licence || t.noLicence })));
    if (opened.gated) {
      if (!status.account) return void host.append(make("p", "ai-problem", t.errors.ai_gated));
      host.append(make("p", "setting-hint", t.gatedHint));
    }
    if (opened.vision_size) {
      host.append(check(fill(t.withEyes, { size: gigabytes(opened.vision_size) }), withEyes, (v) => {
        withEyes = v;
        draw();
      }));
    }
    if (opened.split_left_out) host.append(make("p", "setting-hint", t.splitLeftOut));
    if (!opened.files.length) return void host.append(make("p", "setting-hint", t.noFiles));
    const list = make("ul", "ai-models");
    for (const file of opened.files) {
      const eyes = withEyes && opened.vision_size > 0;
      const verdict = eyes ? file.verdict_vision : file.verdict;
      const row = make("li", "ai-model");
      row.dataset.file = file.path;
      row.append(make("div", "ai-model-name", file.path));
      const download = file.size + (eyes ? opened.vision_size : 0);
      row.append(make("p", "setting-hint", fill(t.fileSizes, { download: gigabytes(download), memory: gigabytes(eyes ? file.needed_vision : file.needed) })));
      row.append(make("p", `ai-verdict is-${verdict}`, (status.phone ? t.phoneVerdicts : t.verdicts)[verdict]));
      const actions = make("div", "setting-actions");
      const repo = opened.repo;
      actions.append(downloadButton(verdict, () => run(async () => {
        use_(await backend.aiDownloadHf(repo, file.path, eyes));
      })));
      row.append(actions);
      list.append(row);
    }
    host.append(list);
  }

  // A search or a file list from Hugging Face.
  async function look(work) {
    looking = true;
    problem = "";
    draw();
    try {
      await work();
    } catch (error) {
      problem = sentence(error);
    }
    looking = false;
    draw();
  }

  // Runs a download, import or removal and draws the list again after it.
  async function run(work) {
    busy = true;
    problem = "";
    progress = null;
    pace = null;
    meter = downloadMeter();
    draw();
    try {
      await work();
    } catch (error) {
      problem = sentence(error);
    }
    busy = false;
    progress = null;
    await load();
    draw();
    changed();
  }

  async function addFile() {
    const path = await deps.pickFile();
    if (path) await run(() => backend.aiImport(path));
  }

  return {
    async mount(element) {
      host = element;
      draw();
      await load();
      draw();
    },
    // Another folder or the app lock.
    reset() {
      found = null;
      opened = null;
      words = "";
      problem = "";
      host?.replaceChildren();
    },
    destroy() {
      Promise.resolve(listening).then((off) => typeof off === "function" && off());
      host?.replaceChildren();
      host = null;
    },
  };
}
