// Formulas in table cells (0.8.0): a cell that reads `=SUM(B1:B3)` shows the sum. The formula
// is what is saved, so the file stays a plain markdown table that Obsidian shows as text.
//
// Cells are named as in a spreadsheet: columns A, B, C… from the left, rows 1, 2, 3… counting
// the rows under the header (the header row has no number). `B2` is one cell, `B1:B3` a range.
// Only these functions exist: SUM, AVERAGE, MIN, MAX and COUNT. A cell counts as a number when
// its text is one (a comma may be the decimal sign, spaces and a currency sign or % are allowed
// around it). Anything else shows an error mark instead of a result; nothing is ever run as code.

const FORMULA = /^=\s*(SUM|AVERAGE|AVG|MIN|MAX|COUNT)\s*\(\s*([A-Z]{1,2}\d{1,4})\s*(?::\s*([A-Z]{1,2}\d{1,4})\s*)?\)\s*$/i;
const CELL = /^([A-Z]{1,2})(\d{1,4})$/i;

/** True when a cell's text is a formula this file can work out. */
export function isFormula(text) {
  return FORMULA.test(String(text).trim());
}

/** Column letters to an index: A is 0, Z is 25, AA is 26. */
export function columnIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** The number in a cell's text, or null when it is not a number. */
export function numberOf(text) {
  const plain = String(text).trim().replace(/^[€$£¥]\s*|\s*[€$£¥%]$/g, "").replace(/\s/g, "");
  if (!/^-?(\d+([.,]\d+)?|[.,]\d+)$/.test(plain)) return null;
  const value = Number(plain.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

function cellAt(name) {
  const match = CELL.exec(name);
  return match ? { column: columnIndex(match[1]), row: Number(match[2]) - 1 } : null;
}

/**
 * Works out the formula in a cell. `rows` are the data rows (no header), each a list of cell
 * texts. Returns `{ value }` or `{ error }`. A formula may use cells that hold formulas
 * themselves; a loop (a cell that ends up using itself) is an error, not a hang.
 */
export function evaluate(rows, row, column, seen = new Set()) {
  const text = String((rows[row] || [])[column] ?? "").trim();
  const match = FORMULA.exec(text);
  if (!match) return { error: "formula" };
  const self = `${row}:${column}`;
  if (seen.has(self)) return { error: "loop" };
  const from = cellAt(match[2]);
  const to = match[3] ? cellAt(match[3]) : from;
  if (!from || !to) return { error: "range" };
  const top = Math.min(from.row, to.row);
  const bottom = Math.max(from.row, to.row);
  const left = Math.min(from.column, to.column);
  const right = Math.max(from.column, to.column);
  if (bottom >= rows.length || right >= Math.max(0, ...rows.map((r) => r.length))) return { error: "range" };
  const inner = new Set(seen).add(self);
  const numbers = [];
  for (let r = top; r <= bottom; r++) {
    for (let c = left; c <= right; c++) {
      const cell = String((rows[r] || [])[c] ?? "");
      if (isFormula(cell)) {
        const result = evaluate(rows, r, c, inner);
        if (result.error) return result;
        numbers.push(result.value);
      } else {
        const value = numberOf(cell);
        if (value !== null) numbers.push(value);
      }
    }
  }
  const name = match[1].toUpperCase();
  if (name === "COUNT") return { value: numbers.length };
  if (numbers.length === 0) return name === "SUM" ? { value: 0 } : { error: "empty" };
  if (name === "SUM") return { value: numbers.reduce((a, b) => a + b, 0) };
  if (name === "AVERAGE" || name === "AVG") return { value: numbers.reduce((a, b) => a + b, 0) / numbers.length };
  if (name === "MIN") return { value: Math.min(...numbers) };
  return { value: Math.max(...numbers) };
}

/** A result as shown in the cell: whole numbers as they are, others with at most 4 decimals. */
export function showValue(value) {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10000) / 10000);
}

// ---------- sorting and moving ----------

/**
 * The order of the data rows when sorted by `column`: numbers by size when every filled cell is
 * a number, otherwise by text, as people read it. Empty cells go last. Returns row indices.
 */
export function sortedOrder(rows, column, descending = false) {
  const texts = rows.map((r) => String(r[column] ?? "").trim());
  const numeric = texts.every((t) => t === "" || numberOf(t) !== null);
  const order = rows.map((_, i) => i);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  order.sort((a, b) => {
    const x = texts[a];
    const y = texts[b];
    if (x === "" || y === "") return x === y ? a - b : x === "" ? 1 : -1;
    const by = numeric ? numberOf(x) - numberOf(y) : collator.compare(x, y);
    return (descending ? -by : by) || a - b;
  });
  return order;
}
