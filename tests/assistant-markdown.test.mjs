import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInline, parseMarkdown } from "../web/ai/markdown.js";

test("the marks models use are read", () => {
  const blocks = parseMarkdown('## Title\nThe page is **"b"**.\n\n- Heading 1\n  - deeper\n- `<img src="x">`\n\n3. three\n4. four\n\n```js\n**not bold**\n```\n| a | b |\n|---|---|\n| 1 | 2 |');
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "paragraph", "list", "list", "pre", "table"]);
  assert.deepEqual(blocks[1].children[1], { type: "strong", children: ['"b"'] });
  assert.deepEqual(blocks[2].items.map((i) => i.depth), [0, 1, 0]);
  assert.deepEqual(blocks[2].items[2].children, [{ type: "code", children: ['<img src="x">'] }]);
  assert.equal(blocks[3].start, 3);
  assert.equal(blocks[4].text, "**not bold**");
  assert.equal(blocks[5].rows.length, 1);
});

test("pictures and links stay words, and names with underscores are left alone", () => {
  assert.deepEqual(parseInline("![x](https://example.local/a.png)"), ["x (https://example.local/a.png)"]);
  assert.deepEqual(parseInline("[here](javascript:alert)"), ["here (javascript:alert)"]);
  assert.deepEqual(parseInline("my_file_name is 2 * 3 * 4"), ["my_file_name is 2 * 3 * 4"]);
});

test("half an answer and very odd text do not get stuck", () => {
  for (const text of ["```\nopen", "**", "- ", "|\n-", "> ", "[", "*".repeat(5000), "a\n".repeat(5000)]) parseMarkdown(text);
});
