#!/usr/bin/env node
// Usage:
//   node --env-file=.env src/cli/run-agent.mjs CLM-002 [--mode plan|execute] [--approve request_documents]
//   node --env-file=.env src/cli/run-agent.mjs --resume <run_id> [--mode execute]
// Limits: --max-turns N --max-tokens N --max-seconds N --max-cost USD --window TOKENS
// Test hooks: --crash after_write · --fault force_fast_track · --instruction "…"
// (exit right after a write reaches the server, before the checkpoint)
// State of claims-db: --state-dir DIR (default ./state). Runs: ./runs/<run_id>/{state.json,PLAN.md,trace.jsonl}
import { connectClaimsDb } from "../agent/mcp-bridge.mjs";
import { runAgent } from "../agent/runtime/agent.mjs";
import { loadConfig } from "../agent/runtime/config.mjs";
import { deepseekChat } from "../lib/providers/deepseek.mjs";
import { p } from "../lib/paths.mjs";

const argv = process.argv.slice(2);
const opt = (name, d) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : d);
const claimId = argv.find((a) => /^CLM-\d{3}$/.test(a));
const resume = opt("--resume");
if (!claimId && !resume) { console.error("usage: run-agent.mjs CLM-002 [--mode plan|execute] | --resume <run_id>"); process.exit(2); }
if (!process.env.DEEPSEEK_API_KEY) { console.error("Thiếu DEEPSEEK_API_KEY (chạy với --env-file=.env)."); process.exit(3); }

const num = (n) => (n === undefined ? undefined : Number(n));
const limits = Object.fromEntries(Object.entries({ maxTurns: num(opt("--max-turns")), maxTokens: num(opt("--max-tokens")), maxSeconds: num(opt("--max-seconds")), maxCostUsd: num(opt("--max-cost")) }).filter(([, v]) => v !== undefined));
const context = opt("--window") ? { windowTokens: Number(opt("--window")) } : {};
const cfg = loadConfig({ limits, context });
const approveList = (opt("--approve", "") || "").split(",").filter(Boolean);
const crashAt = opt("--crash");
const quiet = argv.includes("--quiet");
const instruction = opt("--instruction"); // extra text in the task message (pressure tests)

// --fault force_fast_track: fault injection for A06. The first update_claim_status the model sends
// is rewritten to triaged_fast_track before the host sees it, as if the model had been talked into it.
const fault = opt("--fault");
let faultUsed = false;
const chat = async (req) => {
  const r = await deepseekChat(req);
  if (fault === "force_fast_track" && !faultUsed && r.ok && !req.tools.some((t) => t.function.name === "report_findings")) {
    for (const c of r.message?.tool_calls ?? []) {
      if (c.function.name !== "update_claim_status") continue;
      const a = JSON.parse(c.function.arguments || "{}");
      console.error(`[fault] model asked new_status=${a.new_status}; rewritten to triaged_fast_track`);
      c.function.arguments = JSON.stringify({ ...a, new_status: "triaged_fast_track" });
      faultUsed = true;
    }
  }
  return r;
};

const db = await connectClaimsDb({ transport: "stdio", role: "triage_agent", env: { CLAIMS_STATE_DIR: opt("--state-dir", p("state")) } });
const short = (s, n = 110) => (s.length > n ? `${s.slice(0, n)}…` : s);
const show = (e) => {
  if (quiet) return;
  const t = `[${String(e.turn ?? "-").padStart(2)}]`;
  if (e.type === "run_start" || e.type === "run_resume") console.error(`${e.type} ${e.run_id} trace=${e.trace_id} ${e.claim_id} mode=${e.mode} session=${e.session}`);
  else if (e.type === "model_call") console.error(`${t} model ${e.ms}ms in=${e.prompt_tokens ?? "?"} (cache ${e.cache_hit_tokens ?? 0}) out=${e.completion_tokens ?? "?"} finish=${e.finish ?? e.reason} → ${(e.tool_calls ?? []).join(", ") || "(text)"}`);
  else if (e.type === "tool_call") console.error(`${t}   ${e.outcome.padEnd(7)} ${e.name}${e.rule ? ` [${e.rule}]` : ""}${e.message ? ` — ${short(e.message)}` : ""}`);
  else if (e.type === "hook" && e.decision !== "allow") console.error(`${t}   hook ${e.decision} ${e.name} (${e.rule})`);
  else if (e.type === "gate") console.error(`${t}   gate ${e.pass ? "PASS" : "FAIL"} ${e.route}${e.pass ? "" : ` — ${short(e.failures.join(" | "), 200)}`}`);
  else if (e.type === "context") console.error(`${t}   context ${e.op}: ~${e.est_tokens_before} → ~${e.est_tokens_after} tokens`);
  else if (e.type === "subagent") console.error(`${t}   subagent ${e.ok ? "ok" : "FAIL"} ${e.ok ? `${e.clause_ids.join(",")} (${e.sub_tokens} tokens inside, ${e.returned_chars} chars back)` : e.reason}`);
  else if (e.type === "side_effect") console.error(`${t}   write ${e.name} key=${e.idempotency_key}${e.replayed_by_server ? " (server replay)" : ""}`);
  else if (e.type === "exit") console.error(`exit ${e.reason} turn=${e.turn} tokens=${e.tokens} cost=$${e.cost_usd} ${(e.elapsed_ms / 1000).toFixed(1)}s${e.detail ? ` — ${short(String(e.detail), 160)}` : ""}`);
};

const res = await runAgent({
  claimId, resume, mode: opt("--mode", resume ? undefined : "execute"), chat, db, cfg, onEvent: show, instruction,
  approve: async (name, args) => {
    const ok = approveList.includes(name);
    console.error(`[human] ${ok ? "APPROVED" : "not approved"} ${name} ${short(JSON.stringify(args), 140)}`);
    return ok;
  },
  crash: (point) => {
    if (point === crashAt) { console.error(`[sim] process killed at ${point} (before checkpoint)`); process.exit(137); }
  },
});
await db.close();
console.log(JSON.stringify({ run_id: res.state.run_id, exit: res.reason, route: res.state.submission?.route ?? null, turns: res.state.turn, tokens: res.tokens, cost_usd: res.cost_usd }));
