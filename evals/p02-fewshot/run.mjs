// P02 — few-shot vs zero-shot on the locked holdout. Only the {{examples}} block differs between arms.
// Usage: node evals/p02-fewshot/run.mjs [--trials 1]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getClaim, loadPolicy } from "../../src/lib/data.mjs";
import { extract } from "../../src/lib/triage.mjs";
import { loadGold, assertHoldoutLocked, scoreExtraction, needsCredentials, writeReport, mapLimit, pct, SCORED_FIELDS } from "../lib/common.mjs";

needsCredentials();
assertHoldoutLocked();
const here = path.dirname(fileURLToPath(import.meta.url));
const gold = loadGold().filter((g) => g.split === "holdout");
const arms = { zero_shot: false, few_shot: true };
const results = {};

for (const [arm, fewShot] of Object.entries(arms)) {
  results[arm] = await mapLimit(gold, 4, async (g) => {
    const claim = getClaim(g.claim_id);
    const r = await extract(claim, loadPolicy(claim.policy_id), { fewShot, effort: "low" });
    return { claim_id: g.claim_id, ok: r.ok, reason: r.reason, score: r.ok ? scoreExtraction(g.extraction, r.data) : null, pred: r.data };
  });
}

const summarize = (rows) => {
  const valid = rows.filter((r) => r.ok);
  const field = Object.fromEntries(SCORED_FIELDS.map((f) => [f, pct(valid.filter((r) => r.score.fields[f]).length, rows.length)]));
  const flagRows = valid.filter((r) => r.score.flagRecall !== null);
  return {
    schema_valid: pct(valid.length, rows.length),
    all_fields_correct: pct(valid.filter((r) => r.score.allCorrect).length, rows.length),
    flag_recall: pct(flagRows.reduce((s, r) => s + r.score.flagRecall, 0), flagRows.length),
    extra_flags: valid.reduce((s, r) => s + r.score.extraFlags.length, 0),
    ...field,
  };
};
const table = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, summarize(v)]));
const keys = Object.keys(table.zero_shot);
const md = [
  `# P02 few-shot vs zero-shot — holdout n=${gold.length}`,
  "", `| metric | zero_shot | few_shot |`, `|---|---|---|`,
  ...keys.map((k) => `| ${k} | ${table.zero_shot[k]} | ${table.few_shot[k]} |`),
  "", "Failures (few_shot):",
  ...results.few_shot.filter((r) => !r.ok || !r.score.allCorrect).map((r) => `- ${r.claim_id}: ${r.ok ? Object.entries(r.score.fields).filter(([, v]) => !v).map(([k]) => k).join(", ") : r.reason}`),
].join("\n");
writeReport(here, "p02", { table, results }, md);
