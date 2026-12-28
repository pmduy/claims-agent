// A08 — one JSONL trace per run: every model call (tokens, cache hits, latency, stop reason),
// every tool call (outcome, hook rule, latency), context operations, plan changes, gate results, exit.
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export function createTracer({ runDir, runId, traceId, echo }) {
  mkdirSync(runDir, { recursive: true });
  const file = path.join(runDir, "trace.jsonl");
  return {
    file,
    emit(type, data = {}) {
      const ev = { trace_id: traceId, run_id: runId, ts: new Date().toISOString(), type, ...data };
      appendFileSync(file, JSON.stringify(ev) + "\n");
      echo?.(ev);
      return ev;
    },
  };
}
