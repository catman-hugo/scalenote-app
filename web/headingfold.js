// Toggle headings (0.8.0): any heading can fold what is under it, up to the next heading of the
// same or a higher level, as in Obsidian and Notion.
//
// Folding is only on the screen, like folding a toggle block (togglefold.js): it is never
// written into the page, never undone and never synced. The positions of the folded headings
// are kept here and moved along when the text around them changes.
//
// The arrow sits at the end of the heading. It shows when the pointer is over the heading, and
// always when the heading is folded, so a folded section is never hidden without a sign.

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { icon } from "./icons.js";
import { strings } from "./strings.js";

const key = new PluginKey("headingFold");

/**
 * Where the section under the heading at `index` ends: the index of the first block after it.
 * `levels` has one entry per top-level block: the heading level, or 0 for anything else.
 */
export function sectionEnd(levels, index) {
  const level = levels[index];
  if (!level) return index + 1;
  let end = index + 1;
  while (end < levels.length && !(levels[end] && levels[end] <= level)) end++;
  return end;
}

/** The top-level blocks of `doc` as `{ pos, node, level }`. */
function blocksOf(doc) {
  const out = [];
  doc.forEach((node, pos) => out.push({ pos, node, level: node.type.name === "heading" ? node.attrs.level : 0 }));
  return out;
}

// A heading has something to fold when a block that is not an empty line follows in its section.
function hasSection(blocks, index, end) {
  for (let i = index + 1; i < end; i++) {
    const { node } = blocks[i];
    if (!(node.type.name === "paragraph" && node.childCount === 0)) return true;
  }
  return false;
}

/** Folds or unfolds the heading that starts at `pos`. Not an edit. */
export function flipHeading(view, pos) {
  const folded = (key.getState(view.state) || []).includes(pos);
  const tr = view.state.tr.setMeta(key, { flip: pos }).setMeta("addToHistory", false);
  if (!folded) {
    // The cursor must not stay in text that is about to be hidden: it goes to the heading's end.
    const blocks = blocksOf(view.state.doc);
    const index = blocks.findIndex((b) => b.pos === pos);
    const end = sectionEnd(blocks.map((b) => b.level), index);
    const after = end < blocks.length ? blocks[end].pos : view.state.doc.content.size;
    const { from } = view.state.selection;
    const heading = blocks[index].node;
    if (from > pos + heading.nodeSize && from < after) tr.setSelection(TextSelection.create(tr.doc, pos + heading.nodeSize - 1));
  }
  view.dispatch(tr);
}

function arrowFor(view, pos, folded, hidden) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `heading-fold${folded ? " is-folded" : ""}`;
  button.contentEditable = "false";
  const label = folded ? strings.headingFold.unfold.replace("{n}", String(hidden)) : strings.headingFold.fold;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.setAttribute("aria-expanded", String(!folded));
  button.append(icon(folded ? "chevronRight" : "chevronDown"));
  // mousedown, so the editor does not move the cursor first.
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    flipHeading(view, pos);
  });
  return button;
}

export const HeadingFold = Extension.create({
  name: "headingFold",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: () => [],
          apply(tr, folded, _old, state) {
            const meta = tr.getMeta(key);
            let next = folded;
            if (tr.docChanged) next = next.map((pos) => tr.mapping.map(pos, 1));
            if (meta && Array.isArray(meta.set)) next = meta.set;
            if (meta && typeof meta.flip === "number") next = next.includes(meta.flip) ? next.filter((p) => p !== meta.flip) : [...next, meta.flip];
            if (next === folded) return folded;
            const seen = new Set();
            return next.filter((pos) => {
              if (seen.has(pos) || pos < 0 || pos >= state.doc.content.size) return false;
              seen.add(pos);
              const node = state.doc.nodeAt(pos);
              return Boolean(node && node.type.name === "heading");
            });
          },
        },
        props: {
          decorations(state) {
            const folded = new Set(key.getState(state) || []);
            const blocks = blocksOf(state.doc);
            const levels = blocks.map((b) => b.level);
            const decorations = [];
            let hiddenUntil = -1;
            blocks.forEach((block, index) => {
              if (!block.level) return;
              const end = sectionEnd(levels, index);
              if (!hasSection(blocks, index, end)) return;
              const isFolded = folded.has(block.pos) && index >= hiddenUntil;
              const hidden = end - index - 1;
              // The arrow goes at the end of the heading's text.
              decorations.push(
                Decoration.widget(block.pos + block.node.nodeSize - 1, (view) => arrowFor(view, block.pos, isFolded, hidden), {
                  side: 1,
                  key: `fold-${block.pos}-${isFolded}-${hidden}`,
                  ignoreSelection: true,
                }),
              );
              if (isFolded) {
                decorations.push(Decoration.node(block.pos, block.pos + block.node.nodeSize, { class: "heading-folded" }));
                for (let i = index + 1; i < end; i++) {
                  const b = blocks[i];
                  decorations.push(Decoration.node(b.pos, b.pos + b.node.nodeSize, { class: "folded-away" }));
                }
                hiddenUntil = Math.max(hiddenUntil, end);
              }
            });
            return decorations.length ? DecorationSet.create(state.doc, decorations) : null;
          },
        },
      }),
    ];
  },
});
