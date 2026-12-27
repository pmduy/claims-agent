import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const run = (file) => spawnSync("node", [file], { encoding: "utf8" });
test("S01 skill spec validation passes", () => assert.equal(run("evals/s01-validate/validate.mjs").status, 0));
test("P03 injection matrix: code controls hold", () => assert.equal(run("evals/p03-injection/run.mjs").status, 0));
test("holdout is locked", async () => {
  const { assertHoldoutLocked } = await import("../evals/lib/common.mjs");
  assert.doesNotThrow(assertHoldoutLocked);
});
test("T01 tool schema lint passes", () => assert.equal(run("evals/t01-tool-design/lint.mjs").status, 0));
test("T01 every error path is actionable", () => assert.equal(run("evals/t01-tool-design/errors.mjs").status, 0));
