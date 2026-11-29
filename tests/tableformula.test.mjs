// Tests for formulas, sorting and numbers in tables (0.8.0): the real functions from
// web/tableformula.js. The table bar on the page is checked in tests/editor.spec.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { columnIndex, evaluate, isFormula, numberOf, showValue, sortedOrder } from "../web/tableformula.js";

const rows = [
  ["apple", "3", "€ 1,50"],
  ["pear", "5", "2"],
  ["fig", "", "x"],
  ["total", "=SUM(B1:B3)", "=AVERAGE(C1:C3)"],
];

test("a formula is one of five functions over a cell or a range", () => {
  for (const ok of ["=SUM(B1:B3)", "= average( c1 : c2 )", "=COUNT(A1)", "=MIN(AA10:AB12)", "=avg(B1:B2)"]) assert.equal(isFormula(ok), true, ok);
  for (const no of ["SUM(B1:B3)", "=SUM(B1:B3", "=POWER(2)", "=SUM(B1:B3)+1", "=alert(1)", "=SUM(B1;B3)"]) assert.equal(isFormula(no), false, no);
});

test("cell names count columns from A and rows from the first row under the header", () => {
  assert.equal(columnIndex("A"), 0);
  assert.equal(columnIndex("Z"), 25);
  assert.equal(columnIndex("AA"), 26);
  assert.deepEqual(evaluate(rows, 3, 1), { value: 8 });
  assert.deepEqual(evaluate(rows, 3, 2), { value: 1.75 }, "a comma decimal and a currency sign count; text does not");
});

test("every function, an empty range and errors", () => {
  const grid = [["1", "4"], ["2", "x"], ["=MAX(A1:B2)", "=MIN(A1:A2)"], ["=COUNT(A1:B2)", "=SUM(C1)"]];
  assert.deepEqual(evaluate(grid, 2, 0), { value: 4 });
  assert.deepEqual(evaluate(grid, 2, 1), { value: 1 });
  assert.deepEqual(evaluate(grid, 3, 0), { value: 3 }, "COUNT counts numbers only");
  assert.deepEqual(evaluate(grid, 3, 1), { error: "range" }, "a column outside the table");
  assert.deepEqual(evaluate([["x"], ["=AVERAGE(A1)"]], 1, 0), { error: "empty" });
  assert.deepEqual(evaluate([["x"], ["=SUM(A1)"]], 1, 0), { value: 0 });
});

test("a formula may use formulas, but a loop is an error and not a hang", () => {
  assert.deepEqual(evaluate([["2"], ["=SUM(A1)"], ["=SUM(A1:A2)"]], 2, 0), { value: 4 });
  assert.deepEqual(evaluate([["=SUM(A2)"], ["=SUM(A1)"]], 0, 0), { error: "loop" });
  assert.deepEqual(evaluate([["=SUM(A1)"]], 0, 0), { error: "loop" });
});

test("numbers and how a result is shown", () => {
  assert.equal(numberOf(" 12 "), 12);
  assert.equal(numberOf("-0,5"), -0.5);
  assert.equal(numberOf("50%"), 50);
  assert.equal(numberOf("1.000.000"), null, "not a number this reads");
  assert.equal(numberOf("12abc"), null);
  assert.equal(showValue(3), "3");
  assert.equal(showValue(1 / 3), "0.3333");
});

test("sorting by a column: numbers by size, text as people read it, empty cells last", () => {
  const table = [["b", "10"], ["a", "9"], ["", "100"], ["C", ""]];
  assert.deepEqual(sortedOrder(table, 1), [1, 0, 2, 3]);
  assert.deepEqual(sortedOrder(table, 1, true), [2, 0, 1, 3]);
  assert.deepEqual(sortedOrder(table, 0), [1, 0, 3, 2]);
  assert.deepEqual(sortedOrder([["item 10"], ["item 9"]], 0), [1, 0], "numbers inside text in reading order");
});
