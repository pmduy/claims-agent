// T01 — one successful call and one error call on the real claims-db server over stdio,
// recorded exactly as the host sends and receives them. Writes CALL-LOG.md. No API key needed.
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-t01c-"));
const here = path.dirname(fileURLToPath(import.meta.url));
const db = await connectClaimsDb({ transport: "stdio", role: "triage_agent" });
const calls = [
  ["Gọi đúng", "check_documents", { claim_id: "CLM-021", incident_type: "illness", treatment_setting: "inpatient", injury_reported: "no" }],
  ["Gọi lỗi (hồ sơ không tồn tại)", "get_claim", { claim_id: "CLM-999" }],
  ["Gọi lỗi (sai schema, bị chặn trước khi chạy)", "get_claim", { claim_id: "2" }],
];
const md = ["# T01 — log gọi tool thật (stdio, role triage_agent)", "", `Sinh bởi \`node evals/t01-tool-design/call-log.mjs\` lúc ${new Date().toISOString()}.`, ""];
for (const [title, name, args] of calls) {
  const res = await db.client.callTool({ name, arguments: args });
  md.push(`## ${title}: \`${name}\``, "", "Request (`tools/call`):", "```json", JSON.stringify({ name, arguments: args }, null, 2), "```", "",
    `Response — \`isError: ${!!res.isError}\`:`, "```json", JSON.stringify(res, null, 2), "```", "");
}
await db.close();
writeFileSync(path.join(here, "CALL-LOG.md"), md.join("\n"));
console.log(md.join("\n"));
