// P09 — effort sweep for the extraction route: accuracy vs output tokens vs latency.
// Usage: node evals/p09-effort/run.mjs [low,medium,high]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getClaim, loadPolicy } from "../../src/lib/data.mjs";
import { extract } from "../../src/lib/triage.mjs";
import { loadGold, scoreExtraction, needsCredentials, writeReport, mapLimit, pct } from "../lib/common.mjs";

needsCredentials();
const here = path.dirname(fileURLToPath(import.meta.url));
const levels = (process.argv[2] ?? "low,medium,high").split(",");
const gold = loadGold();
const rows = [];
for (const effort of levels) {
  const res = await mapLimit(gold, 4, async (g) => {
    const claim = getClaim(g.claim_id);
    const r = await extract(claim, loadPolicy(claim.policy_id), { effort });
    return { ok: r.ok, correct: r.ok && scoreExtraction(g.extraction, r.data).allCorrect, out: r.usage?.output_tokens ?? 0, ms: r.ms ?? 0 };
  });
  const n = res.length;
  rows.push({ effort, accuracy: pct(res.filter((r) => r.correct).length, n), avg_output_tokens: Math.round(res.reduce((s, r) => s + r.out, 0) / n), avg_ms: Math.round(res.reduce((s, r) => s + r.ms, 0) / n) });
}
const md = [
  `# P09 effort sweep — extraction route, n=${gold.length}`, "",
  "| effort | all-fields accuracy | avg output tokens | avg latency ms |", "|---|---|---|---|",
  ...rows.map((r) => `| ${r.effort} | ${r.accuracy} | ${r.avg_output_tokens} | ${r.avg_ms} |`),
  "", "Pick the lowest effort whose accuracy is within 1 claim of the best; record the choice in docs/DECISIONS.md.",
].join("\n");
writeReport(here, "p09", rows, md);
