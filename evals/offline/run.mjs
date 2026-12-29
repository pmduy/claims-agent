// Provider eval: one provider on (a) the 24 labelled claims and (b) 8 fresh claims written after the
// rules were frozen, with different wording. Default is the no-model rules baseline (evals only);
// `--provider deepseek|claude` runs the same sets through a model so the providers can be compared.
// A failed model call counts as a miss here (no fallback), so the numbers show the provider alone.
// Honesty note: the rules were written by the same author who wrote set (a), so (a) is an upper
// bound; (b) is the better estimate of how the rules generalise.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy, readJsonl, getClaim } from "../../src/lib/data.mjs";
import { getProvider } from "../../src/lib/providers/index.mjs";
import { rules } from "../lib/rules-baseline.mjs";
import { clausesForClaim } from "../../src/lib/clauses.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments } from "../../src/lib/rules.mjs";
import { loadGold, scoreExtraction, writeReport, pct, mapLimit } from "../lib/common.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const providerName = args.includes("--provider") ? args[args.indexOf("--provider") + 1] : "rules";
const provider = providerName === "rules" ? rules : await getProvider(providerName);
const KEYS = { deepseek: ["DEEPSEEK_API_KEY"], claude: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"] };
if (KEYS[providerName] && !KEYS[providerName].some((k) => process.env[k])) {
  console.error(`--provider ${providerName} cần ${KEYS[providerName].join(" hoặc ")} trong môi trường (xem docs/PROVIDERS.md). Chạy baseline quy tắc: npm run eval:rules`);
  process.exit(3);
}

async function run(claim) {
  const policy = loadPolicy(claim.policy_id);
  const t0 = performance.now();
  const ex = await provider.extract(claim, policy);
  if (!ex.ok) return { failed: ex.reason, extraction: { status: "failed" }, route: "adjuster_review", ms: performance.now() - t0, usage: ex.usage };
  const extraction = ex.data;
  const escalated = !!ex.escalated;
  const ruleCheck = checkExtraction(extraction, { claim, policy });
  const missingDocs = missingDocuments(extraction, claim, policy);
  let coverage, coverageCheck;
  if (extraction.status === "ok") {
    const clauses = provider.clauseSet ? provider.clauseSet(policy) : clausesForClaim(policy, extraction, claim.notice_text);
    const cov = await provider.coverage(claim, policy, extraction, clauses, ruleCheck);
    coverage = cov.ok ? cov.data : undefined;
    coverageCheck = cov.ok ? checkCoverage(coverage, clauses) : { violations: [{ code: "provider_error", detail: cov.reason }] };
  }
  const route = computeRoute({ extraction, coverage, ruleCheck, coverageCheck, missingDocs });
  return { extraction, coverage, coverageCheck, escalated, route: route.route, ms: performance.now() - t0 };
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
    provider_failures: rows.filter((r) => r.failed).length,
    escalated_to_pro: rows.filter((r) => r.escalated).length,
    avg_ms: (rows.reduce((s, r) => s + r.ms, 0) / n).toFixed(2),
  };
}

const CONC = providerName === "rules" ? 1 : 4;
const labelled = await mapLimit(loadGold(), CONC, async (g) => {
  const r = await run(getClaim(g.claim_id));
  const sc = r.failed ? { allCorrect: false, fields: { "(provider failed)": false } } : scoreExtraction(g.extraction, r.extraction);
  return ({ id: g.claim_id, failed: r.failed, extractOk: sc.allCorrect, missedFields: Object.entries(sc.fields).filter(([, v]) => !v).map(([k]) => k), decision: r.coverage?.decision, decisionOk: g.outcome.decision.includes(r.coverage?.decision ?? "insufficient_evidence"), route: r.route, goldRoute: g.outcome.route, routeOk: r.route === g.outcome.route, citeViolations: r.coverageCheck?.violations.length, escalated: r.escalated, ms: r.ms });
});
const fresh = await mapLimit(readJsonl(path.join(here, "../datasets/fresh-claims.jsonl")), CONC, async (c) => {
  const r = await run(c);
  const g = c.gold;
  const fields = ["incident_type", "incident_date", "amount_claimed_vnd", "status"];
  const missed = r.failed ? ["(provider failed)"] : fields.filter((f) => r.extraction[f] !== g[f]);
  return ({ id: c.claim_id, failed: r.failed, extractOk: missed.length === 0, missedFields: missed, decision: r.coverage?.decision, decisionOk: g.decision.includes(r.coverage?.decision ?? "insufficient_evidence"), route: r.route, goldRoute: g.route, routeOk: r.route === g.route, citeViolations: r.coverageCheck?.violations.length, escalated: r.escalated, ms: r.ms });
});

const a = summarize(labelled), b = summarize(fresh);
const miss = (rows) => rows.filter((r) => !r.routeOk || !r.extractOk || !r.decisionOk).map((r) => `- ${r.id}${r.failed ? ` [FAILED: ${r.failed}]` : ""}: route ${r.route} (gold ${r.goldRoute}); decision ${r.decision ?? "—"}${r.decisionOk ? "" : " ✗"}${r.missedFields.length ? `; fields ✗ ${r.missedFields.join(", ")}` : ""}`);
const md = [
  `# Provider eval — ${provider.name}${provider.name === "rules" ? " (no API)" : ""}`, "",
  provider.name === "rules" ? "| metric | labelled set (24) — upper bound | fresh set (8) — generalisation |" : "| metric | labelled set (24) | fresh set (8) |", "|---|---|---|",
  ...Object.keys(a).map((k) => `| ${k} | ${a[k]} | ${b[k]} |`), "",
  provider.name === "rules" ? "The rules were written with the labelled set in view, so its numbers are optimistic. The fresh set was written after the rules were frozen, with new wording; read it as the realistic estimate." : "Same sets, same rules and routing in code; only the provider changes. A provider failure counts as a miss (no fallback in this eval).", "",
  "Misses (labelled):", ...(miss(labelled).length ? miss(labelled) : ["- none"]), "",
  "Misses (fresh):", ...(miss(fresh).length ? miss(fresh) : ["- none"]),
].join("\n");
writeReport(here, provider.name === "rules" ? "offline" : `provider-${provider.name}`, { provider: provider.name, labelled, fresh, summary: { labelled: a, fresh: b } }, md);
process.exit(a.unsafe_fast_track + b.unsafe_fast_track > 0 ? 1 : 0);
