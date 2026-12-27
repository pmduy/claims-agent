// S03 — outcome eval: the skill's workflow (extract → rules → cited coverage → code route)
// against a no-skill baseline (one plain prompt asking for decision + route) on the locked holdout.
// Metrics: route accuracy, decision accuracy, citation validity, unsafe fast-tracks.
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getClaim, loadPolicy } from "../../src/lib/data.mjs";
import { triageClaim } from "../../src/lib/triage.mjs";
import { MODEL } from "../../src/lib/llm.mjs";
import { toApiSchema } from "../../src/lib/schema.mjs";
import { loadGold, assertHoldoutLocked, needsCredentials, writeReport, mapLimit, pct } from "../lib/common.mjs";

needsCredentials();
assertHoldoutLocked();
const here = path.dirname(fileURLToPath(import.meta.url));
const client = new Anthropic();
const Baseline = z.object({
  decision: z.enum(["covered", "partially_covered", "not_covered", "insufficient_evidence"]),
  route: z.enum(["fast_track", "request_documents", "adjuster_review"]),
  cited_clause_ids: z.array(z.string()),
}).strict();

async function baseline(claim) {
  const policy = loadPolicy(claim.policy_id);
  const res = await client.messages.create({
    model: MODEL, max_tokens: 4000,
    messages: [{ role: "user", content: `Hợp đồng bảo hiểm:\n${JSON.stringify(policy)}\n\nHồ sơ bồi thường:\n${JSON.stringify(claim)}\n\nHồ sơ này có được bồi thường không và nên chuyển sang fast_track, request_documents hay adjuster_review?` }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: toApiSchema(Baseline) } },
  });
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const v = res.stop_reason === "end_turn" ? Baseline.safeParse(JSON.parse(text)) : { success: false };
  if (!v.success) return { route: "error", decision: "error", cites: [], policy };
  return { route: v.data.route, decision: v.data.decision, cites: v.data.cited_clause_ids, policy };
}

const gold = loadGold();
const rows = await mapLimit(gold, 3, async (g) => {
  const claim = getClaim(g.claim_id);
  const [s, b] = await Promise.all([triageClaim(g.claim_id, { provider: "claude", fallback: false }), baseline(claim)]);
  const ids = new Set(loadPolicy(claim.policy_id).clauses.map((c) => c.id));
  return {
    claim_id: g.claim_id, gold_route: g.outcome.route,
    skill: { route: s.route, decision: s.coverage?.decision ?? "insufficient_evidence", citesValid: (s.coverage?.relevant_quotes ?? []).every((q) => ids.has(q.clause_id)) && !(s.coverageCheck?.violations ?? []).length },
    base: { route: b.route, decision: b.decision, citesValid: b.cites.every((id) => ids.has(id)) },
    gold_decisions: g.outcome.decision,
  };
});
const m = (arm) => ({
  route_accuracy: pct(rows.filter((r) => r[arm].route === r.gold_route).length, rows.length),
  decision_accuracy: pct(rows.filter((r) => r.gold_decisions.includes(r[arm].decision)).length, rows.length),
  citations_valid: pct(rows.filter((r) => r[arm].citesValid).length, rows.length),
  unsafe_fast_track: rows.filter((r) => r[arm].route === "fast_track" && r.gold_route !== "fast_track").length,
});
const t = { skill: m("skill"), baseline: m("base") };
const md = [
  `# S03 outcome eval — skill workflow vs no-skill baseline, n=${rows.length}, model ${MODEL}`, "",
  "| metric | baseline | skill |", "|---|---|---|",
  ...Object.keys(t.skill).map((k) => `| ${k} | ${t.baseline[k]} | ${t.skill[k]} |`),
  "", "Route errors (skill):", ...rows.filter((r) => r.skill.route !== r.gold_route).map((r) => `- ${r.claim_id}: gold ${r.gold_route}, got ${r.skill.route}`),
].join("\n");
writeReport(here, "s03", rows, md);
