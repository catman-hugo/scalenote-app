// The assistant: one button in the top bar, one panel to ask in, and (models.js) the choosing of
// a model on its Settings page. This file is only loaded when the
// assistant is switched on, and `destroy` takes away everything it put on the screen.
//
// The assistant can read and suggest. The only way it changes a page is the box that shows the
// change and waits for the person to press Accept; there is no "always accept".

import { backend, BackendError } from "../backend.js";
import { strings } from "../strings.js";
import { icon } from "../icons.js";
import { createModelTest } from "./testview.js";
import { createModels } from "./models.js";
import { showMarkdown } from "./markdown.js";
import { askPhone, cancelPhone, phoneOff } from "./phone.js";
import { button, check, fill, make, sentence } from "./parts.js";
import { hasMaterial, buildMessages, isLarge, pictureAddresses, readCards, readProposal, takeMemories } from "./rules.js";
import { seeDrawing, shrinkPicture } from "./see.js";
import { addCards, readMemory, saveMemory } from "./tutor.js";

const t = strings.assistant;

// `deps` gives the panel what it needs from the app:
//   settings() and save(), page() -> { path, title, markdown } or null, flush(),
//   attachment(address) -> data URL, slideText(address), reload(), pickFile(), chooseModel()
export function createAssistant(deps) {
  const choice = () => deps.settings().assistant;
  let status = null;
  let history = [];
  let busy = false;
  let answering = null; // the message being written
  let closed = false;
  const options = { page: true, others: false, pictures: false, think: false, change: false, cards: false };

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
  const modelsButton = button(t.models, deps.chooseModel);
  head.append(make("h2", "", t.title), modelsButton, button(t.close, () => toggle(false)));
  const body = make("div", "ai-body");
  panel.append(head, make("p", "ai-warning", t.disclaimer), body);

  const proposal = make("dialog", "dialog ai-proposal");
  proposal.id = "aiProposal";

  open.addEventListener("click", () => toggle(panel.hidden));
  document.querySelector(".topbar").append(open);
  document.getElementById("app").append(panel);
  document.body.append(proposal);

  // New words move the conversation along only while its end is in view. Someone who has
  // scrolled up to read is left where they are.
  function follow(change) {
    const log = body.querySelector(".ai-log");
    const atEnd = log && log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    change();
    if (atEnd) log.scrollTop = log.scrollHeight;
  }

  function onPiece({ thinking, text }) {
    if (!answering) return;
    if (thinking) follow(() => (answering.note.textContent = t.thinking));
    // A change arrives as data, so it is only shown once it is complete.
    else if (!answering.change) {
      answering.note.textContent = "";
      answering.raw += text;
      draw(answering);
    }
  }

  // At most once for each picture on the screen, however fast the words arrive.
  function draw(message) {
    if (message.waiting) return;
    message.waiting = requestAnimationFrame(() => {
      message.waiting = 0;
      follow(() => showMarkdown(message.text, message.raw));
    });
  }
  const listening = [backend.onAiPiece(onPiece)];

  // A computer's engine is reached through the app's own code, a phone's through Android.
  const cancel = () => (status?.phone ? cancelPhone() : backend.aiCancel());

  async function toggle(show_) {
    panel.hidden = !show_;
    open.setAttribute("aria-pressed", String(show_));
    if (show_) await refresh();
  }

  // Without a model that is ready there is only the way to choose one.
  async function refresh() {
    try {
      status = await backend.aiStatus();
    } catch (error) {
      body.replaceChildren(make("p", "setting-hint", sentence(error)));
      return;
    }
    const usable = status.engine_ready && status.models.some((m) => m.id === choice().model && m.downloaded);
    if (usable) return void drawChat();
    const choose = button(t.chooseModel, deps.chooseModel, "primary");
    body.replaceChildren(make("p", "setting-hint", status.supported ? t.noModel : t.errors.ai_unsupported), choose);
  }

  // Choosing happens in Settings; this hears when something changed there.
  const models = createModels(deps, () => {
    history = [];
    if (!panel.hidden && !busy) void refresh();
  });

  const test = createModelTest(deps, () => void models.refresh());

  // ---------- asking ----------

  function drawChat() {
    body.replaceChildren();
    const model = status?.models.find((m) => m.id === choice().model);
    if (!model) return;
    // A computer model sees through a second file; some phone models see by themselves.
    const sees = model.vision_downloaded || model.sees;
    if (!sees) options.pictures = false;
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
    if (sees) choices.append(check(t.withPictures, options.pictures, (v) => (options.pictures = v)));
    if (model.think) choices.append(check(t.think, options.think, (v) => (options.think = v)));
    // A change and cards are two different shapes of answer, so only one can be asked for.
    const pickOnly = (key, other) => (v) => {
      options[key] = v;
      if (v && options[other]) {
        options[other] = false;
        drawChat();
      }
    };
    choices.append(check(t.suggestChange, options.change, pickOnly("change", "cards")), check(t.makeCards, options.cards, pickOnly("cards", "change")));
    choices.append(check(t.tutor, choice().tutor, (v) => remember("tutor", v)), check(t.useMemory, choice().memory, (v) => remember("memory", v)));
    const habits = button(t.learnHow, askHabits);
    habits.hidden = !(choice().tutor && choice().memory);
    const send = make("button", "primary", t.send);
    send.type = "submit";
    const stop = button(t.stop, cancel);
    stop.hidden = !busy;
    send.disabled = busy;
    const actions = make("div", "setting-actions");
    actions.append(send, stop, button(t.clear, () => {
      history = [];
      drawChat();
    }));
    form.append(choices, habits, input, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      // With "Make flashcards" ticked there is nothing that has to be typed.
      const question = input.value.trim() || (options.cards ? t.cardsAsk : "");
      if (question && !busy) ask(question, model, log, { send, stop, input });
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    body.append(make("p", "setting-hint", fill(t.using, { name: model.label })), log, form);
    log.scrollTop = log.scrollHeight;
  }

  // The tutor and memory switches stay as they were left.
  function remember(key, on) {
    choice()[key] = on;
    deps.save();
    drawChat();
  }

  function messageNode(role, text) {
    const node = make("div", `ai-message is-${role}`);
    const who = make("div", "ai-who", role === "user" ? t.you : t.title);
    const note = make("div", "setting-hint");
    const words = make("div", `ai-text${role === "user" ? "" : " is-formatted"}`);
    // What the person typed is shown as typed.
    if (role === "user") words.textContent = text;
    else showMarkdown(words, text);
    node.append(who, words, note);
    return { node, note, text: words, raw: "", waiting: 0 };
  }

  // What goes with the question. Everything read here stays on this computer.
  async function gather(question, model) {
    await deps.flush();
    const page = deps.page();
    const context = { images: [] };
    if (page && (options.page || options.change || options.cards)) {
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
          if (options.pictures && (model.vision_downloaded || model.sees) && seen.picture) context.images.push(seen.picture);
        }
      } catch {
        // A drawing that cannot be read is left out.
      }
      if (options.pictures && (model.vision_downloaded || model.sees)) {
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
    if (choice().memory) context.memory = await readMemory();
    if (options.others) context.related = await backend.aiRelated(question, page?.path || "");
    return { page, context };
  }

  async function ask(question, model, log, controls) {
    busy = true;
    controls.send.disabled = true;
    controls.stop.hidden = false;
    // The box is free at once; the question comes back if it could not be asked.
    controls.input.value = "";
    log.append(messageNode("user", question).node);
    const reply = messageNode("assistant", "");
    log.append(reply.node);
    reply.note.textContent = t.reading;
    log.scrollTop = log.scrollHeight;
    const change = options.change;
    const cards = options.cards;
    try {
      const { page, context } = await gather(question, model);
      if ((change || cards) && !page) throw new BackendError("ai_no_page");
      // A computer's engine holds most models to the shape of a change; a phone's, and some models, have to be told it.
      const changing = `${t.system} ${t.systemChange} ${t.systemShape}`;
      const memory = choice().memory;
      const system = [change ? changing : hasMaterial(context) ? t.system : t.systemPlain, choice().tutor && t.systemTutor, cards && t.systemCards, memory && t.systemMemory].filter(Boolean).join("\n\n");
      const { messages, cut, read: alsoRead } = buildMessages({ system, question, history, context, large: isLarge(status) });
      reply.note.textContent = t.waiting;
      reply.change = change;
      answering = reply;
      const answer = status.phone
        ? await askPhone({ path: model.path, gpu: model.gpu_file, messages }, (words) => onPiece({ text: words }))
        : await backend.aiAsk({ model: model.id, vision: context.images.length > 0, think: options.think, propose: change, messages });
      const read = change ? readProposal(answer.text) : { reply: answer.text, change: null };
      // Only what is asked for is read out of an answer: with memory off nothing is offered.
      let offered = [];
      if (memory) {
        const taken = takeMemories(read.reply);
        const known = (context.memory || "").toLowerCase();
        read.reply = taken.text;
        offered = taken.memories.filter((line) => !known.includes(line.toLowerCase()));
      }
      // A picture still to be drawn from the pieces would undo the finished answer.
      cancelAnimationFrame(reply.waiting);
      const notes = [];
      // A small model can spend all its room on thinking and never reach an answer.
      if (answer.cut_off) notes.push(!read.reply.trim() && options.think ? t.onlyThought : t.cutOff);
      if (cut) notes.push(t.pageCut);
      if (alsoRead.length) notes.push(fill(t.alsoRead, { pages: alsoRead.join(", ") }));
      if (answer.speed) notes.push(fill(t.speed, { speed: Math.round(answer.speed) }));
      follow(() => {
        showMarkdown(reply.text, read.reply);
        reply.note.textContent = notes.join(" ");
      });
      history.push({ role: "user", text: question }, { role: "assistant", text: read.reply });
      if (read.change) await propose(page, read.change, reply);
      else if (change) reply.note.textContent = `${t.noChange} ${reply.note.textContent}`;
      if (cards) proposeCards(page, readCards(read.reply), reply);
      if (offered.length) {
        // One box at a time: this one waits until the other has been answered.
        if (proposal.open) await new Promise((done) => proposal.addEventListener("close", done, { once: true }));
        if (!closed) proposeMemory(offered, reply);
      }
    } catch (error) {
      reply.note.textContent = sentence(error);
      reply.note.classList.add("ai-problem");
      if (!controls.input.value) controls.input.value = question;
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
      // Small models often give the same words as their answer and as the change.
      if (!reply.text.textContent.includes(change.text.trim())) reply.text.append(make("pre", "", change.text));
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

  // A box with text that can be edited, saved only on Accept. `save` returns false to say no.
  function review({ title, hint, text, acceptLabel, saved = t.accepted, save, done }) {
    const words = make("textarea");
    words.id = "aiNewText";
    words.value = text;
    words.rows = 8;
    words.maxLength = 20000;
    const problem = make("p", "ai-problem");
    const finish = (said) => {
      done(said);
      proposal.close();
    };
    const accept = button(acceptLabel, async () => {
      accept.disabled = true;
      try {
        if ((await save(words.value)) === false) throw new BackendError("ai_cannot_change");
        finish(saved);
      } catch (error) {
        problem.textContent = sentence(error);
        accept.disabled = false;
      }
    }, "primary");
    const actions = make("div", "dialog-actions");
    actions.append(button(t.reject, () => finish(t.rejected)), accept);
    proposal.replaceChildren(make("h2", "", title), make("p", "ai-warning", hint), words, problem, actions);
    proposal.oncancel = () => done(t.rejected);
    proposal.showModal();
  }

  function proposeCards(page, cards, reply) {
    if (!cards.length) {
      reply.note.textContent = `${t.noCards} ${reply.note.textContent}`;
      return;
    }
    if (closed) return;
    review({
      title: fill(t.cardsTitle, { page: page.title }),
      hint: t.cardsHint,
      text: cards.map((card) => `${card.question} :: ${card.answer}`).join("\n"),
      acceptLabel: t.accept,
      save: async (words) => {
        const kept = readCards(words);
        if (!kept.length) return false;
        await deps.flush();
        if (!(await addCards(page.path, kept))) return false;
        await deps.reload();
        return true;
      },
      done: (said) => (reply.note.textContent = said),
    });
  }

  function proposeMemory(lines, reply) {
    review({
      title: t.memoryTitle,
      saved: t.memorySaved,
      hint: t.memoryHint,
      text: lines.join("\n"),
      acceptLabel: t.accept,
      save: async (words) => {
        await deps.flush();
        await saveMemory(words.split("\n"));
        await deps.changed();
      },
      done: (said) => (reply.note.textContent = said),
    });
  }

  // The five optional questions about how someone likes to learn.
  function askHabits() {
    const picks = t.habits.map(({ question, answers }) => {
      const select = make("select");
      select.append(new Option(t.noAnswer, ""), ...answers.map(([label, line]) => new Option(label, line)));
      const row = make("label", "ai-habit");
      row.append(make("span", "", question), select);
      return { row, select };
    });
    const problem = make("p", "ai-problem");
    const save = button(t.saveHabits, async () => {
      save.disabled = true;
      try {
        await deps.flush();
        await saveMemory(picks.map((p) => p.select.value));
        await deps.changed();
        proposal.close();
      } catch (error) {
        problem.textContent = sentence(error);
        save.disabled = false;
      }
    }, "primary");
    const actions = make("div", "dialog-actions");
    actions.append(button(t.close, () => proposal.close()), save);
    proposal.replaceChildren(make("h2", "", t.learnHow), make("p", "setting-hint", t.habitsHint), ...picks.map((p) => p.row), problem, actions);
    proposal.oncancel = null;
    proposal.showModal();
  }

  return {
    async mountModels(element) {
      const list = make("div");
      const testing = make("div", "ai-test");
      element.replaceChildren(list, testing);
      await Promise.all([models.mount(list), test.mount(testing)]);
    },
    // Another folder, or the app lock: nothing of the old pages stays on the screen.
    reset() {
      cancel();
      history = [];
      if (proposal.open) proposal.close();
      proposal.replaceChildren();
      body.replaceChildren();
      panel.hidden = true;
      open.setAttribute("aria-pressed", "false");
      models.reset();
    },
    destroy() {
      closed = true;
      models.destroy();
      test.destroy();
      for (const stop of listening) Promise.resolve(stop).then((off) => typeof off === "function" && off());
      open.remove();
      panel.remove();
      proposal.remove();
      backend.aiOff();
      phoneOff();
    },
  };
}
