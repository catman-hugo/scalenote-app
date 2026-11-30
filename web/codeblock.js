// Code blocks (0.8.0): a language picker, colours by language, and folding for long blocks.
//
// The colours come from highlight.js through lowlight, as Tiptap's own code block extension
// does it: the code is never changed, only marked with classes that style.css colours. Only
// blocks with a language get colours; guessing the language of every block would be slow on
// a long page and often wrong.
//
// The fence word is what is saved (```python), so Obsidian shows the same block. A word the
// picker does not know (```mermaid, say) is kept and shown as it is.
//
// Folding is only on the screen: the file does not change.

import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import { strings } from "./strings.js";

const lowlight = createLowlight(common);

// What the extension may ask of lowlight. Guessing (highlightAuto) gives nothing, see above.
const NOTHING = { type: "root", children: [] };
const colours = {
  highlight: (language, text) => lowlight.highlight(language, text),
  highlightAuto: () => NOTHING,
  listLanguages: () => lowlight.listLanguages(),
  registered: (name) => lowlight.registered(name),
};

/** The languages in the picker: the word saved in the file and the name shown. */
export const LANGUAGES = [
  ["bash", "Bash"], ["c", "C"], ["cpp", "C++"], ["csharp", "C#"], ["css", "CSS"], ["diff", "Diff"],
  ["go", "Go"], ["graphql", "GraphQL"], ["html", "HTML"], ["ini", "INI"], ["java", "Java"],
  ["javascript", "JavaScript"], ["json", "JSON"], ["kotlin", "Kotlin"], ["latex", "LaTeX"], ["lua", "Lua"],
  ["makefile", "Makefile"], ["markdown", "Markdown"], ["matlab", "MATLAB"], ["php", "PHP"], ["python", "Python"],
  ["r", "R"], ["ruby", "Ruby"], ["rust", "Rust"], ["scss", "SCSS"], ["shell", "Shell session"],
  ["sql", "SQL"], ["swift", "Swift"], ["typescript", "TypeScript"], ["xml", "XML"], ["yaml", "YAML"],
];

/** A block longer than this many lines gets a button to fold it. */
export const FOLD_LINES = 15;
/** How many lines a folded block still shows. */
export const FOLDED_LINES = 6;

/** The number of lines of a code block's text. */
export function lineCount(text) {
  return text === "" ? 1 : text.split("\n").length;
}

/** The name the picker shows for a fence word, or the word itself when the picker does not know it. */
export function languageName(word) {
  if (!word) return strings.code.plain;
  const known = LANGUAGES.find(([id]) => id === word.toLowerCase());
  return known ? known[1] : word;
}

function codeBlockView({ node, getPos, editor }) {
  let current = node;
  let folded = false;
  const t = strings.code;
  const dom = document.createElement("div");
  dom.className = "code-block";
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  pre.append(code);

  // A header row above the code (0.7.9): the language on the left, as a small picker, and a
  // button to copy the code on the right. It is not part of the code, so it never moves the text.
  const header = document.createElement("div");
  header.className = "code-header";
  header.contentEditable = "false";
  const picker = document.createElement("select");
  picker.className = "code-language";
  picker.setAttribute("aria-label", t.language);
  picker.contentEditable = "false";
  const fill = () => {
    const word = current.attrs.language || "";
    const options = [["", t.plain], ...LANGUAGES];
    if (word && !LANGUAGES.some(([id]) => id === word)) options.push([word, word]);
    picker.replaceChildren(...options.map(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    }));
    picker.value = word;
    picker.disabled = !editor.isEditable;
  };
  picker.addEventListener("change", () => {
    const position = getPos();
    if (typeof position !== "number") return;
    editor.view.dispatch(editor.view.state.tr.setNodeMarkup(position, undefined, { ...current.attrs, language: picker.value || null }));
    editor.commands.focus();
  });

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "code-copy";
  copyButton.textContent = t.copy;
  let copyReset = 0;
  copyButton.addEventListener("click", async () => {
    let done = false;
    try {
      await navigator.clipboard.writeText(current.textContent);
      done = true;
    } catch {
      // The system clipboard can refuse (no permission); the button says so for a moment.
    }
    copyButton.textContent = done ? t.copied : t.copyFailed;
    clearTimeout(copyReset);
    copyReset = setTimeout(() => {
      copyButton.textContent = t.copy;
    }, 1500);
  });
  header.append(picker, copyButton);

  // Folding, for long blocks only.
  const foldButton = document.createElement("button");
  foldButton.type = "button";
  foldButton.className = "code-fold";
  foldButton.contentEditable = "false";
  foldButton.addEventListener("click", () => {
    folded = !folded;
    drawFold();
  });
  const drawFold = () => {
    const lines = lineCount(current.textContent);
    const long = lines > FOLD_LINES;
    foldButton.hidden = !long;
    if (!long) folded = false;
    dom.classList.toggle("folded", folded);
    // The folded height is worked out from the real line height, so exactly that many whole
    // lines show and no half line is cut off at the bottom.
    if (folded) {
      // The height of one line, measured: the code's own height over its number of lines.
      const lineHeight = code.getBoundingClientRect().height / lineCount(current.textContent) || 20;
      const top = parseFloat(getComputedStyle(pre).paddingTop) || 0;
      pre.style.maxHeight = `${Math.round(FOLDED_LINES * lineHeight + top)}px`;
    } else pre.style.maxHeight = "";
    foldButton.textContent = folded ? t.showAll.replace("{n}", String(lines)) : t.fold;
    foldButton.setAttribute("aria-expanded", String(!folded));
  };

  dom.append(header, pre, foldButton);
  fill();
  drawFold();
  return {
    dom,
    contentDOM: code,
    update(updated) {
      if (updated.type !== current.type) return false;
      const languageChanged = updated.attrs.language !== current.attrs.language;
      current = updated;
      if (languageChanged) fill();
      drawFold();
      return true;
    },
    // Only the code itself belongs to the editor; the header and the fold button are ours.
    ignoreMutation: (mutation) => mutation.type !== "selection" && !code.contains(mutation.target),
    stopEvent: (event) => header.contains(event.target) || foldButton.contains(event.target),
  };
}

export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return (props) => codeBlockView(props);
  },
}).configure({ lowlight: colours, defaultLanguage: null });
