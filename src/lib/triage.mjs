// The pipeline: extract → rules → retrieve → decide → check → route → rule guard, behind a swappable
// provider (deepseek by default). If the model fails there is no substitute answer: the claim goes to an
// adjuster with the reason (`failed`). The rule guard can only turn a fast_track into adjuster_review.
import { getClaim, loadPolicy } from "./data.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments } from "./rules.mjs";
import { clausesForClaim } from "./clauses.mjs";
import { getProvider } from "./providers/index.mjs";
import { ruleObjection } from "./rule-guard.mjs";

/** Kept for the Claude-specific evals (P02, P09): extraction through the Claude provider. */
export async function extract(claim, policy, opts = {}) {
  return (await getProvider("claude")).extract(claim, policy, opts);
}

async function safeCall(fn) {
  try {
    return await fn();
  } catch (e) {
    return { ok: false, reason: `exception: ${e.status ?? ""} ${e.message}`.trim() };
  }
}

async function runOnce(provider, claim, policy, effort) {
  const result = { provider: provider.name, steps: {}, usage: [] };
  const ex = await safeCall(() => provider.extract(claim, policy, { effort: effort.extract }));
  result.steps.extract = ex.ok ? "ok" : ex.reason;
  result.usage.push(...(ex.usage ?? []));
  if (!ex.ok) return { ...result, failed: ex.reason };
  const extraction = ex.data;
  const ruleCheck = checkExtraction(extraction, { claim, policy });
  const missingDocs = missingDocuments(extraction, claim, policy);
  Object.assign(result, { extraction, ruleCheck, missingDocs });

  let coverage, coverageCheck;
  if (extraction.status === "ok") {
    const clauses = provider.clauseSet ? provider.clauseSet(policy) : clausesForClaim(policy, extraction, claim.notice_text);
    const cov = await safeCall(() => provider.coverage(claim, policy, extraction, clauses, ruleCheck, { effort: effort.coverage }));
    result.steps.coverage = cov.ok ? "ok" : cov.reason;
    result.usage.push(...(cov.usage ?? []));
    if (!cov.ok) return { ...result, failed: cov.reason };
    coverage = cov.data;
    coverageCheck = checkCoverage(coverage, clauses);
  }
  Object.assign(result, { coverage, coverageCheck });
  const routed = computeRoute({ extraction, coverage, ruleCheck, coverageCheck, missingDocs });
  if (routed.route === "fast_track") {
    const guard = ruleObjection(claim, policy, extraction, ruleCheck, coverage.decision);
    if (guard) return { ...result, guard, route: "adjuster_review", reasons: [`lớp chặn quy tắc: model kết luận ${coverage.decision}, quy tắc ${guard.decision}. ${guard.why}`] };
  }
  return { ...result, ...routed };
}

export async function triageClaim(claimId, { provider: name, providerObj, effort = { extract: "low", coverage: "medium" } } = {}) {
  const claim = getClaim(claimId);
  const policy = loadPolicy(claim.policy_id);
  const provider = providerObj ?? (await getProvider(name));
  const r = { claim_id: claimId, policy_id: policy.policy_id, ...(await runOnce(provider, claim, policy, effort)) };
  if (!r.failed) return r;
  return { ...r, route: "adjuster_review", reasons: [`không gọi được model (${r.failed}): chuyển thẩm định viên, chưa có kết luận tự động`] };
}
