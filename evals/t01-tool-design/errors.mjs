// T01 — error catalog. Triggers every error path of every tool and checks each message is actionable:
// it names the problem, says what to do next, and leaks no stack trace. Writes ERRORS.md.
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-t01e-"));
const here = path.dirname(fileURLToPath(import.meta.url));
const conns = {
  triage: await connectClaimsDb({ transport: "memory", role: "triage_agent" }),
  auto: await connectClaimsDb({ transport: "memory", role: "triage_agent", scope: "auto" }),
  adjuster: await connectClaimsDb({ transport: "memory", role: "adjuster" }),
};
const S = { query: "", status: "any", limit: 5, cursor: "" };
const U = { claim_id: "CLM-004", new_status: "sent_to_adjuster", reason: "Kiểm tra [AUTO-1.1]", idempotency_key: "t01:CLM-004:status" };
const R = { claim_id: "CLM-021", documents: ["invoice"], message_draft: "Vui lòng bổ sung hóa đơn trong 15 ngày.", idempotency_key: "t01:CLM-021:docs" };
const cases = [
  ["triage", "search_claims", { ...S, cursor: "page2" }, "cursor không hợp lệ"],
  ["triage", "search_claims", { ...S, limit: 50 }, "limit quá lớn (schema)"],
  ["triage", "search_claims", { ...S, status: "done" }, "status ngoài enum (schema)"],
  ["triage", "get_claim", { claim_id: "CLM-999" }, "mã đúng dạng nhưng không tồn tại"],
  ["triage", "get_claim", { claim_id: "2" }, "mã sai dạng (schema)"],
  ["auto", "get_claim", { claim_id: "CLM-015" }, "hồ sơ ngoài phạm vi kết nối"],
  ["triage", "search_policy_clauses", { policy_id: "POL-X", query: "cồn", k: 2 }, "hợp đồng không tồn tại"],
  ["auto", "search_policy_clauses", { policy_id: "POL-HEALTH-001", query: "thời gian chờ", k: 2 }, "hợp đồng ngoài phạm vi"],
  ["triage", "search_policy_clauses", { policy_id: "POL-AUTO-001", query: " ", k: 2 }, "query trống"],
  ["triage", "search_policy_clauses", { policy_id: "POL-AUTO-001", query: "cồn", k: 9 }, "k quá lớn (schema)"],
  ["triage", "check_documents", { claim_id: "CLM-015", incident_type: "collision", treatment_setting: "not_applicable", injury_reported: "no" }, "loại sự việc không thuộc sản phẩm"],
  ["triage", "update_claim_status", { ...U, reason: " " }, "lý do trống"],
  ["triage", "update_claim_status", { ...U, idempotency_key: "k1" }, "khóa quá ngắn (schema)"],
  ["triage", "update_claim_status", { ...U, new_status: "approved" }, "trạng thái vượt quyền (schema)"],
  ["triage", "update_claim_status", "CONFLICT", "trùng khóa, khác tham số"],
  ["triage", "request_documents", { ...R, documents: [] }, "không có giấy tờ nào (schema)"],
  ["triage", "request_documents", { ...R, message_draft: "Anh chị sẽ được bồi thường đầy đủ." }, "lời nhắn hứa bồi thường"],
  ["adjuster", "approve_payout", { claim_id: "CLM-001", amount_vnd: 100, approver_id: "ADJ-99", idempotency_key: "t01:CLM-001:pay" }, "người duyệt không có quyền"],
];
const NEXT_STEP = /Gọi|gọi|Dùng|dùng|Lấy|lấy|Chọn|Viết lại|Thử lại|Không thử lại|Nêu|Ghi|phải|cần|tối đa|tối thiểu|chuyển|Gửi|một trong/;
const rows = [];
for (const [conn, tool, args0, label] of cases) {
  let args = args0;
  if (args0 === "CONFLICT") {
    await conns[conn].call(tool, U);
    args = { ...U, new_status: "documents_requested" };
  }
  const r = await conns[conn].call(tool, args);
  const msg = r.text.replace(/^MCP error -?\d+: /, "");
  const checks = {
    is_error: r.isError,
    says_next_step: NEXT_STEP.test(msg),
    no_stack_trace: !/\n\s+at |node:internal|\.mjs:\d+/.test(msg),
    short: msg.length <= 400,
  };
  rows.push({ tool, label, msg, checks, ok: Object.values(checks).every(Boolean) });
}
for (const c of Object.values(conns)) await c.close();
const bad = rows.filter((r) => !r.ok);
const md = [
  "# T01 error catalog", "",
  `${rows.length} error paths triggered on the real server; **${rows.length - bad.length}/${rows.length} actionable** (is_error, says what to do next, no stack trace, ≤ 400 chars).`, "",
  "| tool | situation | message the model receives | ok |", "|---|---|---|---|",
  ...rows.map((r) => `| \`${r.tool}\` | ${r.label} | ${r.msg.replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 220)} | ${r.ok ? "✅" : `❌ ${Object.entries(r.checks).filter(([, v]) => !v).map(([k]) => k).join(",")}`} |`),
].join("\n");
writeFileSync(path.join(here, "ERRORS.md"), md + "\n");
console.log(md);
process.exit(bad.length ? 1 : 0);
