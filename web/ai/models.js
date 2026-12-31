// Choosing and downloading a model, on Settings > Assistant. Most people do not know the names of
// models, so the first list is a few of ScaleNote's own by what they are for, picked for this device;
// the whole list is folded under it. Files of one's own and a search of Hugging Face are beside it.
// Loaded with the assistant, so none of it exists while the assistant is off.
//
// The box is drawn again each time Settings opens, so what was typed, found or downloading is
// kept here and not on the screen.

import { backend } from "../backend.js";
import { strings } from "../strings.js";
import { openContextMenu } from "../contextmenu.js";
import { icon } from "../icons.js";
import { choice as pickRow, row, section, toggle } from "../settingparts.js";
import { downloadMeter, gigabytes, pickModels, suggestModels } from "./rules.js";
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
  let allOpen = false;
  let adding = ""; // the file that is being added
  let renaming = ""; // the model whose name is being changed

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

  // ---------- what is shown ----------

  function draw() {
    if (!host) return;
    // Drawn anew after every choice: the whole list stays open if it was.
    allOpen = host.querySelector("#aiAll")?.open ?? allOpen;
    host.replaceChildren();
    if (problem) host.append(make("p", "ai-problem", problem));
    if (!status) return;
    if (!status.supported) return void host.append(make("p", "setting-hint", t.errors.ai_unsupported));
    const sources = make("div", "settings-subtabs");
    for (const id of ["own", "hub"]) {
      const pick = button(t.sources[id], () => {
        source = id;
        problem = "";
        draw();
      });
      pick.dataset.source = id;
      pick.setAttribute("aria-pressed", String(source === id));
      sources.append(pick);
    }
    host.append(sources);

    const bar = make("progress", "ai-progress");
    bar.hidden = true;
    const progressRow = make("div", "ai-progress-row");
    progressRow.append(bar, make("span", "ai-progress-text setting-hint"));
    if (busy) progressRow.append(button(t.stop, () => backend.aiCancel()));
    host.append(progressRow);
    showProgress();

    if (source === "hub") drawHub();
    else drawOwn();
  }

  // A phone's memory and space are what decide; it has no card to report.
  function facts() {
    const size = (bytes) => (bytes ? gigabytes(bytes) : "?");
    const all = [fill(t.memory, { size: size(status.total_ram) })];
    if (!status.phone) {
      all.push(fill(t.cores, { count: status.cores }));
      all.push(status.vram ? fill(t.graphics, { name: status.gpu, size: gigabytes(status.vram) }) : status.engine_ready ? t.noGraphics : t.graphicsUnknown);
    }
    all.push(fill(t.disk, { size: size(status.free_disk) }));
    return `${status.phone ? t.phone : t.computer} ${all.join(", ")}.`;
  }

  // ---------- ScaleNote's own list ----------

  const isReady = (model) => model.downloaded && (!model.vision_size || model.vision_downloaded || model.own) && status.engine_ready;
  const sizeOf = (model) => fill(t.size, { size: gigabytes(model.size + model.vision_size) });
  const verdictOf = (model) => (model.vision_size > 0 ? model.verdict_vision : model.verdict);
  const verdictText = (model) => (status.phone ? t.phoneVerdicts : t.verdicts)[verdictOf(model)];

  function drawOwn() {
    const known = status.models.filter((m) => !m.repo && !m.own);
    const picks = pickModels(known, { most: status.phone ? PHONE_QUICK : Infinity });
    const shown = new Set(picks.map((p) => p.model.id));
    host.append(section(t.fitsHeading, picks.map(({ use, model }) => modelRow(model, { name: t.uses[use], hint: t.useHints[use], state: `${model.label}, ${sizeOf(model)}`, pick: use })), { lead: facts() }));

    // What is on this device and not among those: other models, files of one's own, half downloads.
    const mine = status.models.filter((m) => !shown.has(m.id) && (m.downloaded || m.repo || m.own));
    const add = status.phone ? null : button(t.addFile, addFile);
    if (add) add.id = "aiAddFile";
    if (mine.length || add) {
      host.append(section(status.phone ? t.alsoPhone : t.alsoComputer, [
        adding ? addPanel() : null,
        ...mine.flatMap((m) => [modelRow(m), renaming === m.id ? renamePanel(m) : null]),
        mine.length || adding ? null : make("p", "setting-hint", t.noneYet),
      ], { press: add }));
    }

    const need = choice().need;
    const set = (key, value) => {
      need[key] = value;
      deps.save();
      draw();
    };
    const rows = [];
    if (!status.phone) {
      rows.push(
        pickRow(t.language, ["both", "en", "nl"].map((v) => [v, t.languages[v]]), need.language, (v) => set("language", v), { id: "aiLanguage" }),
        toggle(t.needVision, need.vision, (v) => set("vision", v), { id: "aiNeedVision" }),
        toggle(t.needThink, need.think, (v) => set("think", v), { id: "aiNeedThink" }),
      );
    }
    const all = section(t.allModels, [...rows, ...suggestModels(known, status.phone ? { language: "both" } : need).map((m) => modelRow(m))], { fold: true, id: "aiAll", lead: status.phone ? t.phoneHint : "" });
    all.open = allOpen;
    host.append(all);
  }

  // One model: `name`, `hint` and `state` say it by its use; without them it is said by its own name.
  function modelRow(model, { name = model.label, hint = "", state = "", pick = "" } = {}) {
    const inUse = choice().model === model.id && isReady(model);
    const controls = [];
    if (isReady(model)) {
      if (!inUse) {
        const use = button(t.use, () => {
          use_(model.id);
          draw();
          changed();
        });
        use.disabled = busy;
        controls.push(use);
      }
    } else {
      controls.push(downloadButton(verdictOf(model), () => run(async () => {
        await backend.aiDownload(model.id, model.vision_size > 0);
        use_(model.id);
      })));
    }
    const items = [];
    if (model.own) {
      items.push({ label: t.addEyes, run: () => void addEyes(model) }, { label: t.rename, run: () => {
        renaming = model.id;
        draw();
        host.querySelector("#aiRename")?.focus();
      } });
    }
    // A half download from Hugging Face is listed too, so it can be taken away again.
    if (model.downloaded || model.repo || model.own) items.push({ label: model.own ? t.removeOwn : t.remove, run: () => void run(() => backend.aiRemove(model.id)) });
    if (items.length) controls.push(moreButton(model.label, items));
    const says = hint || [sizeOf(model), verdictText(model)?.replace(/\.$/, ""), model.vision_size ? t.seesPictures : "", status.phone && !model.own && model.size > PHONE_QUICK ? t.phoneBig.replace(/\.$/, "") : "", model.repo, model.own && !model.downloaded ? t.ownGone : ""].filter(Boolean).join(". ");
    const chip = inUse ? t.inUse : model.own ? t.yourFile : t.goodFor[model.good_for] || "";
    const line = row(name, controls, { hint: says, state, chip, ok: inUse });
    line.classList.add("ai-model");
    if (pick) line.dataset.pick = pick;
    else line.dataset.model = model.id;
    line.title = fill(t.sizes, { download: gigabytes(model.size + model.vision_size), memory: gigabytes(model.vision_size ? model.needed_vision : model.needed), licence: model.licence || t.noLicence });
    return line;
  }

  function moreButton(name, items) {
    const more = button("", () => {
      const spot = more.getBoundingClientRect();
      openContextMenu(spot.right - 200, spot.bottom + 4, items, { returnFocus: more, label: fill(strings.settings.moreFor, { name }) });
    }, "icon-button");
    more.disabled = busy;
    more.setAttribute("aria-label", fill(strings.settings.moreFor, { name }));
    more.setAttribute("aria-haspopup", "menu");
    more.append(icon("more"));
    return more;
  }

  // ---------- a file of one's own ----------

  async function addFile() {
    const path = await deps.pickFile();
    if (!path) return;
    adding = path;
    problem = "";
    draw();
    host.querySelector(".ai-add button")?.focus();
  }

  // Asked before anything is done with the file: where it stays, and that nobody looked at it.
  function addPanel() {
    const box = make("div", "sync-panel ai-add");
    const add = (keepCopy) => () => {
      const path = adding;
      adding = "";
      void run(async () => {
        const id = await backend.aiImport(path, keepCopy);
        // The engine is fetched with the first model; a file of one's own needs it too.
        if (id && !status.engine_ready) await backend.aiDownload(id, false);
        if (id) use_(id);
      });
    };
    const buttons = make("div", "sync-panel-buttons");
    buttons.append(button(t.useInPlace, add(false), "primary"), button(t.keepCopy, add(true)), button(t.cancel, () => {
      adding = "";
      draw();
    }));
    box.append(make("p", "ai-add-name", adding.split(/[\\/]/).pop()), make("p", "setting-hint", t.ownWarning), make("p", "setting-hint", t.inPlaceHint), buttons);
    return box;
  }

  function renamePanel(model) {
    const input = make("input");
    input.type = "text";
    input.id = "aiRename";
    input.maxLength = 120;
    input.value = model.label;
    input.setAttribute("aria-label", t.rename);
    const close = () => {
      renaming = "";
      draw();
    };
    const save = () => {
      const name = input.value.trim();
      if (!name) return close();
      renaming = "";
      void run(() => backend.aiOwnRename(model.id, name));
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") save();
      else if (event.key === "Escape") {
        // Closes this box only, not the window around it.
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    });
    const box = make("div", "sync-panel");
    const buttons = make("div", "sync-panel-buttons");
    buttons.append(button(t.save, save, "primary"), button(t.cancel, close));
    box.append(input, buttons);
    return box;
  }

  async function addEyes(model) {
    const path = await deps.pickFile();
    if (path) await run(() => backend.aiOwnEyes(model.id, path));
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
    if (mine.length) host.append(section(t.yourModels, mine.map((m) => modelRow(m))));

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
    host.append(section("", found.map((result) => {
      const line = row(result.repo, button(t.showFiles, () => look(async () => {
        opened = await backend.aiRepo(result.repo);
        withEyes = opened.vision_size > 0;
      })), { hint: fill(t.result, { count: result.downloads.toLocaleString("en"), licence: result.licence || t.noLicence }) });
      line.classList.add("ai-model");
      line.dataset.repo = result.repo;
      return line;
    })));
  }

  // The Hugging Face sign-in. The token is handed to the app once and never comes back.
  function drawAccount() {
    if (status.account) return void host.append(section("", [row(fill(t.signedIn, { name: status.account }), button(t.signOut, () => run(() => backend.aiSignOut())))]));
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
    host.append(section("", opened.files.map((file) => {
      const eyes = withEyes && opened.vision_size > 0;
      const verdict = eyes ? file.verdict_vision : file.verdict;
      const download = file.size + (eyes ? opened.vision_size : 0);
      const { repo } = opened;
      const line = row(file.path, downloadButton(verdict, () => run(async () => {
        use_(await backend.aiDownloadHf(repo, file.path, eyes));
      })), { hint: `${fill(t.fileSizes, { download: gigabytes(download), memory: gigabytes(eyes ? file.needed_vision : file.needed) })} ${(status.phone ? t.phoneVerdicts : t.verdicts)[verdict]}` });
      line.classList.add("ai-model");
      line.dataset.file = file.path;
      return line;
    })));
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

  return {
    async mount(element) {
      host = element;
      draw();
      await load();
      draw();
    },
    // Something else downloaded a model.
    async refresh() {
      await load();
      draw();
      changed();
    },
    // Another folder or the app lock.
    reset() {
      found = null;
      opened = null;
      words = "";
      adding = "";
      renaming = "";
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
