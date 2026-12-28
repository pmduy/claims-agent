// Answer an adjuster question. Usage:
//   node --env-file=.env src/cli/run-orch.mjs "So sánh CLM-006 và CLM-007: hồ sơ nào cần thẩm định viên xem trước?" [--judge-model deepseek-v4-pro] [--quiet]
//   --tamper-memo corrupts the first synthesis draft (evaluator-loop demo)
//   --threshold 0.99 --max-rounds 3 · --max-tokens 40000 · --max-subtasks 2 override the limits for a demo
//   --fault "submit_plan:http_429:1" injects faults (where:fault:times; where = regex on the system prompt
//   or a tool name such as report_documents) to see retries, the circuit breaker and degradation
import { connectClaimsDb } from "../agent/mcp-bridge.mjs";
import { answerRequest } from "../orch/orchestrator.mjs";
import { faultyChat } from "../orch/resilience.mjs";
import { loadConfig } from "../agent/runtime/config.mjs";
import { deepseekChat } from "../lib/providers/deepseek.mjs";
import { p } from "../lib/paths.mjs";

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const request = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--")));
if (!request) { console.error('Cần câu hỏi, ví dụ: "Tóm tắt CLM-006 cho thẩm định viên"'); process.exit(2); }
const rules = argv.flatMap((a, i) => a === "--fault" ? [argv[i + 1]] : []).map((spec) => { const [where, fault, times] = spec.split(":"); return { fault, times: times ? Number(times) : 1, match: (args, tag) => new RegExp(where, "i").test(tag) || (args.tools ?? []).some((t) => new RegExp(where, "i").test(t.function.name)) }; });
// --tamper-memo: the FIRST real synthesis draft gets an invented amount and loses its gaps, to show the
// code checks + judge catch it and the revision round fixes it (O03 before/after).
if (argv.includes("--tamper-memo")) rules.push({ times: 1, match: (a) => a.tools?.some((t) => t.function.name === "submit_memo"), transform: (r) => {
  const c = r.message?.tool_calls?.find((x) => x.function.name === "submit_memo");
  if (!c) return r;
  try { const m = JSON.parse(c.function.arguments); m.points.push({ text: "Khách đã được chấp thuận tạm ứng 35.000.000 đồng theo AUTO-9.1.", sources: [m.points[0]?.sources?.[0] ?? "s1"] }); m.gaps = []; c.function.arguments = JSON.stringify(m); } catch {}
  return r;
} });
const chat = rules.length ? faultyChat(deepseekChat, rules) : deepseekChat;
const db = await connectClaimsDb({ transport: "stdio", role: "auditor" });
const quiet = argv.includes("--quiet");
const show = (e) => {
  if (quiet) return;
  const tag = e.subtask ? `[${e.subtask}] ` : "";
  if (e.type === "route") console.log(`route → ${e.route} (${e.why})`);
  else if (e.type === "plan") { console.log(`plan (${e.source}): ${e.kept}/${e.proposed} phần việc — ${e.rationale ?? e.reason ?? ""}`); for (const s of e.subtasks) console.log(`  ${s.id} ${s.worker} ${s.claim_id}: ${s.question}`); for (const d of e.dropped) console.log(`  bỏ: ${d.worker} ${d.claim_id} — ${d.why}`); }
  else if (e.type === "delegate") console.log(`${tag}giao ${e.worker} ${e.claim_id} (lần ${e.attempt})`);
  else if (e.type === "worker_done") console.log(`${tag}xong ok=${e.ok} ${e.reason ?? ""} ${e.tokens} tok → ${e.returned_chars} ký tự`);
  else if (e.type === "call_error") console.log(`${e.label}: lỗi ${e.reason} (${e.kind}) lần ${e.attempt}, breaker=${e.breaker}`);
  else if (e.type === "retry") console.log(`${e.label}: thử lại lần ${e.attempt} sau ${e.wait_ms} ms`);
  else if (e.type === "circuit_open") console.log(`${e.label}: circuit breaker MỞ — không gọi`);
  else if (e.type === "evaluation") console.log(`chấm vòng ${e.round}: ${e.score} ${JSON.stringify(e.parts)}${e.violations.length ? "\n  " + e.violations.join("\n  ") : ""}`);
  else if (e.type === "judge_fallback") console.log(`judge ${e.from} lỗi (${e.reason}) → chấm bằng ${e.to}`);
  else if (e.type === "exit") console.log(`exit route=${e.route} status=${e.status} score=${e.score} tokens=${e.tokens} $${e.cost_usd} ${e.seconds}s`);
};
try {
  const r = await answerRequest({ request, chat, db, cfg: loadConfig(), runsDir: p("runs"), onEvent: show, models: arg("--judge-model") ? { judge: arg("--judge-model") } : {},
    opts: { ...(arg("--threshold") ? { evaluator: { threshold: Number(arg("--threshold")), maxRounds: Number(arg("--max-rounds", 3)) } } : {}), ...(arg("--max-tokens") || arg("--max-seconds") ? { budget: { ...(arg("--max-tokens") ? { maxTokens: Number(arg("--max-tokens")) } : {}), ...(arg("--max-seconds") ? { maxSeconds: Number(arg("--max-seconds")) } : {}) } } : {}), ...(arg("--max-subtasks") ? { maxSubtasks: Number(arg("--max-subtasks")) } : {}) } });
  console.log(r.memo ? JSON.stringify(r.memo, null, 1) : r.answer);
} finally { await db.close(); }
