// Multi-agent triage (G5). Topology: supervisor with a fixed fan-out of three specialist workers
// (coverage, facts, documents), depth 1, run in parallel because their reads are independent.
// The supervisor is code, not a model: the split is the same for every claim (sectioning), so an LLM
// orchestrator would add tokens without adding judgment. One integration owner (reconcile.mjs) merges;
// it is the only writer (reads in parallel, writes serialised).
// Guards in code: fan-out cap, depth 1 (workers have no delegate tool), per-worker turn/token/time
// budget, overall deadline, one retry with a refined brief then escalate, idempotency key on the write.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { getClaim, loadPolicy } from "../lib/data.mjs";
import { buildBriefs } from "./briefs.mjs";
import { runWorker } from "./workers.mjs";
import { reconcile } from "./reconcile.mjs";
import { ROUTE_TO_STATUS } from "../agent/runtime/config.mjs";
import { createTracer } from "../agent/runtime/trace.mjs";

export const MULTI_DEFAULTS = { fanoutCap: 3, maxDepth: 1, maxRetries: 1, worker: { maxTurns: 5, maxTokens: 30000, maxSeconds: 90 }, maxSeconds: 240, maxTokens: 120000 };

/** Run tasks with at most `cap` in flight. */
export async function limited(tasks, cap) {
  const out = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(cap, tasks.length) }, async () => { while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); } }));
  return out;
}

export async function runMulti({ claimId, chat, readDb, writeDb, cfg, mode = "execute", runsDir, onEvent, limits = {} }) {
  const L = { ...MULTI_DEFAULTS, ...limits, worker: { ...MULTI_DEFAULTS.worker, ...(limits.worker ?? {}) } };
  const runId = `multi-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(2).toString("hex")}`;
  const runDir = path.join(runsDir, runId);
  const tracer = createTracer({ runDir, runId, traceId: randomBytes(8).toString("hex"), echo: onEvent });
  const emit = tracer.emit;
  const started = Date.now();
  const deadline = started + L.maxSeconds * 1000;
  const claim = getClaim(claimId);
  const policy = loadPolicy(claim.policy_id);
  const model = cfg.model.subagent;

  // per-worker budget is the smaller of its own and an equal share of the run's token budget
  const share = Math.floor(L.maxTokens / L.fanoutCap);
  const briefs = buildBriefs({ claimId, policyId: claim.policy_id, budget: { ...L.worker, maxTokens: Math.min(L.worker.maxTokens, share) } });
  writeFileSync(path.join(runDir, "briefs.json"), JSON.stringify(briefs, null, 2));
  emit("run_start", { claim_id: claimId, mode, topology: "supervisor (code) → 3 workers, depth 1", fanout_cap: L.fanoutCap, model, limits: L, workers: briefs.map((b) => ({ worker: b.worker, tools: b.allowed_tools })) });

  const attempts = [];
  const used = () => attempts.reduce((n, a) => n + (a.usage?.prompt ?? 0) + (a.usage?.completion ?? 0), 0);
  const runOne = async (brief, depth = 1) => {
    if (depth > L.maxDepth) throw new Error(`delegation depth ${depth} > ${L.maxDepth}`); // workers cannot re-delegate
    let b = brief;
    for (let attempt = 1; attempt <= 1 + L.maxRetries; attempt++) {
      if (attempt > 1) {
        // M01 finding B3: a retry spends from what is left of the run's token budget, never beyond it
        const left = L.maxTokens - used();
        if (left < 2000) { emit("retry_skipped", { worker: b.worker, reason: "token_budget", left }); return { ok: false, reason: "token_budget", usage: { prompt: 0, completion: 0, cache_hit: 0, calls: 0 }, turns: 0, rejections: 0 }; }
        b = { ...b, budget: { ...b.budget, maxTokens: Math.min(b.budget.maxTokens, left) } };
      }
      emit("delegate", { worker: b.worker, attempt, depth, budget: b.budget, retry_note: b.retry_note ?? null });
      const r = await runWorker({ brief: b, chat, model, db: readDb, claim, policy, emit, deadline });
      attempts.push({ worker: b.worker, attempt, ok: r.ok, reason: r.reason ?? null, usage: r.usage, turns: r.turns, rejections: r.rejections });
      emit("worker_done", { worker: b.worker, attempt, ok: r.ok, reason: r.reason ?? null, turns: r.turns, rejections: r.rejections, tokens: r.usage.prompt + r.usage.completion, returned_chars: r.ok ? JSON.stringify(r.report).length : 0, context_chars: r.context_chars ?? null, report: r.ok ? r.report : null });
      if (r.ok || Date.now() >= deadline || attempt > L.maxRetries) return r;
      // one retry with a refined brief: what failed, nothing else
      b = { ...brief, retry_note: [r.reason, ...(r.problems ?? [])].join(" ").slice(0, 600) };
    }
  };
  const res = await limited(briefs.map((b) => () => runOne(b)), L.fanoutCap);
  const results = Object.fromEntries(briefs.map((b, i) => [b.worker, res[i]]));

  const recheckDocs = async (args) => {
    const r = await readDb.call("check_documents", { claim_id: claimId, ...args });
    emit("integrator_tool_call", { name: "check_documents", args, outcome: r.isError ? "error" : "ok" });
    return r.isError ? { required: [], missing: [], error: r.text.slice(0, 200) } : JSON.parse(r.text);
  };
  const merged = await reconcile({ results, claim, policy, recheckDocs });
  for (const d of merged.decisions) { appendFileSync(path.join(runDir, "decisions.jsonl"), JSON.stringify({ run_id: runId, claim_id: claimId, ...d }) + "\n"); emit("decision", d); }

  // single writer: the integrator, with an idempotency key from run id + action
  let write = null;
  if (mode === "execute") {
    const status = ROUTE_TO_STATUS[merged.route];
    const reason = `${merged.route}: ${merged.reasons.join("; ")}${merged.clause_ids.length ? ` [${merged.clause_ids.join(", ")}]` : ""}`.slice(0, 400);
    const key = `${runId}:${claimId}:status:${status}`;
    const w = await writeDb.call("update_claim_status", { claim_id: claimId, new_status: status, reason, idempotency_key: key });
    const back = await writeDb.call("get_claim", { claim_id: claimId });
    const stored = back.isError ? null : JSON.parse(back.text).state?.status;
    write = { status, key, ok: !w.isError, stored, read_back_ok: stored === status };
    emit("side_effect", { name: "update_claim_status", idempotency_key: key, ok: !w.isError, stored, read_back_ok: stored === status });
  }

  const sum = (k) => attempts.reduce((n, a) => n + (a.usage?.[k] ?? 0), 0);
  const tokens = sum("prompt") + sum("completion");
  const price = cfg.price_usd_per_mtok;
  const cost = ((sum("prompt") - sum("cache_hit")) * price.input + sum("cache_hit") * price.cache_hit + sum("completion") * price.output) / 1e6;
  const result = {
    run_id: runId, claim_id: claimId, mode, route: merged.route, decision: merged.decision, clause_ids: merged.clause_ids,
    missing_documents: merged.missing_documents, flags: merged.flags, reasons: merged.reasons,
    conflicts: merged.decisions.filter((d) => d.kind === "conflict").length, unresolved: merged.unresolved,
    workers: Object.fromEntries(Object.entries(results).map(([w, r]) => [w, { ok: r.ok, reason: r.reason ?? null }])),
    attempts, retries: attempts.filter((a) => a.attempt > 1).length, write,
    tokens, cost_usd: Number(cost.toFixed(5)), seconds: (Date.now() - started) / 1000,
  };
  writeFileSync(path.join(runDir, "result.json"), JSON.stringify(result, null, 2));
  emit("exit", { route: result.route, tokens, cost_usd: result.cost_usd, seconds: result.seconds, conflicts: result.conflicts, retries: result.retries });
  return result;
}
