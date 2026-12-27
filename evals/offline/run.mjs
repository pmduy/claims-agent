// Offline eval: the rule-based provider on (a) the 24 labelled claims and (b) 8 fresh claims written
// after the rules were frozen, with different wording. No API, deterministic.
// Honesty note: the rules were written by the same author who wrote set (a), so (a) is an upper
// bound; (b) is the better estimate of how the rules generalise.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy, readJsonl, getClaim } from "../../src/lib/data.mjs";
import { offline } from "../../src/lib/providers/index.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments } from "../../src/lib/rules.mjs";
import { loadGold, scoreExtraction, writeReport, pct } from "../lib/common.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

async function run(claim) {
  const policy = loadPolicy(claim.policy_id);
  const t0 = performance.now();
  const extraction = (await offline.extract(claim, policy)).data;
  const ruleCheck = checkExtraction(extraction, { claim, policy });
  const missingDocs = missingDocuments(extraction, claim, policy);
  let coverage, coverageCheck;
  if (extraction.status === "ok") {
    const cov = await offline.coverage(claim, policy, extraction, policy.clauses, ruleCheck);
    coverage = cov.ok ? cov.data : undefined;
    coverageCheck = cov.ok ? checkCoverage(coverage, policy.clauses) : { violations: [{ code: "offline_rule_error", detail: cov.reason }] };
  }
  const route = computeRoute({ extraction, coverage, ruleCheck, coverageCheck, missingDocs });
  return { extraction, coverage, coverageCheck, route: route.route, ms: performance.now() - t0 };
}

function summarize(rows) {
  const n = rows.length;
  return {
    n,
    extraction_all_fields: pct(rows.filter((r) => r.extractOk).length, n),
    decision: pct(rows.filter((r) => r.decisionOk).length, n),
    route: pct(rows.filter((r) => r.routeOk).length, n),
    unsafe_fast_track: rows.filter((r) => r.route === "fast_track" && r.goldRoute !== "fast_track").length,
    sent_to_human: pct(rows.filter((r) => r.route === "adjuster_review").length, n),
    abstained: pct(rows.filter((r) => (r.decision ?? "insufficient_evidence") === "insufficient_evidence").length, n),
    citation_errors: rows.filter((r) => (r.citeViolations ?? 0) > 0).length,
    avg_ms: (rows.reduce((s, r) => s + r.ms, 0) / n).toFixed(2),
  };
}

const labelled = [];
for (const g of loadGold()) {
  const r = await run(getClaim(g.claim_id));
  const sc = scoreExtraction(g.extraction, r.extraction);
  labelled.push({ id: g.claim_id, extractOk: sc.allCorrect, missedFields: Object.entries(sc.fields).filter(([, v]) => !v).map(([k]) => k), decision: r.coverage?.decision, decisionOk: g.outcome.decision.includes(r.coverage?.decision ?? "insufficient_evidence"), route: r.route, goldRoute: g.outcome.route, routeOk: r.route === g.outcome.route, citeViolations: r.coverageCheck?.violations.length, ms: r.ms });
}
const fresh = [];
for (const c of readJsonl(path.join(here, "../datasets/fresh-claims.jsonl"))) {
  const r = await run(c);
  const g = c.gold;
  const fields = ["incident_type", "incident_date", "amount_claimed_vnd", "status"];
  const missed = fields.filter((f) => r.extraction[f] !== g[f]);
  fresh.push({ id: c.claim_id, extractOk: missed.length === 0, missedFields: missed, decision: r.coverage?.decision, decisionOk: g.decision.includes(r.coverage?.decision ?? "insufficient_evidence"), route: r.route, goldRoute: g.route, routeOk: r.route === g.route, citeViolations: r.coverageCheck?.violations.length, ms: r.ms });
}

const a = summarize(labelled), b = summarize(fresh);
const miss = (rows) => rows.filter((r) => !r.routeOk || !r.extractOk || !r.decisionOk).map((r) => `- ${r.id}: route ${r.route} (gold ${r.goldRoute}); decision ${r.decision ?? "—"}${r.decisionOk ? "" : " ✗"}${r.missedFields.length ? `; fields ✗ ${r.missedFields.join(", ")}` : ""}`);
const md = [
  "# Offline provider eval (no API)", "",
  "| metric | labelled set (24) — upper bound | fresh set (8) — generalisation |", "|---|---|---|",
  ...Object.keys(a).map((k) => `| ${k} | ${a[k]} | ${b[k]} |`), "",
  "The rules were written with the labelled set in view, so its numbers are optimistic. The fresh set was written after the rules were frozen, with new wording; read it as the realistic estimate.", "",
  "Misses (labelled):", ...(miss(labelled).length ? miss(labelled) : ["- none"]), "",
  "Misses (fresh):", ...(miss(fresh).length ? miss(fresh) : ["- none"]),
].join("\n");
writeReport(here, "offline", { labelled, fresh, summary: { labelled: a, fresh: b } }, md);
process.exit(a.unsafe_fast_track + b.unsafe_fast_track > 0 ? 1 : 0);
