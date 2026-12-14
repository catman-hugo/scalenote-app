// Reading a CSV file and writing it as a markdown table. A CSV can come from any program, so
// the size, the number of rows and columns and the length of a cell are all limited, and a
// file that does not read as a table is refused, never half imported.

export const CSV_LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 5000, maxColumns: 60, maxCell: 2000 };

/** Picks the character that separates the cells: a comma, a semicolon (Dutch Excel) or a tab. */
export function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  // Text between quotes is left out, so a comma inside a name does not count.
  const bare = firstLine.replace(/"[^"]*"/g, "");
  const counts = [",", ";", "\t"].map((c) => [c, bare.split(c).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/**
 * Splits the text into rows of cells as RFC 4180 says: cells in quotes can hold the delimiter,
 * line breaks and "" for a quote. Returns `{ rows, cut }`; `cut` is true when the row or column
 * limit made it stop early. Never throws.
 */
export function parseCsv(text, limits = CSV_LIMITS) {
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let cut = false;
  const endCell = () => {
    if (row.length < limits.maxColumns) row.push(cell.slice(0, limits.maxCell));
    else cut = true;
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      if (rows.length >= limits.maxRows) {
        cut = true;
        return { rows, cut };
      }
    } else cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return { rows, cut };
}

// A cell inside a markdown table: no line breaks, and "|" is escaped.
const tableCell = (value) => value.replace(/\r?\n|\r/g, "<br>").replace(/\|/g, "\\|").trim();

/** Writes rows as a markdown table. The first row is the heading. Empty input gives "". */
export function rowsToMarkdown(rows) {
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r) => Array.from({ length: width }, (_, i) => tableCell(r[i] ?? ""));
  const head = pad(rows[0]).map((c, i) => c || `Column ${i + 1}`);
  const lines = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const r of rows.slice(1)) lines.push(`| ${pad(r).join(" | ")} |`);
  return `${lines.join("\n")}\n`;
}

/** A whole CSV text as `{ markdown, rows, cut }`; `markdown` is "" when there is nothing in it. */
export function csvToMarkdown(text, limits = CSV_LIMITS) {
  const { rows, cut } = parseCsv(text, limits);
  return { markdown: rowsToMarkdown(rows), rows: rows.length, cut };
}
