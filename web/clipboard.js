// Copying and pasting in the editor (1.0.8):
// - copied to another program, a selection is tidy plain text (copytext.js);
// - pasted text that is markdown becomes blocks, by the same reading rules as a page;
// - typing or pasting with a whole block selected (a picture, a PDF) adds a line below it. The
//   editor itself would replace the block, which happened by clicking beside a picture and typing.

import { Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { NodeSelection, Plugin, TextSelection } from "@tiptap/pm/state";
import { composeNote, loadPiece } from "./compose.js";
import { unitsOf } from "./blockops.js";
import { looksLikeMarkdown, plainTextOf } from "./copytext.js";

const LISTS = new Set(["bulletList", "orderedList", "taskList"]);
const BOXES = new Set(["callout", "toggle", "column"]);

const io = (editor) => ({ parse: (md) => editor.markdown.parse(md), serialize: (json) => editor.markdown.serialize(json) });

/** Blocks `first` to `last` (units, see blockops.js) as markdown; an untouched block as it was written. */
export function markdownOfUnits(editor, first, last) {
  const units = unitsOf(editor.state.doc);
  const content = editor.state.doc.slice(units[first].from, units[last].to).content.toJSON();
  return composeNote({ front: "", lead: "" }, { type: "doc", content }, { ...io(editor), assignId: false }).replace(/\n+$/, "\n");
}

// Which container the cursor is in: "page", "list", "box" or "tight" (a table cell or a quote, which
// hold only text here).
function placeOf($from) {
  let place = "page";
  for (let depth = 1; depth < $from.depth; depth++) {
    const name = $from.node(depth).type.name;
    if (BOXES.has(name)) place = "box";
    else if (LISTS.has(name)) return "list";
    else if (name !== "columns") return "tight";
  }
  return place;
}

/** Pasted markdown as content for the place of the cursor, or null to paste it as plain text. */
export function sliceOfMarkdown(editor, text, $from) {
  const clean = text.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
  if (!looksLikeMarkdown(clean)) return null;
  let doc;
  try {
    doc = editor.schema.nodeFromJSON(loadPiece(clean, io(editor)));
    doc.check();
  } catch {
    return null;
  }
  // A pasted block is new here: its place in the text it came from, and its link id, mean nothing.
  const blocks = [];
  doc.forEach((node) => blocks.push(node.type.create({ ...node.attrs, gap: null, idx: null, ...("blockId" in node.attrs ? { blockId: null } : {}) }, node.content, node.marks)));
  const only = blocks.length === 1 ? blocks[0] : null;
  if (only && only.type.name === "paragraph") return new Slice(Fragment.from(only), 1, 1);
  // A piece the editor cannot show as a block, alone: plain text reads better than a box.
  if (only && only.type.name === "rawBlock") return null;
  const place = placeOf($from);
  if (place === "tight") return null;
  if (place === "list") {
    // Items join the list they are pasted into; other blocks would leave a list markdown cannot hold.
    const list = $from.node($from.depth - 2);
    return only && list && only.type === list.type ? new Slice(Fragment.from(only), 3, 3) : null;
  }
  if (place === "box" && blocks.some((node) => node.type.name === "rawBlock" || node.type.name === "columns")) return null;
  const open = (node) => (node.type.name === "paragraph" ? 1 : 0);
  return new Slice(Fragment.from(blocks), open(blocks[0]), open(blocks[blocks.length - 1]));
}

// A line below the selected block with the cursor in it: the empty one that is there, or a new one.
function leaveSelectedBlock(view) {
  const { selection, doc, schema, tr } = view.state;
  if (!(selection instanceof NodeSelection) || !selection.node.isBlock) return false;
  const after = selection.to;
  const next = doc.resolve(after).nodeAfter;
  if (!next || next.type.name !== "paragraph" || next.content.size > 0) {
    if (!selection.$to.parent.canReplaceWith(selection.$to.index(), selection.$to.index(), schema.nodes.paragraph)) return false;
    tr.insert(after, schema.nodes.paragraph.create());
  }
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  return true;
}

// A code editor puts coloured html beside the text it copies. For a markdown file the text is what counts.
function isMarkdownSource(data) {
  const raw = data && data.getData("vscode-editor-data");
  if (!raw || raw.length > 2000) return false;
  try {
    return JSON.parse(raw).mode === "markdown";
  } catch {
    return false;
  }
}

export const Clipboard = Extension.create({
  name: "clipboardRules",
  // Before the editor's own plain text writer.
  priority: 1000,
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          clipboardTextSerializer: (slice) => plainTextOf(slice.content.toJSON() || [], slice.openStart > 0 && slice.openEnd > 0),
          clipboardTextParser: (text, $context, plain) => (plain ? null : sliceOfMarkdown(editor, text, $context)),
          handlePaste(view, event) {
            leaveSelectedBlock(view);
            if (!isMarkdownSource(event.clipboardData) || view.state.selection.$from.parent.type.spec.code) return false;
            const slice = sliceOfMarkdown(editor, event.clipboardData.getData("text/plain"), view.state.selection.$from);
            if (!slice) return false;
            view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
            return true;
          },
          handleTextInput(view, _from, _to, text) {
            if (!leaveSelectedBlock(view)) return false;
            view.dispatch(view.state.tr.insertText(text));
            return true;
          },
          handleDOMEvents: {
            // An on-screen keyboard and languages typed in steps do not come through handleTextInput.
            compositionstart: (view) => {
              leaveSelectedBlock(view);
              return false;
            },
            keydown: (view, event) => {
              if (event.keyCode === 229) leaveSelectedBlock(view);
              return false;
            },
          },
        },
      }),
    ];
  },
});
