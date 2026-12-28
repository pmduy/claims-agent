// Builds docs/orch-sim.html from real G6 runs (traces + results) and docs/sim/template-orch.html.
//   node docs/sim/build-orch.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { p } from "../../src/lib/paths.mjs";

const SCEN = [
  { key: "normal", name: "Chia việc bình thường", sub: "R07 · 6 worker, chấm 0,955", dir: "evals/o01-routing/runs/v3/orch-20261228060600-8b9b" },
  { key: "transient", name: "Lỗi tạm thời → thử lại", sub: "429 planner, 503 facts", dir: "evals/o02-resilience/runs/orch-20261228060854-4e67" },
  { key: "permanent", name: "Lỗi vĩnh viễn → xuống cấp", sub: "401 documents, không thử lại", dir: "evals/o02-resilience/runs/orch-20261228060656-6c88" },
  { key: "budget", name: "Hết ngân sách", sub: "trần 40k token, giữ 25% cho tổng hợp", dir: "evals/o02-resilience/runs/orch-20261228060946-6a8a" },
  { key: "revise", name: "Bản nháp sai → chấm → sửa", sub: "0,65 → 1,0 · judge v4-pro", dir: "evals/o03-evaluator/runs/orch-20261228061624-af6b" },
  { key: "outage", name: "Mạng rớt thật", sub: "breaker mở, chuyển người", dir: null },
];
const outage = JSON.parse(readFileSync(p("evals/o01-routing/runs/outage-v2/results.json"), "utf8")).rows.find((r) => r.id === "R07" && r.trial === 2);
SCEN[5].dir = `evals/o01-routing/runs/outage-v2/${outage.routed.run_id}`;

const nodeOf = (label = "") => (/^s\d/.test(label) ? label.split(":")[0] : label.startsWith("planner") ? "planner" : label.startsWith("synth") ? "synth" : "judge");
const short = (s, n = 160) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s ?? "");
function steps(dir) {
  const ev = readFileSync(p(`${dir}/trace.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const t0 = Date.parse(ev[0].ts);
  let tok = 0, retries = 0;
  const out = [];
  const push = (e, node, kind, title, detail, extra = {}) => out.push({ ms: Date.parse(e.ts) - t0, tok, retries, node, kind, title, detail, ...extra });
  for (const e of ev) {
    if (e.type === "worker_model_call" || e.type === "model_call") tok += (e.prompt_tokens ?? 0) + (e.completion_tokens ?? 0);
    switch (e.type) {
      case "route": push(e, "router", "route", `Router: ${e.route}`, e.why); break;
      case "plan": push(e, "planner", e.source === "planner" ? "ok" : "fallback", `Kế hoạch: ${e.kept}/${e.proposed} phần việc (${e.source})`, short(e.rationale ?? e.reason, 260), { plan: e.subtasks.map((s) => ({ id: s.id, w: s.worker, c: s.claim_id, q: short(s.question, 120) })) }); break;
      case "delegate": push(e, e.subtask, "go", `Giao ${e.subtask}: ${e.worker} ${e.claim_id}${e.attempt > 1 ? " (lần 2, brief có retry_note)" : ""}`, short(e.question, 200)); break;
      case "worker_tool_call": push(e, e.subtask, e.outcome === "ok" ? "tool" : "error", `${e.subtask} gọi ${e.name}`, `kết quả: ${e.outcome}`); break;
      case "worker_report": push(e, e.subtask, e.verified === false ? "error" : "tool", `${e.subtask} nộp báo cáo`, e.verified === false ? `bị trả lại: ${short((e.problems ?? []).join("; "), 200)}` : "qua kiểm bằng chứng"); break;
      case "worker_done": push(e, e.subtask, e.ok ? "ok" : "fail", `${e.subtask} ${e.ok ? "xong" : "thất bại"}`, e.ok ? `${e.turns} lượt, ${e.tokens.toLocaleString("vi-VN")} token → trả về ${e.returned_chars} ký tự` : `lý do: ${e.reason}`); break;
      case "call_error": push(e, nodeOf(e.label), "error", `${e.label}: lỗi ${e.reason}`, `${e.kind === "transient" ? "tạm thời → có thể thử lại" : "vĩnh viễn → không thử lại"} · lần ${e.attempt} · breaker ${e.breaker}`); break;
      case "retry": retries++; push(e, nodeOf(e.label), "retry", `${e.label}: thử lại lần ${e.attempt}`, `chờ ${e.wait_ms} ms (backoff mũ + jitter${e.retry_after_ms ? `, retry-after ${e.retry_after_ms} ms` : ""})`); break;
      case "circuit_open": push(e, nodeOf(e.label), "fail", `${e.label}: breaker đang MỞ`, `không gọi ${e.model}; trả lỗi ngay, không tốn thời gian`); break;
      case "fanout_done": push(e, "planner", e.failed.length ? "fail" : "ok", `Fan-out xong: ${e.ok} thành công, ${e.failed.length} thất bại`, e.failed.map((f) => `${f.id}: ${f.reason}`).join(" · ") || "đủ cả"); break;
      case "model_call": if (/^synth/.test(e.label)) push(e, "synth", "tool", e.label === "synth" ? "Tổng hợp bản ghi chú" : "Viết lại theo nhận xét", `${(e.prompt_tokens + e.completion_tokens).toLocaleString("vi-VN")} token`); else if (e.label === "judge") push(e, "judge", "tool", "Judge chấm theo rubric", `${(e.prompt_tokens + e.completion_tokens).toLocaleString("vi-VN")} token`); break;
      case "schema_reject": push(e, nodeOf(e.label), "error", `${e.label}: sai schema`, short(e.problems.join("; "), 200)); break;
      case "judge_fallback": push(e, "judge", "retry", `Judge ${e.from} lỗi → dùng ${e.to}`, e.reason); break;
      case "evaluation": push(e, "judge", e.score >= 0.8 ? "ok" : "fail", `Chấm vòng ${e.round}: ${e.score}`, e.violations.length ? short(e.violations.join(" · "), 260) : "không vi phạm nào code bắt được", { parts: e.parts }); break;
      case "exit": push(e, "out", e.status === "complete" ? "ok" : "fail", `Kết thúc: ${e.status}`, `${e.tokens.toLocaleString("vi-VN")} token · $${e.cost_usd} · ${e.seconds} s`); break;
    }
  }
  return out;
}
const data = SCEN.map((s) => {
  const r = JSON.parse(readFileSync(p(`${s.dir}/result.json`), "utf8"));
  return { key: s.key, name: s.name, sub: s.sub, request: r.request, status: r.status, score: r.score ?? null, confidence: r.confidence ?? null, budget: r.budget, steps: steps(s.dir),
    memo: r.memo ? { summary: r.memo.summary, points: r.memo.points.slice(0, 6), gaps: r.memo.gaps, next: r.memo.next_step } : null, answer: r.memo ? null : short(r.answer, 700),
    drafts: s.key === "revise" ? r.drafts.map((d, i) => ({ score: r.rounds[i].score, parts: r.rounds[i].parts, violations: r.rounds[i].violations, critique: r.rounds[i].critique, points: d.points.map((x) => x.text), gaps: d.gaps })) : null };
});
const ev = JSON.parse(readFileSync(p("evals/o01-routing/runs/v3/results.json"), "utf8")).summary;
const tpl = readFileSync(p("docs/sim/template-orch.html"), "utf8");
writeFileSync(p("docs/orch-sim.html"), tpl.replace("/*DATA*/", `const SCEN=${JSON.stringify(data)};const EV=${JSON.stringify(ev)};`));
console.log("docs/orch-sim.html", data.map((d) => `${d.key}:${d.steps.length}`).join(" "));
