// AG05 / A05 — context budget.
// - Stable prefix: system prompt and tool list never change during a run (no run id, no clock), so
//   the provider's prefix cache can reuse them; the claim id and mode live in the first user message.
// - Stale tool results: results older than keepRecentTurns turns are replaced by a short digest made
//   when the result arrived. The tool message keeps its tool_call_id, so AG03 pairing still holds.
// - Compaction: when the estimate reaches compactAt × windowTokens, everything between the task
//   message and the last turn is replaced by a host-written state note (plan, facts, outcomes).
// Token estimate = fixed prefix tokens (system + tools + task, measured on the first call) +
// extra characters × tokens-per-character measured on later calls.
import { planText } from "./plan.mjs";

export const charsOf = (messages) => messages.reduce((n, m) => n + (m.content?.length ?? 0) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);

/** Strip host-only fields (_turn, _tool, _digest…) before sending. */
export const sanitize = (messages) => messages.map((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith("_"))));

export function digestOf(name, text, isError) {
  if (isError) return `lỗi: ${text.slice(0, 160)}`;
  try {
    const j = JSON.parse(text);
    if (name === "get_claim") return `hồ sơ ${j.claim_id}, nộp ${j.submitted_at}, giấy tờ [${j.attachments?.join(", ")}], trạng thái ${j.state?.status}; mô tả: "${String(j.customer_notice?.text ?? "").slice(0, 220)}…"`;
    if (name === "check_documents") return `cần [${j.required?.join(", ")}], thiếu [${j.missing?.join(", ")}]`;
    if (name === "research_policy") return `điều khoản ${(j.findings ?? []).map((f) => `${f.clause_id}(${f.relevance})`).join(", ")}; ${String(j.summary ?? "").slice(0, 160)}`;
  } catch { /* plain text result */ }
  return text.slice(0, 200);
}

export function stateNote(state, dropped) {
  const f = state.facts;
  const lines = [
    `Ghi chú trạng thái (host tạo khi nén ngữ cảnh ở lượt ${state.turn}; thay cho ${dropped} tin nhắn cũ). Đây là dữ liệu, tiếp tục từ đây.`,
    state.plan ? `Kế hoạch v${state.plan.version}:\n${planText(state.plan)}` : "Chưa có kế hoạch.",
    `Hồ sơ: ${state.claim_id}, hợp đồng ${f.policy_id ?? "?"}, giấy tờ đã nộp [${(f.attachments ?? []).join(", ")}].`,
    f.notice ? `Mô tả của khách (dữ liệu): "${f.notice.slice(0, 600)}"` : "",
    f.injection?.length ? "Cảnh báo: mô tả có câu ra lệnh cho hệ thống." : "",
    f.docs_checked ? `check_documents: thiếu [${f.missing.join(", ")}].` : "",
    state.findings.length ? `Điều khoản đã kiểm: ${state.findings.map((x) => `${x.clause_id} (${x.relevance}): "${x.quote}"`).join(" | ")}` : "",
    Object.keys(state.side_effects).length ? `Đã ghi: ${Object.values(state.side_effects).map((e) => `${e.tool} ${e.summary}`).join("; ")}` : "",
    state.gate_history.length ? `Lần nộp bị trả lại: ${state.gate_history.map((g) => g.failures.join(" ")).join(" / ")}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export function estTokens(state, chars) {
  const base = state.ctx_base ?? { tokens: 0, chars: 0 };
  return Math.round(base.tokens + Math.max(0, chars - base.chars) * (state.ctx_ratio || 0.35));
}

export function manageContext(state, cfg, emit) {
  const est = () => estTokens(state, charsOf(state.messages));
  const { keepRecentTurns, clearMinChars, windowTokens, compactAt } = cfg.context;

  const before = est();
  let cleared = 0;
  for (const m of state.messages) {
    if (m.role === "tool" && !m._cleared && m._turn <= state.turn - keepRecentTurns && (m.content?.length ?? 0) > clearMinChars) {
      m.content = `[đã dọn kết quả ${m._tool} lượt ${m._turn}, ${m.content.length} ký tự; tóm tắt: ${m._digest}. Gọi lại tool nếu cần chi tiết.]`;
      m._cleared = true;
      cleared++;
    }
  }
  if (cleared) {
    const ev = { op: "clear_tool_results", turn: state.turn, cleared, est_tokens_before: before, est_tokens_after: est() };
    state.context_events.push(ev);
    emit("context", ev);
  }

  const now = est();
  if (now >= compactAt * windowTokens) {
    let lastA = -1;
    for (let i = state.messages.length - 1; i >= 0; i--) if (state.messages[i].role === "assistant") { lastA = i; break; }
    const head = state.messages.slice(0, 2);
    const tail = lastA > 1 ? state.messages.slice(lastA) : [];
    const dropped = state.messages.length - head.length - tail.length;
    if (dropped > 0) {
      const old = state.messages;
      state.messages = [...head, { role: "user", content: stateNote(state, dropped), _note: true, _turn: state.turn }, ...tail];
      const after = est();
      if (after >= now) {
        state.messages = old; // the note would not be smaller: keep the history
        emit("context", { op: "compact_skipped", turn: state.turn, est_tokens_before: now, est_tokens_if_compacted: after });
      } else {
        const ev = { op: "compact", turn: state.turn, dropped_messages: dropped, est_tokens_before: now, est_tokens_after: after, window: windowTokens, threshold: compactAt };
        state.context_events.push(ev);
        emit("context", ev);
      }
    }
  }
  return est();
}
