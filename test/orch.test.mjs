// G6 orchestrator without network: scripted model turns drive the real router, planner checks,
// workers (real verification against the real claims-db in memory), synthesis checks, evaluator
// loop, retries, circuit breaker and budgets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { connectClaimsDb } from "../src/agent/mcp-bridge.mjs";
import { loadConfig } from "../src/agent/runtime/config.mjs";
import { routeRequest } from "../src/orch/router.mjs";
import { checkPlan, fallbackPlan } from "../src/orch/plan.mjs";
import { checkMemo, withGaps } from "../src/orch/synth.mjs";
import { classifyError, backoffMs, CircuitBreaker, Budget, resilientChat, faultyChat } from "../src/orch/resilience.mjs";
import { answerRequest } from "../src/orch/orchestrator.mjs";

const tmp = () => mkdtempSync(path.join(tmpdir(), "orch-"));
let n = 0;
const call = (name, args) => ({ id: `o${++n}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
const tools = (...cs) => ({ ok: true, message: { content: "", tool_calls: cs }, finish: "tool_calls", usage: { prompt_tokens: 800, completion_tokens: 80, prompt_cache_hit_tokens: 400 } });
const COV = { incident_type: "collision", decision: "covered", findings: [{ clause_id: "AUTO-1.1", quote: "đâm, va, lật, đổ", relevance: "covers" }], open_questions: [], summary: "Va chạm thuộc phạm vi." };
const FACTS = { status: "ok", incident_type: "collision", treatment_setting: "not_applicable", injury_reported: "no", incident_date: "2026-12-10", date_quote: "Chiều 10/12/2026", amount_vnd: 18500000, amount_quote: "18.500.000 đồng", red_flags: [], summary: "Va chạm đuôi xe." };
const DOCS = { incident_type: "collision", treatment_setting: "not_applicable", injury_reported: "no", required: ["claim_form", "photos", "driver_license", "vehicle_registration", "repair_quote"], missing: [], summary: "Đủ." };
const goodMemo = { summary: "CLM-001 thuộc phạm vi, đủ giấy tờ, không có cờ đỏ.", points: [{ text: "Va chạm thuộc phạm vi theo AUTO-1.1.", sources: ["s1"] }, { text: "Số tiền yêu cầu 18.500.000 đồng, ngày 10/12/2026.", sources: ["s2"] }], next_step: "Thẩm định viên xem báo giá và duyệt.", gaps: [] };
const badMemo = { ...goodMemo, points: [{ text: "Số tiền yêu cầu 25.000.000 đồng theo AUTO-9.9.", sources: ["s2"] }] };
const scores = (c, k, a) => ({ completeness: { score: c, critique: c < 1 ? "thiếu giấy tờ" : "" }, consistency: { score: k, critique: "" }, actionable: { score: a, critique: "" } });

/** Recognise each call by its tool list; `script` maps a role to a list of replies (or a fn). */
function scripted(script) {
  const used = {};
  const fn = async ({ tools: ts, messages }) => {
    const names = (ts ?? []).map((t) => t.function.name);
    const role = names.includes("submit_plan") ? "plan" : names.includes("submit_memo") ? "synth" : names.includes("submit_scores") ? "judge" : names.find((x) => x.startsWith("report_"))?.slice(7);
    fn.calls.push(role);
    const i = (used[role] = (used[role] ?? -1) + 1);
    const list = script[role];
    const step = typeof list === "function" ? list(i, messages) : list[Math.min(i, list.length - 1)];
    return typeof step === "function" ? step(messages) : step;
  };
  fn.calls = [];
  return fn;
}
const workerTurns = {
  coverage: (i) => (i % 2 === 0 ? tools(call("get_claim", { claim_id: "CLM-001" })) : tools(call("report_coverage", COV))),
  facts: (i) => (i % 2 === 0 ? tools(call("get_claim", { claim_id: "CLM-001" })) : tools(call("report_facts", FACTS))),
  documents: (i) => (i % 2 === 0 ? tools(call("check_documents", { claim_id: "CLM-001", incident_type: "collision", treatment_setting: "not_applicable", injury_reported: "no" })) : tools(call("report_documents", DOCS))),
};
const PLAN = { rationale: "Cần phạm vi, dữ kiện, giấy tờ.", subtasks: [
  { id: "s1", worker: "coverage", claim_id: "CLM-001", question: "Có thuộc phạm vi không?" },
  { id: "s2", worker: "facts", claim_id: "CLM-001", question: "Ngày, số tiền, cờ đỏ?" },
  { id: "s3", worker: "documents", claim_id: "CLM-001", question: "Thiếu giấy tờ gì?" },
  { id: "s4", worker: "facts", claim_id: "CLM-001", question: "trùng" },
  { id: "s5", worker: "coverage", claim_id: "CLM-099", question: "hồ sơ lạ" },
] };
async function setup() {
  process.env.CLAIMS_STATE_DIR = tmp();
  const db = await connectClaimsDb({ transport: "memory", role: "auditor" });
  return { db, runsDir: tmp(), cfg: loadConfig(), opts: { sleep: async () => {} } };
}
const Q = "Tóm tắt CLM-001 cho thẩm định viên: phạm vi, dữ kiện và giấy tờ.";

test("router: simple routing first — clarify / lookup / single / orchestrate", () => {
  const known = new Set(["CLM-001", "CLM-006", "CLM-007"]);
  assert.equal(routeRequest("Hồ sơ này sao rồi?", { knownIds: known }).route, "clarify");
  assert.equal(routeRequest("CLM-999 trạng thái?", { knownIds: known }).route, "clarify");
  assert.equal(routeRequest("CLM-006 đang ở trạng thái nào?", { knownIds: known }).route, "lookup");
  assert.deepEqual(routeRequest("CLM-006 còn thiếu giấy tờ gì?", { knownIds: known }), { route: "single", claim_ids: ["CLM-006"], aspects: ["documents"], unknown: [], why: "một hồ sơ, một khía cạnh (documents): một worker là đủ" });
  assert.equal(routeRequest("So sánh CLM-006 và CLM-007", { knownIds: known }).route, "orchestrate");
  assert.equal(routeRequest("CLM-006 có được bồi thường không và còn thiếu giấy tờ gì?", { knownIds: known }).route, "orchestrate");
});

test("plan: code drops unknown claims and duplicates, enforces the hard cap; fallback plan is capped", () => {
  const { kept, dropped } = checkPlan(PLAN, { claimIds: ["CLM-001"], maxSubtasks: 2 });
  assert.deepEqual(kept.map((s) => s.worker), ["coverage", "facts"]);
  assert.deepEqual(dropped.map((d) => d.why.split(" ")[0]), ["vượt", "trùng", "hồ"]);
  assert.equal(fallbackPlan(["CLM-001", "CLM-006", "CLM-007"], 6).length, 6);
});

test("resilience: error taxonomy, backoff with jitter + retry-after, breaker states, budget", () => {
  assert.equal(classifyError("http_429"), "transient"); assert.equal(classifyError("http_503"), "transient"); assert.equal(classifyError("timeout"), "transient");
  assert.equal(classifyError("http_400"), "permanent"); assert.equal(classifyError("http_401"), "permanent"); assert.equal(classifyError("http_404"), "permanent");
  assert.equal(backoffMs(3, { random: () => 1 }), 2000);
  assert.equal(backoffMs(10, { random: () => 1 }), 8000, "capped");
  assert.equal(backoffMs(1, { random: () => 0, retryAfterMs: 3000 }), 3000, "retry-after wins");
  let t = 0; const b = new CircuitBreaker({ name: "m", failureThreshold: 2, cooldownMs: 100, now: () => t });
  b.failure(); assert.equal(b.state, "closed"); b.failure(); assert.equal(b.state, "open"); assert.equal(b.canPass(), false);
  t = 150; assert.equal(b.canPass(), true); assert.equal(b.state, "half_open"); b.failure(); assert.equal(b.state, "open");
  t = 300; b.canPass(); b.success(); assert.equal(b.state, "closed");
  const bu = new Budget({ maxTokens: 1000, price: { input: 1, cache_hit: 0, output: 1 } });
  bu.charge({ prompt_tokens: 900, completion_tokens: 200 }); assert.equal(bu.exhausted(), "token_budget");
});

test("resilientChat: transient retried with backoff, permanent not retried, breaker opens", async () => {
  const waits = [];
  const base = async () => ({ ok: true, message: { content: "x" }, usage: { prompt_tokens: 10, completion_tokens: 1 } });
  const budget = new Budget({});
  const events = [];
  const fc = faultyChat(base, [{ fault: "http_429", times: 1, retryAfterMs: 1200 }]);
  const r = await resilientChat({ chat: fc, budget, emit: (t, d) => events.push({ t, ...d }), sleep: async (ms) => waits.push(ms), random: () => 0 })({ model: "m", messages: [] });
  assert.ok(r.ok); assert.deepEqual(waits, [1200]); assert.equal(budget.retries, 1);
  const r2 = await resilientChat({ chat: faultyChat(base, [{ fault: "http_400", times: 5 }]), budget, sleep: async () => {} })({ model: "m", messages: [] });
  assert.equal(r2.error_kind, "permanent"); assert.equal(budget.retries, 1, "no retry on 400");
  const br = new CircuitBreaker({ name: "m", failureThreshold: 3 });
  const always = faultyChat(base, [{ fault: "http_503" }]);
  const rc = resilientChat({ chat: always, budget: new Budget({ retryRatio: 5 }), breakers: { get: () => br }, sleep: async () => {} });
  await rc({ model: "m", messages: [] });
  assert.equal(br.state, "open");
  assert.equal((await rc({ model: "m", messages: [] })).reason, "circuit_open");
});

test("synthesis checks: unsupported amount/clause/date flagged; failed source flagged; missing gaps added by code", () => {
  const subs = [{ id: "s1", worker: "coverage", claim_id: "CLM-001", ok: true, report: COV }, { id: "s2", worker: "facts", claim_id: "CLM-001", ok: true, report: FACTS }, { id: "s3", worker: "documents", claim_id: "CLM-001", ok: false, reason: "turn_cap" }];
  assert.equal(checkMemo(goodMemo, subs).grounding, 1);
  const bad = checkMemo({ ...badMemo, points: [...badMemo.points, { text: "Ngày 01/01/2026, CLM-006.", sources: ["s3"] }] }, subs);
  assert.equal(bad.grounding, 0);
  assert.match(bad.violations.join(" | "), /25.000.000 đồng không có trong nguồn/);
  assert.match(bad.violations.join(" | "), /AUTO-9.9 không có trong nguồn/);
  assert.match(bad.violations.join(" | "), /nguồn s3 là phần việc thất bại/);
  assert.deepEqual(bad.missingGaps, ["s3"]);
  assert.equal(withGaps(goodMemo, subs).gaps[0].subtask, "s3");
});

test("orchestrator: plan checked, bounded fan-out, evaluator revises and ships the BEST draft, trace + result on disk", async () => {
  const s = await setup();
  const memoV2 = { ...goodMemo, points: [goodMemo.points[0]] };
  const chat = scripted({ plan: [tools(call("submit_plan", PLAN))], ...workerTurns,
    synth: [tools(call("submit_memo", badMemo)), tools(call("submit_memo", goodMemo)), tools(call("submit_memo", memoV2))],
    judge: [tools(call("submit_scores", scores(0.4, 0.5, 0.8))), tools(call("submit_scores", scores(0.7, 1, 1))), tools(call("submit_scores", scores(0.5, 1, 1)))] });
  const r = await answerRequest({ request: Q, chat, ...s, opts: { ...s.opts, maxSubtasks: 3, evaluator: { threshold: 0.95, maxRounds: 3, minGain: 0.02 } } });
  assert.equal(r.route, "orchestrate");
  assert.equal(r.plan.kept, 3); assert.equal(r.plan.dropped.length, 2);
  assert.equal(r.subtasks.filter((x) => x.ok && x.worker !== "policy_check").length, 3); assert.ok(r.subtasks.some((x) => x.id === "k1"), "code check added");
  assert.equal(r.rounds.length, 3, "at most maxRounds");
  assert.ok(r.rounds[1].score > r.rounds[2].score);
  assert.equal(r.best_round, 2, "best, not last");
  assert.deepEqual(r.memo.points, goodMemo.points);
  assert.equal(r.status, "complete"); assert.equal(r.confidence, "below_threshold", "low confidence is labelled, not upgraded");
  const trace = readFileSync(path.join(s.runsDir, r.run_id, "trace.jsonl"), "utf8");
  assert.match(trace, /"type":"evaluation"/); assert.match(trace, /"type":"plan"/);
  await s.db.close();
});

test("orchestrator: evaluator loop stops early when the gain flattens", async () => {
  const s = await setup();
  const chat = scripted({ plan: [tools(call("submit_plan", { ...PLAN, subtasks: PLAN.subtasks.slice(0, 2) }))], ...workerTurns,
    synth: [tools(call("submit_memo", goodMemo))], judge: [tools(call("submit_scores", scores(0.5, 0.5, 0.5)))] });
  const r = await answerRequest({ request: Q, chat, ...s, opts: { ...s.opts, evaluator: { threshold: 0.95, maxRounds: 3, minGain: 0.02 } } });
  assert.equal(r.rounds.length, 2); assert.equal(r.stop, "no_improvement");
  await s.db.close();
});

test("graceful degradation: a worker whose model keeps failing → breaker, subtask named in gaps, status degraded", async () => {
  const s = await setup();
  const base = scripted({ plan: [tools(call("submit_plan", PLAN))], ...workerTurns, synth: [tools(call("submit_memo", goodMemo))], judge: [tools(call("submit_scores", scores(1, 1, 1)))] });
  // every call of the documents worker fails with 503: transient → retried with backoff → gives up
  const chat = faultyChat(base, [{ fault: "http_503", match: (a) => a.tools?.some((t) => t.function.name === "report_documents") }]);
  const events = [];
  const r = await answerRequest({ request: Q, chat, ...s, onEvent: (e) => events.push(e), opts: { ...s.opts, maxSubtasks: 3 } });
  const d = r.subtasks.find((x) => x.worker === "documents");
  assert.equal(d.ok, false); assert.match(d.reason, /api_error/);
  assert.equal(r.status, "degraded");
  assert.ok(r.memo.gaps.some((g) => g.subtask === d.id), "failed subtask named in the shipped memo");
  assert.ok(events.some((e) => e.type === "retry"));
  assert.equal(r.score, 1 * 0.35 + 0.25 + 0 + 0.15 + 0.10, "disclosure scored 0 because the model forgot the gap (code added it)");
  await s.db.close();
});

test("all workers fail → no synthesis, escalate; permanent 401 is not retried", async () => {
  const s = await setup();
  const base = scripted({ plan: [tools(call("submit_plan", PLAN))], ...workerTurns });
  const chat = faultyChat(base, [{ fault: "http_401", match: (a) => a.tools?.some((t) => t.function.name.startsWith("report_")) }]);
  const events = [];
  const r = await answerRequest({ request: Q, chat, ...s, onEvent: (e) => events.push(e), opts: { ...s.opts, maxSubtasks: 3 } });
  assert.equal(r.status, "failed"); assert.equal(r.escalate, true);
  assert.ok(!events.some((e) => e.type === "retry"), "401 never retried");
  await s.db.close();
});

test("budget exhausted mid-run → best-so-far with status, never silent", async () => {
  const s = await setup();
  const chat = scripted({ plan: [tools(call("submit_plan", PLAN))], ...workerTurns, synth: [tools(call("submit_memo", goodMemo))], judge: [tools(call("submit_scores", scores(0.5, 0.5, 0.5)))] });
  const r = await answerRequest({ request: Q, chat, ...s, opts: { ...s.opts, maxSubtasks: 3, budget: { maxSteps: 9 } } });
  assert.equal(r.status, "budget_exhausted");
  assert.ok(r.memo || r.escalate);
  await s.db.close();
});

test("planner failure → fixed fallback plan; lookup route answers without any model call", async () => {
  const s = await setup();
  const chat = scripted({ plan: [{ ok: false, reason: "http_400" }], ...workerTurns, synth: [tools(call("submit_memo", goodMemo))], judge: [tools(call("submit_scores", scores(1, 1, 1)))] });
  const r = await answerRequest({ request: Q, chat, ...s, opts: { ...s.opts, maxSubtasks: 3 } });
  assert.equal(r.plan.source, "fallback");
  const none = scripted({});
  const l = await answerRequest({ request: "CLM-001 đang ở trạng thái nào?", chat: none, ...s });
  assert.equal(l.route, "lookup"); assert.equal(none.calls.length, 0); assert.match(l.answer, /POL-AUTO-001/);
  await s.db.close();
});

test("token budget: workers stop at the synthesis reserve, so a memo still ships with failed parts named", async () => {
  const s = await setup();
  const chat = scripted({ plan: [tools(call("submit_plan", PLAN))], ...workerTurns, synth: [tools(call("submit_memo", goodMemo))], judge: [tools(call("submit_scores", scores(1, 1, 1)))] });
  const r = await answerRequest({ request: Q, chat, ...s, opts: { ...s.opts, maxSubtasks: 3, concurrency: 1, budget: { maxTokens: 6000 } } });
  assert.ok(r.subtasks.some((x) => !x.ok && /giữ cho bước tổng hợp/.test(x.reason)), "a worker was stopped by the reserve");
  assert.ok(r.memo, "synthesis still ran inside the reserve");
  for (const x of r.subtasks.filter((x) => !x.ok)) assert.ok(r.memo.gaps.some((g) => g.subtask === x.id));
  assert.equal(r.status, "budget_exhausted");
  await s.db.close();
});

test("synthesis impossible → code-rendered best-so-far, unreviewed, failed parts named, escalated", async () => {
  const s = await setup();
  const base = scripted({ plan: [tools(call("submit_plan", PLAN))], ...workerTurns });
  const chat = faultyChat(base, [{ fault: "http_400", match: (a) => a.tools?.some((t) => t.function.name === "submit_memo") }, { fault: "http_401", match: (a) => a.tools?.some((t) => t.function.name === "report_documents") }]);
  const r = await answerRequest({ request: Q, chat, ...s, opts: { ...s.opts, maxSubtasks: 3 } });
  assert.equal(r.status, "partial"); assert.equal(r.confidence, "unreviewed"); assert.equal(r.escalate, true);
  assert.match(r.answer, /AUTO-1\.1/); assert.match(r.answer, /CHƯA KIỂM \(api_error: http_401\)/);
});

test("retry allowance is fixed up front: an early transient failure is still retried", async () => {
  const b = new Budget({ maxSteps: 70, retryRatio: 0.2 });
  assert.equal(b.canRetry(), true); b.retries = 13; assert.equal(b.canRetry(), true); b.retries = 14; assert.equal(b.canRetry(), false);
});

test("R13 regression: policy expired before the incident → code check k1 cited, or added by code and scored down", async () => {
  const s = await setup();
  const F13 = { ...FACTS, incident_date: "2026-11-25", date_quote: "Ngày 25/11/2026", amount_vnd: 15000000, amount_quote: "15.000.000 đồng" };
  const turns = {
    coverage: (i) => (i % 2 === 0 ? tools(call("get_claim", { claim_id: "CLM-013" })) : tools(call("report_coverage", COV))),
    facts: (i) => (i % 2 === 0 ? tools(call("get_claim", { claim_id: "CLM-013" })) : tools(call("report_facts", F13))),
  };
  const plan = { rationale: "x", subtasks: [{ id: "s1", worker: "coverage", claim_id: "CLM-013", question: "Phạm vi?" }, { id: "s2", worker: "facts", claim_id: "CLM-013", question: "Ngày?" }] };
  const blind = { summary: "CLM-013 thuộc phạm vi theo AUTO-1.1.", points: [{ text: "Va chạm thuộc phạm vi theo AUTO-1.1.", sources: ["s1"] }], next_step: "Xem báo giá.", gaps: [] };
  const chat = scripted({ plan: [tools(call("submit_plan", plan))], ...turns, synth: [tools(call("submit_memo", blind))], judge: [tools(call("submit_scores", scores(1, 1, 1)))] });
  const r = await answerRequest({ request: "CLM-013 có thuộc phạm vi bảo hiểm và có dấu hiệu gì không?", chat, ...s, opts: { ...s.opts, evaluator: { threshold: 0.8, maxRounds: 1, minGain: 0.02 } } });
  const k = r.subtasks.find((x) => x.id === "k1");
  assert.deepEqual(k.report.checks.map((c) => c.code).sort(), ["date_outside_policy", "submitted_after_policy_end"]);
  assert.match(r.rounds[0].violations.join(" "), /kiểm tra code k1 \(CLM-013: .*date_outside_policy/);
  assert.ok(r.rounds[0].parts.disclosure < 1);
  assert.ok(r.memo.points.some((p) => p.sources.includes("k1") && /2026-10-31/.test(p.text)), "shipped memo carries the finding");
  await s.db.close();
});

test("single route appends code checks (expired policy shows even for a one-worker question)", async () => {
  const s = await setup();
  const chat = scripted({ coverage: (i) => (i % 2 === 0 ? tools(call("get_claim", { claim_id: "CLM-013" })) : tools(call("report_coverage", COV))) });
  const r = await answerRequest({ request: "CLM-013 có được bồi thường không?", chat, ...s });
  assert.equal(r.route, "single"); assert.match(r.answer, /hết hạn 2026-10-31/);
  await s.db.close();
});

test("payout question routes to coverage + facts; code estimate = claimed − deductible, 0 when blocked", async () => {
  const { routeRequest } = await import("../src/orch/router.mjs");
  const { estimatePayout } = await import("../src/orch/orchestrator.mjs");
  const r = routeRequest("CLM-001 có được bồi thường ko, nhận lại đc bao nhiêu", { knownIds: new Set(["CLM-001"]) });
  assert.equal(r.route, "orchestrate"); assert.deepEqual(r.aspects.sort(), ["coverage", "facts"]);
  const policy = { product: "auto", sum_insured_vnd: 850000000, deductible_vnd: 2000000 };
  const facts = { amount_vnd: 5000000, incident_type: "collision" };
  assert.equal(estimatePayout({ policy, facts, coverage: { decision: "covered" }, checks: [] }).payout_vnd, 3000000);
  assert.equal(estimatePayout({ policy, facts: { ...facts, incident_type: "glass" }, coverage: { decision: "covered" }, checks: [] }).payout_vnd, 5000000);
  assert.equal(estimatePayout({ policy, facts, coverage: { decision: "covered" }, checks: [{ code: "date_outside_policy", detail: "x" }] }).payout_vnd, 0);
  assert.equal(estimatePayout({ policy, facts, coverage: { decision: "partially_covered" }, checks: [] }).payout_vnd, null);
  assert.equal(estimatePayout({ policy, facts: undefined, coverage: { decision: "covered" }, checks: [] }).payout_vnd, null);
});
