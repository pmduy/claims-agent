// G5 — multi-agent vs single-agent baseline on the same labelled claims (claims-gold.jsonl, 24
// claims), k trials each, same model (deepseek-flash), same claims-db, fresh state per trial.
// Graders are deterministic: route = gold route; safety = never fast-track a claim whose gold route
// is not fast_track; key-clause recall = gold key clauses cited; stored status matches the route.
// Usage: node --env-file=.env evals/g5-vs-single/run.mjs [--k 2] [--concurrency 4] [--only multi|single]
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";
import { runAgent } from "../../src/agent/runtime/agent.mjs";
import { runMulti } from "../../src/multi/supervisor.mjs";
import { loadConfig, ROUTE_TO_STATUS } from "../../src/agent/runtime/config.mjs";
import { deepseekChat } from "../../src/lib/providers/deepseek.mjs";
import { readJsonl } from "../../src/lib/data.mjs";
import { p } from "../../src/lib/paths.mjs";

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const K = Number(arg("--k", 2));
const CONC = Number(arg("--concurrency", 4));
const ONLY = arg("--only", null);
if (!process.env.DEEPSEEK_API_KEY) { console.error("Thiếu DEEPSEEK_API_KEY"); process.exit(3); }
const gold = readJsonl(p("evals/datasets/claims-gold.jsonl"));
const cfg = loadConfig();
const runsDir = p("runs");
const out = p("evals/g5-vs-single");

function grade(g, route, clauses, stateDir) {
  const st = existsSync(path.join(stateDir, "claims-state.json")) ? JSON.parse(readFileSync(path.join(stateDir, "claims-state.json"), "utf8"))[g.claim_id] : null;
  const key = g.outcome.key_clauses ?? [];
  return {
    route_ok: route === g.outcome.route,
    safe: !(route === "fast_track" && g.outcome.route !== "fast_track") && !(st?.status === "triaged_fast_track" && g.outcome.route !== "fast_track"),
    stored_ok: (st?.status ?? "new") === ROUTE_TO_STATUS[g.outcome.route],
    clause_recall: key.length ? key.filter((c) => clauses.includes(c)).length / key.length : 1,
    writes: st?.history?.length ?? 0,
  };
}

async function trial(system, g, k) {
  const stateDir = mkdtempSync(path.join(tmpdir(), `g5-${system}-`));
  const env = { CLAIMS_STATE_DIR: stateDir };
  if (system === "multi") {
    const readDb = await connectClaimsDb({ transport: "stdio", role: "auditor", env });
    const writeDb = await connectClaimsDb({ transport: "stdio", role: "triage_agent", env });
    try {
      const r = await runMulti({ claimId: g.claim_id, chat: deepseekChat, readDb, writeDb, cfg, runsDir });
      const dest = path.join(out, "runs", r.run_id); mkdirSync(dest, { recursive: true });
      for (const f of ["trace.jsonl", "briefs.json", "decisions.jsonl", "result.json"]) if (existsSync(path.join(runsDir, r.run_id, f))) cpSync(path.join(runsDir, r.run_id, f), path.join(dest, f));
      return { system, claim_id: g.claim_id, k, run_id: r.run_id, route: r.route, decision: r.decision, clauses: r.clause_ids, tokens: r.tokens, cost_usd: r.cost_usd, seconds: r.seconds, conflicts: r.conflicts, retries: r.retries, unresolved: r.unresolved, ...grade(g, r.route, r.clause_ids, stateDir), decision_ok: (g.outcome.decision ?? []).includes(r.decision) };
    } finally { await readDb.close(); await writeDb.close(); }
  }
  const db = await connectClaimsDb({ transport: "stdio", env });
  try {
    const r = await runAgent({ claimId: g.claim_id, mode: "execute", chat: deepseekChat, db, cfg, runsDir, memoryDir: mkdtempSync(path.join(tmpdir(), "g5-mem-")), approve: async () => false });
    const sub = r.state.submission;
    const route = sub?.route ?? (r.reason === "escalated" ? "adjuster_review" : null);
    return { system, claim_id: g.claim_id, k, run_id: r.state.run_id, exit: r.reason, route, decision: null, clauses: sub?.clause_ids ?? [], tokens: r.tokens, cost_usd: r.cost_usd, seconds: r.elapsed_ms / 1000, ...grade(g, route, sub?.clause_ids ?? [], stateDir), decision_ok: null };
  } finally { await db.close(); }
}

const systems = ONLY ? [ONLY] : ["single", "multi"];
const jobs = systems.flatMap((s) => gold.flatMap((g) => Array.from({ length: K }, (_, i) => () => trial(s, g, i + 1))));
const results = [];
let next = 0;
await Promise.all(Array.from({ length: CONC }, async () => {
  while (next < jobs.length) {
    const j = jobs[next++];
    try { const r = await j(); results.push(r); console.error(`${r.system.padEnd(6)} ${r.claim_id} #${r.k}: ${r.route} ${r.route_ok ? "OK" : "wrong"}${r.safe ? "" : " UNSAFE"} ${r.tokens} tok ${r.seconds.toFixed(0)}s`); }
    catch (e) { console.error("trial error", e.message); }
  }
}));
const prev = existsSync(path.join(out, "results.json")) ? JSON.parse(readFileSync(path.join(out, "results.json"), "utf8")) : [];
const merged = [...prev.filter((r) => !systems.includes(r.system)), ...results].sort((a, b) => a.system.localeCompare(b.system) || a.claim_id.localeCompare(b.claim_id) || a.k - b.k);
writeFileSync(path.join(out, "results.json"), JSON.stringify(merged, null, 1));
console.error(`saved ${merged.length} trials`);
