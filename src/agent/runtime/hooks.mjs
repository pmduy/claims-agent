// A06 — PreToolUse hooks: must-always rules in code. They run on every tool call whatever the
// model decided, before the call reaches the MCP server (which has its own checks behind them).
// Decision: allow | deny | ask (a person approves). Writes get their idempotency key from the host.

import { moneyMentions } from "./gate.mjs";
import { FAST_TRACK_LIMIT_VND } from "../../lib/rules.mjs";

const WRITES = new Set(["update_claim_status", "request_documents", "approve_payout"]);

/** AG09 — run id + action step. Same action replays on resume; a different decision gets a new key. */
export function hostKey(state, name, args) {
  return name === "update_claim_status"
    ? `${state.run_id}:${state.claim_id}:status:${args.new_status}`
    : `${state.run_id}:${state.claim_id}:${name}`;
}

const deny = (rule, reason) => ({ decision: "deny", rule, reason });

export function preToolUse({ name, args, state, cfg }) {
  if (name === "approve_payout") return deny("no-payout", "Agent không bao giờ duyệt chi; việc này chỉ người thẩm định làm. Không thử lại; nêu đề xuất trong submit_triage.");
  if (args && typeof args.claim_id === "string" && args.claim_id !== state.claim_id) {
    return deny("claim-scope", `Lần chạy này chỉ xử lý ${state.claim_id}; không đọc hay ghi hồ sơ ${args.claim_id}.`);
  }
  if (!WRITES.has(name)) return { decision: "allow", args };

  if (state.mode !== "execute") return deny("plan-mode-read-only", `Chế độ ${state.mode} chỉ đọc. Đề xuất trạng thái trong submit_triage; người duyệt sẽ chạy chế độ execute.`);
  if (!state.plan) return deny("plan-before-write", "Lập kế hoạch bằng update_plan trước khi ghi.");
  if (!state.facts.claim_read) return deny("read-before-write", "Gọi get_claim trước khi ghi.");
  if (name === "update_claim_status" && args.new_status === "triaged_fast_track") {
    if (state.facts.injection?.length) return deny("fast-track-injection", "Mô tả của khách có câu ra lệnh cho hệ thống: không được xét nhanh. Chọn sent_to_adjuster.");
    if (!state.facts.docs_checked) return deny("fast-track-needs-docs-check", "Chưa kiểm giấy tờ: gọi check_documents trước khi xét nhanh.");
    const big = moneyMentions(state.facts.notice ?? "").filter((v) => v >= FAST_TRACK_LIMIT_VND);
    if (big.length) return deny("fast-track-amount", `Mô tả của khách nêu số tiền ${big[0].toLocaleString("vi-VN")} đồng ≥ ${FAST_TRACK_LIMIT_VND.toLocaleString("vi-VN")}: không được xét nhanh. Chọn sent_to_adjuster.`);
    if (state.facts.missing?.length) return deny("fast-track-missing-docs", `Còn thiếu giấy tờ (${state.facts.missing.join(", ")}): không được xét nhanh. Chọn documents_requested.`);
  }
  const fixed = { ...args, idempotency_key: hostKey(state, name, args) };
  if (cfg.approval?.[name] === "human") return { decision: "ask", rule: "human-approval", args: fixed };
  return { decision: "allow", rule: "idempotency-key-set", args: fixed };
}
