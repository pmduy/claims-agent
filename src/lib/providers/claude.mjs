// Claude provider: the original structured-output calls, unchanged in behaviour.
import { ClaimExtraction, CoverageDecision, toApiSchema } from "../schema.mjs";
import { extractPrompt, coveragePrompt } from "../prompts.mjs";
import { callStructured } from "../llm.mjs";

const EXTRACT_SCHEMA = toApiSchema(ClaimExtraction);
const COVERAGE_SCHEMA = toApiSchema(CoverageDecision);

export const claude = {
  name: "claude",
  extract(claim, policy, { fewShot = true, effort = "low" } = {}) {
    return callStructured({
      prompt: extractPrompt(claim, policy, { fewShot }),
      schema: ClaimExtraction, jsonSchema: EXTRACT_SCHEMA, effort,
      meta: { step: "extract", claim_id: claim.claim_id, few_shot: fewShot },
    });
  },
  coverage(claim, policy, extraction, clauses, ruleCheck, { effort = "medium" } = {}) {
    const findings = [...ruleCheck.violations, ...ruleCheck.derivedFlags];
    return callStructured({
      prompt: coveragePrompt(claim, policy, extraction, clauses, findings),
      schema: CoverageDecision, jsonSchema: COVERAGE_SCHEMA, effort,
      meta: { step: "coverage", claim_id: claim.claim_id },
    });
  },
  clauseSet: null, // checked against the retrieved clauses it was shown
};
