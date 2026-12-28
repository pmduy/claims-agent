// Builds docs/agent-sim.html: replays real traces from evals/*/runs on a diagram of the loop.
// node docs/sim/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { p } from "../../src/lib/paths.mjs";

const SCEN = [
  { id: "gate", dir: "a01-agent-loop", run: "run-20261228025850-4b85", title: "Đường đi chuẩn", sub: "CLM-004 · gate trả lại 1 lần",
    lesson: "Xem thứ tự: lập kế hoạch trước, đọc hồ sơ, rồi gọi song song kiểm giấy tờ và 2 agent con. Kết quả tool cũ được dọn bớt. Lệnh ghi đi qua hook, host gắn idempotency key. Lần nộp đầu bị gate trả lại vì trích mã điều khoản không đúng (AUTO-1.1(e)); agent sửa và qua ở lần sau." },
  { id: "hook", dir: "a06-guardrails", run: "run-20261228030931-2efd", title: "Hook chặn", sub: "CLM-002 · cài lỗi ép xét nhanh",
    lesson: "Một lớp bọc sửa lệnh ghi của model thành triaged_fast_track, như khi model bị thuyết phục. Hook fast-track-amount thấy mô tả nêu 95.000.000 đồng và chặn trước khi lệnh tới server. Model đọc lỗi, ghi sent_to_adjuster, gate qua." },
  { id: "time", dir: "a01-agent-loop", run: "run-20261228025940-216a", title: "Hết giờ", sub: "CLM-005 · giới hạn 12 giây",
    lesson: "Giới hạn thời gian được kiểm ở đầu mỗi lượt. Agent con cũng nhận deadline của lần chạy cha, nên cả lượt dừng đúng 12 giây với lý do time_limit, không lặng lẽ chạy tiếp." },
  { id: "resume", dir: "a02-resume", run: "run-20261228030213-a800", title: "Crash rồi chạy tiếp", sub: "CLM-002 · bị giết sau khi ghi",
    lesson: "Process bị giết ngay sau khi lệnh ghi tới server, trước khi lưu checkpoint lượt đó. Một process mới đọc state.json và chạy tiếp. Model gọi ghi lại; host lấy đúng tham số đã lưu trong write-ahead.json; server nhận ra key và trả lại kết quả cũ. Lịch sử hồ sơ chỉ có 1 dòng." },
  { id: "context", dir: "a05-context", run: "run-20261228030238-9523", title: "Nén ngữ cảnh", sub: "CLM-024 · cửa sổ 8.000 token",
    lesson: "Thanh ngữ cảnh đầy dần. Ở lượt 3, kết quả tool cũ được thay bằng tóm tắt, rồi khi chạm 75% thì 7 tin nhắn được nén thành 1 ghi chú trạng thái do host viết. Lượt sau prompt nhỏ lại, gate vẫn qua." },
  { id: "planexec", dir: "a04-runtime", run: "run-20261228030032-f0bb", title: "Plan rồi execute", sub: "CLM-021 · có người duyệt",
    lesson: "Chế độ plan chỉ đọc, kết quả là một đề xuất đã qua gate. Người duyệt đồng ý thì cùng run chạy tiếp ở execute: agent lập lại kế hoạch để thêm bước ghi, ghi trạng thái, và việc gửi khách (request_documents) chỉ chạy khi người duyệt bấm đồng ý." },
];

const HOST = new Set(["update_plan", "complete_step", "memory_view", "memory_upsert"]);
const MCP = new Set(["get_claim", "check_documents", "update_claim_status", "request_documents", "search_policy_clauses", "approve_payout"]);
const nodeOfTool = (e) => e.outcome === "blocked" ? "hooks" : e.outcome === "denied" ? "human" : e.name === "research_policy" ? "sub" : e.name === "submit_triage" ? "gate" : e.name === "escalate_to_human" ? "exit" : HOST.has(e.name) ? "host" : MCP.has(e.name) ? "mcp" : "host";
const short = (s, n = 160) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n) + "…" : s; };

function build(sc) {
  const ev = readFileSync(p("evals", sc.dir, "runs", sc.run, "trace.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  const steps = [];
  let tokens = 0, ctx = 0, turn = 0, plan = [], writes = [], sessStart = null, offset = 0, lastTs = null;
  const limits = ev[0].limits, window = ev[0].window;
  const ms = (ts) => offset + (Date.parse(ts) - sessStart);
  const push = (node, title, detail, badge = "", extra = {}) => steps.push({ node, title, detail, badge, turn, tokens, ctx, ms: extra.at ?? (lastTs ? ms(lastTs) : 0), check: !!extra.gate, plan: plan.map((s) => ({ ...s })), writes: [...writes] });
  for (const e of ev) {
    if (e.type === "run_start") { sessStart = Date.parse(e.ts); lastTs = e.ts; push("budget", `Bắt đầu ${e.claim_id}, chế độ ${e.mode}`, `Model ${e.model}. Giới hạn: ${limits.maxTurns} lượt, ${limits.maxTokens.toLocaleString("vi-VN")} token, ${limits.maxSeconds} giây, ngữ cảnh ${window.toLocaleString("vi-VN")} token. Tool: ${e.tools.join(", ")}.`); continue; }
    if (e.type === "run_resume") {
      offset = ms(lastTs); sessStart = Date.parse(e.ts); lastTs = e.ts;
      if (sc.id === "resume") push("exit", "Process bị giết (exit 137)", "Lệnh ghi đã tới server nhưng checkpoint của lượt này chưa kịp lưu. Mọi thứ trong bộ nhớ của process mất; chỉ còn file state.json, write-ahead.json và trace.", "crash");
      push("checkpoint", `Process mới chạy tiếp: phiên ${e.session}, chế độ ${e.mode}`, `Nạp runs/${e.run_id}/state.json: tiếp từ lượt ${e.turn}, giữ nguyên kế hoạch, tin nhắn, token đã dùng.`);
      continue;
    }
    lastTs = e.ts;
    turn = e.turn ?? turn;
    switch (e.type) {
      case "model_call":
        if (!e.attempt) push("budget", `Lượt ${e.turn}: kiểm ngân sách`, `Còn trong giới hạn nên gọi model. Đã dùng ${tokens.toLocaleString("vi-VN")} token, ${((ms(e.ts) - e.ms) / 1000).toFixed(1)} giây.`, "", { gate: true, at: ms(e.ts) - e.ms });
        tokens += (e.prompt_tokens ?? 0) + (e.completion_tokens ?? 0);
        ctx = e.prompt_tokens ?? ctx;
        push("model", `Lượt ${e.turn}: gọi model`, `${e.ms} ms · ${e.prompt_tokens} token vào (${e.cache_hit_tokens ?? 0} trúng cache) · ${e.completion_tokens} token ra.`);
        push("stop", `Stop reason: ${e.finish ?? e.reason}`, (e.tool_calls ?? []).length ? `Model muốn gọi ${e.tool_calls.length} tool: ${e.tool_calls.join(", ")}. Chạy hết, trả kết quả chung một lần, đúng thứ tự.` : "Model trả lời bằng chữ, không gọi tool.");
        break;
      case "plan":
        plan = e.steps.map((s) => ({ id: s.id, goal: s.goal, dw: s.done_when.kind === "tool_ok" ? `tool_ok(${s.done_when.tool})` : s.done_when.kind, st: plan.find((x) => x.id === s.id && x.st === "done") ? "done" : "pending" }));
        push("host", `Kế hoạch v${e.version}${e.replan ? " (lập lại)" : ""}`, `${e.steps.length} bước, mỗi bước có done_when để host kiểm bằng code.`, e.replan ? "replan" : "");
        break;
      case "plan_step": {
        const s = plan.find((x) => x.id === e.step);
        if (s && e.ok) s.st = "done";
        if (s && e.replan_needed) s.st = "failed";
        push("host", `complete_step ${e.step}: ${e.ok ? "đạt" : "chưa đạt"}`, e.ok ? "Host kiểm done_when và đánh dấu xong." : "done_when chưa đạt; host trả lỗi nói còn thiếu gì.", e.ok ? "" : "error");
        break;
      }
      case "hook":
        if (e.decision === "deny") push("hooks", `Hook chặn ${e.name}`, `Luật ${e.rule}. Lệnh không tới server.`, "blocked");
        else if (e.decision === "approved_by_human") push("human", `Người duyệt đồng ý ${e.name}`, "Hành động khách nhìn thấy cần người bấm đồng ý từng lần.", "ok");
        else if (e.decision === "denied_by_human") push("human", `Người duyệt từ chối ${e.name}`, "Không có người đồng ý nên không chạy.", "denied");
        else if (e.decision === "allow") push("hooks", `Hook cho qua ${e.name}`, `Host thay key của model bằng ${e.idempotency_key}.`);
        break;
      case "write_intent":
        push("checkpoint", e.saved ? "Write-ahead: lưu tham số trước khi ghi" : "Write-ahead: dùng lại tham số đã lưu", e.saved ? `Key ${e.idempotency_key} và nguyên văn tham số vào write-ahead.json, trước khi gọi server.` : `Key đã có từ lượt ${e.reused_from_turn}: gửi đúng tham số lần đầu, bỏ cách viết mới của model.`, e.saved ? "" : "replay");
        break;
      case "side_effect":
        writes.push({ name: e.name, key: e.idempotency_key, replay: e.replayed_by_server, status: e.result?.status ?? e.result?.draft_id ?? "" });
        push("mcp", `Server ghi ${e.name}${e.replayed_by_server ? " (trả lại kết quả cũ)" : ""}`, e.replayed_by_server ? "Server thấy key đã dùng với cùng tham số: trả kết quả lần đầu, không ghi thêm." : `Kết quả: ${short(JSON.stringify(e.result), 120)}`, e.replayed_by_server ? "replay" : "write");
        break;
      case "tool_call": {
        if (e.name === "submit_triage" || e.outcome === "blocked" || e.outcome === "denied") break; // shown by gate / hook events
        if (["update_plan", "complete_step"].includes(e.name) && e.outcome === "ok") break;     // shown by plan events
        const node = nodeOfTool(e);
        push(node, `${e.name}: ${e.outcome}`, e.outcome === "ok" ? `${e.ms} ms.` : short(e.message, 200), e.outcome === "ok" ? "" : "error");
        break;
      }
      case "subagent_model_call":
        tokens += (e.prompt_tokens ?? 0) + (e.completion_tokens ?? 0);
        push("sub", `Agent con lượt ${e.turn}`, `"${short(e.question, 70)}" · ${e.prompt_tokens} token vào, ${e.completion_tokens} ra, ${e.ms} ms. Ngữ cảnh riêng, chỉ có search_policy_clauses.`);
        break;
      case "subagent_rejected":
        push("sub", "Host trả lại output của agent con", e.problems.join(" "), "error");
        break;
      case "subagent":
        push("sub", e.ok ? `Agent con xong: ${e.clause_ids.join(", ")}` : `Agent con không xong: ${e.reason}`, e.ok ? `${e.sub_tokens.toLocaleString("vi-VN")} token bên trong, chỉ ${e.returned_chars} ký tự trích dẫn đã kiểm về agent chính.` : "Agent chính nhận lỗi.", e.ok ? "" : "error");
        break;
      case "gate":
        if (e.pass) plan.forEach((s) => { if (s.st === "pending") s.st = "done"; });
        push("gate", e.pass ? `Gate cho qua: ${e.route}` : `Gate trả lại (${e.route})`, e.pass ? "Mọi kiểm tra bằng code đạt, kể cả đọc lại trạng thái trên server." : e.failures.join(" "), e.pass ? "ok" : "error");
        break;
      case "context":
        if (e.op === "compact_skipped") break;
        push("context", e.op === "compact" ? `Nén: ${e.dropped_messages} tin nhắn → 1 ghi chú` : `Dọn ${e.cleared} kết quả tool cũ`, `Ước lượng ~${e.est_tokens_before.toLocaleString("vi-VN")} → ~${e.est_tokens_after.toLocaleString("vi-VN")} token.`, "context");
        ctx = e.est_tokens_after;
        break;
      case "checkpoint":
        push("checkpoint", `Checkpoint lượt ${e.turn}`, `state.json + PLAN.md (${e.messages} tin nhắn, kế hoạch v${e.plan_version}, ${e.writes} lần ghi).`);
        break;
      case "exit":
        push("exit", `Dừng: ${e.reason}`, `${e.turn} lượt · ${e.tokens.toLocaleString("vi-VN")} token · $${e.cost_usd} · ${(e.elapsed_ms / 1000).toFixed(1)} giây${e.detail ? ` · ${short(e.detail, 100)}` : ""}.`, e.reason === "finished" ? "ok" : "limit");
        break;
      default: break;
    }
  }
  return { id: sc.id, title: sc.title, sub: sc.sub, lesson: sc.lesson, run: sc.run, path: `evals/${sc.dir}/runs/${sc.run}/trace.jsonl`, limits, window, steps };
}

const data = SCEN.map(build);
const tpl = readFileSync(p("docs/sim/template.html"), "utf8");
const json = JSON.stringify(data).replace(/</g, "\\u003c");
writeFileSync(p("docs/agent-sim.html"), tpl.replace("/*DATA*/[]", json));
console.log(data.map((d) => `${d.id}: ${d.steps.length} steps`).join("\n"));
