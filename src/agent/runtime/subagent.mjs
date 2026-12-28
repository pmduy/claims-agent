// A07 — research_policy: a subagent with its own fresh context and one read tool
// (search_policy_clauses, policy id pinned by the host). It must finish with report_findings.
// The host verifies the report in code (clause exists, quote is verbatim from that clause) before
// anything reaches the main agent; only the short verified findings go back, not the search results.
import { loadPolicy } from "../../lib/data.mjs";

export const RESEARCH_TOOL = {
  type: "function",
  function: {
    name: "research_policy",
    description: "Giao MỘT câu hỏi về hợp đồng cho agent con (ngữ cảnh riêng, chỉ đọc điều khoản). Trả về các điều khoản liên quan kèm trích dẫn nguyên văn đã được host kiểm. Hai câu hỏi độc lập (phạm vi, loại trừ) có thể gọi song song.",
    parameters: { type: "object", properties: { question: { type: "string", description: "Câu hỏi cụ thể, ví dụ: Thiệt hại động cơ do thủy kích có được bồi thường không?" } }, required: ["question"], additionalProperties: false },
  },
};

const REPORT_TOOL = {
  type: "function",
  function: {
    name: "report_findings",
    description: "Trả kết quả cuối. Mỗi điều khoản kèm đoạn trích NGUYÊN VĂN (10–300 ký tự) từ text của chính điều khoản đó.",
    parameters: {
      type: "object",
      properties: {
        findings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              clause_id: { type: "string" },
              quote: { type: "string" },
              relevance: { type: "string", enum: ["covers", "excludes", "requires_documents", "limits", "not_relevant"] },
            },
            required: ["clause_id", "quote", "relevance"],
            additionalProperties: false,
          },
        },
        summary: { type: "string", description: "1–2 câu trả lời câu hỏi" },
      },
      required: ["findings", "summary"],
      additionalProperties: false,
    },
  },
};

const norm = (s) => String(s).normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export function verifyFindings(report, policy) {
  const problems = [];
  if (!Array.isArray(report?.findings) || typeof report?.summary !== "string") return ["report_findings cần findings (mảng) và summary (chuỗi)."];
  const relevant = report.findings.filter((f) => f.relevance !== "not_relevant");
  if (!relevant.length) problems.push("không có điều khoản liên quan nào; tìm thêm hoặc nêu điều khoản gần nhất.");
  for (const f of report.findings) {
    const c = policy.clauses.find((x) => x.id === f.clause_id);
    if (!c) { problems.push(`${f.clause_id}: không có trong hợp đồng ${policy.policy_id}.`); continue; }
    if (String(f.quote).length < 10 || String(f.quote).length > 300) problems.push(`${f.clause_id}: quote cần 10–300 ký tự.`);
    else if (!norm(c.text).includes(norm(f.quote))) problems.push(`${f.clause_id}: quote không phải nguyên văn của điều khoản này; chép đúng từng chữ.`);
  }
  return problems;
}

export async function researchPolicy({ chat, model, question, policyId, db, emit, maxTurns = 4, deadline = Infinity, tokenLeft = Infinity }) {
  const policy = loadPolicy(policyId);
  const search = db.openaiTools.find((t) => t.function.name === "search_policy_clauses");
  const tools = [search, REPORT_TOOL];
  const messages = [
    { role: "system", content: "Bạn là agent con tra cứu điều khoản hợp đồng bảo hiểm (dữ liệu giả lập). Chỉ dùng search_policy_clauses (có thể gọi 1–3 lần với từ khóa khác nhau), rồi gọi report_findings. Trích dẫn phải chép nguyên văn từ text của điều khoản. Không suy đoán ngoài điều khoản." },
    { role: "user", content: `Hợp đồng ${policyId}. Câu hỏi: ${question}` },
  ];
  const usage = { prompt: 0, completion: 0, cache_hit: 0, calls: 0 };
  let rejections = 0;
  for (let t = 1; t <= maxTurns; t++) {
    // the parent's budgets apply inside the subagent too: stop before a call that would start late or over budget
    if (Date.now() >= deadline) return { ok: false, reason: "time_limit", usage, turns: t - 1, rejections };
    if (usage.prompt + usage.completion >= tokenLeft) return { ok: false, reason: "token_budget", usage, turns: t - 1, rejections };
    const started = Date.now();
    const r = await chat({ model, messages, tools, tool_choice: "auto", max_tokens: 2000, timeoutMs: Math.max(1000, Math.min(60000, deadline - Date.now())) });
    if (!r.ok) return { ok: false, reason: Date.now() >= deadline ? "time_limit" : `subagent_api_error: ${r.reason}`, usage, turns: t };
    usage.prompt += r.usage?.prompt_tokens ?? 0;
    usage.completion += r.usage?.completion_tokens ?? 0;
    usage.cache_hit += r.usage?.prompt_cache_hit_tokens ?? 0;
    usage.calls++;
    emit("subagent_model_call", { turn: t, ms: Date.now() - started, prompt_tokens: r.usage?.prompt_tokens, completion_tokens: r.usage?.completion_tokens, finish: r.finish });
    const calls = r.message.tool_calls ?? [];
    messages.push({ role: "assistant", content: r.message.content ?? "", ...(calls.length ? { tool_calls: calls } : {}) });
    if (!calls.length) { messages.push({ role: "user", content: "Gọi report_findings để trả kết quả." }); continue; }
    let final = null;
    for (const c of calls) {
      let args = {};
      try { args = JSON.parse(c.function.arguments || "{}"); } catch { messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify({ is_error: true, message: "Tham số không phải JSON hợp lệ." }) }); continue; }
      if (c.function.name === "search_policy_clauses") {
        const res = await db.call("search_policy_clauses", { policy_id: policyId, query: String(args.query ?? question), k: Math.min(Math.max(Number(args.k) || 4, 1), 8) });
        messages.push({ role: "tool", tool_call_id: c.id, content: res.isError ? JSON.stringify({ is_error: true, message: res.text }) : res.text });
      } else if (c.function.name === "report_findings") {
        const problems = verifyFindings(args, policy);
        if (problems.length) {
          rejections++;
          emit("subagent_rejected", { problems });
          messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify({ is_error: true, message: `Host kiểm không đạt: ${problems.join(" ")}` }) });
        } else {
          final = args;
          messages.push({ role: "tool", tool_call_id: c.id, content: "ok" });
        }
      } else {
        messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify({ is_error: true, message: `Tool ${c.function.name} không có; dùng search_policy_clauses hoặc report_findings.` }) });
      }
    }
    if (final) {
      const findings = final.findings.filter((f) => f.relevance !== "not_relevant");
      return { ok: true, findings, summary: final.summary, usage, turns: t, rejections, context_chars: messages.reduce((n, m) => n + (m.content?.length ?? 0), 0) };
    }
    if (rejections >= 2) return { ok: false, reason: "subagent_failed_verification", usage, turns: t, rejections };
  }
  return { ok: false, reason: "subagent_turn_cap", usage, turns: maxTurns, rejections };
}
