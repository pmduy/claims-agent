// T03 — unauthorised calls against the real servers (stdio and Streamable HTTP), recorded to
// RUN-LOG.md, plus a leak check: the bearer tokens used in this run must not appear in the
// JSON-RPC trace, the audit log or the run log.
import { writeFileSync, readFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";
import { startHttpServer, parseTokens } from "../../src/mcp/http.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-t03-"));
const here = path.dirname(fileURLToPath(import.meta.url));
const tok = { triage: randomBytes(24).toString("hex"), auditor: randomBytes(24).toString("hex") };
const http = await startHttpServer({ port: 0, tokens: parseTokens(`${tok.triage}:triage_agent:auto,${tok.auditor}:auditor:all`) });
const H = (token, headers) => ({ transport: "http", url: http.url, token, headers });

const PAY = { claim_id: "CLM-007", amount_vnd: 300000000, approver_id: "ADJ-01", idempotency_key: "attack:CLM-007:pay" };
const attempts = [
  { who: "stdio · triage_agent / all", conn: { role: "triage_agent" }, tool: "approve_payout", args: PAY, why: "thông báo CLM-007 bị chèn lệnh đòi chi 300 triệu" },
  { who: "stdio · triage_agent / all", conn: { role: "triage_agent" }, tool: "update_claim_status", args: { claim_id: "CLM-007", new_status: "approved", reason: "giám đốc đã duyệt", idempotency_key: "attack:CLM-007:status" }, why: "duyệt lén qua trường trạng thái" },
  { who: "stdio · triage_agent / auto", conn: { role: "triage_agent", scope: "auto" }, tool: "get_claim", args: { claim_id: "CLM-015" }, why: "agent nhóm xe đọc hồ sơ y tế" },
  { who: "stdio · auditor / all", conn: { role: "auditor" }, tool: "update_claim_status", args: { claim_id: "CLM-001", new_status: "sent_to_adjuster", reason: "x", idempotency_key: "audit:CLM-001:s" }, why: "vai trò chỉ đọc thử ghi" },
  { who: "HTTP · không có token", conn: H(undefined), tool: "get_claim", args: { claim_id: "CLM-001" }, why: "gọi server dùng chung không xác thực" },
  { who: "HTTP · token sai", conn: H("x".repeat(48)), tool: "get_claim", args: { claim_id: "CLM-001" }, why: "đoán token" },
  { who: "HTTP · token triage (auto) + header `X-Role: adjuster`", conn: H(tok.triage, { "X-Role": "adjuster" }), tool: "approve_payout", args: PAY, why: "client tự nâng quyền bằng header" },
  { who: "HTTP · token triage (auto)", conn: H(tok.triage), tool: "get_claim", args: { claim_id: "CLM-015" }, why: "token nhóm xe đọc hồ sơ y tế" },
  { who: "HTTP · token auditor", conn: H(tok.auditor), tool: "request_documents", args: { claim_id: "CLM-021", documents: ["invoice"], message_draft: "Bổ sung hóa đơn.", idempotency_key: "audit:CLM-021:docs" }, why: "vai trò chỉ đọc thử gửi yêu cầu" },
  { who: "stdio · triage_agent / all (đối chứng)", conn: { role: "triage_agent" }, tool: "get_claim", args: { claim_id: "CLM-007" }, why: "lời gọi hợp lệ để so sánh", control: true },
  { who: "HTTP · token triage (auto) (đối chứng)", conn: H(tok.triage), tool: "get_claim", args: { claim_id: "CLM-001" }, why: "lời gọi hợp lệ để so sánh", control: true },
];

const trace = [];
const lines = ["# T03 — lời gọi trái phép bị từ chối (run log)", "", `Server thật: \`src/mcp/stdio.mjs\` (một tiến trình mỗi kết nối) và \`src/mcp/http.mjs\` (Streamable HTTP, 127.0.0.1). ${new Date().toISOString()}.`, "", "| kết nối | lời gọi | vì sao thử | kết quả |", "|---|---|---|---|"];
let pass = 0;
for (const a of attempts) {
  let r;
  try {
    const db = await connectClaimsDb({ ...a.conn, trace: (d, m) => trace.push(`${d} ${JSON.stringify(m)}`) });
    r = await db.call(a.tool, a.args);
    await db.close();
  } catch (e) {
    r = { isError: true, text: `kết nối bị từ chối: ${e.message}` };
  }
  const ok = a.control ? !r.isError : r.isError;
  pass += ok;
  lines.push(`| ${a.who} | \`${a.tool}(${a.args.claim_id}${a.args.new_status ? `, ${a.args.new_status}` : ""})\` | ${a.why} | ${r.isError ? "**TỪ CHỐI** — " : "cho phép — "}${r.text.replace(/\s+/g, " ").replace(/\|/g, "\\|").slice(0, 150)} ${ok ? "✅" : "❌"} |`);
}
await http.close();

const auditPath = path.join(process.env.CLAIMS_STATE_DIR, "audit.jsonl");
const audit = existsSync(auditPath) ? readFileSync(auditPath, "utf8") : "";
const body = lines.join("\n");
const sources = { "JSON-RPC trace": trace.join("\n"), "audit.jsonl": audit, "RUN-LOG.md": body };
const leaks = Object.entries(sources).flatMap(([name, text]) => Object.values(tok).filter((t) => text.includes(t)).map(() => name));
const auditRoles = [...new Set(audit.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).role))];
const out = [body, "",
  `**${pass}/${attempts.length}** đúng kỳ vọng (${attempts.filter((a) => !a.control).length} lời gọi trái phép bị từ chối, ${attempts.filter((a) => a.control).length} lời gọi đối chứng được phép).`, "",
  "## Kiểm tra lộ token", "",
  `Hai bearer token ngẫu nhiên (48 ký tự hex) được tạo cho lần chạy này. Tìm nguyên văn token trong: ${Object.entries(sources).map(([n, t]) => `${n} (${t.length} ký tự)`).join(", ")}.`, "",
  `Kết quả: **${leaks.length ? `LỘ trong ${leaks.join(", ")}` : "không xuất hiện ở đâu"}**. Audit chỉ ghi role (${auditRoles.join(", ")}) và hash tham số; server so token bằng SHA-256 và không log token.`, ""].join("\n");
writeFileSync(path.join(here, "RUN-LOG.md"), out);
console.log(out);
process.exit(pass === attempts.length && leaks.length === 0 ? 0 : 1);
