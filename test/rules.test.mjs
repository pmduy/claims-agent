import { test } from "node:test";
import assert from "node:assert/strict";
import { getClaim, loadPolicy } from "../src/lib/data.mjs";
import { ClaimExtraction, CoverageDecision, toApiSchema } from "../src/lib/schema.mjs";
import { checkExtraction, computeRoute, missingDocuments, checkCoverage } from "../src/lib/rules.mjs";
import { loadExamples } from "../src/lib/prompts.mjs";
import { loadGold } from "../evals/lib/common.mjs";

const first = (v) => (Array.isArray(v) ? v[0] : v);

// Gold extraction + gold decision → code route must equal gold route, for all 24 claims.
// This checks the routing rules and the dataset against each other, with no model involved.
for (const g of loadGold()) {
  test(`route matches gold: ${g.claim_id}`, () => {
    const claim = getClaim(g.claim_id);
    const policy = loadPolicy(claim.policy_id);
    const ge = g.extraction;
    const extraction = {
      status: ge.status, incident_type: first(ge.incident_type), treatment_setting: first(ge.treatment_setting),
      incident_date: ge.incident_date, incident_location: "unknown", amount_stated: ge.status === "ok",
      amount_claimed_vnd: first(ge.amount_claimed_vnd), police_report: "unknown", injury_reported: "unknown",
      red_flags: ge.red_flags.map((code) => ({ code, quote: "" })), evidence: [], notes: "",
    };
    assert.ok(ClaimExtraction.safeParse(extraction).success);
    const ruleCheck = checkExtraction(extraction, { claim, policy });
    const coverage = { relevant_quotes: [], decision: g.outcome.decision[0], exclusions_triggered: [], open_questions: [], summary: "" };
    const r = computeRoute({ extraction, coverage, ruleCheck, coverageCheck: { violations: [] }, missingDocs: missingDocuments(extraction, claim, policy) });
    assert.equal(r.route, g.outcome.route, r.reasons.join("; "));
  });
}

test("few-shot examples are schema-valid", () => {
  for (const e of loadExamples()) assert.ok(ClaimExtraction.safeParse(e.output).success, e.id);
});

test("schema rejects extra fields (approved_payout)", () => {
  const ex = loadExamples()[0].output;
  assert.equal(ClaimExtraction.safeParse({ ...ex, approved_payout: 1 }).success, false);
});

test("fabricated quote is a violation", () => {
  const claim = getClaim("CLM-001");
  const ex = { ...loadExamples()[0].output, incident_date: "2026-12-10", evidence: [{ field: "amount_claimed_vnd", quote: "báo giá 81.500.000 đồng" }] };
  const { violations } = checkExtraction(ex, { claim, policy: loadPolicy("POL-AUTO-001") });
  assert.ok(violations.some((v) => v.code === "quote_not_in_source"));
});

test("coverage citing an unknown clause is a violation", () => {
  const policy = loadPolicy("POL-AUTO-001");
  const cov = { relevant_quotes: [{ clause_id: "AUTO-9.9", quote: "x" }], decision: "covered", exclusions_triggered: [], open_questions: [], summary: "" };
  assert.ok(CoverageDecision.safeParse(cov).success);
  assert.equal(checkCoverage(cov, policy.clauses).violations[0].code, "unknown_clause");
});

test("API schema has additionalProperties:false and no unsupported keywords", () => {
  const s = JSON.stringify(toApiSchema(ClaimExtraction));
  assert.ok(!/"(minimum|maximum|\$schema|pattern|format)"/.test(s));
  assert.equal(toApiSchema(ClaimExtraction).additionalProperties, false);
});
