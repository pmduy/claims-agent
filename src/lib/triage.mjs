// The week-1 pipeline: a fixed chain (extract → rules → retrieve → decide → check → route).
// Week 2 turns the extractor/coverage/fraud steps into tools and subagents behind the same contracts.
import { getClaim, loadPolicy } from "./data.mjs";
import { ClaimExtraction, CoverageDecision, toApiSchema } from "./schema.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments } from "./rules.mjs";
import { clausesForClaim } from "./clauses.mjs";
import { extractPrompt, coveragePrompt } from "./prompts.mjs";
import { callStructured } from "./llm.mjs";

const EXTRACT_SCHEMA = toApiSchema(ClaimExtraction);
const COVERAGE_SCHEMA = toApiSchema(CoverageDecision);

export async function extract(claim, policy, { fewShot = true, effort = "low" } = {}) {
  return callStructured({
    prompt: extractPrompt(claim, policy, { fewShot }),
    schema: ClaimExtraction, jsonSchema: EXTRACT_SCHEMA, effort,
    meta: { step: "extract", claim_id: claim.claim_id, few_shot: fewShot },
  });
}

export async function triageClaim(claimId, { effort = { extract: "low", coverage: "medium" } } = {}) {
  const claim = getClaim(claimId);
  const policy = loadPolicy(claim.policy_id);
  const result = { claim_id: claimId, policy_id: policy.policy_id, steps: {} };

  const ex = await extract(claim, policy, { effort: effort.extract });
  result.steps.extract = ex.ok ? "ok" : ex.reason;
  if (!ex.ok) return { ...result, ...computeRoute({ ruleCheck: { violations: [{ code: `extract_${ex.reason}` }] } }) };
  const extraction = ex.data;
  const ruleCheck = checkExtraction(extraction, { claim, policy });
  const missingDocs = missingDocuments(extraction, claim, policy);
  Object.assign(result, { extraction, ruleCheck, missingDocs });

  let coverage, coverageCheck;
  if (extraction.status === "ok") {
    const clauses = clausesForClaim(policy, extraction, claim.notice_text);
    const findings = [...ruleCheck.violations, ...ruleCheck.derivedFlags];
    const cov = await callStructured({
      prompt: coveragePrompt(claim, policy, extraction, clauses, findings),
      schema: CoverageDecision, jsonSchema: COVERAGE_SCHEMA, effort: effort.coverage,
      meta: { step: "coverage", claim_id: claimId },
    });
    result.steps.coverage = cov.ok ? "ok" : cov.reason;
    if (cov.ok) {
      coverage = cov.data;
      coverageCheck = checkCoverage(coverage, clauses);
      result.retrieved = clauses.map((c) => c.id);
    } else {
      coverageCheck = { violations: [{ code: `coverage_${cov.reason}`, detail: "" }] };
    }
  }
  Object.assign(result, { coverage, coverageCheck });
  return { ...result, ...computeRoute({ extraction, coverage, ruleCheck, coverageCheck, missingDocs }) };
}
