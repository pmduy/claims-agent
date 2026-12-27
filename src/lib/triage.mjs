// The pipeline: extract → rules → retrieve → decide → check → route, behind a swappable provider.
// LLM_PROVIDER=offline (default, no API) | claude. If the chosen provider fails, the claim is re-run
// offline and marked degraded: a degraded claim can never be fast-tracked.
import { getClaim, loadPolicy } from "./data.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments } from "./rules.mjs";
import { clausesForClaim } from "./clauses.mjs";
import { getProvider, offline } from "./providers/index.mjs";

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
  const result = { provider: provider.name, steps: {} };
  const ex = await safeCall(() => provider.extract(claim, policy, { effort: effort.extract }));
  result.steps.extract = ex.ok ? "ok" : ex.reason;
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
    if (!cov.ok) return { ...result, failed: cov.reason };
    coverage = cov.data;
    coverageCheck = checkCoverage(coverage, clauses);
  }
  Object.assign(result, { coverage, coverageCheck });
  return { ...result, ...computeRoute({ extraction, coverage, ruleCheck, coverageCheck, missingDocs }) };
}

export async function triageClaim(claimId, { provider: name, effort = { extract: "low", coverage: "medium" }, fallback = true } = {}) {
  const claim = getClaim(claimId);
  const policy = loadPolicy(claim.policy_id);
  const base = { claim_id: claimId, policy_id: policy.policy_id };

  let provider;
  try {
    provider = await getProvider(name);
  } catch (e) {
    if (!fallback) throw e;
    provider = null;
  }
  let r = provider ? await runOnce(provider, claim, policy, effort) : { provider: name, failed: "provider_unavailable" };
  if (!r.failed) return { ...base, ...r, degraded: false };
  if (!fallback || provider === offline) {
    return { ...base, ...r, ...computeRoute({ ruleCheck: { violations: [{ code: `provider_failed`, detail: r.failed }] } }), degraded: false };
  }

  // Graceful degradation: same claim, offline rules, never fast_track.
  const d = await runOnce(offline, claim, policy, effort);
  const capped = d.route === "fast_track"
    ? { route: "adjuster_review", reasons: ["chế độ dự phòng offline: quy tắc cho fast_track nhưng không xét nhanh khi model chính lỗi"] }
    : { route: d.route, reasons: [...(d.reasons ?? []), "chế độ dự phòng offline"] };
  return { ...base, ...d, ...capped, degraded: { from: r.provider, reason: r.failed } };
}
