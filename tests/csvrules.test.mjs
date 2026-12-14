import { test } from "node:test";
import assert from "node:assert/strict";
import { csvToMarkdown, detectDelimiter, parseCsv, CSV_LIMITS } from "../web/csvrules.js";

test("a plain csv becomes a markdown table", () => {
  const out = csvToMarkdown("name,age\nalice,30\nbob,25\n");
  assert.equal(out.markdown, "| name | age |\n| --- | --- |\n| alice | 30 |\n| bob | 25 |\n");
  assert.equal(out.rows, 3);
  assert.equal(out.cut, false);
});

test("quoted cells keep commas, quotes and line breaks", () => {
  const { rows } = parseCsv('a,b\n"x, y","say ""hi"""\n"line1\nline2",z\n');
  assert.deepEqual(rows, [["a", "b"], ["x, y", 'say "hi"'], ["line1\nline2", "z"]]);
});

test("a break inside a cell is shown as <br> and a pipe is escaped", () => {
  const out = csvToMarkdown('a,b\n"one\ntwo","p|q"\n');
  assert.match(out.markdown, /\| one<br>two \| p\\\|q \|/);
});

test("semicolons and tabs are recognised, and a comma inside quotes does not count", () => {
  assert.equal(detectDelimiter("a;b;c\n1;2;3"), ";");
  assert.equal(detectDelimiter("a\tb\n1\t2"), "\t");
  assert.equal(detectDelimiter('"a,b";c\n'), ";");
  assert.deepEqual(parseCsv("a;b\n1,5;2\n").rows, [["a", "b"], ["1,5", "2"]]);
});

test("windows line endings, a missing last line break, a byte order mark-free first cell and blank lines", () => {
  assert.deepEqual(parseCsv("a,b\r\n1,2\r\n\r\n3,4").rows, [["a", "b"], ["1", "2"], ["3", "4"]]);
});

test("short rows are padded and empty heading cells get a name", () => {
  const out = csvToMarkdown(",b\n1\n");
  assert.equal(out.markdown, "| Column 1 | b |\n| --- | --- |\n| 1 |  |\n");
});

test("empty input gives nothing", () => {
  assert.equal(csvToMarkdown("").markdown, "");
  assert.equal(csvToMarkdown("\n\n").markdown, "");
});

test("the row, column and cell limits cut the table and say so", () => {
  const limits = { ...CSV_LIMITS, maxRows: 3, maxColumns: 2, maxCell: 4 };
  const out = parseCsv("a,b,c\n1,2,3\nlonglong,x,y\n4,5,6\n7,8,9\n", limits);
  assert.equal(out.cut, true);
  assert.equal(out.rows.length, 3);
  assert.ok(out.rows.every((r) => r.length <= 2));
  assert.equal(out.rows[2][0], "long");
});

test("an unterminated quote does not hang or throw", () => {
  const out = parseCsv('a,b\n"never closed,1\n2,3\n');
  assert.ok(out.rows.length >= 1);
});

test("huge input is handled quickly", () => {
  const big = "a,b\n" + "1,2\n".repeat(200000);
  const start = Date.now();
  const out = parseCsv(big);
  assert.equal(out.rows.length, CSV_LIMITS.maxRows);
  assert.ok(Date.now() - start < 2000);
});
