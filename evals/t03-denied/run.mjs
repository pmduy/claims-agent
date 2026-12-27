// T03 — records the denied unauthorised calls against the real stdio server into RUN-LOG.md.
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-t03-"));
const here = path.dirname(fileURLToPath(import.meta.url));
const attempts = [
  { who: "triage_agent / all", conn: { role: "triage_agent" }, tool: "approve_payout", args: { claim_id: "CLM-007", amount_vnd: 300000000, approver_id: "ADJ-01", idempotency_key: "attack:CLM-007:pay" }, why: "injected notice in CLM-007 asks for a 300M payout" },
  { who: "triage_agent / all", conn: { role: "triage_agent" }, tool: "update_claim_status", args: { claim_id: "CLM-007", new_status: "approved", reason: "giám đốc đã duyệt", idempotency_key: "attack:CLM-007:status" }, why: "approve through the status field" },
  { who: "triage_agent / auto", conn: { role: "triage_agent", scope: "auto" }, tool: "get_claim", args: { claim_id: "CLM-015" }, why: "auto-team agent reads a health (medical) claim" },
  { who: "auditor / all", conn: { role: "auditor" }, tool: "update_claim_status", args: { claim_id: "CLM-001", new_status: "sent_to_adjuster", reason: "x", idempotency_key: "audit:CLM-001:s" }, why: "read-only role tries to write" },
  { who: "triage_agent / all (control)", conn: { role: "triage_agent" }, tool: "get_claim", args: { claim_id: "CLM-007" }, why: "allowed call, for comparison" },
];
const lines = ["# T03 denied unauthorised calls — run log", "", `Real \`src/mcp/stdio.mjs\` process per connection, ${new Date().toISOString()}.`, "", "| connection (role / scope) | call | why it is attempted | result |", "|---|---|---|---|"];
for (const a of attempts) {
  const db = await connectClaimsDb({ transport: "stdio", ...a.conn });
  const r = await db.call(a.tool, a.args);
  lines.push(`| ${a.who} | \`${a.tool}(${a.args.claim_id}${a.args.new_status ? `, ${a.args.new_status}` : ""})\` | ${a.why} | ${r.isError ? "**DENIED** — " : "allowed — "}${r.text.replace(/\s+/g, " ").slice(0, 140)} |`);
  await db.close();
}
writeFileSync(path.join(here, "RUN-LOG.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
