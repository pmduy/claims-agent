// Multi-agent triage for one claim. Usage:
//   node --env-file=.env src/cli/run-multi.mjs CLM-006 [--mode plan|execute] [--state-dir DIR] [--quiet]
import { connectClaimsDb } from "../agent/mcp-bridge.mjs";
import { runMulti } from "../multi/supervisor.mjs";
import { loadConfig } from "../agent/runtime/config.mjs";
import { deepseekChat } from "../lib/providers/deepseek.mjs";
import { p } from "../lib/paths.mjs";

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const claimId = argv.find((a) => /^CLM-\d{3}$/.test(a));
if (!claimId) { console.error("Cần mã hồ sơ, ví dụ: CLM-006"); process.exit(2); }
const env = arg("--state-dir") ? { CLAIMS_STATE_DIR: arg("--state-dir") } : {};
// workers read through a read-only role; only the integrator's connection can write
const readDb = await connectClaimsDb({ transport: "stdio", role: "auditor", env });
const writeDb = await connectClaimsDb({ transport: "stdio", role: "triage_agent", env });
const quiet = argv.includes("--quiet");
const show = (e) => {
  if (quiet) return;
  const w = e.worker ? `[${e.worker}] ` : "";
  if (e.type === "worker_model_call") console.log(`${w}model ${e.ms}ms in=${e.prompt_tokens} out=${e.completion_tokens} → ${e.tool_calls.join(", ") || e.finish}`);
  else if (e.type === "worker_tool_call") console.log(`${w}  ${e.outcome.padEnd(6)} ${e.name}`);
  else if (e.type === "worker_report") console.log(`${w}  report ${e.verified ? "VERIFIED" : "REJECTED " + e.problems.join(" | ")}`);
  else if (e.type === "delegate") console.log(`${w}delegate attempt ${e.attempt}${e.retry_note ? " (retry: " + e.retry_note.slice(0, 80) + ")" : ""}`);
  else if (e.type === "worker_done") console.log(`${w}done ok=${e.ok} ${e.reason ?? ""} tokens=${e.tokens} returned=${e.returned_chars} chars`);
  else if (e.type === "decision") console.log(`decision #${e.n} ${e.kind}${e.type ? "" : ""} ${e.field ?? e.worker ?? ""} → ${JSON.stringify(e.resolution)} (${e.by})`);
  else if (e.type === "side_effect") console.log(`write update_claim_status key=${e.idempotency_key} stored=${e.stored} read_back=${e.read_back_ok}`);
  else if (e.type === "exit") console.log(`exit route=${e.route} tokens=${e.tokens} cost=$${e.cost_usd} ${e.seconds.toFixed(1)}s conflicts=${e.conflicts} retries=${e.retries}`);
};
try {
  const r = await runMulti({ claimId, chat: deepseekChat, readDb, writeDb, cfg: loadConfig(), mode: arg("--mode", "execute"), runsDir: p("runs"), onEvent: show });
  console.log(JSON.stringify({ run_id: r.run_id, route: r.route, decision: r.decision, clause_ids: r.clause_ids, missing_documents: r.missing_documents, flags: r.flags, conflicts: r.conflicts, tokens: r.tokens, cost_usd: r.cost_usd, seconds: r.seconds }, null, 1));
} finally { await readDb.close(); await writeDb.close(); }
