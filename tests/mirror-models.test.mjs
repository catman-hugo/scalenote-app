import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The script that copies the models runs only after a merge, so it is tried on the real list
// here. Linux only: the workflow runs it there, and Windows has no dependable `python3`.
test("the model copy script can read every entry in the list", { skip: process.platform !== "linux" }, () => {
  const run = spawnSync("python3", ["scripts/mirror-models.py", "--plan"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const catalog = JSON.parse(readFileSync("models/catalog.json", "utf8"));
  for (const model of [...catalog.phoneModels, ...catalog.models]) assert.ok(run.stdout.includes(`${model.id}--`), model.id);
});
