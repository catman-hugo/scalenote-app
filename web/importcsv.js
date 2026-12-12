// CSV importer: every file becomes one page holding a table. See importrules.js for what a plan is.

import { CSV_LIMITS, csvToMarkdown } from "./csvrules.js";
import { addPage, createNamer, emptyPlan } from "./importrules.js";
import { textOf } from "./ziprules.js";

const stem = (name) => String(name).replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");

/** `files` is `[{ name, bytes }]` (bytes a Uint8Array). */
export function planCsv(files) {
  const plan = emptyPlan("csv");
  const name = createNamer();
  for (const file of files) {
    if (file.bytes.length > CSV_LIMITS.maxBytes) {
      plan.skipped.push({ name: file.name, reason: "file_too_large" });
      continue;
    }
    const { markdown, cut } = csvToMarkdown(textOf(file.bytes));
    if (!markdown) {
      plan.skipped.push({ name: file.name, reason: "empty" });
      continue;
    }
    const title = name("", stem(file.name));
    if (!addPage(plan, { title, markdown: `# ${title}\n\n${markdown}` })) break;
    if (cut) plan.skipped.push({ name: file.name, reason: "rows_cut" });
  }
  return plan;
}
