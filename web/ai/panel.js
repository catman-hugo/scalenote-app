// The assistant: one button in the top bar and one panel. This file is only loaded when the
// assistant is switched on, and `destroy` takes away everything it put on the screen.
//
// The assistant can read and suggest. The only way it changes a page is the box that shows the
// change and waits for the person to press Accept; there is no "always accept".

import { backend, BackendError } from "../backend.js";
import { strings } from "../strings.js";
import { icon } from "../icons.js";
import { buildMessages, gigabytes, pictureAddresses, readProposal, suggestModels } from "./rules.js";
import { seeDrawing, shrinkPicture } from "./see.js";

const t = strings.assistant;
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, onClick, className) {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function check(text, checked, onChange) {
  const box = make("input");
  box.type = "checkbox";
  box.checked = checked;
  box.addEventListener("change", () => onChange(box.checked));
  const label = make("label", "ai-check");
  label.append(box, make("span", "", text));
  return label;
}

const sentence = (error) => t.errors[error instanceof BackendError ? error.code : ""] || strings.errors[error?.code] || t.errors.unknown;

// `deps` gives the panel what it needs from the app:
//   settings() and save(), page() -> { path, title, markdown } or null, flush(),
//   attachment(address) -> data URL, slideText(address), reload(), pickFile()
export function createAssistant(deps) {
  const choice = () => deps.settings().assistant;
  let status = null;
  let history = [];
  let view = "chat";
  let busy = false;
  let answering = null; // the message being written
  let closed = false;
  const options = { page: true, others: false, pictures: false, think: false, change: false };

  const open = make("button", "icon-button");
  open.id = "aiButton";
  open.type = "button";
  open.title = t.title;
  open.setAttribute("aria-label", t.title);
  open.setAttribute("aria-pressed", "false");
  open.append(icon("assistant"));

  const panel = make("aside", "ai-panel");
  panel.id = "aiPanel";
  panel.hidden = true;
  panel.setAttribute("aria-label", t.title);
  const head = make("div", "ai-head");
  const modelsButton = button(t.models, () => show(view === "models" ? "chat" : "models"));
  head.append(make("h2", "", t.title), modelsButton, button(t.close, () => toggle(false)));
  const body = make("div", "ai-body");
  panel.append(head, make("p", "ai-warning", t.disclaimer), body);

  const proposal = make("dialog", "dialog ai-proposal");
  proposal.id = "aiProposal";

  open.addEventListener("click", () => toggle(panel.hidden));
  document.querySelector(".topbar").append(open);
  document.getElementById("app").append(panel);
  document.body.append(proposal);

  const listening = [
    backend.onAiProgress(({ done, total }) => {
      const bar = panel.querySelector(".ai-progress");
      if (!bar) return;
      bar.hidden = false;
      bar.max = total;
      bar.value = done;
      panel.querySelector(".ai-progress-text").textContent = fill(t.progress, { done: gigabytes(done), total: gigabytes(total) });
    }),
    backend.onAiPiece(({ thinking, text }) => {
      if (!answering) return;
      if (thinking) answering.note.textContent = t.thinking;
      // A change arrives as data, so it is only shown once it is complete.
      else if (!answering.change) {
        answering.note.textContent = "";
        answering.text.textContent += text;
      }
      answering.node.scrollIntoView({ block: "end" });
    }),
  ];

  async function toggle(show_) {
    panel.hidden = !show_;
    open.setAttribute("aria-pressed", String(show_));
    if (show_) await refresh();
  }

  async function refresh() {
    try {
      status = await backend.aiStatus();
    } catch (error) {
      body.replaceChildren(make("p", "setting-hint", sentence(error)));
      return;
    }
    const usable = status.models.some((m) => m.id === choice().model && m.downloaded) && status.engine_ready;
    show(usable && view === "chat" ? "chat" : "models");
  }

  function show(next) {
    view = next;
    modelsButton.textContent = next === "models" ? t.chat : t.models;
    if (next === "models") drawModels();
    else drawChat();
  }

  // ---------- choosing a model ----------

  function drawModels(problem = "") {
    body.replaceChildren();
    if (!status) return;
    if (!status.supported) return void body.append(make("p", "setting-hint", t.errors.ai_unsupported));
    const facts = [
      fill(t.memory, { size: status.total_ram ? gigabytes(status.total_ram) : "?" }),
      fill(t.cores, { count: status.cores }),
      status.vram ? fill(t.graphics, { name: status.gpu, size: gigabytes(status.vram) }) : status.engine_ready ? t.noGraphics : t.graphicsUnknown,
      fill(t.disk, { size: status.free_disk ? gigabytes(status.free_disk) : "?" }),
    ];
    body.append(make("p", "setting-hint", `${t.computer} ${facts.join(", ")}.`));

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
      drawModels();
    };
    language.addEventListener("change", () => set("language", language.value));
    const languageRow = make("label", "ai-check");
    languageRow.append(make("span", "", t.language), language);
    body.append(languageRow, check(t.needVision, need.vision, (v) => set("vision", v)), check(t.needThink, need.think, (v) => set("think", v)));
    if (problem) body.append(make("p", "ai-problem", problem));

    const progress = make("progress", "ai-progress");
    progress.hidden = true;
    const progressRow = make("div", "ai-progress-row");
    progressRow.append(progress, make("span", "ai-progress-text setting-hint"));
    if (busy) progressRow.append(button(t.stop, () => backend.aiCancel()));
    body.append(progressRow);

    const list = make("ul", "ai-models");
    suggestModels(status.models, need).forEach((model, index) => list.append(modelRow(model, index === 0 && model.shownVerdict !== "cannot", need)));
    body.append(list);
    body.append(button(t.addFile, addFile), make("p", "setting-hint", t.addFileHint));
  }

  function modelRow(model, suggested, need) {
    const row = make("li", "ai-model");
    row.dataset.model = model.id;
    const name = make("div", "ai-model-name", model.label);
    if (suggested) name.append(make("span", "ai-tag", t.suggested));
    const download = model.size + (need.vision ? model.vision_size : 0);
    row.append(name);
    row.append(make("p", "setting-hint", fill(t.sizes, { download: gigabytes(download), memory: gigabytes(model.shownNeeded), licence: model.licence })));
    row.append(make("p", `ai-verdict is-${model.shownVerdict}`, t.verdicts[model.shownVerdict]));
    const actions = make("div", "setting-actions");
    const ready = model.downloaded && (!need.vision || model.vision_downloaded) && status.engine_ready;
    if (ready) {
      const inUse = choice().model === model.id;
      const use = button(inUse ? t.inUse : t.use, () => {
        choice().model = model.id;
        deps.save();
        history = [];
        show("chat");
      }, "primary");
      use.disabled = busy;
      actions.append(use);
    } else {
      const hard = model.shownVerdict === "cannot" || model.shownVerdict === "very_slow";
      let sure = false;
      const get = button(t.download, () => {
        // A model this computer struggles with takes a second press.
        if (hard && !sure) {
          sure = true;
          get.textContent = t.downloadAnyway;
          return;
        }
        fetchModel(model, need.vision);
      });
      get.disabled = busy;
      actions.append(get);
    }
    if (model.downloaded) {
      const remove = button(t.remove, async () => {
        await run(() => backend.aiRemove(model.id));
      });
      remove.disabled = busy;
      actions.append(remove);
    }
    row.append(actions);
    return row;
  }

  // Runs a download, import or removal and draws the list again after it.
  async function run(work) {
    busy = true;
    let problem = "";
    drawModels();
    try {
      await work();
    } catch (error) {
      problem = sentence(error);
    }
    busy = false;
    if (closed) return;
    try {
      status = await backend.aiStatus();
    } catch (error) {
      problem = sentence(error);
    }
    if (view === "models") drawModels(problem);
  }

  function fetchModel(model, vision) {
    run(async () => {
      await backend.aiDownload(model.id, vision);
      choice().model = model.id;
      deps.save();
    });
  }

  async function addFile() {
    const path = await deps.pickFile();
    if (path) await run(() => backend.aiImport(path));
  }

  // ---------- asking ----------

  function drawChat() {
    body.replaceChildren();
    const model = status?.models.find((m) => m.id === choice().model);
    if (!model) return void show("models");
    if (!model.vision_downloaded) options.pictures = false;
    const log = make("div", "ai-log");
    log.setAttribute("aria-live", "polite");
    for (const message of history) log.append(messageNode(message.role, message.text).node);
    const form = make("form", "ai-ask");
    const input = make("textarea");
    input.id = "aiQuestion";
    input.rows = 3;
    input.maxLength = 4000;
    input.setAttribute("aria-label", t.question);
    input.placeholder = t.question;
    const choices = make("div", "ai-options");
    choices.append(check(t.withPage, options.page, (v) => (options.page = v)), check(t.withOthers, options.others, (v) => (options.others = v)));
    if (model.vision_downloaded) choices.append(check(t.withPictures, options.pictures, (v) => (options.pictures = v)));
    if (model.think) choices.append(check(t.think, options.think, (v) => (options.think = v)));
    choices.append(check(t.suggestChange, options.change, (v) => (options.change = v)));
    const send = make("button", "primary", t.send);
    send.type = "submit";
    const stop = button(t.stop, () => backend.aiCancel());
    stop.hidden = !busy;
    send.disabled = busy;
    const actions = make("div", "setting-actions");
    actions.append(send, stop, button(t.clear, () => {
      history = [];
      drawChat();
    }));
    form.append(choices, input, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const question = input.value.trim();
      if (question && !busy) ask(question, model, log, { send, stop, input });
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    body.append(make("p", "setting-hint", fill(t.using, { name: model.label })), log, form);
  }

  function messageNode(role, text) {
    const node = make("div", `ai-message is-${role}`);
    const who = make("div", "ai-who", role === "user" ? t.you : t.title);
    const note = make("div", "setting-hint");
    const words = make("div", "ai-text", text);
    node.append(who, note, words);
    return { node, note, text: words };
  }

  // What goes with the question. Everything read here stays on this computer.
  async function gather(question, model) {
    await deps.flush();
    const page = deps.page();
    const context = { images: [] };
    if (page && (options.page || options.change)) {
      context.title = page.title;
      context.page = page.markdown;
      const slides = [];
      for (const address of pictureAddresses(page.markdown).slice(0, 4)) {
        try {
          slides.push(await deps.slideText(address));
        } catch {
          // Most pictures have no words kept beside them.
        }
      }
      context.slideText = slides.join("\n");
      try {
        const drawing = await backend.readCanvas(page.path);
        if (drawing) {
          const seen = seeDrawing(drawing.text);
          context.drawingNotes = seen.notes;
          if (options.pictures && model.vision_downloaded && seen.picture) context.images.push(seen.picture);
        }
      } catch {
        // A drawing that cannot be read is left out.
      }
      if (options.pictures && model.vision_downloaded) {
        for (const address of pictureAddresses(page.markdown)) {
          if (context.images.length >= 2) break;
          try {
            const small = await shrinkPicture(await deps.attachment(address));
            if (small) context.images.push(small);
          } catch {
            // A picture that is missing is left out.
          }
        }
      }
    }
    if (options.others) context.related = await backend.aiRelated(question, page?.path || "");
    return { page, context };
  }

  async function ask(question, model, log, controls) {
    busy = true;
    controls.send.disabled = true;
    controls.stop.hidden = false;
    log.append(messageNode("user", question).node);
    const reply = messageNode("assistant", "");
    log.append(reply.node);
    reply.note.textContent = t.reading;
    const change = options.change;
    try {
      const { page, context } = await gather(question, model);
      if (change && !page) throw new BackendError("ai_no_page");
      const { messages, cut } = buildMessages({ system: change ? `${t.system} ${t.systemChange}` : t.system, question, history, context });
      reply.note.textContent = t.waiting;
      answering = { ...reply, change };
      const answer = await backend.aiAsk({ model: model.id, vision: context.images.length > 0, think: options.think, propose: change, messages });
      const read = change ? readProposal(answer.text) : { reply: answer.text, change: null };
      reply.text.textContent = read.reply;
      const notes = [];
      if (answer.cut_off) notes.push(t.cutOff);
      if (cut) notes.push(t.pageCut);
      if (context.related?.length) notes.push(fill(t.alsoRead, { pages: context.related.map((r) => r.title).join(", ") }));
      if (answer.speed) notes.push(fill(t.speed, { speed: Math.round(answer.speed) }));
      reply.note.textContent = notes.join(" ");
      history.push({ role: "user", text: question }, { role: "assistant", text: read.reply });
      controls.input.value = "";
      if (read.change) await propose(page, read.change, reply);
      else if (change) reply.note.textContent = `${t.noChange} ${reply.note.textContent}`;
    } catch (error) {
      reply.note.textContent = sentence(error);
      reply.note.classList.add("ai-problem");
    }
    answering = null;
    busy = false;
    controls.send.disabled = false;
    controls.stop.hidden = true;
  }

  // ---------- a change, shown before it is made ----------

  async function propose(page, change, reply) {
    let found;
    try {
      found = await backend.aiChangeCheck(page.path, change);
    } catch (error) {
      reply.note.textContent = sentence(error);
      reply.text.textContent += `\n\n${change.text}`;
      return;
    }
    if (closed) return;
    const after = make("textarea");
    after.id = "aiNewText";
    after.value = change.text;
    after.rows = 6;
    after.maxLength = 20000;
    const done = (text) => {
      reply.note.textContent = text;
      proposal.close();
    };
    const problem = make("p", "ai-problem");
    const accept = button(t.accept, async () => {
      accept.disabled = true;
      try {
        await deps.flush();
        // The words the person saw are what gets replaced.
        await backend.aiChangeApply(page.path, { action: change.action, find: found.old, text: after.value });
        await deps.reload();
        done(t.accepted);
      } catch (error) {
        problem.textContent = sentence(error);
        accept.disabled = false;
      }
    }, "primary");
    const actions = make("div", "dialog-actions");
    actions.append(button(t.reject, () => done(t.rejected)), accept);
    proposal.replaceChildren(make("h2", "", fill(t.changeTitle, { page: page.title })), make("p", "ai-warning", t.checkChange));
    if (change.action === "replace") proposal.append(make("h3", "", t.now), make("pre", "ai-old", found.old));
    proposal.append(make("h3", "", change.action === "replace" ? t.becomes : t.added), after, problem, actions);
    proposal.oncancel = () => {
      reply.note.textContent = t.rejected;
    };
    proposal.showModal();
  }

  return {
    // Another folder, or the app lock: nothing of the old pages stays on the screen.
    reset() {
      backend.aiCancel();
      history = [];
      if (proposal.open) proposal.close();
      proposal.replaceChildren();
      body.replaceChildren();
      panel.hidden = true;
      open.setAttribute("aria-pressed", "false");
      view = "chat";
    },
    destroy() {
      closed = true;
      for (const stop of listening) Promise.resolve(stop).then((off) => typeof off === "function" && off());
      open.remove();
      panel.remove();
      proposal.remove();
      backend.aiOff();
    },
  };
}
