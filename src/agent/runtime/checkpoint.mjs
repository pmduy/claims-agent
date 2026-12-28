// A02 / AG09 — the whole run state is written to runs/<run_id>/state.json after every turn
// (atomic rename), with a readable PLAN.md beside it. A new process can resume from the file alone.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { planMarkdown } from "./plan.mjs";

export function saveState(runDir, state) {
  mkdirSync(runDir, { recursive: true });
  const f = path.join(runDir, "state.json");
  writeFileSync(`${f}.tmp`, JSON.stringify(state, null, 1));
  renameSync(`${f}.tmp`, f);
  writeFileSync(path.join(runDir, "PLAN.md"), planMarkdown(state));
}

export function loadState(runDir) {
  const f = path.join(runDir, "state.json");
  if (!existsSync(f)) throw new Error(`Không có checkpoint ${f}`);
  return JSON.parse(readFileSync(f, "utf8"));
}

// AG09 — write-ahead intents: the exact arguments of a write are saved under its idempotency key
// BEFORE the call reaches the server. A resumed run that repeats the action re-sends these same
// arguments (even if the model now words the reason differently), so the server replays the first
// result instead of refusing or writing twice.
export function loadIntents(runDir) {
  const f = path.join(runDir, "write-ahead.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
}
export function saveIntents(runDir, intents) {
  mkdirSync(runDir, { recursive: true });
  const f = path.join(runDir, "write-ahead.json");
  writeFileSync(`${f}.tmp`, JSON.stringify(intents, null, 1));
  renameSync(`${f}.tmp`, f);
}
