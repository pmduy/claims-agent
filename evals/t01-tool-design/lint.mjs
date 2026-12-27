// T01 — tool schema lint. Reads the tools exactly as an MCP host sees them (tools/list) and checks
// the design rules from docs/MCP.md. Exit 1 if any rule fails. Writes LINT.md next to this file.
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";

process.env.CLAIMS_STATE_DIR ??= mkdtempSync(path.join(tmpdir(), "claims-t01-"));
const here = path.dirname(fileURLToPath(import.meta.url));
const db = await connectClaimsDb({ transport: "memory", role: "adjuster" }); // adjuster sees every tool
const VERBS = ["search", "get", "check", "update", "request", "approve", "list"];
const CLOSED_SET = /^(status|new_status|incident_type|treatment_setting|injury_reported|documents)$/;

function lint(t) {
  const out = [];
  const rule = (name, ok, detail = "") => out.push({ name, ok, detail });
  const props = t.inputSchema.properties ?? {};
  const writes = t.annotations?.readOnlyHint !== true;
  rule("name is verb_object snake_case", /^[a-z]+(_[a-z]+)+$/.test(t.name) && VERBS.includes(t.name.split("_")[0]), t.name);
  rule("has a human title", !!t.title, t.title ?? "");
  const d = t.description ?? "";
  rule("description 80–600 chars", d.length >= 80 && d.length <= 600, `${d.length}`);
  rule("description says when to use it", /Dùng (khi|trước)|Chỉ dành|Chỉ tìm/.test(d));
  rule("description says what comes back or what it does not do", /Trả về|trả về|Không |kết quả/.test(d));
  for (const [k, s] of Object.entries(props)) {
    rule(`param ${k}: described or enum`, !!s.description || !!s.enum || !!s.items?.enum);
    rule(`param ${k}: typed`, !!s.type);
    if (CLOSED_SET.test(k)) rule(`param ${k}: closed set is an enum`, !!(s.enum || s.items?.enum));
    if (s.type === "integer") rule(`param ${k}: integer has a range`, s.minimum !== undefined || s.exclusiveMinimum !== undefined, `${s.minimum ?? ""}..${s.maximum ?? ""}`);
    if (k.endsWith("_id")) rule(`param ${k}: id says its format`, /CLM-|POL-|ví dụ|dạng|ADJ-/.test(s.description ?? ""), s.description ?? "(none)");
  }
  rule("annotations present", !!t.annotations);
  if (writes) {
    rule("write: requires idempotency_key", (t.inputSchema.required ?? []).includes("idempotency_key"));
    rule("write: idempotentHint and destructiveHint set", t.annotations?.idempotentHint !== undefined && t.annotations?.destructiveHint !== undefined);
  }
  rule("no extra properties accepted", t.inputSchema.additionalProperties === false || t.inputSchema.additionalProperties === undefined, String(t.inputSchema.additionalProperties));
  return out;
}

const report = db.mcpTools.map((t) => ({ tool: t.name, checks: lint(t) }));
await db.close();
const failed = report.flatMap((r) => r.checks.filter((c) => !c.ok).map((c) => `${r.tool}: ${c.name} ${c.detail ? `(${c.detail})` : ""}`));
const md = [
  "# T01 tool schema lint", "",
  `${report.length} tools, ${report.reduce((s, r) => s + r.checks.length, 0)} checks, **${failed.length} failed**. Source: \`tools/list\` from the claims-db server (adjuster role, so every tool is included).`, "",
  "| tool | checks passed | failed |", "|---|---|---|",
  ...report.map((r) => `| \`${r.tool}\` | ${r.checks.filter((c) => c.ok).length}/${r.checks.length} | ${r.checks.filter((c) => !c.ok).map((c) => c.name).join("; ") || "—"} |`),
].join("\n");
writeFileSync(path.join(here, "LINT.md"), md + "\n");
console.log(md);
if (failed.length) console.log(`\nFailures:\n- ${failed.join("\n- ")}`);
process.exit(failed.length ? 1 : 0);
