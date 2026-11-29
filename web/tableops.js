// The table bar's new actions (0.8.0): move a row or a column, sort by a column, align a
// column, and show the result of a formula in a cell. The rules (formulas, sorting) are in
// tableformula.js; this file changes the editor.
//
// A table is changed by building its new content and putting it in place in one step, so one
// undo takes the whole change back. The header row always stays the first row: it is never
// moved or sorted.

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { evaluate, isFormula, showValue, sortedOrder } from "./tableformula.js";
import { strings } from "./strings.js";

/** The table the cursor is in: its position, node, and the cursor's row and column. */
export function tableAt(state) {
  const { $from } = state.selection;
  let row = -1;
  let column = -1;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === "tableCell" || node.type.name === "tableHeader") column = $from.index(depth - 1);
    if (node.type.name === "tableRow") row = $from.index(depth - 1);
    if (node.type.name === "table") return { pos: $from.before(depth), node, row, column };
  }
  return null;
}

// The table's cells as plain JSON rows, to move around.
const rowsOf = (table) => table.toJSON().content || [];

// Puts `rows` (JSON) in place of the table and the cursor in the cell at `row`, `column`.
function replaceTable(view, info, rows, attrs, row, column) {
  const { state } = view;
  const json = { ...info.node.toJSON(), attrs: { ...info.node.attrs, ...attrs }, content: rows };
  const table = state.schema.nodeFromJSON(json);
  const tr = state.tr.replaceWith(info.pos, info.pos + info.node.nodeSize, table);
  // The cursor goes into the cell that moved, at the end of its text.
  let target = null;
  table.forEach((rowNode, rowOffset, r) => {
    rowNode.forEach((cell, cellOffset, c) => {
      if (r === row && c === column) target = info.pos + 1 + rowOffset + 1 + cellOffset + cell.nodeSize - 2;
    });
  });
  if (target !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(target, tr.doc.content.size))));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/** Moves the cursor's row up (-1) or down (+1). The header row and the row under it stay put. */
export function moveRow(view, step) {
  const info = tableAt(view.state);
  if (!info || info.row < 1) return false;
  const to = info.row + step;
  const rows = rowsOf(info.node);
  if (to < 1 || to >= rows.length) return false;
  [rows[info.row], rows[to]] = [rows[to], rows[info.row]];
  return replaceTable(view, info, rows, {}, to, info.column);
}

/** Moves the cursor's column left (-1) or right (+1), with its alignment. */
export function moveColumn(view, step) {
  const info = tableAt(view.state);
  if (!info || info.column < 0) return false;
  const to = info.column + step;
  const rows = rowsOf(info.node);
  const width = Math.max(...rows.map((r) => (r.content || []).length));
  if (to < 0 || to >= width) return false;
  for (const r of rows) {
    const cells = r.content || [];
    [cells[info.column], cells[to]] = [cells[to], cells[info.column]];
  }
  const aligns = Array.from({ length: width }, (_, i) => (info.node.attrs.aligns || [])[i] || null);
  [aligns[info.column], aligns[to]] = [aligns[to], aligns[info.column]];
  return replaceTable(view, info, rows, { aligns }, info.row, to);
}

/** The plain text of every data row's cells (no header), as the formulas and sorting see them. */
function textRows(table) {
  const out = [];
  table.forEach((row, _o, index) => {
    if (index === 0) return;
    const cells = [];
    row.forEach((cell) => cells.push(cell.textContent));
    out.push(cells);
  });
  return out;
}

/** Sorts the rows under the header by the cursor's column, A to Z (or Z to A). */
export function sortByColumn(view, descending) {
  const info = tableAt(view.state);
  if (!info || info.column < 0) return false;
  const rows = rowsOf(info.node);
  const order = sortedOrder(textRows(info.node), info.column, descending);
  const sorted = [rows[0], ...order.map((i) => rows[i + 1])];
  const row = info.row < 1 ? info.row : 1 + order.indexOf(info.row - 1);
  return replaceTable(view, info, sorted, {}, row, info.column);
}

/** Aligns the cursor's column: "left", "center", "right", or null for none. */
export function alignColumn(view, align) {
  const info = tableAt(view.state);
  if (!info || info.column < 0) return false;
  const width = info.node.firstChild ? info.node.firstChild.childCount : 0;
  const aligns = Array.from({ length: width }, (_, i) => (info.node.attrs.aligns || [])[i] || null);
  aligns[info.column] = align;
  const tr = view.state.tr.setNodeMarkup(info.pos, undefined, { ...info.node.attrs, aligns });
  view.dispatch(tr);
  view.focus();
  return true;
}

// ---------- what the cells show ----------

const ERRORS = () => strings.table.formulaErrors;

// Each column's alignment, and the result in a formula cell the cursor is not in. The cell
// keeps its formula as text; the result is shown over it (style.css), so nothing is written.
const showKey = new PluginKey("tableShow");

function decorate(state) {
  const decorations = [];
  // Only while the editor has the keyboard is a cell "being edited": a page that was just
  // opened (with the cursor wherever it ends up) shows every result.
  const focused = showKey.getState(state);
  const from = focused ? state.selection.from : -1;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "table") return node.isBlock && node.type.name !== "paragraph";
    const aligns = node.attrs.aligns || [];
    const rows = textRows(node);
    node.forEach((row, rowOffset, r) => {
      row.forEach((cell, cellOffset, c) => {
        const start = pos + 1 + rowOffset + 1 + cellOffset;
        const end = start + cell.nodeSize;
        const attrs = {};
        if (aligns[c]) attrs.class = `align-${aligns[c]}`;
        const text = cell.textContent;
        if (r > 0 && isFormula(text) && !(from > start && from < end)) {
          const result = evaluate(rows, r - 1, c);
          attrs.class = `${attrs.class || ""} formula-cell${result.error ? " formula-error" : ""}`.trim();
          attrs["data-result"] = result.error ? strings.table.formulaErrorMark : showValue(result.value);
          attrs.title = result.error ? ERRORS()[result.error] || ERRORS().formula : `${text}`;
        }
        if (Object.keys(attrs).length) decorations.push(Decoration.node(start, end, attrs));
      });
    });
    return false;
  });
  return decorations.length ? DecorationSet.create(state.doc, decorations) : null;
}

export const TableShow = Extension.create({
  name: "tableShow",
  addProseMirrorPlugins() {
    const flag = (view, focused) => {
      if (showKey.getState(view.state) !== focused) view.dispatch(view.state.tr.setMeta(showKey, focused).setMeta("addToHistory", false));
      return false;
    };
    return [
      new Plugin({
        key: showKey,
        state: {
          init: () => false,
          apply: (tr, focused) => (typeof tr.getMeta(showKey) === "boolean" ? tr.getMeta(showKey) : focused),
        },
        props: {
          decorations: decorate,
          handleDOMEvents: {
            focus: (view) => flag(view, true),
            blur: (view) => flag(view, false),
            // A formula cell shows only its result (its text is hidden), so a click there would
            // find no text to put the cursor in: it goes to the end of the formula instead.
            mousedown: (view, event) => {
              const cell = event.target instanceof Element ? event.target.closest("td.formula-cell") : null;
              if (!cell || !view.editable) return false;
              const inside = view.posAtDOM(cell, 0);
              const $at = view.state.doc.resolve(inside);
              let end = inside;
              for (let depth = $at.depth; depth > 0; depth--) {
                if ($at.node(depth).type.name === "tableCell") {
                  end = $at.end(depth) - 1;
                  break;
                }
              }
              event.preventDefault();
              view.focus();
              view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(end), -1)).setMeta(showKey, true));
              return true;
            },
          },
        },
      }),
    ];
  },
});
