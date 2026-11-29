// Math in the text (0.8.0): `$x^2$` in a sentence and `$$ ... $$` as a block, shown as real
// formulas. The rules for the syntax are in mathrules.js; this file is the editor part.
//
// A formula is one piece in the editor (it cannot be half selected). Clicking it, or pressing
// Enter while it is selected, opens a small box to change its source, with the result shown as
// you type. A formula that KaTeX cannot read shows its source in the error colour, so nothing
// is ever hidden or lost.

import { InputRule, Node } from "@tiptap/core";
import katex from "katex";
import { inlineMathAt, katexOptions, MATH_LIMIT, writeMathBlock } from "./mathrules.js";
import { strings } from "./strings.js";

/** Shows `latex` in `target`. Returns false when the formula could not be read. */
export function showFormula(target, latex, displayMode) {
  try {
    katex.render(latex, target, katexOptions(displayMode));
    target.classList.remove("math-error");
    target.removeAttribute("title");
    return true;
  } catch (error) {
    target.textContent = displayMode ? `$$${latex}$$` : `$${latex}$`;
    target.classList.add("math-error");
    target.title = strings.math.cannotRead;
    return false;
  }
}

// ---------- the box to change a formula ----------

let openBox = null;

function closeBox() {
  if (openBox) openBox.close(false);
}

/**
 * Opens the box under `anchor` with the formula's source. `done(latex)` gets the new source
 * when the box is closed with Done or Enter; Escape or a click elsewhere keeps the formula.
 */
function editFormula(anchor, latex, displayMode, done) {
  closeBox();
  const t = strings.math;
  const box = document.createElement("div");
  box.className = "math-box";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", displayMode ? t.editBlock : t.editInline);
  const input = document.createElement("textarea");
  input.className = "math-source";
  input.spellcheck = false;
  input.maxLength = MATH_LIMIT;
  input.rows = displayMode ? 4 : 1;
  input.value = latex;
  input.setAttribute("aria-label", t.source);
  input.placeholder = t.placeholder;
  const preview = document.createElement("div");
  preview.className = "math-preview";
  preview.setAttribute("aria-live", "polite");
  const hint = document.createElement("p");
  hint.className = "math-hint";
  hint.textContent = displayMode ? t.hintBlock : t.hintInline;
  const doneButton = document.createElement("button");
  doneButton.type = "button";
  doneButton.className = "primary";
  doneButton.textContent = t.done;
  const row = document.createElement("div");
  row.className = "math-row";
  row.append(hint, doneButton);
  box.append(input, preview, row);
  document.body.append(box);

  const draw = () => {
    if (input.value.trim() === "") {
      preview.textContent = t.empty;
      preview.classList.remove("math-error");
    } else showFormula(preview, input.value, displayMode);
  };
  const place = () => {
    const rect = anchor.getBoundingClientRect();
    const width = box.offsetWidth;
    box.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
    const below = rect.bottom + 6;
    box.style.top = `${below + box.offsetHeight > window.innerHeight - 8 ? Math.max(8, rect.top - box.offsetHeight - 6) : below}px`;
  };
  let finished = false;
  const close = (keep) => {
    if (finished) return;
    finished = true;
    document.removeEventListener("pointerdown", outside, true);
    box.remove();
    openBox = null;
    done(keep ? input.value : null);
  };
  const outside = (event) => {
    if (!box.contains(event.target)) close(false);
  };
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (event) => {
    // Enter is Done for a formula in a sentence; a block takes Ctrl+Enter, as Enter makes a new line.
    if (event.key === "Enter" && (!displayMode || event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      close(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close(false);
    }
  });
  doneButton.addEventListener("click", () => close(true));
  document.addEventListener("pointerdown", outside, true);
  openBox = { close };
  draw();
  place();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

// What a formula's node view shares between the two kinds.
function formulaView({ node, getPos, editor, displayMode, tag }) {
  let current = node;
  const dom = document.createElement(tag);
  dom.className = displayMode ? "math-block" : "math-inline";
  const shown = document.createElement(displayMode ? "div" : "span");
  shown.className = "math-shown";
  dom.append(shown);
  const draw = () => {
    if (current.attrs.latex.trim() === "") {
      shown.textContent = strings.math.empty;
      shown.classList.add("math-empty");
    } else {
      shown.classList.remove("math-empty");
      showFormula(shown, current.attrs.latex, displayMode);
    }
    dom.setAttribute("aria-label", `${strings.math.label}: ${current.attrs.latex}`);
  };
  const open = () => {
    if (!editor.isEditable) return;
    editFormula(dom, current.attrs.latex, displayMode, (latex) => {
      const position = getPos();
      if (typeof position !== "number") return;
      const { tr } = editor.view.state;
      // An emptied formula is taken away (with a block, the line it was on stays).
      if (latex !== null && latex.trim() === "") editor.view.dispatch(tr.delete(position, position + current.nodeSize));
      else if (latex !== null && latex !== current.attrs.latex) editor.view.dispatch(tr.setNodeMarkup(position, undefined, { ...current.attrs, latex }));
      else if (current.attrs.latex.trim() === "") editor.view.dispatch(tr.delete(position, position + current.nodeSize));
      editor.commands.focus();
    });
  };
  dom.addEventListener("click", (event) => {
    event.preventDefault();
    open();
  });
  draw();
  return {
    dom,
    open,
    update(updated) {
      if (updated.type !== current.type) return false;
      const changed = updated.attrs.latex !== current.attrs.latex;
      current = updated;
      if (changed) draw();
      return true;
    },
    selectNode() {
      dom.classList.add("selected");
    },
    deselectNode() {
      dom.classList.remove("selected");
    },
    stopEvent: (event) => event.type === "click",
    ignoreMutation: () => true,
  };
}

// The node views that are on the page, so a new formula can open its box at once.
const views = new WeakMap();

function openFormulaAt(editor, position) {
  const dom = editor.view.nodeDOM(position);
  const view = dom && views.get(dom);
  if (view) view.open();
}

// Enter on a selected formula opens its box.
function enterOpens(editor, typeName) {
  const { selection } = editor.state;
  const node = selection.node;
  if (!node || node.type.name !== typeName) return false;
  openFormulaAt(editor, selection.from);
  return true;
}

export const InlineMath = Node.create({
  name: "inlineMath",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: "", rendered: false } };
  },
  parseHTML() {
    return [{ tag: "span[data-inline-math]", getAttrs: (dom) => ({ latex: dom.textContent || "" }) }];
  },
  renderHTML({ node }) {
    return ["span", { "data-inline-math": "" }, node.attrs.latex];
  },
  renderText({ node }) {
    return `$${node.attrs.latex}$`;
  },
  // Markdown: `$...$` by the rules in mathrules.js, written back exactly as it was read.
  markdownTokenizer: {
    name: "inlineMath",
    level: "inline",
    // Not a `$` after a backslash, and not either `$` of a `$$` (that is not inline math).
    start: (src) => src.search(/(?<![\\$])\$(?!\$)/),
    tokenize: (src) => {
      const hit = inlineMathAt(src);
      return hit ? { type: "inlineMath", raw: hit.raw, latex: hit.latex } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("inlineMath", { latex: token.latex }),
  renderMarkdown: (node) => `$${node.attrs.latex}$`,
  addInputRules() {
    // Typing the closing "$" of `$x^2$` turns it into a formula (not inside code).
    return [
      new InputRule({
        find: /(?<![\\$\w])\$((?:[^\s$\\]|\\.)(?:(?:[^$\\]|\\.)*?(?:[^\s$\\]|\\.))?)\$$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          const inCode = $from.parent.type.spec.code || $from.marks().some((mark) => mark.type.spec.code);
          if (inCode || !inlineMathAt(match[0])) return null;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: match[1] }));
          return undefined;
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => enterOpens(editor, this.name) };
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const view = formulaView({ node, getPos, editor, displayMode: false, tag: "span" });
      views.set(view.dom, view);
      return view;
    };
  },
});

export const MathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { latex: { default: "", rendered: false }, oneLine: { default: false, rendered: false } };
  },
  parseHTML() {
    return [{ tag: "div[data-math-block]", getAttrs: (dom) => ({ latex: dom.textContent || "" }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-math-block": "" }, node.attrs.latex];
  },
  // Inside a callout or a toggle the block is written by the editor's markdown writer.
  renderMarkdown: (node) => writeMathBlock(node.attrs),
  addCommands() {
    return {
      insertMathBlock:
        () =>
        ({ editor, commands }) => {
          const done = commands.insertContent([{ type: this.name, attrs: { latex: "", oneLine: false } }, { type: "paragraph" }]);
          // Opens the box for the new, empty formula once it is on the page. (A formula is
          // never left empty: closing the box with nothing in it takes the block away again.)
          if (done) {
            requestAnimationFrame(() => {
              let found = null;
              editor.state.doc.descendants((node, pos) => {
                if (found === null && node.type.name === this.name && node.attrs.latex === "") found = pos;
                return found === null;
              });
              if (found !== null) openFormulaAt(editor, found);
            });
          }
          return done;
        },
    };
  },
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => enterOpens(editor, this.name) };
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const view = formulaView({ node, getPos, editor, displayMode: true, tag: "div" });
      views.set(view.dom, view);
      return view;
    };
  },
});
