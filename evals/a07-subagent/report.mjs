// A07 — what the subagent did across all live runs, plus one delegation shown in full.
import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { p } from "../../src/lib/paths.mjs";

const all = [];
for (const d of readdirSync(p("evals"))) {
  const runs = p("evals", d, "runs");
  if (!existsSync(runs)) continue;
  for (const r of readdirSync(runs)) {
    const f = path.join(runs, r, "trace.jsonl");
    if (existsSync(f)) all.push({ dir: d, run: r, ev: readFileSync(f, "utf8").trim().split("\n").map(JSON.parse) });
  }
}
const subs = all.flatMap((t) => t.ev.filter((e) => e.type === "subagent").map((e) => ({ ...e, dir: t.dir })));
const ok = subs.filter((s) => s.ok);
const turns = all.flatMap((t) => t.ev.filter((e) => e.type === "model_call" && (e.tool_calls ?? []).filter((n) => n === "research_policy").length >= 2));
const rej = all.flatMap((t) => t.ev.filter((e) => e.type === "subagent_rejected"));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// one delegation in full: first a03 run with two parallel research_policy calls
const pick = all.find((t) => t.dir === "a07-subagent" && t.ev.some((e) => e.type === "model_call" && (e.tool_calls ?? []).filter((n) => n === "research_policy").length >= 2)) ?? all[0];
const stateFile = p("runs", pick.run, "state.json");
const st = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null;
const delegCalls = pick.ev.filter((e) => e.type === "tool_call" && e.name === "research_policy");
const turn = delegCalls[0]?.turn;
const detail = pick.ev.filter((e) => e.turn === turn && /^(model_call|subagent_model_call|subagent_rejected|subagent|tool_call)$/.test(e.type)).map((e) => {
  if (e.type === "model_call") return `- **agent chính** lượt ${e.turn}: gọi song song ${e.tool_calls.join(", ")}`;
  if (e.type === "subagent_model_call") return `  - agent con ("${e.question.slice(0, 60)}…") lượt ${e.turn}: ${e.prompt_tokens} token vào, ${e.completion_tokens} ra, ${e.ms} ms`;
  if (e.type === "subagent_rejected") return `  - **host trả lại** cho agent con: ${e.problems.join(" ")}`;
  if (e.type === "subagent") return `  - kết quả đã kiểm về agent chính: ${e.ok ? `${e.clause_ids.join(", ")} — ${e.sub_tokens} token bên trong agent con, ${e.returned_chars} ký tự trả về` : e.reason}`;
  if (e.type === "tool_call") return `  - tool_result \`${e.id}\` (${e.name}) ${e.outcome}, ${e.ms} ms`;
  return "";
});
// what the main agent received, from the trace (the copy in state.json may have been cleared later)
const returned = pick.ev.filter((e) => e.type === "subagent" && e.ok && e.findings).map((e) => JSON.stringify({ question: e.question, findings: e.findings, verified_by_host: true })).slice(0, 2);

const md = `# A07 — agent con research_policy

## Mô tả

| | |
|---|---|
| Tên | \`research_policy\` (host tool; code: [src/agent/runtime/subagent.mjs](../../src/agent/runtime/subagent.mjs)) |
| Việc | Trả lời MỘT câu hỏi về hợp đồng của hồ sơ đang xét, kèm trích dẫn nguyên văn |
| Ngữ cảnh | Riêng: system ngắn + câu hỏi. Không thấy hội thoại, mô tả của khách hay kế hoạch của agent chính |
| Tool | 2: \`search_policy_clauses\` (policy_id do host cố định, agent con không đổi được) và \`report_findings\` (để kết thúc) |
| Output | \`{findings: [{clause_id, quote, relevance: covers \\| excludes \\| requires_documents \\| limits \\| not_relevant}], summary}\` |
| Kiểm | Host kiểm bằng code trước khi trả về: điều khoản có trong hợp đồng, quote 10–300 ký tự và là nguyên văn của chính điều khoản đó. Sai → trả lại cho agent con (tối đa 2 lần), rồi báo lỗi cho agent chính |
| Giới hạn | 4 lượt, 2.000 token mỗi lượt, cùng deadline và ngân sách token còn lại của lần chạy cha |
| Song song | Agent chính được dặn gọi song song khi có 2 câu hỏi **độc lập** (phạm vi / loại trừ). Các lời gọi trong cùng lượt chạy bằng \`Promise.all\`; agent con không ghi gì nên không tranh chấp |
| Vì sao tách | Kết quả tìm điều khoản dài (mỗi lần 4–8 điều khoản nguyên văn). Để trong agent con thì agent chính chỉ nhận vài trích dẫn đã kiểm. Agent chính không có search_policy_clauses |

## Số liệu từ ${all.length} lần chạy thật

| chỉ số | giá trị |
|---|---|
| lần giao việc | ${subs.length} (${ok.length} trả kết quả đã kiểm, ${subs.length - ok.length} không: ${[...new Set(subs.filter((s) => !s.ok).map((s) => s.reason))].join(", ")}) |
| lượt agent chính gọi ≥ 2 agent con song song | ${turns.length} |
| lần host trả lại output của agent con | ${rej.length} |
| token trung bình bên trong một agent con | ${Math.round(mean(ok.map((s) => s.sub_tokens)))} |
| ký tự trung bình trả về agent chính | ${Math.round(mean(ok.map((s) => s.returned_chars)))} (≈ ${Math.round(mean(ok.map((s) => s.returned_chars)) / 3)} token) |
| ngữ cảnh agent con (ký tự, trung bình) | ${Math.round(mean(ok.map((s) => s.sub_context_chars)))} — phần này không vào ngữ cảnh agent chính |

## Một lần giao việc đầy đủ — ${pick.dir}/${pick.run}

${detail.join("\n")}

Kết quả agent chính nhận được (nguyên văn tool_result):

${returned.map((r) => "```json\n" + JSON.stringify(JSON.parse(r), null, 1) + "\n```").join("\n\n")}

Trace đầy đủ: [../${pick.dir}/runs/${pick.run}/trace.jsonl](../${pick.dir}/runs/${pick.run}/trace.jsonl)
`;
writeFileSync(p("evals/a07-subagent/SUBAGENT-LOG.md"), md);
console.log(md.slice(0, 3500));
