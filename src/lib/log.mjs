import { appendFileSync, mkdirSync } from "node:fs";
import { p } from "./paths.mjs";

/** One JSON line per LLM call: template id, version and hash are always present (PE 18). */
export function logCall(entry) {
  mkdirSync(p("logs"), { recursive: true });
  appendFileSync(p("logs/llm-calls.jsonl"), JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
}
