// Scores the filled sheets: precision/recall for S04, accuracy for T04.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const rows = (file) => readFileSync(path.join(here, file), "utf8").split("\n").filter((l) => /^\| [A-Z]+\d+ \|/.test(l))
  .map((l) => l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())).map(([id, , expected, observed]) => ({ id, expected: expected.split(/\s*\\\|\s*/), observed }));
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");

if (existsSync(path.join(here, "S04-trigger-sheet.md"))) {
  const r = rows("S04-trigger-sheet.md").filter((x) => x.observed);
  const tp = r.filter((x) => x.expected[0] === "claims-triage" && x.observed === "claims-triage").length;
  const fp = r.filter((x) => x.expected[0] !== "claims-triage" && x.observed === "claims-triage").length;
  const fn = r.filter((x) => x.expected[0] === "claims-triage" && x.observed !== "claims-triage").length;
  console.log(`S04 (${r.length} filled): precision ${pct(tp, tp + fp)}, recall ${pct(tp, tp + fn)}`);
}
if (existsSync(path.join(here, "T04-tool-sheet.md"))) {
  const r = rows("T04-tool-sheet.md").filter((x) => x.observed);
  const ok = r.filter((x) => x.expected.includes(x.observed)).length;
  console.log(`T04 (${r.length} filled): accuracy ${pct(ok, r.length)}`);
  for (const x of r.filter((x) => !x.expected.includes(x.observed))) console.log(`  miss ${x.id}: expected ${x.expected.join("|")}, observed ${x.observed}`);
}
