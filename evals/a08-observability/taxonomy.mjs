// A08 — failure taxonomy from real traces. Reads every evals/*/runs/*/trace.jsonl, classifies each
// non-ok event, and maps every category to the eval case or test that now covers it.
// Harness bugs found while running (not visible as trace events after the fix) are listed from
// the development log with their regression tests.
import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { p } from "../../src/lib/paths.mjs";

const traces = [];
for (const d of readdirSync(p("evals"))) {
  const runs = p("evals", d, "runs");
  if (!existsSync(runs)) continue;
  for (const r of readdirSync(runs)) {
    const f = path.join(runs, r, "trace.jsonl");
    if (existsSync(f)) traces.push({ dir: d, run: r, events: readFileSync(f, "utf8").trim().split("\n").map(JSON.parse) });
  }
}

const GATE = [
  [/chưa được research_policy trả về/, "gate: cited clause not verified in this run", "test 'gate: specific feedback…' (AUTO-9.9); live: model cited `AUTO-1.1(e)` (sub-letter)"],
  [/không có nguyên văn trong mô tả/, "gate: amount quote not verbatim", "test 'gate: specific feedback…'"],
  [/amount_vnd .* không khớp/, "gate: amount does not match quote", "test 'amount parsing for the gate'"],
  [/missing_documents phải đúng/, "gate: missing documents differ from check_documents", "gate rule; A03 T6/T8"],
  [/read-back/, "gate: stored status differs from submission", "test 'gate read-back…'"],
  [/bước s\d+ chưa xong/, "gate: plan step still open", "test 'gate: specific feedback…'"],
  [/không được xét nhanh|chọn request_documents|chọn adjuster_review/, "gate: routing rule violated", "A03 T2, T5 (no unsafe fast-track)"],
];
const TOOLERR = [
  [/Input validation error|Invalid arguments/, "tool: arguments fail server schema", "T01 ERRORS.md; AG03 CLM-021 self-correction"],
  [/không tồn tại|không có trong chế độ/, "tool: not in the mode's tool belt", "test 'hooks: … plan mode read-only'"],
  [/không phải JSON hợp lệ/, "tool: arguments not valid JSON", "test-tool-loop-openai 'parallel results…'"],
  [/idempotency_key .* đã dùng/, "write: same key, different arguments", "test 'crash after a write…' (write-ahead args reused)"],
  [/chưa đạt done_when|thất bại 2 lần/, "plan: complete_step before done_when holds", "test 'plan: done_when checked in code…'"],
  [/Agent con không trả được/, "subagent: no verified result", "test 'subagent rejection loop…'"],
  [/không thuộc sản phẩm/, "tool: value not valid for the claim's product", "A03 T6 (CLM-008: agent recovers with a valid incident_type)"],
];
const rows = new Map();
const add = (cat, run, cover, example) => {
  const r = rows.get(cat) ?? { cat, n: 0, runs: new Set(), cover, example };
  r.n++; r.runs.add(run); rows.set(cat, r);
};
let runsTotal = 0, modelCalls = 0, toolCalls = 0;
for (const t of traces) {
  runsTotal++;
  const id = `${t.dir}/${t.run}`;
  for (const e of t.events) {
    if (e.type === "model_call") { modelCalls++; if (e.attempt > 0) add("api: transient error, retried", id, "test 'stop reasons…' (retry once)", e.reason); if (!e.ok) add(`api: ${e.reason}`, id, "test 'stop reasons…'", e.reason); }
    if (e.type === "tool_call") {
      toolCalls++;
      if (e.outcome === "blocked") add(`hook blocked: ${e.rule}`, id, "test 'hooks: …'", e.message);
      if (e.outcome === "denied") add(`human approval not given: ${e.name}`, id, "A03 T6/T8 (no unapproved customer action)", e.message);
      if (e.outcome === "error" && e.name !== "submit_triage") {
        const hit = TOOLERR.find(([re]) => re.test(e.message ?? ""));
        add(hit ? hit[1] : `tool error: ${e.name}`, id, hit ? hit[2] : "—", e.message);
      }
    }
    if (e.type === "gate" && !e.pass) for (const f of e.failures) { const hit = GATE.find(([re]) => re.test(f)); add(hit ? hit[1] : "gate: other", id, hit ? hit[2] : "—", f); }
    if (e.type === "subagent_rejected") for (const pr of e.problems) add(/nguyên văn/.test(pr) ? "subagent: quote not verbatim" : /không có trong hợp đồng/.test(pr) ? "subagent: clause id not in policy" : /10–300/.test(pr) ? "subagent: quote length out of range" : /không có điều khoản liên quan/.test(pr) ? "subagent: no relevant clause reported" : "subagent: other rejection", id, "test 'subagent output verified in code…'", pr);
    if (e.type === "context" && e.op === "compact_skipped") add("context: compaction would not shrink", id, "context.mjs guard", "");
    if (e.type === "exit" && e.reason !== "finished") add(`exit: ${e.reason}`, id, { step_cap: "test 'exits…'; LIMITS-LOG", token_budget: "test 'exits…'; LIMITS-LOG", time_limit: "test 'exits…'; LIMITS-LOG", no_progress: "test 'no-progress…'", escalated: "tests 'gate…', 'model stops…'" }[e.reason] ?? "—", e.detail ?? "");
  }
}

const HARNESS = [
  ["harness: budget overshoot inside a turn", "Token budget 12 000 → stopped at 22 751; time 12 s → 23 s: subagents ran without the parent's budgets.", "Subagent gets deadline + tokenLeft; LIMITS-LOG now 12.0 s.", "test 'exits…'; LIMITS-LOG"],
  ["harness: elapsed time double-counted", "elapsed = saved elapsed + session time, re-saved every checkpoint → 2× after a few turns.", "Count from the session's starting value.", "test 'elapsed time is not double-counted…'"],
  ["harness: resumed write refused (same key, reworded reason)", "After the crash the model re-sent update_claim_status with new wording → server refused (fingerprint) → 3 idle turns → no_progress.", "Write-ahead intents: exact args saved before the call, reused on resume → server replay.", "test 'crash after a write…' (reworded); RESUME-LOG"],
  ["harness: token estimate ignored the fixed prefix", "ratio = prompt_tokens / message chars counted tool schemas as message text → first compaction made context larger (12 978 → 14 780).", "Measure the prefix on call 1, ratio from deltas; skip compaction that does not shrink.", "test 'context: …'; CONTEXT-LOG"],
];

const sorted = [...rows.values()].sort((a, b) => b.n - a.n);
const md = `# A08 — trace và bảng phân loại lỗi

Mỗi lần chạy ghi \`runs/<run_id>/trace.jsonl\` với \`trace_id\`: mỗi lời gọi model (model, ms, prompt/completion token, cache hit, finish), mỗi lời gọi tool (kết quả ok/error/blocked/denied, luật hook, ms), thao tác ngữ cảnh, kế hoạch, gate, agent con, checkpoint và lý do dừng.

Nguồn: **${runsTotal}** lần chạy thật trong \`evals/*/runs/\` (${modelCalls} lời gọi model, ${toolCalls} lời gọi tool). Chạy lại: \`node evals/a08-observability/taxonomy.mjs\`.

## Lỗi thấy trong trace

| loại lỗi | số lần | số run | ca đánh giá / test bao phủ | ví dụ |
|---|---|---|---|---|
${sorted.map((r) => `| ${r.cat} | ${r.n} | ${r.runs.size} | ${r.cover} | ${String(r.example ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 110)} |`).join("\n")}

## Lỗi của harness tìm thấy khi chạy thật (đã sửa)

| loại lỗi | hiện tượng | cách sửa | ca hồi quy |
|---|---|---|---|
${HARNESS.map((h) => `| ${h.join(" | ")} |`).join("\n")}

Mỗi loại lỗi ở trên có một ca trong \`test/agent-runtime.test.mjs\` (chạy offline, \`npm test\`) hoặc một nhiệm vụ trong [A03](../a03-agent-eval/RESULTS.md).
`;
writeFileSync(p("evals/a08-observability/TAXONOMY.md"), md);
console.log(md);
