// No-model baseline for evals and tests only (the app cannot select it): the rule guard's reading of a
// claim behind the provider interface, so model runs have something deterministic to be compared with.
import { extractByRules, coverageByRules } from "../../src/lib/rule-guard.mjs";

export const rules = {
  name: "rules",
  async extract(claim, policy) { return { ok: true, data: extractByRules(claim, policy) }; },
  async coverage(claim, policy, extraction, _clauses, ruleCheck) {
    try { return { ok: true, data: coverageByRules(claim, policy, extraction, ruleCheck) }; }
    catch (e) { return { ok: false, reason: `rule_error: ${e.message}` }; }
  },
  clauseSet: (policy) => policy.clauses, // rules cite any clause of the policy, so check against all
};
