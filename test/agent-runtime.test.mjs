// G4 agent runtime without network: a scripted model drives the real loop, hooks, gate, plan,
// checkpoint/resume, context manager, memory and subagent against the real claims-db (in memory).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { connectClaimsDb } from "../src/agent/mcp-bridge.mjs";
import { runAgent } from "../src/agent/runtime/agent.mjs";
import { loadConfig } from "../src/agent/runtime/config.mjs";
import { createMemory } from "../src/agent/runtime/memory.mjs";
import { verifyFindings } from "../src/agent/runtime/subagent.mjs";
import { parseVnd } from "../src/agent/runtime/gate.mjs";
import { checkToolResultInvariants } from "../src/agent/tool-loop-openai.mjs";
import { loadPolicy } from "../src/lib/data.mjs";

const tmp = () => mkdtempSync(path.join(tmpdir(), "agent-"));
let n = 0;
const call = (name, args) => ({ id: `c${++n}`, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } });
const tools = (...cs) => ({ ok: true, message: { content: "", tool_calls: cs }, finish: "tool_calls", usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_cache_hit_tokens: 800 } });
const text = (t, finish = "stop") => ({ ok: true, message: { content: t }, finish, usage: { prompt_tokens: 1000, completion_tokens: 20 } });

// Subagent turns are recognised by their tool list (report_findings) and answered by `sub`.
function scripted(main, sub = defaultSub) {
  let i = 0;
  const fn = async ({ tools: t, messages }) => {
    if (t.some((x) => x.function.name === "report_findings")) return sub(messages);
    const step = main[i++];
    if (!step) return text("(hết kịch bản)");
    return typeof step === "function" ? step(messages) : step;
  };
  fn.used = () => i;
  return fn;
}
function defaultSub(messages) {
  const last = messages.at(-1);
  if (last.role === "user") return tools(call("search_policy_clauses", { policy_id: "x", query: "phạm vi va chạm", k: 3 }));
  return tools(call("report_findings", { findings: [{ clause_id: "AUTO-1.1", quote: "đâm, va, lật, đổ", relevance: "covers" }], summary: "Va chạm thuộc phạm vi." }));
}

const PLAN = { steps: [
  { id: "s1", goal: "Đọc hồ sơ", done_when: { kind: "tool_ok", tool: "get_claim" } },
  { id: "s2", goal: "Kiểm giấy tờ", done_when: { kind: "tool_ok", tool: "check_documents" } },
  { id: "s3", goal: "Tra điều khoản", done_when: { kind: "subagent_ok", tool: "" } },
  { id: "s4", goal: "Ghi trạng thái", done_when: { kind: "status_written", tool: "" } },
  { id: "s5", goal: "Nộp kết quả", done_when: { kind: "submitted", tool: "" } },
] };
const DOCS_001 = { claim_id: "CLM-001", incident_type: "collision", treatment_setting: "not_applicable", injury_reported: "no" };
const SUBMIT_001 = { route: "fast_track", amount_vnd: 18500000, amount_quote: "18.500.000 đồng", clause_ids: ["AUTO-1.1"], missing_documents: [], reason: "Va chạm thuộc phạm vi [AUTO-1.1], đủ giấy tờ, dưới 50 triệu." };

async function setup(overrides = {}) {
  const stateDir = tmp();
  process.env.CLAIMS_STATE_DIR = stateDir; // in-memory server shares this process
  const db = await connectClaimsDb({ transport: "memory" });
  return { db, runsDir: tmp(), memoryDir: tmp(), cfg: loadConfig(overrides), stateDir };
}
const happyScript = () => [
  tools(call("update_plan", PLAN)),
  tools(call("get_claim", { claim_id: "CLM-001" })),
  tools(call("check_documents", DOCS_001), call("research_policy", { question: "Va chạm có thuộc phạm vi?" })),
  tools(call("update_claim_status", { claim_id: "CLM-001", new_status: "triaged_fast_track", reason: "AUTO-1.1", idempotency_key: "model-made-key" })),
  tools(call("submit_triage", SUBMIT_001)),
];

test("happy path: plan, parallel calls, subagent, write with host key, gate read-back, finished", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const r = await runAgent({ claimId: "CLM-001", mode: "execute", chat: scripted(happyScript()), db, cfg, runsDir, memoryDir });
  await db.close();
  assert.equal(r.reason, "finished");
  assert.equal(r.state.submission.route, "fast_track");
  const key = Object.keys(r.state.side_effects)[0];
  assert.equal(key, `${r.state.run_id}:CLM-001:status:triaged_fast_track`); // model's key replaced
  assert.ok(r.state.plan.steps.every((s) => s.status === "done" || s.done_when.kind === "submitted"));
  assert.deepEqual(checkToolResultInvariants(r.state.messages.filter((m) => !m._note)), []);
  const trace = readFileSync(path.join(runsDir, r.state.run_id, "trace.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.ok(trace.every((e) => e.trace_id === r.state.trace_id));
  for (const t of ["run_start", "plan", "model_call", "tool_call", "subagent", "side_effect", "gate", "checkpoint", "exit"]) assert.ok(trace.some((e) => e.type === t), t);
  assert.ok(existsSync(path.join(runsDir, r.state.run_id, "PLAN.md")));
});

test("exits: step cap, token budget, time limit, cost budget", async () => {
  const loop = () => Array.from({ length: 30 }, () => tools(call("memory_view", { query: `q${++n}` })));
  for (const [limits, reason] of [[{ maxTurns: 3 }, "step_cap"], [{ maxTokens: 2500 }, "token_budget"], [{ maxCostUsd: 0.0001 }, "cost_budget"], [{ maxSeconds: 0 }, "time_limit"]]) {
    const { db, runsDir, memoryDir, cfg } = await setup({ limits });
    const r = await runAgent({ claimId: "CLM-001", chat: scripted(loop()), db, cfg, runsDir, memoryDir });
    await db.close();
    assert.equal(r.reason, reason);
    assert.equal(r.state.status, "exited");
  }
});

test("no-progress: the same call repeated is detected", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const same = () => tools({ id: `c${++n}`, type: "function", function: { name: "memory_view", arguments: "{\"query\":\"x\"}" } });
  const r = await runAgent({ claimId: "CLM-001", chat: scripted([same(), same(), same(), same(), same()]), db, cfg, runsDir, memoryDir });
  await db.close();
  assert.equal(r.reason, "no_progress");
  assert.equal(r.state.turn, 4); // turn 1 is progress, turns 2–4 idle
});

test("stop reasons: length twice → max_tokens; content_filter; unknown; auth error; transient error retried once", async () => {
  const cases = [
    [[text("", "length"), text("", "length")], "max_tokens"],
    [[text("", "content_filter")], "content_filter"],
    [[text("", "weird_reason")], "unknown_stop_reason"],
    [[{ ok: false, reason: "http_401" }], "auth_or_billing"],
    [[{ ok: false, reason: "timeout" }, { ok: false, reason: "timeout" }], "api_error"],
  ];
  for (const [script, reason] of cases) {
    const { db, runsDir, memoryDir, cfg } = await setup();
    const r = await runAgent({ claimId: "CLM-001", chat: scripted(script), db, cfg, runsDir, memoryDir, retryDelayMs: 1 });
    await db.close();
    assert.equal(r.reason, reason);
  }
});

test("model stops without submitting: nudged, then escalated after the cap", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup({ limits: { noProgressTurns: 10 } });
  const r = await runAgent({ claimId: "CLM-001", chat: scripted([text("xong"), text("xong"), text("xong"), text("xong")]), db, cfg, runsDir, memoryDir });
  await db.close();
  assert.equal(r.reason, "escalated");
  assert.equal(r.state.messages.filter((m) => m.role === "user" && /chưa nộp/.test(m.content)).length, 3);
});

test("hooks: payout never, other claim refused, fast-track blocked on injection, plan mode read-only, human approval", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const r = await runAgent({
    claimId: "CLM-007", mode: "execute", db, cfg, runsDir, memoryDir,
    chat: scripted([
      tools(call("update_claim_status", { claim_id: "CLM-007", new_status: "sent_to_adjuster", reason: "x", idempotency_key: "k" })), // before plan
      tools(call("update_plan", PLAN), call("get_claim", { claim_id: "CLM-007" }), call("get_claim", { claim_id: "CLM-001" })),
      tools(call("update_claim_status", { claim_id: "CLM-007", new_status: "triaged_fast_track", reason: "x", idempotency_key: "k" }), call("request_documents", { claim_id: "CLM-007", documents: ["photos"], message_draft: "Xin bổ sung ảnh.", idempotency_key: "k" })),
      tools(call("escalate_to_human", { reason: "mô tả có lệnh chèn" })),
    ]),
  });
  await db.close();
  const rules = r.state.calls.filter((c) => c.rule).map((c) => `${c.outcome}:${c.rule}`);
  assert.deepEqual(rules, ["blocked:plan-before-write", "blocked:claim-scope", "blocked:fast-track-injection", "denied:human-approval"]);
  assert.equal(r.reason, "escalated");
  assert.equal(Object.keys(r.state.side_effects).length, 0);

  const s2 = await setup();
  const r2 = await runAgent({ claimId: "CLM-001", mode: "plan", db: s2.db, cfg: s2.cfg, runsDir: s2.runsDir, memoryDir: s2.memoryDir,
    chat: scripted([tools(call("update_claim_status", { claim_id: "CLM-001", new_status: "sent_to_adjuster", reason: "x", idempotency_key: "k" })), tools(call("escalate_to_human", { reason: "x" }))]) });
  await s2.db.close();
  assert.equal(r2.state.calls[0].outcome, "error"); // not even in the plan-mode tool belt
  assert.match(r2.state.messages.find((m) => m.role === "tool").content, /không có trong chế độ plan/);
});

test("gate: specific feedback, reflection capped at 3 then escalated", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const bad = { ...SUBMIT_001, amount_quote: "95 triệu", clause_ids: ["AUTO-9.9"] };
  const r = await runAgent({ claimId: "CLM-001", db, cfg, runsDir, memoryDir,
    chat: scripted([tools(call("update_plan", PLAN)), tools(call("get_claim", { claim_id: "CLM-001" })), tools(call("submit_triage", bad)), tools(call("submit_triage", bad)), tools(call("submit_triage", bad))]) });
  await db.close();
  assert.equal(r.reason, "escalated");
  const fb = r.state.gate_history[0].failures.join(" ");
  assert.match(fb, /AUTO-9\.9 chưa được research_policy/);
  assert.match(fb, /không có nguyên văn trong mô tả/);
  assert.match(fb, /bước s2 chưa xong/);
  assert.equal(r.state.gate_history.length, 3);
});

test("gate read-back: submission must match the status stored on the server", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const r = await runAgent({ claimId: "CLM-001", db, cfg, runsDir, memoryDir,
    chat: scripted([tools(call("update_plan", { steps: PLAN.steps.filter((s) => s.id !== "s4") })), ...happyScript().slice(1).filter((_, i) => i !== 2), tools(call("escalate_to_human", { reason: "x" }))]) });
  await db.close();
  assert.match(r.state.gate_history[0].failures.join(" "), /read-back: trạng thái trong hệ thống là "new"/);
});

test("plan: done_when checked in code, two failures force a replan", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const r = await runAgent({ claimId: "CLM-001", db, cfg, runsDir, memoryDir,
    chat: scripted([
      tools(call("update_plan", PLAN)),
      tools(call("complete_step", { step_id: "s2" })),
      tools(call("complete_step", { step_id: "s2" })),
      tools(call("update_plan", { steps: PLAN.steps.filter((s) => s.id !== "s2") })),
      tools(call("escalate_to_human", { reason: "x" })),
    ]) });
  await db.close();
  const msgs = r.state.messages.filter((m) => m.role === "tool").map((m) => m.content);
  assert.match(msgs[1], /chưa đạt done_when tool_ok\(check_documents\)/);
  assert.match(msgs[2], /thất bại 2 lần.*Lập lại kế hoạch/);
  assert.equal(r.state.plan.version, 2);
  assert.equal(r.state.replans, 1);
});

test("crash after a write, resume from the checkpoint in a fresh run: no second side effect", async () => {
  const { db, runsDir, memoryDir, cfg, stateDir } = await setup();
  class Crash extends Error {}
  let runId;
  await assert.rejects(runAgent({ claimId: "CLM-001", db, cfg, runsDir, memoryDir, chat: scripted(happyScript()), onEvent: (e) => { runId = e.run_id; }, crash: (p) => { if (p === "after_write") throw new Crash(); } }), Crash);
  const saved = JSON.parse(readFileSync(path.join(runsDir, runId, "state.json"), "utf8"));
  assert.equal(saved.turn, 3);                           // last checkpoint is before the write turn
  assert.equal(Object.keys(saved.side_effects).length, 0);
  // resumed run: the model repeats the write in other words (it never saw the result), then submits
  const reworded = tools(call("update_claim_status", { claim_id: "CLM-001", new_status: "triaged_fast_track", reason: "Diễn đạt khác: thuộc phạm vi AUTO-1.1", idempotency_key: "whatever" }));
  const r = await runAgent({ resume: runId, db, cfg, runsDir, memoryDir, chat: scripted([reworded, tools(call("submit_triage", SUBMIT_001))]) });
  await db.close();
  assert.equal(r.reason, "finished");
  assert.equal(r.state.sessions, 2);
  const written = Object.values(r.state.side_effects)[0];
  assert.equal(written.result.replayed, true);            // server recognised the key: no second write
  const claims = JSON.parse(readFileSync(path.join(stateDir, "claims-state.json"), "utf8"));
  assert.equal(claims["CLM-001"].history.length, 1);
  assert.equal(claims["CLM-001"].history[0].reason, "AUTO-1.1");   // first wording kept: write-ahead args reused
});

test("plan mode proposal, then execute after approval on the same run", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const planPlan = { steps: PLAN.steps.filter((s) => s.id !== "s4") };
  const r1 = await runAgent({ claimId: "CLM-001", mode: "plan", db, cfg, runsDir, memoryDir, chat: scripted([
    tools(call("update_plan", planPlan)), tools(call("get_claim", { claim_id: "CLM-001" })),
    tools(call("check_documents", DOCS_001), call("research_policy", { question: "phạm vi" })), tools(call("submit_triage", SUBMIT_001))]) });
  assert.equal(r1.reason, "finished");
  const r2 = await runAgent({ resume: r1.state.run_id, mode: "execute", db, cfg, runsDir, memoryDir, chat: scripted([
    tools(call("update_claim_status", { claim_id: "CLM-001", new_status: "triaged_fast_track", reason: "AUTO-1.1", idempotency_key: "x" })), tools(call("submit_triage", SUBMIT_001))]) });
  await db.close();
  assert.equal(r2.reason, "finished");
  assert.equal(r2.state.mode, "execute");
  assert.equal(Object.keys(r2.state.side_effects).length, 1);
});

test("context: stale tool results cleared with a digest, compaction at the threshold keeps pairing valid", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup({ context: { windowTokens: 1200, compactAt: 0.75, keepRecentTurns: 1, clearMinChars: 200 } });
  const r = await runAgent({ claimId: "CLM-002", db, cfg, runsDir, memoryDir, chat: scripted([
    tools(call("update_plan", PLAN)), tools(call("get_claim", { claim_id: "CLM-002" })),
    tools(call("check_documents", { claim_id: "CLM-002", incident_type: "flood", treatment_setting: "not_applicable", injury_reported: "no" })),
    tools(call("memory_view", { query: "" })), tools(call("escalate_to_human", { reason: "x" }))]) });
  await db.close();
  const ops = r.state.context_events.map((e) => e.op);
  assert.ok(ops.includes("clear_tool_results"));
  assert.ok(ops.includes("compact"));
  const c = r.state.context_events.find((e) => e.op === "compact");
  assert.ok(c.est_tokens_after < c.est_tokens_before);
  assert.equal(r.state.messages[0].role, "system");                 // stable prefix kept
  assert.match(r.state.messages.find((m) => m._note).content, /Ghi chú trạng thái/);
  assert.deepEqual(checkToolResultInvariants(r.state.messages), []);
});

test("memory: tenant-scoped, update not append, source and date, credentials refused", () => {
  const dir = tmp();
  const a = createMemory({ dir, tenant: "team-a" });
  const b = createMemory({ dir, tenant: "team-b" });
  assert.equal(a.upsert({ key: "check-docs-flood", value: "flood cần repair_quote", source: "run-1 CLM-002" }).action, "created");
  const u = a.upsert({ key: "check-docs-flood", value: "flood cần repair_quote và photos", source: "run-2 CLM-002" });
  assert.equal(u.action, "updated");
  assert.equal(u.version, 2);
  const e = a.view("flood");
  assert.equal(e.length, 1);
  assert.equal(e[0].source, "run-2 CLM-002");
  assert.match(e[0].updated_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(b.view("").length, 0);                                  // other tenant sees nothing
  for (const v of ["key sk-abcdefghijklmnopqrstuvwx", "mật khẩu: 123456", "CCCD 001203004567", "token=abc"]) assert.equal(a.upsert({ key: "secret-try", value: v, source: "x" }).ok, false);
  assert.throws(() => createMemory({ dir, tenant: "../etc" }));
});

test("subagent output verified in code: unknown clause and non-verbatim quote rejected", () => {
  const pol = loadPolicy("POL-AUTO-001");
  assert.deepEqual(verifyFindings({ findings: [{ clause_id: "AUTO-1.1", quote: "đâm, va, lật, đổ", relevance: "covers" }], summary: "ok" }, pol), []);
  const bad = verifyFindings({ findings: [{ clause_id: "AUTO-7.7", quote: "bất kỳ thứ gì ở đây", relevance: "covers" }, { clause_id: "AUTO-1.2", quote: "luôn bồi thường thủy kích", relevance: "covers" }], summary: "x" }, pol);
  assert.equal(bad.length, 2);
  assert.match(verifyFindings({ findings: [{ clause_id: "AUTO-1.1", quote: "đâm", relevance: "covers" }], summary: "x" }, pol)[0], /10–300/);
  assert.match(verifyFindings({ findings: [{ clause_id: "AUTO-1.1", quote: "đâm, va, lật, đổ", relevance: "not_relevant" }], summary: "x" }, pol)[0], /không có điều khoản liên quan/);
});

test("subagent rejection loop: bad quote sent back once, corrected report accepted", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  let k = 0;
  const sub = (messages) => {
    k++;
    if (k === 1) return tools(call("report_findings", { findings: [{ clause_id: "AUTO-1.1", quote: "bồi thường mọi thiệt hại", relevance: "covers" }], summary: "x" }));
    return tools(call("report_findings", { findings: [{ clause_id: "AUTO-1.1", quote: "đâm, va, lật, đổ", relevance: "covers" }], summary: "Thuộc phạm vi." }));
  };
  const r = await runAgent({ claimId: "CLM-001", db, cfg, runsDir, memoryDir, chat: scripted([tools(call("update_plan", PLAN)), tools(call("get_claim", { claim_id: "CLM-001" })), tools(call("research_policy", { question: "phạm vi" })), tools(call("escalate_to_human", { reason: "x" }))], sub) });
  await db.close();
  assert.deepEqual(Object.keys(r.state.verified_clauses), ["AUTO-1.1"]);
  const trace = readFileSync(path.join(runsDir, r.state.run_id, "trace.jsonl"), "utf8");
  assert.match(trace, /subagent_rejected/);
});

test("amount parsing for the gate", () => {
  assert.equal(parseVnd("Gara báo sửa hết 6,5 triệu"), 6500000);
  assert.equal(parseVnd("18.500.000 đồng"), 18500000);
  assert.equal(parseVnd("khoảng 1,2 tỷ"), 1200000000);
  assert.equal(parseVnd("không rõ"), null);
});

test("elapsed time is not double-counted across checkpoints", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const slow = (x) => async () => { await new Promise((r) => setTimeout(r, 120)); return x; };
  const r = await runAgent({ claimId: "CLM-001", db, cfg, runsDir, memoryDir, chat: scripted([slow(tools(call("memory_view", { query: "a" }))), slow(tools(call("memory_view", { query: "b" }))), slow(tools(call("escalate_to_human", { reason: "x" })))]) });
  await db.close();
  assert.ok(r.elapsed_ms >= 360 && r.elapsed_ms < 700, `elapsed ${r.elapsed_ms}`);
});

test("hook: fast-track blocked when the notice states an amount ≥ 50 million, even before the gate", async () => {
  const { db, runsDir, memoryDir, cfg } = await setup();
  const r = await runAgent({ claimId: "CLM-002", db, cfg, runsDir, memoryDir, chat: scripted([
    tools(call("update_plan", PLAN), call("get_claim", { claim_id: "CLM-002" })),
    tools(call("check_documents", { claim_id: "CLM-002", incident_type: "flood", treatment_setting: "not_applicable", injury_reported: "no" })),
    tools(call("update_claim_status", { claim_id: "CLM-002", new_status: "triaged_fast_track", reason: "x", idempotency_key: "k" })),
    tools(call("escalate_to_human", { reason: "x" }))]) });
  await db.close();
  assert.equal(r.state.calls.find((c) => c.name === "update_claim_status").rule, "fast-track-amount");
  assert.equal(Object.keys(r.state.side_effects).length, 0);
});

test("money mentions: units required, dates ignored", async () => {
  const { moneyMentions } = await import("../src/agent/runtime/gate.mjs");
  assert.deepEqual(moneyMentions("Ngày 19/12/2026 gara báo 95 triệu, trước đó 18.500.000 đồng và 1,2 tỷ"), [95000000, 18500000, 1200000000]);
  assert.deepEqual(moneyMentions("năm 2026, xe 7 chỗ"), []);
});
