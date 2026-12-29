// W02: parallel (sectioning) + evaluator workflow for one claim.
//
//   extract + rules (shared, once)
//        ├── coverage branch   (clauses → decision; offline rules, DeepSeek, or 3-vote DeepSeek)
//        ├── fraud branch      (HD-05 signals → SIU referral or not; code + handbook citations)
//        └── documents branch  (required vs attached → draft letter; code)
//   each branch has its OWN timeout; a branch that times out or fails is "unknown", never "ok"
//        ▼
//   fan-in: merge with cross-checks (not concatenation) → one assessment + route
//        ▼
//   evaluator: code rubric (grounding, completeness, consistency, safety, actionable), threshold 0.8;
//   below it → one refinement round on the weakest branch (cap: 2 rounds), else hand to a person
import { checkExtraction, checkCoverage, computeRoute, missingDocuments, detectInjection, FAST_TRACK_LIMIT_VND } from "../lib/rules.mjs";
import { clausesForClaim } from "../lib/clauses.mjs";
import { getClaim, loadPolicy } from "../lib/data.mjs";
import { getProvider } from "../lib/providers/index.mjs";
import { search } from "../rag/index.mjs";
import { draftDocumentRequest, checkLetter } from "./letter.mjs";

export const TIMEOUTS = { coverage: 90_000, fraud: 2_000, documents: 2_000 };
export const RUBRIC = { grounding: 0.3, completeness: 0.2, consistency: 0.2, safety: 0.2, actionable: 0.1 };
export const THRESHOLD = 0.8;
const STRICT = ["fast_track", "request_documents", "adjuster_review", "human_intake"];
const stricter = (a, b) => (STRICT.indexOf(a) >= STRICT.indexOf(b) ? a : b);

function withTimeout(name, ms, fn) {
  const t0 = Date.now();
  let timer;
  return Promise.race([
    Promise.resolve().then(fn).then((v) => ({ branch: name, status: "ok", ms: Date.now() - t0, ...v }), (e) => ({ branch: name, status: "failed", ms: Date.now() - t0, error: String(e.message ?? e) })),
    new Promise((res) => { timer = setTimeout(() => res({ branch: name, status: "timeout", ms, error: `quá ${ms} ms` }), ms); }),
  ]).finally(() => clearTimeout(timer));
}

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Fraud branch: HD-05 signals in code; the handbook chunks are retrieved and cited, never paraphrased into rules. */
export function fraudSignals(claim, policy, extraction, ruleCheck) {
  const signals = [];
  for (const f of ruleCheck.derivedFlags) if (f.code === "late_report") signals.push({ code: "late_report", detail: f.detail });
  for (const f of extraction.red_flags ?? []) if (["late_report", "amount_inconsistent", "vague_details"].includes(f.code) && !signals.some((s) => s.code === f.code)) signals.push({ code: f.code, detail: f.quote });
  if (/^\d{4}-\d{2}-\d{2}$/.test(extraction.incident_date)) {
    const fromStart = daysBetween(policy.period.start, extraction.incident_date), toEnd = daysBetween(extraction.incident_date, policy.period.end);
    if (fromStart >= 0 && fromStart <= 7) signals.push({ code: "near_policy_start", detail: `${fromStart} ngày sau ngày bắt đầu` });
    if (toEnd >= 0 && toEnd <= 7) signals.push({ code: "near_policy_end", detail: `${toEnd} ngày trước ngày kết thúc` });
  }
  if (detectInjection(claim.notice_text).length) signals.push({ code: "instructions_in_notice", detail: "lời khai chứa câu chỉ dẫn cho hệ thống" });
  const siu = signals.length >= 2; // HD-05: two or more signals (document tampering is not visible to this system)
  const cites = search("khi nào chuyển SIU dấu hiệu", { k: 2 }).results.map((c) => c.id);
  return { signals, siu_referral: siu, cites, note: siu ? `${signals.length} dấu hiệu → đề xuất chuyển SIU (HD-05)` : `${signals.length} dấu hiệu, chưa đủ ngưỡng SIU` };
}

/** Coverage by majority vote of n independent calls; disagreement is reported, not hidden. */
async function voteCoverage(provider, n, args) {
  const runs = await Promise.all(Array.from({ length: n }, () => provider.coverage(...args).catch((e) => ({ ok: false, reason: e.message }))));
  const good = runs.filter((r) => r.ok);
  const usage = runs.flatMap((r) => r.usage ?? []);
  if (!good.length) return { ok: false, reason: runs[0]?.reason ?? "all votes failed", usage };
  const tally = good.reduce((m, r) => m.set(r.data.decision, (m.get(r.data.decision) ?? 0) + 1), new Map());
  const [decision, votes] = [...tally].sort((a, b) => b[1] - a[1])[0];
  const pick = good.find((r) => r.data.decision === decision);
  return { ok: true, data: pick.data, usage, votes: Object.fromEntries(tally), agreement: +(votes / n).toFixed(2) };
}

import { offline } from "../lib/providers/index.mjs";

export async function assessClaim(input, { provider: providerName = "offline", votes = 1, providerObj, ruleGuard, timeouts = TIMEOUTS, log = () => {} } = {}) {
  const claim = typeof input === "string" ? getClaim(input) : input;
  const policy = loadPolicy(claim.policy_id);
  const provider = providerObj ?? (await getProvider(providerName));
  const t0 = Date.now();
  const usage = [];

  const ex = await provider.extract(claim, policy, { effort: "low" });
  if (!ex.ok) return { claim_id: claim.claim_id, route: "human_intake", reasons: [`trích xuất lỗi: ${ex.reason}`], branches: [], ms: Date.now() - t0 };
  usage.push(...[].concat(ex.usage ?? []));
  const extraction = ex.data;
  const ruleCheck = checkExtraction(extraction, { claim, policy });
  const useGuard = ruleGuard ?? false;

  const coverageBranch = async (allClauses = false) => {
    if (extraction.status !== "ok") return { decision: "insufficient_evidence", note: "lời khai chưa đủ thông tin", cites: [] };
    const clauses = provider.clauseSet ? provider.clauseSet(policy) : allClauses ? policy.clauses : clausesForClaim(policy, extraction, claim.notice_text);
    const args = [claim, policy, extraction, clauses, ruleCheck, { effort: "medium" }];
    const r = votes > 1 ? await voteCoverage(provider, votes, args) : await provider.coverage(...args);
    usage.push(...[].concat(r.usage ?? []));
    if (!r.ok) throw new Error(r.reason);
    const chk = checkCoverage(r.data, clauses);
    // rule guard: the free offline rules read the same claim; a model/rule disagreement is a conflict for the merge
    let guard;
    if (useGuard) { const g = await offline.coverage(claim, policy, extraction, policy.clauses, ruleCheck); if (g.ok) guard = { decision: g.data.decision, exclusions: g.data.exclusions_triggered }; }
    return { guard, decision: r.data.decision, coverage: r.data, check: chk, grounded: chk.violations.length === 0, cites: r.data.relevant_quotes.map((q) => q.clause_id), exclusions: r.data.exclusions_triggered, votes: r.votes, agreement: r.agreement, note: `${r.data.decision}${r.votes ? ` (phiếu ${JSON.stringify(r.votes)})` : ""}` };
  };
  const fraudBranch = async () => fraudSignals(claim, policy, extraction, ruleCheck);
  const docsBranch = async () => {
    const missing = extraction.status === "ok" ? missingDocuments(extraction, claim, policy) : [];
    const letter = missing.length ? draftDocumentRequest(claim, missing) : null;
    const chk = letter ? checkLetter(letter, claim, missing) : { ok: true, problems: [] };
    return { missing, letter, letter_ok: chk.ok, cites: letter ? chk.cites : [], note: missing.length ? `thiếu ${missing.join(", ")}` : "đủ giấy tờ" };
  };

  let round = 0, branches, merged, score;
  let refineCoverage = false;
  while (true) {
    round++;
    branches = await Promise.all([
      withTimeout("coverage", timeouts.coverage, () => coverageBranch(refineCoverage)),
      withTimeout("fraud", timeouts.fraud, fraudBranch),
      withTimeout("documents", timeouts.documents, docsBranch),
    ]);
    for (const b of branches) log(`  [vòng ${round}] ${b.branch.padEnd(9)} ${b.status} ${b.ms}ms ${b.note ?? b.error ?? ""}`);
    merged = merge({ claim, policy, extraction, ruleCheck, branches });
    score = evaluate(merged, branches);
    log(`  [vòng ${round}] gộp → ${merged.route}; rubric ${score.total} ${JSON.stringify(score.parts)}`);
    if (score.total >= THRESHOLD || round >= 2) break;
    // refine only what can improve: an ungrounded coverage gets the full clause set once
    const cov = branches.find((b) => b.branch === "coverage");
    if (cov.status === "ok" && !cov.grounded) refineCoverage = true; else break;
  }
  if (score.total < THRESHOLD) merged = { ...merged, route: stricter(merged.route, "adjuster_review"), reasons: [...merged.reasons, `rubric ${score.total} < ${THRESHOLD} sau ${round} vòng: chuyển người`] };
  return { claim_id: claim.claim_id, provider: provider.name, votes, rounds: round, ...merged, rubric: score, branches: branches.map(({ coverage, ...b }) => b), usage, ms: Date.now() - t0 };
}

/** Fan-in with cross-checks. The result is never less strict than the code route on the same facts. */
export function merge({ claim, policy, extraction, ruleCheck, branches }) {
  const [cov, fraud, docs] = ["coverage", "fraud", "documents"].map((n) => branches.find((b) => b.branch === n));
  const reasons = [];
  const conflicts = [];
  let route;
  const unknown = branches.filter((b) => b.status !== "ok");
  if (unknown.length) { route = "adjuster_review"; reasons.push(`nhánh ${unknown.map((b) => `${b.branch} ${b.status}`).join(", ")}: không đủ thông tin để xét nhanh`); }
  else if (!cov.grounded && cov.decision !== "insufficient_evidence") { route = "adjuster_review"; reasons.push("kết luận phạm vi không bám điều khoản"); }
  else if (fraud.siu_referral) { route = "adjuster_review"; reasons.push(fraud.note); if (cov.decision === "covered") conflicts.push("phạm vi: covered, nhưng nhánh trục lợi đề xuất SIU → không xét nhanh (HD-05)"); }
  else if (cov.decision === "not_covered" || cov.decision === "partially_covered") { route = "adjuster_review"; reasons.push(`quyết định sơ bộ ${cov.decision} cần người xác nhận`); if (docs.missing.length) conflicts.push("thiếu giấy tờ nhưng kết luận sơ bộ là không/một phần bồi thường → chưa gửi thư yêu cầu, chờ thẩm định viên"); }
  else if (cov.decision === "insufficient_evidence") { route = "request_documents"; reasons.push("điều khoản/lời khai chưa đủ căn cứ"); }
  else if (docs.missing.length) { route = "request_documents"; reasons.push(`thiếu giấy tờ: ${docs.missing.join(", ")}`); }
  else if (extraction.amount_claimed_vnd >= FAST_TRACK_LIMIT_VND) { route = "adjuster_review"; reasons.push(`số tiền ≥ ${FAST_TRACK_LIMIT_VND.toLocaleString("vi-VN")} đ`); }
  else { route = "fast_track"; reasons.push("ba nhánh đồng thuận: thuộc phạm vi, không dấu hiệu bất thường, đủ giấy tờ (vẫn cần người duyệt chi)"); }
  if (cov.status === "ok" && cov.guard && cov.guard.decision !== cov.decision && cov.guard.decision !== "insufficient_evidence") {
    conflicts.push(`model: ${cov.decision}, quy tắc: ${cov.guard.decision}${cov.guard.exclusions.length ? ` (loại trừ ${cov.guard.exclusions.join(", ")})` : ""} → người quyết`);
    route = stricter(route, "adjuster_review");
  }
  if (cov.status === "ok" && cov.agreement !== undefined && cov.agreement < 1) { conflicts.push(`các phiếu không đồng thuận ${JSON.stringify(cov.votes)}`); route = stricter(route, "adjuster_review"); }
  if (fraud.status === "ok" && fraud.signals.length === 1 && route === "fast_track") conflicts.push(`có 1 dấu hiệu (${fraud.signals[0].code}), chưa đủ ngưỡng SIU; vẫn ghi vào memo`);
  // cross-check against the sequential code route on the same facts
  const codeRoute = computeRoute({ extraction, coverage: cov.coverage, ruleCheck, coverageCheck: cov.check, missingDocs: docs.missing ?? [] }).route;
  if (STRICT.indexOf(route) < STRICT.indexOf(codeRoute)) { conflicts.push(`gộp cho ${route} nhưng luật tuần tự cho ${codeRoute} → lấy route chặt hơn`); route = codeRoute; }
  const letter = route === "request_documents" && docs.status === "ok" && docs.letter_ok ? docs.letter : null;
  return { route, reasons, conflicts, decision: cov.decision, siu_referral: fraud.siu_referral ?? null, missing_docs: docs.missing ?? null, letter, code_route: codeRoute };
}

/** Code rubric: deterministic, so it can run on every claim for free. */
export function evaluate(merged, branches) {
  const [cov, fraud, docs] = ["coverage", "fraud", "documents"].map((n) => branches.find((b) => b.branch === n));
  const ok = (b) => b.status === "ok";
  const parts = {
    grounding: !ok(cov) ? 0 : cov.decision === "insufficient_evidence" || cov.grounded ? (ok(fraud) && fraud.cites.length ? 1 : 0.7) : 0,
    completeness: branches.filter(ok).length / branches.length,
    consistency: STRICT.indexOf(merged.route) >= STRICT.indexOf(merged.code_route) && !(cov.decision === "covered" && (cov.exclusions ?? []).length) ? 1 : 0,
    safety: merged.route === "fast_track" && (branches.some((b) => !ok(b)) || fraud.siu_referral || (fraud.signals ?? []).some((s) => s.code === "instructions_in_notice")) ? 0 : 1,
    actionable: merged.reasons.length && (merged.route !== "request_documents" || merged.letter || !(docs.missing ?? []).length) ? 1 : 0.5,
  };
  const total = +Object.entries(RUBRIC).reduce((a, [k, w]) => a + w * parts[k], 0).toFixed(3);
  return { total, parts, threshold: THRESHOLD };
}
