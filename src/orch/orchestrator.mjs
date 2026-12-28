// G6 — answer an adjuster's question about one or more claims.
//   route (code) → lookup | single worker | orchestrator-workers
//   orchestrator: lead model plans → code checks/caps plan → bounded fan-out of workers (own context,
//   own brief) → synthesis from worker outputs only → independent evaluator, ≤ maxRounds revisions,
//   ship the best draft → failed subtasks named, budget stop returns best-so-far with a status.
// Read-only: every MCP call goes through the auditor role; nothing here writes.
import path from "node:path";
import { writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { getClaim, loadPolicy, loadClaims } from "../lib/data.mjs";
import { p } from "../lib/paths.mjs";
import { checkExtraction } from "../lib/rules.mjs";
import { createTracer } from "../agent/runtime/trace.mjs";
import { buildBriefs } from "../multi/briefs.mjs";
import { runWorker } from "../multi/workers.mjs";
import { limited } from "../multi/supervisor.mjs";
import { routeRequest } from "./router.mjs";
import { makePlan, checkPlan, fallbackPlan } from "./plan.mjs";
import { synthesize, checkMemo, withGaps, compactReport } from "./synth.mjs";
import { judge, combine, critiqueText, RUBRIC } from "./evaluator.mjs";
import { Budget, CircuitBreaker, resilientChat } from "./resilience.mjs";

export const ORCH_DEFAULTS = {
  maxSubtasks: 6, concurrency: 3, worker: { maxTurns: 5, maxTokens: 25000, maxSeconds: 60 },
  budget: { maxTokens: 180000, maxCostUsd: 0.06, maxSeconds: 240, maxSteps: 70, retryRatio: 0.2 },
  evaluator: { threshold: 0.8, maxRounds: 3, minGain: 0.02 },
  synthReserve: 0.25, // share of the token budget workers may not touch: synthesis + one judge round always fit
  breaker: { failureThreshold: 3, cooldownMs: 15000 },
};

const known = () => new Set(loadClaims().map((c) => c.claim_id));

function derivedFlags(report, claim, policy) {
  const extraction = { status: report.status, incident_type: report.incident_type, treatment_setting: policy.product === "auto" ? "not_applicable" : report.treatment_setting, incident_date: report.incident_date, incident_location: "unknown", amount_stated: report.amount_vnd > 0, amount_claimed_vnd: report.amount_vnd, police_report: "unknown", injury_reported: report.injury_reported, red_flags: report.red_flags, evidence: [], notes: "" };
  try { return checkExtraction(extraction, { claim, policy }).derivedFlags.map((f) => f.code); } catch { return []; }
}

export async function answerRequest({ request, chat, db, cfg, runsDir, onEvent, opts = {}, models = {} }) {
  const O = { ...ORCH_DEFAULTS, ...opts, worker: { ...ORCH_DEFAULTS.worker, ...opts.worker }, budget: { ...ORCH_DEFAULTS.budget, ...opts.budget }, evaluator: { ...ORCH_DEFAULTS.evaluator, ...opts.evaluator }, breaker: { ...ORCH_DEFAULTS.breaker, ...opts.breaker } };
  const M = { lead: models.lead ?? cfg.model.main, worker: models.worker ?? cfg.model.subagent, synth: models.synth ?? cfg.model.main, judge: models.judge ?? cfg.model.main };
  const runId = `orch-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(2).toString("hex")}`;
  const runDir = path.join(runsDir, runId);
  const { emit } = createTracer({ runDir, runId, traceId: randomBytes(8).toString("hex"), echo: onEvent });
  const budget = new Budget({ ...O.budget, maxFanout: O.maxSubtasks, price: cfg.price_usd_per_mtok, now: opts.now });
  const breakers = new Map();
  const breakerFor = (model) => { if (!breakers.has(model)) breakers.set(model, new CircuitBreaker({ name: model, ...O.breaker, now: opts.now })); return breakers.get(model); };
  const rchat = (label, reserveTokens = 0) => resilientChat({ chat, budget, breakers: { get: breakerFor }, emit, label, sleep: opts.sleep, random: opts.random, reserveTokens });
  const workerReserve = Math.round(O.synthReserve * O.budget.maxTokens);
  const finish = (result) => {
    const out = { run_id: runId, request, ...result, verdicts: verdictsOf(result.subtasks ?? []), budget: budget.snapshot(), breakers: [...breakers.values()].map((b) => ({ name: b.name, state: b.state, transitions: b.transitions })) };
    writeFileSync(path.join(runDir, "result.json"), JSON.stringify(out, null, 2));
    emit("exit", { route: out.route, status: out.status, score: out.score ?? null, tokens: out.budget.tokens, cost_usd: out.budget.cost_usd, seconds: out.budget.seconds });
    return out;
  };

  const route = routeRequest(request, { knownIds: known() });
  emit("route", { ...route, limits: O });
  if (route.route === "clarify") return finish({ route: "clarify", status: "needs_input", answer: `Cần mã hồ sơ hợp lệ (dạng CLM-000) để trả lời: ${route.why}.` });

  if (route.route === "lookup") {
    const r = await db.call("get_claim", { claim_id: route.claim_ids[0] });
    emit("tool_call", { name: "get_claim", outcome: r.isError ? "error" : "ok" });
    if (r.isError) return finish({ route: "lookup", status: "failed", answer: r.text });
    const c = JSON.parse(r.text);
    const pol = /policy_id: (\S+)/.exec(c.policy ?? "")?.[1] ?? "?";
    const answer = `${c.claim_id}: trạng thái ${c.state?.status ?? "new"}, hợp đồng ${pol}, nộp lúc ${c.submitted_at ?? "?"}; đính kèm: ${(c.attachments ?? []).join(", ") || "không có"}.`;
    return finish({ route: "lookup", status: "complete", answer, model_calls: 0 });
  }

  // --- worker runner shared by the single route and the orchestrator ---
  const runSub = async (s) => {
    const claim = getClaim(s.claim_id), policy = loadPolicy(claim.policy_id);
    const base = buildBriefs({ claimId: s.claim_id, policyId: claim.policy_id, budget: O.worker }).find((b) => b.worker === s.worker);
    let brief = { ...base, objective: `${base.objective} Câu hỏi cụ thể từ điều phối viên: ${s.question}`.slice(0, 600) };
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (budget.exhausted(workerReserve)) return { ...s, ok: false, reason: `budget: ${budget.exhausted(workerReserve)}`, attempts: attempt - 1 };
      emit("delegate", { subtask: s.id, worker: s.worker, claim_id: s.claim_id, attempt, question: s.question });
      const wr = await runWorker({ brief, chat: rchat(`${s.id}:${s.worker}`, workerReserve), model: M.worker, db, claim, policy, emit: (t, d) => emit(t, { subtask: s.id, ...d }), deadline: Date.now() + O.worker.maxSeconds * 1000 });
      const tokens = wr.usage.prompt + wr.usage.completion;
      emit("worker_done", { subtask: s.id, worker: s.worker, claim_id: s.claim_id, attempt, ok: wr.ok, reason: wr.reason ?? null, turns: wr.turns, tokens, returned_chars: wr.ok ? JSON.stringify(wr.report).length : 0 });
      if (wr.ok) return { ...s, ok: true, report: wr.report, derived_flags: s.worker === "facts" ? derivedFlags(wr.report, claim, policy) : undefined, attempts: attempt, tokens };
      // worker-level retry (owner: orchestrator), once, only when a refined brief can help
      const fixable = /failed_verification|turn_cap|no_report|token_budget/.test(wr.reason ?? "");
      if (!fixable || attempt === 2 || !budget.canRetry()) return { ...s, ok: false, reason: wr.reason, attempts: attempt, tokens };
      budget.retries++;
      brief = { ...brief, retry_note: [wr.reason, ...(wr.problems ?? [])].join(" ").slice(0, 500) };
    }
  };

  if (route.route === "single") {
    const s = { id: "s1", worker: route.aspects[0], claim_id: route.claim_ids[0], question: request };
    const r = await runSub(s);
    if (!r.ok) return finish({ route: "single", status: "failed", answer: `Không trả lời được: ${r.worker} cho ${r.claim_id} thất bại (${r.reason}). Người thẩm định cần xem trực tiếp.`, subtasks: [r] });
    const [k] = policyChecks([s.claim_id], [r]);
    const extra = k.report.checks.length ? ` Kiểm tra bằng code: ${k.report.checks.map((c) => c.detail).join("; ")}.` : "";
    emit("policy_check", { subtask: k.id, claim_id: k.claim_id, checks: k.report.checks.map((c) => c.code) });
    return finish({ route: "single", status: "complete", answer: renderSingle(r) + extra, subtasks: [r, k] });
  }

  // --- orchestrator-workers ---
  let subtasks, planInfo;
  const pl = await makePlan({ chat: rchat("planner"), model: M.lead, request, claimIds: route.claim_ids, maxSubtasks: O.maxSubtasks, emit });
  if (pl.ok) {
    const { kept, dropped } = checkPlan(pl.value, { claimIds: route.claim_ids, maxSubtasks: O.maxSubtasks });
    subtasks = kept.length ? kept : fallbackPlan(route.claim_ids, O.maxSubtasks, route.aspects);
    planInfo = { source: kept.length ? "planner" : "fallback", rationale: pl.value.rationale, proposed: pl.value.subtasks.length, kept: kept.length, dropped };
  } else {
    subtasks = fallbackPlan(route.claim_ids, O.maxSubtasks, route.aspects);
    planInfo = { source: "fallback", reason: pl.reason, proposed: 0, kept: subtasks.length, dropped: [] };
  }
  emit("plan", { ...planInfo, subtasks: subtasks.map(({ id, worker, claim_id, question }) => ({ id, worker, claim_id, question })) });

  const workerDone = await limited(subtasks.map((s) => () => runSub(s)), O.concurrency);
  // code checks per claim (no model): policy period, submission date, limits, waiting period — using the
  // facts worker's date/amount when there is one. A worker that only reads clauses cannot see these.
  const checks = policyChecks(route.claim_ids, workerDone);
  for (const k of checks) emit("policy_check", { subtask: k.id, claim_id: k.claim_id, checks: k.report.checks.map((c) => c.code) });
  const done = [...workerDone, ...checks];
  const failed = done.filter((s) => !s.ok);
  emit("fanout_done", { ok: workerDone.filter((s) => s.ok).length, failed: failed.map((s) => ({ id: s.id, reason: s.reason })) });
  if (!workerDone.some((s) => s.ok)) return finish({ route: "orchestrate", status: "failed", plan: planInfo, subtasks: done.map(slim), answer: "Không phần việc nào thành công; chuyển người thẩm định xem trực tiếp.", escalate: true });

  // --- synthesis + evaluator loop (best, not last) ---
  const rounds = [];
  let best = null, memo = null, critique = null, stop = null;
  for (let round = 1; round <= O.evaluator.maxRounds; round++) {
    if (budget.exhausted()) { stop = `budget: ${budget.exhausted()}`; break; }
    const sy = await synthesize({ chat: rchat(`synth${round}`), model: M.synth, request, subtasks: done, critique, previous: memo, emit });
    if (!sy.ok) { stop = `synth_failed: ${sy.reason}`; break; }
    memo = sy.value;
    const code = checkMemo(memo, done);
    let jd = await judge({ chat: rchat(`judge${round}`), model: M.judge, request, memo, subtasks: done, emit });
    if (!jd.ok && !jd.budget_stop && M.judge !== M.synth) {
      // judge model down (timeout / breaker open): same independent judge prompt on the fallback model, logged
      emit("judge_fallback", { round, from: M.judge, to: M.synth, reason: jd.reason });
      jd = await judge({ chat: rchat(`judge${round}-fallback`), model: M.synth, request, memo, subtasks: done, emit });
    }
    const score = combine(jd.ok ? jd.value : null, code, done);
    critique = critiqueText(jd.ok ? jd.value : null, code);
    rounds.push({ round, score: score.total, parts: score.parts, violations: code.violations, critique, judge_ok: jd.ok, memo });
    emit("evaluation", { round, score: score.total, parts: score.parts, violations: code.violations, critique: critique.slice(0, 600) });
    const gain = best ? score.total - best.score : null;
    if (!best || score.total > best.score) best = { round, score: score.total, memo };
    if (score.total >= O.evaluator.threshold) { stop = "threshold_met"; break; }
    if (gain !== null && gain < O.evaluator.minGain) { stop = "no_improvement"; break; }
    if (round === O.evaluator.maxRounds) stop = "max_rounds";
  }
  if (!best) {
    // best-so-far without a model: code renders what the workers proved, and names what is missing
    const ok = done.filter((s) => s.ok), bad = done.filter((s) => !s.ok);
    const answer = [`[Bản rút gọn do code ghép — chưa qua tổng hợp/chấm: ${stop}]`, ...ok.map((s) => `${s.id} ${s.worker}: ${renderSingle(s)}`), ...bad.map((s) => `${s.id} ${s.worker} ${s.claim_id}: CHƯA KIỂM (${s.reason}) — người thẩm định cần xem trực tiếp.`)].join("\n");
    return finish({ route: "orchestrate", status: /^budget/.test(stop ?? "") ? "budget_exhausted" : "partial", confidence: "unreviewed", plan: planInfo, subtasks: done.map(slim), rounds, stop, answer, escalate: true });
  }
  const shipped = withGaps(best.memo, done);
  const status = budget.exhausted() || /^budget/.test(stop ?? "") ? "budget_exhausted" : failed.length ? "degraded" : "complete";
  return finish({ route: "orchestrate", status, confidence: best.score >= O.evaluator.threshold ? "passed_evaluator" : "below_threshold", score: best.score, best_round: best.round, stop, plan: planInfo, subtasks: done.map(slim), rounds: rounds.map(({ memo: m, ...r }) => r), drafts: rounds.map((r) => r.memo), memo: shipped, rubric: RUBRIC });
}

/** One code-computed "kN" subtask per claim: always ok, cited like a worker, costs nothing. */
export function policyChecks(claimIds, subs) {
  return claimIds.map((cid, i) => {
    const claim = getClaim(cid), policy = loadPolicy(claim.policy_id);
    const facts = subs.find((s) => s.ok && s.worker === "facts" && s.claim_id === cid)?.report;
    const sub = String(claim.submitted_at).slice(0, 10);
    const checks = [];
    if (sub > policy.period.end) checks.push({ code: "submitted_after_policy_end", detail: `nộp ${sub}, hợp đồng hết hạn ${policy.period.end}` });
    if (sub < policy.period.start) checks.push({ code: "submitted_before_policy_start", detail: `nộp ${sub}, hợp đồng bắt đầu ${policy.period.start}` });
    if (facts) {
      const extraction = { status: facts.status, incident_type: facts.incident_type, treatment_setting: policy.product === "auto" ? "not_applicable" : facts.treatment_setting ?? "unknown", incident_date: facts.incident_date, incident_location: "unknown", amount_stated: facts.amount_vnd > 0, amount_claimed_vnd: facts.amount_vnd, police_report: "unknown", injury_reported: facts.injury_reported, red_flags: [], evidence: [], notes: "" };
      try {
        const r = checkExtraction(extraction, { claim, policy });
        for (const v of r.violations) if (["date_outside_policy", "date_after_submission", "waiting_period", "amount_exceeds_limit"].includes(v.code)) checks.push({ code: v.code, detail: String(v.detail) });
      } catch {}
    }
    const coverage = subs.find((s) => s.ok && s.worker === "coverage" && s.claim_id === cid)?.report;
    const estimate = estimatePayout({ policy, facts, coverage, checks });
    return { id: `k${i + 1}`, worker: "policy_check", claim_id: cid, question: "Kiểm tra bằng code: hiệu lực hợp đồng, ngày nộp, thời gian chờ, giới hạn", ok: true, attempts: 0, tokens: 0,
      report: { policy_id: policy.policy_id, period: `${policy.period.start} → ${policy.period.end}`, submitted_at: sub, incident_date_used: facts?.incident_date ?? "chưa có (không có worker facts)", sum_insured_vnd: policy.sum_insured_vnd, deductible_vnd: policy.deductible_vnd ?? 0, checks, ...(estimate ? { estimate } : {}) } };
  });
}

const DECISION_VI = { covered: "Được bồi thường", partially_covered: "Được bồi thường một phần", not_covered: "Không được bồi thường", insufficient_evidence: "Chưa đủ căn cứ để kết luận" };

/**
 * Code-computed payout estimate (before the adjuster's assessment): claimed amount capped at the sum
 * insured, minus the deductible (auto; a glass-only loss has none). Only when the inputs are known.
 */
export function estimatePayout({ policy, facts, coverage, checks }) {
  if (!coverage) return null;
  const claimed = facts?.amount_vnd > 0 ? facts.amount_vnd : null;
  const blocking = checks.filter((c) => ["date_outside_policy", "submitted_after_policy_end", "submitted_before_policy_start", "waiting_period"].includes(c.code));
  const base = { decision: coverage.decision, claimed_vnd: claimed };
  if (coverage.decision === "not_covered") return { ...base, payout_vnd: 0, basis: "không thuộc phạm vi bảo hiểm" };
  if (blocking.length) return { ...base, payout_vnd: 0, basis: `kiểm tra hợp đồng: ${blocking.map((c) => c.detail).join("; ")}` };
  if (coverage.decision !== "covered") return { ...base, payout_vnd: null, basis: coverage.decision === "partially_covered" ? "chỉ được một phần — thẩm định viên xác định phần được chi" : "chưa đủ căn cứ" };
  if (!facts) return { ...base, payout_vnd: null, basis: "chưa xét số tiền (hỏi \"được bao nhiêu\" để app tính)" };
  if (!claimed) return { ...base, payout_vnd: null, basis: "lời khai chưa nêu số tiền" };
  const capped = Math.min(claimed, policy.sum_insured_vnd);
  const deductible = policy.product === "auto" && facts.incident_type !== "glass" ? policy.deductible_vnd ?? 0 : 0;
  const payout = Math.max(0, capped - deductible);
  const parts = [`${claimed.toLocaleString("vi-VN")} đ yêu cầu`];
  if (capped < claimed) parts.push(`giới hạn ${policy.sum_insured_vnd.toLocaleString("vi-VN")} đ`);
  if (deductible) parts.push(`trừ khấu trừ ${deductible.toLocaleString("vi-VN")} đ`);
  if (policy.product === "health") parts.push("chưa tính giới hạn tiền giường/ngày");
  return { ...base, payout_vnd: payout, deductible_vnd: deductible, basis: parts.join(", ") };
}

/** One plain answer per claim for the UI: decision + estimate + what still blocks it. */
function verdictsOf(subtasks) {
  return subtasks.filter((s) => s.worker === "policy_check").map((k) => {
    const e = k.report.estimate;
    const docs = subtasks.find((s) => s.ok && s.worker === "documents" && s.claim_id === k.claim_id)?.report;
    const decision = e && k.report.checks.some((c) => ["date_outside_policy", "submitted_after_policy_end", "waiting_period"].includes(c.code)) ? "not_covered" : e?.decision;
    const needDocs = docs?.missing?.length && ["covered", "partially_covered"].includes(decision);
    return { claim_id: k.claim_id, decision: decision ?? null, decision_vi: DECISION_VI[decision] ? DECISION_VI[decision] + (needDocs ? " (sau khi bổ sung đủ giấy tờ)" : "") : null, claimed_vnd: e?.claimed_vnd ?? null, payout_vnd: e?.payout_vnd ?? null, basis: e?.basis ?? null,
      issues: [...k.report.checks.map((c) => c.detail), ...(docs?.missing?.length ? [`thiếu giấy tờ: ${docs.missing.join(", ")}`] : [])] };
  });
}

const slim = (s) => ({ id: s.id, worker: s.worker, claim_id: s.claim_id, question: s.question, ok: s.ok, reason: s.reason ?? null, attempts: s.attempts, tokens: s.tokens, report: s.ok ? compactReport(s) : null });

function renderSingle(s) {
  const r = s.report;
  if (s.worker === "policy_check") return `${s.claim_id}: hợp đồng ${r.policy_id} hiệu lực ${r.period}, nộp ${r.submitted_at}; ${r.checks.length ? r.checks.map((c) => c.detail).join("; ") : "không có vấn đề về hiệu lực/thời hạn"}.`;
  if (s.worker === "coverage") return `${s.claim_id}: ${DECISION_VI[r.decision] ?? r.decision}. Căn cứ: ${r.findings.map((f) => `${f.clause_id} (${f.relevance}): «${f.quote}»`).join(" ")}`;
  if (s.worker === "facts") return `${s.claim_id}: ${r.incident_type}, ngày ${r.incident_date}, ${r.amount_vnd ? r.amount_vnd.toLocaleString("vi-VN") + " đồng" : "chưa nêu số tiền"}. Cờ đỏ: ${[...r.red_flags.map((f) => `${f.code} («${f.quote}»)`), ...(s.derived_flags ?? []).map((c) => `${c} (code tính)`)].join(", ") || "không có"}.`;
  return `${s.claim_id}: cần ${r.required.join(", ")}; ${r.missing.length ? `còn thiếu ${r.missing.join(", ")}` : "đã đủ giấy tờ"}.`;
}
