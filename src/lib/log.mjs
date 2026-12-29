import { appendFileSync, mkdirSync } from "node:fs";
import { p } from "./paths.mjs";

/** One JSON line per LLM call: template id, version and hash are always present (PE 18). */
export function logCall(entry) {
  const dir = process.env.CLAIMS_LOG_DIR ?? p("logs");
  mkdirSync(dir, { recursive: true });
  appendFileSync(`${dir}/llm-calls.jsonl`, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
}
