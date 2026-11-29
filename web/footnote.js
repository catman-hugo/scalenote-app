// Footnotes (0.8.0): a mark like `[^1]` in the text, shown as a small raised label. Clicking
// it shows its note; the note itself (`[^1]: ...`) is a plain text line at the bottom of the
// page, kept exactly as written. The rules for the syntax are in footnoterules.js.

import { Node } from "@tiptap/core";
import { footnoteAt, nextLabel, notesIn } from "./footnoterules.js";
import { strings } from "./strings.js";

// The notes of the page, read from its plain text blocks (where the `[^1]: ...` lines are).
function notesOf(doc) {
  const sources = [];
  doc.descendants((node) => {
    if (node.type.name === "rawBlock") sources.push(node.attrs.src || "");
    return node.isBlock;
  });
  return notesIn(sources);
}

function labelsOf(doc) {
  const labels = [];
  doc.descendants((node) => {
    if (node.type.name === "footnoteRef") labels.push(node.attrs.label);
    return true;
  });
  return [...labels, ...notesOf(doc).keys()];
}

// The block that holds a note, so "Go to the note" can scroll to it.
function noteBlock(root, label) {
  return [...root.querySelectorAll(".raw-text")].find((box) => box.value.split("\n").some((line) => line.startsWith(`[^${label}]:`))) || null;
}

let openCard = null;

function closeCard() {
  if (openCard) openCard();
}

function showNote(anchor, label, editor) {
  closeCard();
  const t = strings.footnote;
  const card = document.createElement("div");
  card.className = "footnote-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", t.cardLabel.replace("{label}", label));
  const text = document.createElement("p");
  text.className = "footnote-text";
  const note = notesOf(editor.state.doc).get(label);
  text.textContent = note === undefined ? t.missing : note === "" ? t.empty : note;
  card.append(text);
  const block = noteBlock(editor.view.dom, label);
  if (block) {
    const go = document.createElement("button");
    go.type = "button";
    go.className = "link-button";
    go.textContent = t.goToNote;
    go.addEventListener("click", () => {
      close();
      block.scrollIntoView({ block: "center" });
      block.focus();
    });
    card.append(go);
  }
  document.body.append(card);
  const rect = anchor.getBoundingClientRect();
  card.style.left = `${Math.max(8, Math.min(rect.left - 8, window.innerWidth - card.offsetWidth - 8))}px`;
  const below = rect.bottom + 6;
  card.style.top = `${below + card.offsetHeight > window.innerHeight - 8 ? Math.max(8, rect.top - card.offsetHeight - 6) : below}px`;
  const outside = (event) => {
    if (!card.contains(event.target) && event.target !== anchor) close();
  };
  const key = (event) => {
    if (event.key === "Escape") close();
  };
  function close() {
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", key, true);
    card.remove();
    openCard = null;
  }
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", key, true);
  openCard = close;
}

export const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { label: { default: "1", rendered: false } };
  },
  parseHTML() {
    return [{ tag: "sup[data-footnote]", getAttrs: (dom) => ({ label: dom.textContent || "1" }) }];
  },
  renderHTML({ node }) {
    return ["sup", { "data-footnote": "" }, node.attrs.label];
  },
  renderText({ node }) {
    return `[^${node.attrs.label}]`;
  },
  markdownTokenizer: {
    name: "footnoteRef",
    level: "inline",
    start: (src) => src.search(/(?<!\\)\[\^/),
    tokenize: (src) => {
      const hit = footnoteAt(src);
      return hit ? { type: "footnoteRef", raw: hit.raw, label: hit.label } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("footnoteRef", { label: token.label }),
  renderMarkdown: (node) => `[^${node.attrs.label}]`,
  addCommands() {
    return {
      // A new mark with the next free number, and its note at the end of the page.
      insertFootnote:
        () =>
        ({ tr, editor, dispatch }) => {
          const label = nextLabel(labelsOf(tr.doc));
          if (dispatch) {
            // Both in the same change, so one undo takes both away.
            tr.replaceSelectionWith(this.type.create({ label }), false);
            // The note goes after the last block that is not an empty line, so no blank line
            // is left between it and the notes before it.
            let at = tr.doc.content.size;
            for (let index = tr.doc.childCount - 1; index >= 0; index--) {
              const child = tr.doc.child(index);
              if (!(child.type.name === "paragraph" && child.childCount === 0)) break;
              at -= child.nodeSize;
            }
            tr.insert(at, editor.schema.nodes.rawBlock.create({ src: `[^${label}]: ` }));
            // The note's line is where the writing goes next.
            requestAnimationFrame(() => {
              const box = noteBlock(editor.view.dom, label);
              if (!box) return;
              box.scrollIntoView({ block: "center" });
              box.focus();
              box.setSelectionRange(box.value.length, box.value.length);
            });
          }
          return true;
        },
    };
  },
  addNodeView() {
    return ({ node, editor }) => {
      let current = node;
      const dom = document.createElement("sup");
      dom.className = "footnote-ref";
      const draw = () => {
        dom.textContent = current.attrs.label;
        dom.setAttribute("aria-label", strings.footnote.markLabel.replace("{label}", current.attrs.label));
      };
      dom.tabIndex = -1;
      dom.addEventListener("click", (event) => {
        event.preventDefault();
        showNote(dom, current.attrs.label, editor);
      });
      draw();
      return {
        dom,
        update(updated) {
          if (updated.type !== current.type) return false;
          current = updated;
          draw();
          return true;
        },
        selectNode: () => dom.classList.add("selected"),
        deselectNode: () => dom.classList.remove("selected"),
        stopEvent: (event) => event.type === "click",
        ignoreMutation: () => true,
      };
    };
  },
});
