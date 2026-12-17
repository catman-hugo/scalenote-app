// The flashcard box (0.9.0): the list of pages with cards, reviewing what is due, and quizzes.
// What a card is and how it is scheduled is in cardrules.js; this file draws and listens.

import { afterQuiz, buildQuiz, counts, grade, quizScore, sessionCards } from "./cardrules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const button = (text, onClick, className = "") => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

const IMAGE = /!\[([^\]]*)\]\(([^)\s]+)\)|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;

/** One side of a card: its text, with pictures loaded through `loadImage(path)` (a data address). */
export function drawSide(text, loadImage) {
  const box = make("div", "study-side");
  for (const line of text.split("\n")) {
    const row = make("p", "study-line");
    let last = 0;
    for (const match of line.matchAll(IMAGE)) {
      if (match.index > last) row.append(document.createTextNode(line.slice(last, match.index)));
      const path = match[2] || `attachments/${match[3]}`;
      const picture = make("img", "study-picture");
      picture.alt = match[1] || strings.study.picture;
      picture.addEventListener("error", () => picture.replaceWith(document.createTextNode(strings.study.picture)));
      // A picture that cannot be read leaves its alt text; nothing else on the card changes.
      Promise.resolve(loadImage(path))
        .then((address) => {
          if (typeof address === "string" && address.startsWith("data:image/")) picture.src = address;
          else picture.replaceWith(document.createTextNode(strings.study.picture));
        })
        .catch(() => picture.replaceWith(document.createTextNode(strings.study.picture)));
      row.append(picture);
      last = match.index + match[0].length;
    }
    if (last < line.length) row.append(document.createTextNode(line.slice(last)));
    box.append(row);
  }
  return box;
}

/**
 * Opens the box in `dialog`.
 * `decks` is [{ path, name, cards }]; `study` is the parsed study file; `today` is "YYYY-MM-DD";
 * `save(study)` keeps the progress and rejects if it could not; `loadImage(path)` reads a picture.
 */
export function openStudy(dialog, { decks, study: first, today, save, loadImage, random = Math.random }) {
  const t = strings.study;
  let study = first;
  let stopKeys = () => {};

  const keep = async (next) => {
    study = next;
    try {
      await save(next);
      return true;
    } catch {
      return false;
    }
  };

  const show = (...parts) => {
    stopKeys();
    stopKeys = () => {};
    const actions = make("div", "dialog-actions");
    dialog.replaceChildren(make("h2", "", t.title), ...parts, actions);
    return actions;
  };

  const onKeys = (handler) => {
    const listener = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.("input, textarea, select")) return;
      handler(event);
    };
    dialog.addEventListener("keydown", listener);
    stopKeys = () => dialog.removeEventListener("keydown", listener);
  };

  const closeButton = () => button(t.close, () => dialog.close());

  // ---- the list ----
  function list() {
    if (!decks.length) {
      const actions = show(make("p", "", t.empty), make("p", "hint", t.hint));
      actions.append(closeButton());
      return;
    }
    const rows = make("ul", "study-list");
    let allDue = 0;
    for (const deck of decks) {
      const n = counts(deck.cards, study, today);
      allDue += n.due + Math.min(n.fresh, 20);
      const row = make("li", "study-deck");
      const name = make("div", "study-deck-name");
      name.append(make("span", "", deck.name), make("span", "study-counts", t.counts.replace("{due}", n.due).replace("{fresh}", n.fresh).replace("{total}", n.total)));
      const review = button(t.review, () => review1(deck.cards, () => list()), "study-review");
      review.disabled = sessionCards(deck.cards, study, today).length === 0;
      row.append(name, review, button(t.quiz, () => quiz(deck.cards), "study-quiz"));
      rows.append(row);
    }
    const actions = show(rows, make("p", "hint", t.hint));
    if (decks.length > 1) {
      const everything = button(t.allDecks, () => review1(decks.flatMap((deck) => deck.cards), () => list()), "study-all");
      everything.disabled = allDue === 0;
      actions.append(everything);
    }
    actions.append(closeButton());
  }

  // ---- reviewing ----
  function review1(cards, leave) {
    const queue = sessionCards(cards, study, today);
    if (!queue.length) return finish(0, leave);
    let done = 0;
    const total = queue.length;
    const step = () => {
      if (!queue.length) return finish(done, leave);
      const card = queue[0];
      const status = make("p", "study-progress", t.progress.replace("{n}", Math.min(done + 1, total)).replace("{total}", total));
      status.setAttribute("role", "status");
      const front = drawSide(card.question, loadImage);
      front.classList.add("study-front");
      const actions = show(status, front);
      const reveal = button(t.showAnswer, showAnswer, "primary");
      reveal.id = "studyShow";
      actions.append(reveal, button(t.back, () => leave()));
      onKeys((event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          showAnswer();
        }
      });
      reveal.focus();
      let shown = false;
      function showAnswer() {
        if (shown) return;
        shown = true;
        const answer = drawSide(card.answer, loadImage);
        answer.classList.add("study-answer");
        front.after(answer);
        reveal.remove();
        const grades = make("div", "study-grades");
        for (const [index, name] of ["again", "hard", "good", "easy"].entries()) {
          const b = button(t.grades[name], () => answerWith(name), `study-grade study-${name}`);
          b.id = `study-${name}`;
          b.title = String(index + 1);
          grades.append(b);
        }
        actions.prepend(grades);
        onKeys((event) => {
          const name = ["again", "hard", "good", "easy"][Number(event.key) - 1];
          if (name) answerWith(name);
        });
      }
      let busy = false;
      async function answerWith(name) {
        if (busy) return;
        busy = true;
        const next = grade(study.cards[card.id] || null, name, today);
        if (!(await keep({ format: 1, cards: { ...study.cards, [card.id]: next } }))) {
          dialog.querySelector(".study-progress")?.append(make("span", "dialog-error", ` ${t.saveFailed}`));
        }
        queue.shift();
        // A card answered "again" comes back before the end of this go.
        if (name === "again") queue.splice(Math.min(3, queue.length), 0, card);
        else done += 1;
        step();
      }
    };
    step();
  }

  function finish(count, leave) {
    const actions = show(make("p", "study-done", count ? t.done : t.nothingDue), count ? make("p", "hint", t.doneDetail.replace("{count}", count)) : make("span"));
    actions.append(button(t.back, () => leave()), closeButton());
  }

  // ---- quiz ----
  function quiz(cards) {
    const items = buildQuiz(cards, random);
    const results = [];
    const step = () => {
      if (results.length >= items.length) return score();
      const item = items[results.length];
      const status = make("p", "study-progress", t.quizQuestion.replace("{n}", results.length + 1).replace("{total}", items.length));
      status.setAttribute("role", "status");
      const front = drawSide(item.card.question, loadImage);
      front.classList.add("study-front");
      const parts = [status, front];
      const choices = make("div", "study-choices");
      const actions = show(...parts, choices);
      const record = (right) => {
        results.push({ card: item.card, right });
        step();
      };
      if (item.choices) {
        for (const choice of item.choices) {
          const b = button(choice, () => {
            const right = choice === item.card.answer;
            for (const other of choices.querySelectorAll("button")) {
              other.disabled = true;
              if (other.textContent === item.card.answer) other.classList.add("is-right");
            }
            if (!right) b.classList.add("is-wrong");
            const note = make("p", right ? "study-right" : "study-wrong", right ? t.right : `${t.wrong} ${item.card.answer}`);
            note.setAttribute("role", "status");
            const next = button(t.next, () => record(right), "primary");
            next.id = "studyNext";
            actions.prepend(next);
            choices.after(note);
            next.focus();
          }, "study-choice");
          choices.append(b);
        }
      } else {
        const reveal = button(t.showAnswer, () => {
          reveal.remove();
          const answer = drawSide(item.card.answer, loadImage);
          answer.classList.add("study-answer");
          choices.replaceWith(answer);
          const knew = button(t.knew, () => record(true), "study-grade");
          knew.id = "studyKnew";
          actions.prepend(knew, button(t.didNot, () => record(false), "study-grade"));
        }, "primary");
        reveal.id = "studyShow";
        actions.append(reveal);
      }
      actions.append(button(t.back, () => list()));
    };
    const score = async () => {
      const mark = quizScore(results);
      const missed = results.filter((item) => !item.right);
      if (missed.length) await keep(afterQuiz(study, results, today));
      const actions = show(
        make("p", "study-score", t.score.replace("{right}", mark.right).replace("{total}", mark.total).replace("{percent}", mark.percent)),
        make("p", "hint", missed.length ? t.scoreHint : ""),
      );
      actions.append(button(t.again, () => quiz(cards), "primary"), button(t.back, () => list()), closeButton());
    };
    step();
  }

  list();
  dialog.addEventListener("close", () => stopKeys(), { once: true });
  dialog.showModal();
}

